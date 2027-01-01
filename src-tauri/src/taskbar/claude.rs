mod hooks;
mod sessions;

use serde_json::{json, Value};
use std::{
  collections::{BTreeMap, HashMap},
  io::{Read, Write},
  net::{TcpListener, TcpStream},
  path::PathBuf,
  sync::{
    atomic::{AtomicBool, Ordering},
    mpsc, Mutex, OnceLock,
  },
  time::{Duration, SystemTime, UNIX_EPOCH},
};
use hooks::{EVENTS, configure_in, installed_in, token_in};
pub(crate) use hooks::config_dir;
use sessions::{Activity, ClaudeActivity, ClaudePending, ClaudeQuestion, FINISHED_TTL_MS, HookEvent, MAX_MESSAGE, short, valid_session_id};

const ADDRESS: &str = "127.0.0.1:47641";
const HOLD: Duration = Duration::from_secs(30);
const MAX_QUEUED: usize = 10;
const MAX_BODY: usize = 65_536;
const COALESCE: Duration = Duration::from_millis(100);

static NOTIFY_PENDING: AtomicBool = AtomicBool::new(false);

fn now() -> u64 {
  SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

struct Waiter {
  input: Value,
  reply: mpsc::Sender<Value>,
}

#[derive(Default)]
struct Shared {
  activity: Activity,
  listening: bool,
  listen_error: Option<String>,
  hooks_installed: Option<bool>,
  waiters: HashMap<u64, Waiter>,
  next_id: u64,
}

fn shared() -> &'static Mutex<Shared> {
  static SHARED: OnceLock<Mutex<Shared>> = OnceLock::new();
  SHARED.get_or_init(Default::default)
}

fn snapshot() -> ClaudeActivity {
  let Ok(mut s) = shared().lock() else {
    return ClaudeActivity { error: Some("Claude activity state is unavailable".into()), ..Default::default() };
  };
  let hooks_installed = *s.hooks_installed.get_or_insert_with(|| installed_in(&config_dir()));
  ClaudeActivity { sessions: s.activity.visible(now()), hooks_installed, error: s.listen_error.clone() }
}

fn claim(pending: &AtomicBool) -> bool {
  !pending.swap(true, Ordering::SeqCst)
}

fn notify() {
  if !claim(&NOTIFY_PENDING) {
    return;
  }
  std::thread::spawn(|| {
    std::thread::sleep(COALESCE);
    NOTIFY_PENDING.store(false, Ordering::SeqCst);
    super::link::share("claude", serde_json::to_value(snapshot()).unwrap_or_default());
  });
}

fn notify_after(delay: Duration) {
  std::thread::spawn(move || {
    std::thread::sleep(delay);
    notify();
  });
}

fn questions_in(input: &Value) -> Vec<ClaudeQuestion> {
  let text = |v: &Value, key: &str| v.get(key).and_then(Value::as_str).unwrap_or("").to_string();
  input
    .get("questions")
    .and_then(Value::as_array)
    .map(|qs| {
      qs.iter()
        .map(|q| ClaudeQuestion {
          question: text(q, "question"),
          header: text(q, "header"),
          options: q.get("options").and_then(Value::as_array).map(|os| os.iter().map(|o| text(o, "label")).collect()).unwrap_or_default(),
          multi_select: q.get("multiSelect").and_then(Value::as_bool).unwrap_or(false),
        })
        .collect()
    })
    .unwrap_or_default()
}

fn tool_detail(input: &Value) -> String {
  ["command", "file_path", "url", "pattern", "description"]
    .iter()
    .find_map(|key| input.get(*key).and_then(Value::as_str))
    .map(|text| short(text, 300))
    .unwrap_or_default()
}

/// What a hook waits on: a permission answer, or answers to AskUserQuestion.
fn hold_kind(event: &HookEvent) -> Option<&'static str> {
  match (event.hook_event_name.as_str(), event.tool_name.as_str()) {
    ("PreToolUse", "AskUserQuestion") => Some("question"),
    ("PermissionRequest", tool) if tool != "AskUserQuestion" => Some("permission"),
    _ => None,
  }
}

fn injection(event_name: &str, messages: &[String]) -> Value {
  let text = format!("The user sent this from the Luna taskbar while you worked:\n\n{}", messages.join("\n\n"));
  if event_name == "Stop" {
    json!({ "decision": "block", "reason": text })
  } else {
    json!({ "hookSpecificOutput": { "hookEventName": event_name, "additionalContext": text } })
  }
}

