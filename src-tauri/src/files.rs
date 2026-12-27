#![cfg_attr(not(windows), allow(dead_code))]

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{Map, Value};
use tauri::{AppHandle, Emitter, Manager};

use crate::taskbar::{change_in, enabled, load_from, native};

const FILE: &str = "files.json";
const CHANGED_EVENT: &str = "files://changed";
const PROGRAM: &str = if cfg!(windows) { "luna-files.exe" } else { "luna-files" };
const TOO_SOON: Duration = Duration::from_secs(60);
const CLEAN_RUNS: u32 = 3;

static WATCHED: AtomicBool = AtomicBool::new(false);
static FAILED: AtomicBool = AtomicBool::new(false);

#[derive(Serialize)]
pub struct Info {
  supported: bool,
  failed: bool,
  config: Map<String, Value>,
}

fn file(app: &AppHandle) -> Result<PathBuf, String> {
  Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join(FILE))
}

fn program() -> Result<PathBuf, String> {
  native(PROGRAM).ok_or_else(|| "The Luna Files program is missing. Install Luna again.".into())
}

fn wanted(file: &Path) -> bool {
  load_from(file, "file explorer").is_ok_and(|c| enabled(&c))
}

fn info(app: &AppHandle) -> Result<Info, String> {
  let config = load_from(&file(app)?, "file explorer")?;
  Ok(Info { supported: cfg!(windows), failed: FAILED.load(Ordering::Acquire), config })
}

fn may_start_again(clean: bool, short_runs: u32) -> bool {
  short_runs <= if clean { CLEAN_RUNS } else { 0 }
}

fn watch(program: &Path, file: &Path) {
  let mut short_runs = 0;
  while wanted(file) {
    let began = Instant::now();
    let clean = Command::new(program).args(["--ready", &std::process::id().to_string()]).status().is_ok_and(|s| s.success());
    if !clean {
      let _ = Command::new(program).arg("--restore").status();
    }
    short_runs = if began.elapsed() < TOO_SOON { short_runs + 1 } else { 0 };
    if !may_start_again(clean, short_runs) {
      log::error!("[files] Luna Files stopped too soon, folders open in File Explorer");
      return FAILED.store(true, Ordering::Release);
    }
  }
}

fn keep_ready(app: &AppHandle) -> Result<(), String> {
  let (program, file) = (program()?, file(app)?);
  if WATCHED.swap(true, Ordering::AcqRel) {
    return Ok(());
  }
  FAILED.store(false, Ordering::Release);
  let app = app.clone();
  std::thread::spawn(move || {
    loop {
      watch(&program, &file);
      WATCHED.store(false, Ordering::Release);
      if FAILED.load(Ordering::Acquire) || !wanted(&file) || WATCHED.swap(true, Ordering::AcqRel) {
        break;
      }
    }
    let _ = app.emit(CHANGED_EVENT, ());
  });
  Ok(())
}

pub fn init(app: &AppHandle) {
  if cfg!(windows) && file(app).is_ok_and(|f| wanted(&f)) {
    if let Err(err) = keep_ready(app) {
      log::error!("[files] {err}");
    }
  }
}

#[tauri::command]
pub async fn files_info(app: AppHandle) -> Result<Info, String> {
  info(&app)
}

#[tauri::command]
pub async fn files_set(app: AppHandle, changes: Map<String, Value>) -> Result<Info, String> {
  if !cfg!(windows) {
    return Err("Luna Files needs Windows.".into());
  }
  let on = changes.get("enabled") == Some(&Value::Bool(true));
  if on {
    program()?;
  }
  change_in(&file(&app)?, "file explorer", changes)?;
  if on {
    keep_ready(&app)?;
  }
  info(&app)
}

#[tauri::command]
pub async fn files_open() -> Result<(), String> {
  let program = program()?;
  Command::new(program).arg("--open").spawn().map(|_| ()).map_err(|e| format!("Luna Files could not start: {e}"))
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;

  #[test]
  fn it_is_off_until_switched_on_and_keeps_what_the_program_wrote() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("new").join(FILE);
    assert!(!wanted(&file));
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(&file, r#"{ "hidden": true, "later": [1] }"#).unwrap();
    let on = serde_json::from_value(json!({ "enabled": true })).unwrap();
    let now = change_in(&file, "file explorer", on).unwrap();
    assert!(wanted(&file));
    assert_eq!(Value::Object(now), json!({ "enabled": true, "hidden": true, "later": [1] }));
    std::fs::write(&file, "{").unwrap();
    assert!(!wanted(&file));
  }

  #[test]
  fn a_program_that_dies_at_once_is_not_started_again() {
    assert!(!may_start_again(false, 1));
    assert!(may_start_again(false, 0));
    assert!(may_start_again(true, 1) && !may_start_again(true, CLEAN_RUNS + 1));
  }
}
