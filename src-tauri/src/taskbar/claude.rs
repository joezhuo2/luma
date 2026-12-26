use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
  collections::{BTreeMap, BTreeSet, HashMap},
  fs,
  io::{Read, Write},
  net::{TcpListener, TcpStream},
  path::PathBuf,
  sync::{
    atomic::{AtomicBool, Ordering},
    mpsc, Mutex, OnceLock,
  },
  time::{Duration, SystemTime, UNIX_EPOCH},
};

const ENDPOINT: &str = "http://127.0.0.1:47641/events";
const ADDRESS: &str = "127.0.0.1:47641";
const EVENTS: &[&str] = &[
  "SessionEnd",
  "UserPromptSubmit",
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "PermissionRequest",
  "Notification",
  "SubagentStart",
  "SubagentStop",
  "Stop",
  "StopFailure",
  "Elicitation",
];
const FINISHED_TTL_MS: u64 = 30_000;
const HOLD: Duration = Duration::from_secs(30);
const HELD_HOOK_TIMEOUT: u64 = 40;
const MAX_QUEUED: usize = 10;
const MAX_MESSAGE: usize = 4_000;
const STALE_TTL_MS: u64 = 2 * 60 * 60 * 1000;
const MAX_SESSIONS: usize = 100;
const MAX_BODY: usize = 65_536;
const COALESCE: Duration = Duration::from_millis(100);