fn permission_reply(allow: bool) -> Value {
  let decision = if allow {
    json!({ "behavior": "allow" })
  } else {
    json!({ "behavior": "deny", "message": "The user denied this from the Luna taskbar." })
  };
  json!({ "hookSpecificOutput": { "hookEventName": "PermissionRequest", "decision": decision } })
}

fn answer_reply(input: &Value, answers: BTreeMap<String, String>) -> Value {
  let mut updated = input.clone();
  if let Some(obj) = updated.as_object_mut() {
    obj.insert("answers".into(), json!(answers));
  }
  json!({ "hookSpecificOutput": { "hookEventName": "PreToolUse", "permissionDecision": "allow", "updatedInput": updated } })
}

/// Applies an event and returns the reply body. A permission request or a question holds the
/// connection for up to `HOLD` so the taskbar can answer it; with no answer Claude Code carries on as usual.
fn process(event: HookEvent) -> Result<Value, ()> {
  let name = event.hook_event_name.clone();
  let session = event.session_id.clone();
  let kind = hold_kind(&event).filter(|_| super::link::connected());
  let input = event.tool_input.clone();
  let tool = short(&event.tool_name, 80);
  let (id, rx) = {
    let mut s = shared().lock().map_err(|_| ())?;
    s.activity.apply(event, now()).map_err(|_| ())?;
    notify();
    let Some(t) = s.activity.sessions.get_mut(&session) else { return Ok(json!({})) };
    if t.session.finished_at.is_some() {
      notify_after(Duration::from_millis(FINISHED_TTL_MS + 50));
    }
    let Some(kind) = kind else {
      if t.session.queued.is_empty() || !matches!(name.as_str(), "PreToolUse" | "PostToolUse" | "Stop" | "UserPromptSubmit") {
        return Ok(json!({}));
      }
      let messages = std::mem::take(&mut t.session.queued);
      if name == "Stop" {
        t.set_status("thinking", now());
        t.session.finished_at = None;
        t.session.activity = "Reading your message".into();
      }
      return Ok(injection(&name, &messages));
    };
    if kind == "question" {
      t.set_status("approval", now());
      t.session.activity = "Claude has a question".into();
    }
    s.next_id += 1;
    let id = s.next_id;
    let (tx, rx) = mpsc::channel();
    if let Some(t) = s.activity.sessions.get_mut(&session) {
      t.session.pending = Some(ClaudePending { id, kind: kind.into(), tool, detail: tool_detail(&input), questions: questions_in(&input) });
    }
    s.waiters.insert(id, Waiter { input, reply: tx });
    (id, rx)
  };
  let reply = rx.recv_timeout(HOLD).unwrap_or_else(|_| json!({}));
  if let Ok(mut s) = shared().lock() {
    notify();
    s.waiters.remove(&id);
    if let Some(t) = s.activity.sessions.get_mut(&session) {
      if t.session.pending.as_ref().is_some_and(|p| p.id == id) {
        t.session.pending = None;
        if reply != json!({}) {
          t.set_status("working", now());
          t.session.activity = "Continuing".into();
        }
      }
    }
  }
  Ok(reply)
}

fn respond(stream: &mut TcpStream, status: u16) {
  respond_with(stream, status, &json!({}));
}

fn respond_with(stream: &mut TcpStream, status: u16, body: &Value) {
  let text = match status {
    200 => "OK",
    400 => "Bad Request",
    403 => "Forbidden",
    404 => "Not Found",
    _ => "Payload Too Large",
  };
  let body = body.to_string();
  let _ = write!(stream, "HTTP/1.1 {status} {text}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
}

fn handle(stream: &mut TcpStream, expected: &str) {
  let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
  let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
  let mut buf = Vec::new();
  let mut chunk = [0u8; 4096];
  let head_end = loop {
    if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
      break i;
    }
    if buf.len() > MAX_BODY {
      return respond(stream, 413);
    }
    match stream.read(&mut chunk) {
      Ok(0) | Err(_) => return,
      Ok(n) => buf.extend_from_slice(&chunk[..n]),
    }
  };
  let head = String::from_utf8_lossy(&buf[..head_end]).into_owned();
  let mut lines = head.lines();
  let request_line = lines.next().unwrap_or("");
  let header = |name: &str| {
    lines.clone().find_map(|l| {
      let (k, v) = l.split_once(':')?;
      k.trim().eq_ignore_ascii_case(name).then(|| v.trim().to_string())
    })
  };
  if header("Authorization").as_deref() != Some(expected) || header("Origin").is_some() {
    return respond(stream, 403);
  }
  if request_line != "POST /events HTTP/1.1" && request_line != "POST /events HTTP/1.0" {
    return respond(stream, 404);
  }
  let length: usize = match header("Content-Length").and_then(|v| v.parse().ok()) {
    Some(n) if n <= MAX_BODY => n,
    Some(_) => return respond(stream, 413),
    None => return respond(stream, 400),
  };
  let mut body = buf[head_end + 4..].to_vec();
  while body.len() < length {
    match stream.read(&mut chunk) {
      Ok(0) | Err(_) => return respond(stream, 400),
      Ok(n) => body.extend_from_slice(&chunk[..n]),
    }
  }
  body.truncate(length);
  match serde_json::from_slice::<HookEvent>(&body) {
    Ok(event) if EVENTS.contains(&event.hook_event_name.as_str()) => match process(event) {
      Ok(reply) => respond_with(stream, 200, &reply),
      Err(()) => respond(stream, 400),
    },
    _ => respond(stream, 400),
  }
}

