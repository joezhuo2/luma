#![cfg_attr(not(windows), allow(dead_code))]

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Map, Value};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_opener::OpenerExt;

use crate::taskbar::{ask, change_in, enabled, link, load_from, native, open_link};

const FILE: &str = "files.json";
const CHANGED_EVENT: &str = "files://changed";
const ACTION_EVENT: &str = "files://action";
const NO_BAR: &str = "Turn on the Luna taskbar in Settings to use this";
const PROGRAM: &str = if cfg!(windows) { "luna-files.exe" } else { "luna-files" };
const MISSING: &str = "Luna Files is missing. Your antivirus may have removed it. Press Reinstall in Settings, Install & update to get it back.";
const BLOCKED: &str = "Windows Security blocks Luna Files by mistake. Check Windows Security for protection updates, then start Luna again.";
const VIRUS: i32 = 225;
const MOST_TEXT: u64 = 1 << 20;
const VAULT_FILES: [&str; 4] = ["pdf", "png", "jpg", "jpeg"];
const TOO_SOON: Duration = Duration::from_secs(60);
const CLEAN_RUNS: u32 = 3;

static WATCHED: AtomicBool = AtomicBool::new(false);
static FAILED: AtomicBool = AtomicBool::new(false);
static LINKED: AtomicBool = AtomicBool::new(false);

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
  native(PROGRAM).ok_or_else(|| MISSING.into())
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

fn give_back(dir: &Path) {
  #[cfg(windows)]
  if let Err(err) = crate::folders::give_back(dir) {
    log::error!("[files] folders could not be given back to File Explorer: {err}");
  }
  #[cfg(not(windows))]
  let _ = dir;
}

pub(crate) fn taken(program: &Path) -> bool {
  std::fs::File::open(program).is_err_and(|e| e.raw_os_error() == Some(VIRUS) || !program.is_file())
}

fn trouble(program: &Path) -> Option<&'static str> {
  let err = std::fs::File::open(program).err()?;
  match err.raw_os_error() {
    Some(VIRUS) => Some(BLOCKED),
    _ => (!program.is_file()).then_some(MISSING),
  }
}

fn tell(app: &AppHandle, why: &str) {
  log::error!("[files] {why}");
  FAILED.store(true, Ordering::Release);
  #[cfg(windows)]
  crate::converter::sys::toast("Folders open in File Explorer", why);
  let _ = app.emit(CHANGED_EVENT, ());
}

fn watch(program: &Path, file: &Path) {
  let mut short_runs = 0;
  while wanted(file) {
    let began = Instant::now();
    let clean = Command::new(program).args(["--ready", &std::process::id().to_string()]).status().is_ok_and(|s| s.success());
    if !clean && !Command::new(program).arg("--restore").status().is_ok_and(|s| s.success()) {
      give_back(file.parent().unwrap_or(Path::new("")));
    }
    short_runs = if began.elapsed() < TOO_SOON { short_runs + 1 } else { 0 };
    if !may_start_again(clean, short_runs) {
      log::error!("[files] Luna Files stopped too soon, folders open in File Explorer");
      return FAILED.store(true, Ordering::Release);
    }
  }
}

pub fn needs_link() -> bool {
  LINKED.load(Ordering::Acquire)
}

fn listen(app: &AppHandle) {
  LINKED.store(true, Ordering::Release);
  if let Err(err) = open_link(app) {
    log::error!("[files] {err}");
  }
}

fn to_bar(action: &Value) -> Option<(&'static str, Value)> {
  let paths = &action["paths"];
  Some(match action["type"].as_str()? {
    "convert" => ("converter-files", json!({ "paths": paths })),
    "stash" => ("stash-files", json!({ "paths": paths })),
    "claude" => ("claude-files", json!({ "paths": paths })),
    "space" => ("space-of", json!({ "path": paths[0] })),
    _ => return None,
  })
}

fn text_of(path: &Path) -> Option<Result<Value, String>> {
  let ext = path.extension()?.to_string_lossy().to_lowercase();
  if !matches!(ext.as_str(), "md" | "markdown" | "txt") {
    return None;
  }
  let name = path.file_name()?.to_string_lossy().into_owned();
  let small = path.metadata().map_err(|_| format!("{name} could not be read")).and_then(|m| if m.len() <= MOST_TEXT { Ok(()) } else { Err(format!("{name} is too long for a note")) });
  let read = small.and_then(|()| std::fs::read(path).map_err(|_| format!("{name} could not be read"))).and_then(|b| String::from_utf8(b).map_err(|_| format!("{name} is not plain text")));
  let stem = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
  Some(read.map(|t| json!({ "name": stem, "text": t.trim_start_matches('\u{feff}') })))
}

fn for_vault(paths: &[String]) -> Result<Value, String> {
  let (mut files, mut notes) = (vec![], vec![]);
  for p in paths {
    let path = Path::new(p);
    if let Some(note) = text_of(path) {
      notes.push(note?);
    } else if path.extension().is_some_and(|e| VAULT_FILES.iter().any(|x| e.eq_ignore_ascii_case(x))) {
      files.push(p);
    } else {
      return Err(format!("The vault takes notes, text, pictures and PDFs, not {}", path.file_name().unwrap_or_default().to_string_lossy()));
    }
  }
  Ok(json!({ "type": "vault", "files": files, "notes": notes }))
}