static NOTIFY_PENDING: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeSubagent {
  pub id: String,
  pub name: String,
  pub task: String,
  pub state: String,
  pub tool: String,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeSession {
  pub id: String,
  pub cwd: String,
  pub project: String,
  pub title: String,
  pub status: String,
  pub activity: String,
  pub tool: String,
  pub agents: Vec<ClaudeSubagent>,
  pub updated_at: u64,
  pub last_prompt_at: u64,
  pub finished_at: Option<u64>,
  pub status_since: u64,
  pub working_ms: u64,
  pub waiting_ms: u64,
  pub context_pct: Option<f32>,
  pub error: Option<String>,
  pub tool_count: u32,
  pub files_edited: Vec<String>,
  pub pending: Option<ClaudePending>,
  pub queued: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudePending {
  pub id: u64,
  pub kind: String,
  pub tool: String,
  pub detail: String,
  pub questions: Vec<ClaudeQuestion>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeQuestion {
  pub question: String,
  pub header: String,
  pub options: Vec<String>,
  pub multi_select: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeActivity {
  pub sessions: Vec<ClaudeSession>,
  pub hooks_installed: bool,
  pub error: Option<String>,
}

#[derive(Clone, Debug, Default, Deserialize)]
struct HookEvent {
  session_id: String,
  hook_event_name: String,
  #[serde(default)]
  cwd: String,
  #[serde(default)]
  tool_name: String,
  #[serde(default)]
  tool_input: Value,
  #[serde(default)]
  prompt: String,
  #[serde(default)]
  agent_id: String,
  #[serde(default)]
  agent_type: String,
  #[serde(default)]
  notification_type: String,
  #[serde(default)]
  error: Value,
  #[serde(default)]
  error_details: Value,
  #[serde(default)]
  is_interrupt: bool,
  #[serde(default)]
  transcript_path: String,
}

struct Tracked {
  session: ClaudeSession,
  pending_tasks: Vec<(String, String)>,
  files: BTreeSet<String>,
  transcript: Option<PathBuf>,
  transcript_seen: Option<(u64, Option<SystemTime>)>,
}

const TRANSCRIPT_TAIL: u64 = 262_144;

fn allowed_transcript(config: &std::path::Path, raw: &str) -> Option<PathBuf> {
  if raw.is_empty() || raw.len() > 1024 {
    return None;
  }
  let path = PathBuf::from(raw).canonicalize().ok()?;
  let projects = config.join("projects").canonicalize().ok()?;
  (path.starts_with(projects) && path.extension().is_some_and(|e| e == "jsonl") && path.is_file()).then_some(path)
}

fn tokens_in(line: &str) -> Option<(u64, bool)> {
  let value: Value = serde_json::from_str(line).ok()?;
  if value.get("type")?.as_str()? != "assistant" || value.get("isSidechain").and_then(Value::as_bool) == Some(true) {
    return None;
  }
  let message = value.get("message")?;
  let usage = message.get("usage")?;
  let sum: u64 = ["input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"]
    .iter()
    .filter_map(|k| usage.get(*k).and_then(Value::as_u64))
    .sum();
  let large = message.get("model").and_then(Value::as_str).is_some_and(|m| m.contains("-5-"));
  (sum > 0).then_some((sum, large))
}

fn transcript_pct(path: &std::path::Path) -> Option<f32> {
  use std::io::{Seek, SeekFrom};
  let mut file = fs::File::open(path).ok()?;
  let length = file.metadata().ok()?.len();
  file.seek(SeekFrom::Start(length.saturating_sub(TRANSCRIPT_TAIL))).ok()?;
  let mut tail = Vec::new();
  file.take(TRANSCRIPT_TAIL).read_to_end(&mut tail).ok()?;
  let (tokens, large) = String::from_utf8_lossy(&tail).lines().rev().find_map(tokens_in)?;
  let window = if large || tokens > 200_000 { 1_000_000.0 } else { 200_000.0 };
  Some((tokens as f32 * 100.0 / window).clamp(0.0, 100.0))
}

#[derive(Default)]
struct Activity {
  sessions: BTreeMap<String, Tracked>,
}

fn short(text: &str, max: usize) -> String {
  text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(max).collect()
}

fn now() -> u64 {
  SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

fn valid_session_id(id: &str) -> bool {
  !id.is_empty() && id.len() <= 128 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn error_text(event: &HookEvent) -> String {
  let text = |value: &Value| match value {
    Value::String(text) => short(text, 160),
    Value::Null => String::new(),
    other => short(&other.to_string(), 160),
  };
  match text(&event.error_details) {
    details if details.is_empty() => text(&event.error),
    details => details,
  }
}

impl Tracked {
  fn refresh_context(&mut self, config: &std::path::Path, raw: &str) {
    if let Some(path) = allowed_transcript(config, raw) {
      if self.transcript.as_ref() != Some(&path) {
        self.transcript = Some(path);
        self.transcript_seen = None;
      }
    }
    let Some(path) = &self.transcript else { return };
    let Ok(meta) = fs::metadata(path) else { return };
    let seen = (meta.len(), meta.modified().ok());
    if self.transcript_seen == Some(seen) {
      return;
    }
    if let Some(pct) = transcript_pct(path) {
      self.session.context_pct = Some(pct);
      self.transcript_seen = Some(seen);
    }
  }

  fn set_status(&mut self, status: &str, now: u64) {
    let s = &mut self.session;
    if s.status == status {
      return;
    }
    let elapsed = now.saturating_sub(s.status_since);
    match s.status.as_str() {
      "working" | "thinking" => s.working_ms += elapsed,
      "approval" => s.waiting_ms += elapsed,
      _ => {}
    }
    s.status = status.into();
    s.status_since = now;
  }

  fn clear_agents(&mut self) {
    self.session.agents.clear();
    self.pending_tasks.clear();
  }

  fn queue_task(&mut self, input: &Value) {
    let text = |key: &str| input.get(key).and_then(Value::as_str).map(|v| short(v, 90)).unwrap_or_default();
    let task = match text("description") {
      d if d.is_empty() => text("prompt"),
      d => d,
    };
    if self.pending_tasks.len() >= 32 {
      self.pending_tasks.remove(0);
    }
    self.pending_tasks.push((text("subagent_type"), task));
  }

  fn take_task(&mut self, kind: &str) -> String {
    let index = self.pending_tasks.iter().position(|(k, _)| k.is_empty() || kind.is_empty() || k == kind);
    index.map(|i| self.pending_tasks.remove(i).1).unwrap_or_default()
  }

  fn count_tool(&mut self, event: &HookEvent) {
    if event.tool_name.is_empty() {
      return;
    }
    self.session.tool_count = self.session.tool_count.saturating_add(1);
    if matches!(event.tool_name.as_str(), "Edit" | "Write" | "NotebookEdit") && self.files.len() < 200 {
      if let Some(path) = ["file_path", "notebook_path"]
        .iter()
        .find_map(|k| event.tool_input.get(*k).and_then(Value::as_str))
        .filter(|p| !p.is_empty() && p.len() <= 1024)
      {
        if self.files.insert(path.to_string()) {
          self.session.files_edited.push(path.to_string());
        }
      }
    }
  }

  fn track_agent(&mut self, event: &HookEvent) {
    if event.agent_id.is_empty() {
      return;
    }
    let (state, tool) = match event.hook_event_name.as_str() {
      "PreToolUse" => ("working", short(&event.tool_name, 80)),
      "PostToolUse" | "PostToolUseFailure" => ("thinking", String::new()),
      "PermissionRequest" => ("approval", short(&event.tool_name, 80)),
      _ => return,
    };
    if let Some(agent) = self.session.agents.iter_mut().find(|a| a.id == event.agent_id) {
      agent.state = state.into();
      agent.tool = tool;
    }
  }
}

impl Activity {
  fn apply(&mut self, event: HookEvent, now: u64) -> Result<(), String> {
    if !valid_session_id(&event.session_id) {
      return Err("Invalid session id".into());
    }
    let id = event.session_id.clone();
    let name = event.hook_event_name.as_str();
    if name == "SessionEnd" {
      if let Some(t) = self.sessions.get_mut(&id) {
        t.set_status("done", now);
        t.session.activity = "Session ended".into();
        t.session.finished_at = Some(now);
        t.session.tool.clear();
        t.clear_agents();
      }
      return Ok(());
    }
    if !self.sessions.contains_key(&id) && self.sessions.len() >= MAX_SESSIONS {
      if let Some(oldest) = self.sessions.values().min_by_key(|t| t.session.updated_at).map(|t| t.session.id.clone()) {
        self.sessions.remove(&oldest);
      }
    }
    let t = self.sessions.entry(id.clone()).or_insert_with(|| Tracked {
      session: ClaudeSession {
        project: event.cwd.trim_end_matches(['/', '\\']).rsplit(['/', '\\']).next().filter(|p| !p.is_empty()).unwrap_or("Claude").into(),
        cwd: event.cwd.clone(),
        title: "New conversation".into(),
        status: "working".into(),
        activity: "Getting ready".into(),
        id,
        updated_at: now,
        last_prompt_at: now,
        status_since: now,
        ..Default::default()
      },
      pending_tasks: Vec::new(),
      files: BTreeSet::new(),
      transcript: None,
      transcript_seen: None,
    });
    t.session.updated_at = now;
    if !event.transcript_path.is_empty() {
      t.refresh_context(&config_dir(), &event.transcript_path);
    }
    match name {
      "UserPromptSubmit" => {
        if t.session.title == "New conversation" && !event.prompt.trim_start().starts_with('<') {
          let title = short(&event.prompt, 90);
          if !title.is_empty() {
            t.session.title = title;
          }
        }
        t.session.last_prompt_at = now;
        t.set_status("thinking", now);
        t.session.finished_at = None;
        t.session.activity = "Thinking".into();
        t.session.error = None;
        t.session.tool.clear();
        t.clear_agents();
      }
      "PreToolUse" | "PostToolUse" => {
        t.set_status("working", now);
        t.session.finished_at = None;
        t.session.error = None;
        t.session.tool = short(&event.tool_name, 80);
        if name == "PreToolUse" {
          t.count_tool(&event);
          if matches!(event.tool_name.as_str(), "Agent" | "Task") {
            t.queue_task(&event.tool_input);
          }
        }
        let label = match event.tool_name.as_str() {
          "Read" | "Glob" | "Grep" => "Reading",
          "Edit" | "Write" | "NotebookEdit" => "Editing",
          "Bash" | "PowerShell" => "Running a command",
          "WebSearch" | "WebFetch" => "Researching",
          "Agent" | "Task" => "Delegating",
          _ => "Using a tool",
        };
        let detail = event.tool_input.get("description").and_then(Value::as_str).unwrap_or("");
        t.session.activity = if detail.is_empty() { label.into() } else { short(detail, 90) };
      }
      "PermissionRequest" | "Elicitation" => {
        t.set_status("approval", now);
        t.session.activity = "Waiting for your approval".into();
        t.session.tool = short(&event.tool_name, 80);
      }
      "Notification" if event.notification_type == "permission_prompt" => {
        t.set_status("approval", now);
        t.session.activity = "Waiting for your approval".into();
      }
      "SubagentStart" => {
        if !event.agent_id.is_empty() && !t.session.agents.iter().any(|a| a.id == event.agent_id) {
          let kind = short(&event.agent_type, 40);
          let task = t.take_task(&kind);
          t.session.agents.push(ClaudeSubagent {
            id: event.agent_id.clone(),
            name: if kind.is_empty() { "Agent".into() } else { kind },
            task,
            state: "starting".into(),
            tool: String::new(),
          });
        }
      }
      "SubagentStop" => t.session.agents.retain(|a| a.id != event.agent_id),
      "PostToolUseFailure" if event.is_interrupt => t.session.activity = "Interrupted".into(),
      "PostToolUseFailure" | "StopFailure" => {
        t.set_status("error", now);
        let tool = short(&event.tool_name, 80);
        t.session.activity = match (name, tool.is_empty()) {
          ("PostToolUseFailure", false) => format!("{tool} failed"),
          ("StopFailure", _) => "Claude stopped with an error".into(),
          _ => "Something needs attention".into(),
        };
        let detail = error_text(&event);
        t.session.error = Some(if detail.is_empty() { "No error details were reported".into() } else { detail });
        if name == "StopFailure" {
          t.session.finished_at = Some(now);
          t.clear_agents();
          t.session.tool.clear();
        }
      }
      "Stop" => {
        t.set_status("done", now);
        t.session.activity = "Finished".into();
        t.session.finished_at = Some(now);
        t.clear_agents();
        t.session.tool.clear();
      }
      _ => {}
    }
    t.track_agent(&event);
    Ok(())
  }

  fn visible(&mut self, now: u64) -> Vec<ClaudeSession> {
    self.sessions.retain(|_, t| match t.session.finished_at {
      Some(at) => now.saturating_sub(at) < FINISHED_TTL_MS,
      None => now.saturating_sub(t.session.updated_at) < STALE_TTL_MS,
    });
    let mut sessions: Vec<_> = self.sessions.values().map(|t| t.session.clone()).collect();
    sessions.sort_by_key(|s| (s.status != "approval", std::cmp::Reverse(s.updated_at)));
    sessions
  }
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

pub(crate) fn config_dir() -> PathBuf {
  std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from).unwrap_or_else(|| {
    PathBuf::from(std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).unwrap_or_default()).join(".claude")
  })
}

fn token_in(dir: &std::path::Path) -> Result<String, String> {
  fs::create_dir_all(dir).map_err(|e| e.to_string())?;
  let path = dir.join("luna-island-token");
  if let Ok(existing) = fs::read_to_string(&path) {
    let existing = existing.trim().to_string();
    if !existing.is_empty() && existing.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
      return Ok(existing);
    }
  }
  let token = uuid::Uuid::new_v4().to_string();
  fs::write(&path, &token).map_err(|e| e.to_string())?;
  Ok(token)
}

fn is_our_handler(hook: &Value) -> bool {
  hook.get("url").and_then(Value::as_str) == Some(ENDPOINT)
}

fn is_ours(group: &Value) -> bool {
  group.get("hooks").and_then(Value::as_array).is_some_and(|h| h.iter().any(is_our_handler))
}

fn merge_hooks(settings: &mut Value, token: &str, install: bool) -> Result<(), String> {
  let root = settings.as_object_mut().ok_or("Claude settings must be a JSON object")?;
  if !install && !root.contains_key("hooks") {
    return Ok(());
  }
  let hooks = root.entry("hooks").or_insert_with(|| json!({})).as_object_mut().ok_or("Claude hooks must be an object")?;
  for event in EVENTS {
    if !install && !hooks.contains_key(*event) {
      continue;
    }
    let groups = hooks.entry(*event).or_insert_with(|| json!([])).as_array_mut().ok_or("Hook event must be an array")?;
    let had_ours = groups.iter().any(is_ours);
    for group in groups.iter_mut().filter(|g| is_ours(g)) {
      if let Some(handlers) = group.get_mut("hooks").and_then(Value::as_array_mut) {
        handlers.retain(|h| !is_our_handler(h));
      }
    }
    groups.retain(|g| g.get("hooks").and_then(Value::as_array).is_none_or(|v| !v.is_empty()));
    if install {
      groups.push(json!({"hooks":[{
        "type":"http", "url":ENDPOINT,
        "timeout": if matches!(*event, "PermissionRequest" | "PreToolUse") { HELD_HOOK_TIMEOUT } else { 1 },
        "headers":{"Authorization":format!("Bearer {token}")}
      }]}));
    } else if had_ours && groups.is_empty() {
      hooks.remove(*event);
    }
  }
  if !install && hooks.is_empty() {
    root.remove("hooks");
  }
  Ok(())
}

fn read_settings(dir: &std::path::Path) -> Result<Value, String> {
  let path = dir.join("settings.json");
  if !path.exists() {
    return Ok(json!({}));
  }
  let contents = fs::read_to_string(&path).map_err(|e| e.to_string())?;
  serde_json::from_str(&contents).map_err(|e| format!("Claude settings were left unchanged: {e}"))
}

fn installed_in(dir: &std::path::Path) -> bool {
  read_settings(dir)
    .ok()
    .and_then(|v| v.get("hooks").and_then(Value::as_object).map(|m| m.values().any(|g| g.as_array().is_some_and(|g| g.iter().any(is_ours)))))
    .unwrap_or(false)
}

fn configure_in(dir: &std::path::Path, install: bool) -> Result<(), String> {
  let mut settings = read_settings(dir)?;
  let token = if install { token_in(dir)? } else { String::new() };
  merge_hooks(&mut settings, &token, install)?;
  fs::create_dir_all(dir).map_err(|e| e.to_string())?;
  let staging = dir.join("settings.luna.tmp");
  fs::write(&staging, serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
  fs::rename(&staging, dir.join("settings.json")).map_err(|e| {
    let _ = fs::remove_file(&staging);
    e.to_string()
  })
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
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    command.creation_flags(0x0800_0000);
  }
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

  fn event(name: &str) -> HookEvent {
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
  fn install_is_idempotent_and_remove_preserves_unrelated_settings() {
    let dir = tempfile::tempdir().unwrap();
    let original = json!({"theme":"dark","hooks":{"Stop":[{"hooks":[{"type":"command","command":"echo hi"}]}],"Other":[]}});
    fs::write(dir.path().join("settings.json"), serde_json::to_string(&original).unwrap()).unwrap();
    configure_in(dir.path(), true).unwrap();
    configure_in(dir.path(), true).unwrap();
    let settings = read_settings(dir.path()).unwrap();
    assert!(installed_in(dir.path()));
    assert_eq!(settings["theme"], "dark");
    assert_eq!(settings["hooks"]["Stop"].as_array().unwrap().len(), 2);
    assert_eq!(settings["hooks"]["PreToolUse"].as_array().unwrap().len(), 1);
    assert_eq!(settings["hooks"]["Stop"][0]["hooks"][0]["command"], "echo hi");
    configure_in(dir.path(), false).unwrap();
    configure_in(dir.path(), false).unwrap();
    assert!(!installed_in(dir.path()));
    assert_eq!(read_settings(dir.path()).unwrap(), original);
    assert!(!dir.path().join("settings.luna.tmp").exists());
  }

  #[test]
  fn install_into_missing_file_and_remove_leaves_empty_object() {
    let dir = tempfile::tempdir().unwrap();
    configure_in(dir.path(), true).unwrap();
    assert!(installed_in(dir.path()));
    configure_in(dir.path(), false).unwrap();
    assert_eq!(read_settings(dir.path()).unwrap(), json!({}));
  }

  #[test]
  fn unparseable_settings_are_never_overwritten() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("settings.json");
    fs::write(&path, "{ not json").unwrap();
    assert!(configure_in(dir.path(), true).is_err());
    assert_eq!(fs::read_to_string(&path).unwrap(), "{ not json");
  }

  #[test]
  fn held_events_get_a_longer_hook_timeout() {
    let mut settings = json!({});
    merge_hooks(&mut settings, "t", true).unwrap();
    assert_eq!(settings["hooks"]["PermissionRequest"][0]["hooks"][0]["timeout"], HELD_HOOK_TIMEOUT);
    assert_eq!(settings["hooks"]["Stop"][0]["hooks"][0]["timeout"], 1);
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

  #[test]
  fn other_tools_hooks_are_left_alone() {
    let mut settings = json!({"hooks":{"Stop":[{"hooks":[{"type":"http","url":"http://127.0.0.1:47631/events"}]}]}});
    merge_hooks(&mut settings, "t", true).unwrap();
    merge_hooks(&mut settings, "t", false).unwrap();
    assert_eq!(settings["hooks"]["Stop"].as_array().unwrap().len(), 1);
  }

  #[test]
  fn events_map_to_statuses() {
    let mut a = Activity::default();
    let status = |a: &mut Activity, t| a.visible(t)[0].status.clone();
    let mut prompt = event("UserPromptSubmit");
    prompt.prompt = "Fix  the\nbug".into();
    a.apply(prompt, 1_000).unwrap();
    assert_eq!(status(&mut a, 1_000), "thinking");
    assert_eq!(a.visible(1_000)[0].title, "Fix the bug");
    assert_eq!(a.visible(1_000)[0].project, "proj");
    let mut tool = event("PreToolUse");
    tool.tool_name = "Edit".into();
    tool.tool_input = json!({"file_path":"a.rs"});
    a.apply(tool, 2_000).unwrap();
    let s = a.visible(2_000).remove(0);
    assert_eq!((s.status.as_str(), s.tool.as_str(), s.activity.as_str(), s.tool_count), ("working", "Edit", "Editing", 1));
    assert_eq!(s.files_edited, ["a.rs"]);
    a.apply(event("PermissionRequest"), 3_000).unwrap();
    assert_eq!(status(&mut a, 3_000), "approval");
    a.apply(event("PostToolUse"), 8_000).unwrap();
    assert_eq!(status(&mut a, 8_000), "working");
    let mut fail = event("PostToolUseFailure");
    fail.tool_name = "Bash".into();
    fail.error = json!("exit 1");
    a.apply(fail, 9_000).unwrap();
    let s = a.visible(9_000).remove(0);
    assert_eq!((s.status.as_str(), s.error.as_deref()), ("error", Some("exit 1")));
    a.apply(event("Stop"), 12_000).unwrap();
    let s = a.visible(12_000).remove(0);
    assert_eq!((s.status.as_str(), s.finished_at), ("done", Some(12_000)));
    assert_eq!((s.working_ms, s.waiting_ms), (3_000, 5_000));
    assert!(a.visible(12_000 + FINISHED_TTL_MS).is_empty());
  }

  #[test]
  fn interrupt_is_not_an_error_and_prompt_revives_finished_sessions() {
    let mut a = Activity::default();
    a.apply(event("Stop"), 100).unwrap();
    a.apply(event("UserPromptSubmit"), 200).unwrap();
    let mut interrupt = event("PostToolUseFailure");
    interrupt.is_interrupt = true;
    a.apply(interrupt, 300).unwrap();
    let s = a.visible(60_000).remove(0);
    assert_eq!(s.status, "thinking");
    assert!(s.finished_at.is_none() && s.error.is_none());
    assert!(a.apply(HookEvent { session_id: "../x".into(), ..event("Stop") }, 1).is_err());
  }

  fn tracked() -> Tracked {
    Tracked { session: ClaudeSession::default(), pending_tasks: Vec::new(), files: BTreeSet::new(), transcript: None, transcript_seen: None }
  }

  fn config_with(transcript: &str) -> (tempfile::TempDir, String) {
    let dir = tempfile::tempdir().unwrap();
    let projects = dir.path().join("projects").join("p");
    fs::create_dir_all(&projects).unwrap();
    let file = projects.join("s.jsonl");
    fs::write(&file, transcript).unwrap();
    let raw = file.to_string_lossy().into_owned();
    (dir, raw)
  }

  const USAGE: &str = r#"{"type":"assistant","message":{"model":"claude-sonnet-4-5","usage":{"input_tokens":2,"cache_creation_input_tokens":3000,"cache_read_input_tokens":97000}}}"#;

  #[test]
  fn transcript_tail_becomes_a_percentage() {
    let sidechain = r#"{"type":"assistant","isSidechain":true,"message":{"usage":{"input_tokens":999999}}}"#;
    let (dir, raw) = config_with(&format!("{{\"cut\":\n{USAGE}\n{sidechain}\n{{\"type\":\"user\"}}\n"));
    let mut t = tracked();
    t.refresh_context(dir.path(), &raw);
    assert_eq!(t.session.context_pct.map(|p| p.round()), Some(50.0));
  }

  #[test]
  fn transcript_outside_projects_is_rejected() {
    let (dir, _) = config_with(USAGE);
    let outside = dir.path().join("other.jsonl");
    fs::write(&outside, USAGE).unwrap();
    let raw = outside.to_string_lossy().into_owned();
    assert!(allowed_transcript(dir.path(), &raw).is_none());
    let text = dir.path().join("projects").join("p").join("s.txt");
    fs::write(&text, USAGE).unwrap();
    assert!(allowed_transcript(dir.path(), &text.to_string_lossy()).is_none());
    let mut t = tracked();
    t.refresh_context(dir.path(), &raw);
    assert_eq!(t.session.context_pct, None);
  }

  #[test]
  fn malformed_tail_keeps_the_previous_value() {
    let (dir, raw) = config_with(USAGE);
    let mut t = tracked();
    t.refresh_context(dir.path(), &raw);
    let before = t.session.context_pct;
    assert!(before.is_some());
    fs::write(&raw, "{ not json\n\u{0}garbage").unwrap();
    t.refresh_context(dir.path(), &raw);
    assert_eq!(t.session.context_pct, before);
    fs::remove_file(&raw).unwrap();
    t.refresh_context(dir.path(), &raw);
    assert_eq!(t.session.context_pct, before);
  }

  #[test]
  fn subagents_follow_their_events() {
    let mut a = Activity::default();
    let mut delegate = event("PreToolUse");
    delegate.tool_name = "Agent".into();
    delegate.tool_input = json!({"description":"Audit it","subagent_type":"reviewer"});
    a.apply(delegate, 1).unwrap();
    let mut start = event("SubagentStart");
    start.agent_id = "a1".into();
    start.agent_type = "reviewer".into();
    a.apply(start.clone(), 2).unwrap();
    a.apply(start, 2).unwrap();
    let agent = a.visible(2)[0].agents[0].clone();
    assert_eq!((agent.name.as_str(), agent.task.as_str(), agent.state.as_str()), ("reviewer", "Audit it", "starting"));
    let mut ask = event("PermissionRequest");
    ask.agent_id = "a1".into();
    ask.tool_name = "Bash".into();
    a.apply(ask, 3).unwrap();
    assert_eq!(a.visible(3)[0].agents[0].state, "approval");
    let mut stop = event("SubagentStop");
    stop.agent_id = "a1".into();
    a.apply(stop, 4).unwrap();
    assert!(a.visible(4)[0].agents.is_empty());
  }
}