fn start_listener() -> Result<(), String> {
  if installed_in(&config_dir()) {
    if let Err(err) = configure_in(&config_dir(), true) {
      log::warn!("[taskbar] could not refresh Claude hooks: {err}");
    }
  }
  let token = token_in(&config_dir())?;
  let listener = TcpListener::bind(ADDRESS).map_err(|e| format!("Claude activity listener could not bind: {e}"))?;
  let expected = format!("Bearer {token}");
  std::thread::spawn(move || {
    for mut stream in listener.incoming().flatten() {
      let expected = expected.clone();
      std::thread::spawn(move || handle(&mut stream, &expected));
    }
  });
  Ok(())
}

pub fn listen() {
  if let Ok(mut s) = shared().lock() {
    if !s.listening {
      match start_listener() {
        Ok(()) => {
          s.listening = true;
          s.listen_error = None;
        }
        Err(e) => s.listen_error = Some(e),
      }
    }
  }
  notify();
}

pub async fn decide(request: u64, allow: bool, answers: Option<BTreeMap<String, String>>) -> Result<(), String> {
  let s = shared().lock().map_err(|_| "Claude activity state is unavailable")?;
  let waiter = s.waiters.get(&request).ok_or("Claude is no longer waiting for this")?;
  let reply = match answers {
    Some(answers) if allow => answer_reply(&waiter.input, answers),
    _ => permission_reply(allow),
  };
  waiter.reply.send(reply).map_err(|_| "Claude is no longer waiting for this".to_string())
}

fn queue_message(activity: &mut Activity, session: &str, text: &str) -> Result<(), String> {
  let text = text.trim();
  if text.is_empty() || text.chars().count() > MAX_MESSAGE {
    return Err(format!("Messages must be 1-{MAX_MESSAGE} characters"));
  }
  let t = activity.sessions.get_mut(session).ok_or("That session has ended")?;
  if t.session.queued.len() >= MAX_QUEUED {
    return Err(format!("At most {MAX_QUEUED} messages can wait"));
  }
  t.session.queued.push(text.to_string());
  Ok(())
}

pub async fn send(session: String, text: String) -> Result<(), String> {
  let mut s = shared().lock().map_err(|_| "Claude activity state is unavailable")?;
  queue_message(&mut s.activity, &session, &text)?;
  notify();
  Ok(())
}

pub fn let_go() {
  if let Ok(mut s) = shared().lock() {
    s.waiters.clear();
  }
}

fn claude_exe() -> Option<PathBuf> {
  let home = PathBuf::from(std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).unwrap_or_default());
  let name = if cfg!(windows) { "claude.exe" } else { "claude" };
  std::iter::once(home.join(".local").join("bin").join(name))
    .chain(std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()).map(|dir| dir.join(name)))
    .find(|path| path.is_file())
}

fn resume_in_desktop(exe: &std::path::Path, cwd: &str, id: &str) -> Result<(), String> {
  let mut command = std::process::Command::new(exe);
  command.args(["--desktop", "--resume", id]).current_dir(cwd);
  crate::harness::job::no_window(&mut command);
  let mut child = command.spawn().map_err(|e| e.to_string())?;
  let deadline = std::time::Instant::now() + Duration::from_secs(12);
  loop {
    if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
      return if status.success() { Ok(()) } else { Err(format!("Claude exited with {status}")) };
    }
    if std::time::Instant::now() >= deadline {
      let _ = child.kill();
      return Err("Claude did not hand off within 12 seconds".into());
    }
    std::thread::sleep(Duration::from_millis(25));
  }
}

