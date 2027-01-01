use serde_json::{json, Value};
use std::{
  fs,
  path::PathBuf,
};

const ENDPOINT: &str = "http://127.0.0.1:47641/events";
pub(super) const EVENTS: &[&str] = &[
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
const HELD_HOOK_TIMEOUT: u64 = 40;

pub(crate) fn config_dir() -> PathBuf {
  std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from).unwrap_or_else(|| {
    PathBuf::from(std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).unwrap_or_default()).join(".claude")
  })
}

pub(super) fn token_in(dir: &std::path::Path) -> Result<String, String> {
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

pub(super) fn installed_in(dir: &std::path::Path) -> bool {
  read_settings(dir)
    .ok()
    .and_then(|v| v.get("hooks").and_then(Value::as_object).map(|m| m.values().any(|g| g.as_array().is_some_and(|g| g.iter().any(is_ours)))))
    .unwrap_or(false)
}

pub(super) fn configure_in(dir: &std::path::Path, install: bool) -> Result<(), String> {
  let mut settings = read_settings(dir)?;
  let token = if install { token_in(dir)? } else { String::new() };
  merge_hooks(&mut settings, &token, install)?;
  crate::harness::atomic_write(&dir.join("settings.json"), &serde_json::to_vec_pretty(&settings).map_err(|e| e.to_string())?)
}

#[cfg(test)]
mod tests {
  use super::*;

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
  fn other_tools_hooks_are_left_alone() {
    let mut settings = json!({"hooks":{"Stop":[{"hooks":[{"type":"http","url":"http://127.0.0.1:47631/events"}]}]}});
    merge_hooks(&mut settings, "t", true).unwrap();
    merge_hooks(&mut settings, "t", false).unwrap();
    assert_eq!(settings["hooks"]["Stop"].as_array().unwrap().len(), 1);
  }
}