pub async fn asked(app: AppHandle, mut action: Value) -> Result<Value, String> {
  if let Some((key, value)) = to_bar(&action) {
    return if link::hand(key, value) { Ok(Value::Null) } else { Err(NO_BAR.into()) };
  }
  if !matches!(action["type"].as_str(), Some("vault" | "topics" | "file")) {
    return Err("This Luna is older than Luna Files. Update Luna".into());
  }
  if action["type"] == "vault" {
    let paths: Vec<String> = serde_json::from_value(action["paths"].take()).map_err(|_| "Luna did not understand the files")?;
    action = tauri::async_runtime::spawn_blocking(move || for_vault(&paths)).await.map_err(|e| e.to_string())??;
  }
  let page = app.clone();
  tauri::async_runtime::spawn_blocking(move || ask(&page, ACTION_EVENT, action)).await.map_err(|e| e.to_string())?
}

fn keep_ready(app: &AppHandle) -> Result<(), String> {
  let (program, file) = (program()?, file(app)?);
  listen(app);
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
    if let Some(why) = trouble(&program).filter(|_| FAILED.load(Ordering::Acquire)) {
      tell(&app, why);
    }
    let _ = app.emit(CHANGED_EVENT, ());
  });
  Ok(())
}

pub fn init(app: &AppHandle) {
  let Ok(file) = file(app) else { return };
  if !cfg!(windows) {
    return;
  }
  if program().is_err() {
    let app = app.clone();
    std::thread::spawn(move || {
      give_back(file.parent().unwrap_or(Path::new("")));
      if wanted(&file) {
        tell(&app, MISSING);
      }
    });
  } else if wanted(&file) {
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
  change_in(&file(&app)?, "file explorer", changes)?;
  if on {
    keep_ready(&app)?;
  }
  info(&app)
}

#[tauri::command]
pub async fn files_open(app: AppHandle) -> Result<(), String> {
  let program = program()?;
  listen(&app);
  Command::new(program).arg("--open").spawn().map(|_| ()).map_err(|e| format!("Luna Files could not start: {e}"))
}

pub fn show(app: &AppHandle, file: &Path) -> Result<(), String> {
  if let Ok(program) = program() {
    listen(app);
    if Command::new(program).arg("--show").arg(file).spawn().is_ok() {
      return Ok(());
    }
  }
  app.opener().reveal_item_in_dir(file).map_err(|e| format!("The folder could not be opened: {e}"))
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
  fn what_the_taskbar_does_is_handed_to_it() {
    let of = |kind: &str| to_bar(&json!({ "type": kind, "paths": ["C:\\a", "C:\\b"] }));
    assert_eq!(of("stash"), Some(("stash-files", json!({ "paths": ["C:\\a", "C:\\b"] }))));
    assert_eq!(of("space"), Some(("space-of", json!({ "path": "C:\\a" }))));
    assert!(["vault", "topics", "file", ""].iter().all(|k| of(k).is_none()));
  }

  #[test]
  fn text_becomes_a_note_and_other_files_are_named_before_anything_is_sent() {
    let dir = tempfile::tempdir().unwrap();
    let put = |name: &str, b: &[u8]| {
      let p = dir.path().join(name);
      std::fs::write(&p, b).unwrap();
      p.to_string_lossy().into_owned()
    };
    let (note, pdf) = (put("a b.md", b"\xef\xbb\xbf# Hi"), put("x.PDF", b"%PDF"));
    assert_eq!(for_vault(&[note.clone(), pdf.clone()]), Ok(json!({ "type": "vault", "files": [pdf], "notes": [{ "name": "a b", "text": "# Hi" }] })));
    assert!(for_vault(&[note.clone(), put("x.exe", b"")]).unwrap_err().contains("x.exe"));
    assert!(for_vault(&[put("bad.txt", b"\xff\xfe")]).unwrap_err().contains("plain text"));
    assert!(for_vault(&[put("long.txt", &vec![b'a'; (1 << 20) + 1])]).unwrap_err().contains("too long"));
    assert!(for_vault(&[dir.path().join("gone.md").to_string_lossy().into_owned()]).unwrap_err().contains("gone.md"));
  }

  #[test]
  fn a_program_that_is_gone_is_told_and_a_sound_one_is_not() {
    let dir = tempfile::tempdir().unwrap();
    let exe = dir.path().join(PROGRAM);
    assert_eq!(trouble(&exe), Some(MISSING));
    assert!(taken(&exe));
    std::fs::write(&exe, "x").unwrap();
    assert_eq!(trouble(&exe), None);
    assert!(!taken(&exe));
  }

  #[test]
  fn a_program_that_dies_at_once_is_not_started_again() {
    assert!(!may_start_again(false, 1));
    assert!(may_start_again(false, 0));
    assert!(may_start_again(true, 1) && !may_start_again(true, CLEAN_RUNS + 1));
  }
}