pub async fn open<R: tauri::Runtime>(app: tauri::AppHandle<R>, session: String) -> Result<(), String> {
  use tauri_plugin_opener::OpenerExt;

  if !valid_session_id(&session) {
    return Err("Invalid session id".into());
  }
  let cwd = shared()
    .lock()
    .ok()
    .and_then(|s| s.activity.sessions.get(&session).map(|t| t.session.cwd.clone()))
    .filter(|cwd| std::path::Path::new(cwd).is_dir());
  let id = session.clone();
  let handed_off = match (claude_exe(), cwd) {
    (Some(exe), Some(cwd)) => tauri::async_runtime::spawn_blocking(move || resume_in_desktop(&exe, &cwd, &id))
      .await
      .map_err(|e| e.to_string())
      .and_then(|r| r),
    _ => Err("Claude Code CLI or project folder not found".into()),
  };
  if let Err(err) = handed_off {
    log::info!("[taskbar] falling back to the claude:// link: {err}");
    app.opener().open_url(format!("claude://resume?session={session}"), None::<&str>).map_err(|e| e.to_string())?;
  }
  Ok(())
}

pub async fn unqueue(session: String) -> Result<(), String> {
  let mut s = shared().lock().map_err(|_| "Claude activity state is unavailable")?;
  if let Some(t) = s.activity.sessions.get_mut(&session) {
    t.session.queued.clear();
  }
  notify();
  Ok(())
}

#[tauri::command]
pub async fn taskbar_claude_hooks_installed() -> bool {
  installed_in(&config_dir())
}

#[tauri::command]
pub async fn taskbar_claude_hooks(install: bool) -> Result<(), String> {
  let result = configure_in(&config_dir(), install);
  if let Ok(mut s) = shared().lock() {
    s.hooks_installed = None;
  }
  notify();
  result
}

#[cfg(test)]
mod tests {
  use super::*;

  pub(super) fn event(name: &str) -> HookEvent {
    HookEvent { session_id: "s-1".into(), hook_event_name: name.into(), cwd: "C:\\work\\proj".into(), ..Default::default() }
  }

  #[test]
  fn a_burst_of_changes_schedules_one_event() {
    let pending = AtomicBool::new(false);
    assert!(claim(&pending));
    assert!(!claim(&pending));
    assert!(!claim(&pending));
    pending.store(false, Ordering::SeqCst);
    assert!(claim(&pending));
  }

  #[test]
  fn only_permissions_and_questions_are_held() {
    let mut ask = event("PreToolUse");
    ask.tool_name = "AskUserQuestion".into();
    assert_eq!(hold_kind(&ask), Some("question"));
    let mut perm = event("PermissionRequest");
    perm.tool_name = "Bash".into();
    assert_eq!(hold_kind(&perm), Some("permission"));
    perm.tool_name = "AskUserQuestion".into();
    assert_eq!(hold_kind(&perm), None);
    assert_eq!(hold_kind(&event("PostToolUse")), None);
  }

  #[test]
  fn queued_messages_inject_per_event_and_answers_keep_the_input() {
    let msgs = vec!["also run tests".to_string()];
    let stop = injection("Stop", &msgs);
    assert_eq!(stop["decision"], "block");
    assert!(stop["reason"].as_str().unwrap().ends_with("also run tests"));
    let post = injection("PostToolUse", &msgs);
    assert_eq!(post["hookSpecificOutput"]["hookEventName"], "PostToolUse");
    let input = json!({"questions":[{"question":"Which?","options":[{"label":"A"}]}]});
    let reply = answer_reply(&input, BTreeMap::from([("Which?".to_string(), "A".to_string())]));
    assert_eq!(reply["hookSpecificOutput"]["updatedInput"]["answers"]["Which?"], "A");
    assert_eq!(reply["hookSpecificOutput"]["updatedInput"]["questions"][0]["question"], "Which?");
    assert_eq!(questions_in(&input)[0].options, ["A"]);
    assert_eq!(permission_reply(false)["hookSpecificOutput"]["decision"]["behavior"], "deny");
  }

  #[test]
  fn messages_queue_with_limits() {
    let mut a = Activity::default();
    assert!(queue_message(&mut a, "s-1", "hi").is_err());
    a.apply(event("UserPromptSubmit"), 1).unwrap();
    assert!(queue_message(&mut a, "s-1", "   ").is_err());
    for _ in 0..MAX_QUEUED {
      queue_message(&mut a, "s-1", " next ").unwrap();
    }
    assert!(queue_message(&mut a, "s-1", "one more").is_err());
    assert_eq!(a.visible(1)[0].queued[0], "next");
  }
}
