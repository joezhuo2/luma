use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
  collections::{BTreeMap, BTreeSet},
  fs,
  io::Read,
  path::PathBuf,
  time::SystemTime,
};
use super::hooks::config_dir;

pub(super) const FINISHED_TTL_MS: u64 = 30_000;
pub(super) const MAX_MESSAGE: usize = 4_000;
const STALE_TTL_MS: u64 = 2 * 60 * 60 * 1000;
const MAX_SESSIONS: usize = 100;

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
pub(super) struct HookEvent {
  pub(super) session_id: String,
  pub(super) hook_event_name: String,
  #[serde(default)]
  pub(super) cwd: String,
  #[serde(default)]
  pub(super) tool_name: String,
  #[serde(default)]
  pub(super) tool_input: Value,
  #[serde(default)]
  pub(super) prompt: String,
  #[serde(default)]
  pub(super) agent_id: String,
  #[serde(default)]
  pub(super) agent_type: String,
  #[serde(default)]
  pub(super) notification_type: String,
  #[serde(default)]
  pub(super) error: Value,
  #[serde(default)]
  pub(super) error_details: Value,
  #[serde(default)]
  pub(super) is_interrupt: bool,
  #[serde(default)]
  pub(super) transcript_path: String,
}

pub(super) struct Tracked {
  pub(super) session: ClaudeSession,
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
pub(super) struct Activity {
  pub(super) sessions: BTreeMap<String, Tracked>,
}

pub(super) fn short(text: &str, max: usize) -> String {
  text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(max).collect()
}

pub(super) fn valid_session_id(id: &str) -> bool {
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

  pub(super) fn set_status(&mut self, status: &str, now: u64) {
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
  pub(super) fn apply(&mut self, event: HookEvent, now: u64) -> Result<(), String> {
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

  pub(super) fn visible(&mut self, now: u64) -> Vec<ClaudeSession> {
    self.sessions.retain(|_, t| match t.session.finished_at {
      Some(at) => now.saturating_sub(at) < FINISHED_TTL_MS,
      None => now.saturating_sub(t.session.updated_at) < STALE_TTL_MS,
    });
    let mut sessions: Vec<_> = self.sessions.values().map(|t| t.session.clone()).collect();
    sessions.sort_by_key(|s| (s.status != "approval", std::cmp::Reverse(s.updated_at)));
    sessions
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;
  use crate::taskbar::claude::tests::event;

  const USAGE: &str = r#"{"type":"assistant","message":{"model":"claude-sonnet-4-5","usage":{"input_tokens":2,"cache_creation_input_tokens":3000,"cache_read_input_tokens":97000}}}"#;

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
