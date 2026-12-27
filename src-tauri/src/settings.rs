//! `settings.json` in the app config dir (next to `.env.local`). Each module
//! owns one top-level key; writes are read-modify-write so keys another module
//! owns are carried through untouched.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::{Map, Value};
use tauri::{AppHandle, Manager, Runtime};

use crate::harness::{atomic_write, read_map, read_map_to_change, Saved};

const SETTINGS_FILE: &str = "settings.json";

/// Serialises read-modify-write cycles so two modules saving at once cannot
/// drop each other's key.
static WRITE_LOCK: Mutex<()> = Mutex::new(());

fn settings_path<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
  app.path().app_config_dir().ok().map(|dir| dir.join(SETTINGS_FILE))
}

fn read_all<R: Runtime>(app: &AppHandle<R>) -> Map<String, Value> {
  match settings_path(app).map(|path| read_map(&path)) {
    Some(Ok(Saved::Found(settings))) => settings,
    _ => Map::new(),
  }
}

pub fn get<R: Runtime>(app: &AppHandle<R>, key: &str) -> Option<Value> {
  read_all(app).remove(key)
}

pub fn get_string<R: Runtime>(app: &AppHandle<R>, key: &str) -> Option<String> {
  read_all(app).get(key).and_then(Value::as_str).map(str::to_string)
}

pub fn get_bool<R: Runtime>(app: &AppHandle<R>, key: &str) -> Option<bool> {
  read_all(app).get(key).and_then(Value::as_bool)
}

pub fn set<R: Runtime>(app: &AppHandle<R>, key: &str, value: Value) -> Result<(), String> {
  let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
  set_in(&settings_path(app).ok_or("App config directory is unavailable")?, key, value)
}

fn set_in(path: &Path, key: &str, value: Value) -> Result<(), String> {
  let mut settings = read_map_to_change(path)?;
  settings.insert(key.to_string(), value);
  atomic_write(path, &serde_json::to_vec_pretty(&settings).map_err(|e| e.to_string())?)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_damaged_file_is_kept_and_an_unreadable_one_is_not_replaced() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(SETTINGS_FILE);
    set_in(&path, "a", 1.into()).unwrap();
    set_in(&path, "b", 2.into()).unwrap();
    assert_eq!(serde_json::from_slice::<Value>(&std::fs::read(&path).unwrap()).unwrap(), serde_json::json!({ "a": 1, "b": 2 }));

    std::fs::write(&path, "{\"a\":").unwrap();
    set_in(&path, "b", 3.into()).unwrap();
    let kept: Vec<_> = std::fs::read_dir(dir.path()).unwrap().flatten().filter(|f| f.file_name().to_string_lossy().contains(".damaged-")).collect();
    assert_eq!(kept.len(), 1);
    assert_eq!(std::fs::read_to_string(kept[0].path()).unwrap(), "{\"a\":");

    let folder = dir.path().join("folder.json");
    std::fs::create_dir(&folder).unwrap();
    assert!(set_in(&folder, "a", 1.into()).is_err() && folder.is_dir());
  }
}
