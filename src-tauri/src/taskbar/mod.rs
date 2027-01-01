#![cfg_attr(not(windows), allow(dead_code))]

pub mod claude;
pub mod link;
pub mod quotes;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::{json, Map, Value};
use tauri::{AppHandle, Emitter, Manager};

use crate::harness::{atomic_write, read_map, read_map_to_change, Saved};

const FILE: &str = "taskbar.json";
const ACTION_EVENT: &str = "taskbar://action";
const CHANGED_EVENT: &str = "taskbar://changed";
const ANSWER_WAIT: Duration = Duration::from_secs(20);
const DICTATE_WAIT: Duration = Duration::from_secs(150);
const START_WAIT: Duration = Duration::from_secs(8);
const BAR: &str = if cfg!(windows) { "luna-bar.exe" } else { "luna-bar" };

const MISSING: &str = "Your antivirus may have removed the taskbar program. Press Reinstall in Settings, Install & update to get it back.";

type Answer = Result<Value, String>;

static WRITE: Mutex<()> = Mutex::new(());
static ASKED: Mutex<Option<HashMap<u64, mpsc::Sender<Answer>>>> = Mutex::new(None);
static NEXT: AtomicU64 = AtomicU64::new(1);

#[derive(Serialize)]
pub struct Info {
  supported: bool,
  running: bool,
  config: Map<String, Value>,
}

fn dir(app: &AppHandle) -> Result<PathBuf, String> {
  app.path().app_config_dir().map_err(|e| e.to_string())
}

fn load(dir: &Path) -> Result<Map<String, Value>, String> {
  load_from(&dir.join(FILE), "taskbar")
}

pub(crate) fn load_from(file: &Path, what: &str) -> Result<Map<String, Value>, String> {
  match read_map(file) {
    Ok(Saved::Found(config)) => Ok(config),
    Ok(_) => Ok(Map::new()),
    Err(e) => Err(format!("The {what} settings could not be read: {e}")),
  }
}

pub(crate) fn enabled(config: &Map<String, Value>) -> bool {
  config.get("enabled") == Some(&Value::Bool(true))
}

fn merge(into: &mut Map<String, Value>, from: Map<String, Value>) {
  for (key, value) in from {
    match (into.get_mut(&key), value) {
      (Some(Value::Object(old)), Value::Object(new)) => old.extend(new),
      (_, value) => {
        into.insert(key, value);
      }
    }
  }
}

fn change(dir: &Path, changes: Map<String, Value>) -> Result<Map<String, Value>, String> {
  change_in(&dir.join(FILE), "taskbar", changes)
}

pub(crate) fn change_in(file: &Path, what: &str, changes: Map<String, Value>) -> Result<Map<String, Value>, String> {
  let _one = WRITE.lock().unwrap_or_else(PoisonError::into_inner);
  let failed = |e: String| format!("The {what} settings could not be saved: {e}");
  let mut config = read_map_to_change(file).map_err(failed)?;
  merge(&mut config, changes);
  atomic_write(file, &serde_json::to_vec_pretty(&config).map_err(|e| e.to_string())?).map_err(failed)?;
  Ok(config)
}

fn info(app: &AppHandle) -> Result<Info, String> {
  Ok(Info { supported: cfg!(windows), running: link::connected(), config: load(&dir(app)?)? })
}

fn bar() -> Result<PathBuf, String> {
  native(BAR).ok_or_else(|| MISSING.into())
}

pub(crate) fn native(name: &str) -> Option<PathBuf> {
  let mut places = vec![std::env::current_exe().ok()?.with_file_name(name)];
  if cfg!(debug_assertions) {
    let built = Path::new(env!("CARGO_MANIFEST_DIR")).join("../src-taskbar/target");
    places.extend(["fast", "release", "debug"].map(|p| built.join(p).join(name)));
  }
  places.into_iter().find(|p| p.is_file())
}

pub(crate) fn open_link(app: &AppHandle) -> Result<(), String> {
  let (calls, moves) = (app.clone(), app.clone());
  link::open(
    &dir(app)?,
    move |cmd, mut args, done| {
      let app = calls.clone();
      tauri::async_runtime::spawn(async move { done(if cmd == "files" { crate::files::asked(app, args["action"].take()).await } else { run(app, cmd, args).await }) });
    },
    move |here| moved(&moves, here),
  )
}

fn taken() -> bool {
  bar().map_or(true, |b| crate::files::taken(&b))
}

fn start(app: &AppHandle) -> Result<(), String> {
  let bar = bar()?;
  open_link(app)?;
  claude::listen();
  link::share("stocks", serde_json::to_value(quotes::saved(app)).unwrap_or_default());
  crate::converter::activate(app, true);
  let mut child = std::process::Command::new(bar).spawn().map_err(|e| format!("The taskbar could not start: {e}"))?;
  let until = Instant::now() + START_WAIT;
  while !link::connected() && Instant::now() < until {
    if child.try_wait().ok().flatten().is_some_and(|s| !s.success()) {
      return Err("The taskbar could not start on this PC. The Windows taskbar stays.".into());
    }
    std::thread::sleep(Duration::from_millis(50));
  }
  Ok(())
}

fn rest(app: &AppHandle) {
  crate::converter::activate(app, false);
  if let (Ok(dir), false) = (dir(app), crate::files::needs_link()) {
    link::close(&dir);
  }
}

fn moved(app: &AppHandle, here: bool) {
  if !here && !link::connected() {
    claude::let_go();
    if dir(app).and_then(|d| load(&d)).is_ok_and(|c| !enabled(&c)) {
      rest(app);
    }
  }
  let _ = app.emit(CHANGED_EVENT, ());
}

pub fn init(app: &AppHandle) {
  if !cfg!(windows) {
    return;
  }
  if !dir(app).and_then(|d| load(&d)).is_ok_and(|c| enabled(&c)) {
    let left_hidden = app.path().app_local_data_dir().is_ok_and(|d| d.join("taskbar").join("windows-taskbar.json").is_file());
    if let Some(bar) = bar().ok().filter(|_| left_hidden) {
      let _ = std::process::Command::new(bar).arg("--restore").spawn();
    }
    return;
  }
  let app = app.clone();
  std::thread::spawn(move || {
    if let Err(err) = start(&app) {
      log::error!("[taskbar] {err}");
      #[cfg(windows)]
      crate::converter::sys::toast("The Luna taskbar did not start", if taken() { MISSING } else { &err });
      rest(&app);
    }
  });
}

pub fn stop(app: &AppHandle) {
  if !cfg!(windows) || !link::is_open() {
    return;
  }
  if let Ok(bar) = bar() {
    let _ = std::process::Command::new(bar).arg("--quit").status();
  }
  if let Ok(dir) = dir(app) {
    link::close(&dir);
  }
}

fn arg<T: DeserializeOwned>(args: &mut Value, key: &str) -> Result<T, String> {
  let value = args.get_mut(key).map(Value::take).unwrap_or_default();
  serde_json::from_value(value).map_err(|_| format!("Luna did not understand \"{key}\""))
}

fn out<T: Serialize>(result: Result<T, String>) -> Answer {
  serde_json::to_value(result?).map_err(|e| e.to_string())
}

async fn run(app: AppHandle, cmd: String, mut args: Value) -> Answer {
  let a = &mut args;
  match cmd.as_str() {
    "claude_decide" => out(claude::decide(arg(a, "request")?, arg(a, "allow")?, arg(a, "answers")?).await),
    "claude_send" => out(claude::send(arg(a, "session")?, arg(a, "text")?).await),
    "claude_unqueue" => out(claude::unqueue(arg(a, "session")?).await),
    "claude_open" => out(claude::open(app, arg(a, "session")?).await),
    "claude_hooks" => out(claude::taskbar_claude_hooks(arg(a, "install")?).await),
    "quote" => out(quotes::stock_quote(arg(a, "symbol")?, arg(a, "range")?).await),
    "set_stocks" => out(quotes::stocks_set(app, arg(a, "stocks")?).await),
    "open_tab" => {
      match arg::<String>(a, "tab")?.as_str() {
        "" => crate::window::show(&app),
        tab => crate::window::open_tab(&app, tab),
      }
      Ok(Value::Null)
    }
    "action" => {
      let action: Value = arg(a, "action")?;
      if action["type"] == "open" {
        crate::window::show(&app);
      }
      tauri::async_runtime::spawn_blocking(move || ask(&app, ACTION_EVENT, action)).await.map_err(|e| e.to_string())?
    }
    #[cfg(windows)]
    "converter_browse" => {
      use tauri_plugin_dialog::DialogExt;
      let files = tauri::async_runtime::spawn_blocking(move || app.dialog().file().blocking_pick_files()).await.map_err(|e| e.to_string())?;
      let paths: Vec<_> = files.unwrap_or_default().into_iter().filter_map(|f| f.into_path().ok()).collect();
      out(Ok(paths))
    }
    #[cfg(windows)]
    _ => {
      use crate::converter::commands as convert;
      match cmd.as_str() {
        "converter_inspect" => out(convert::inspect_files(app, arg(a, "paths")?).await),
        "converter_start" => out(convert::start(arg(a, "paths")?, arg(a, "preset")?)),
        "converter_cancel" => out(convert::cancel()),
        "converter_dismiss" => out(convert::dismiss()),
        "converter_undo" => out(convert::undo().await),
        "converter_reveal" => out(convert::reveal(arg(a, "path")?)),
        "converter_copy" => out(convert::copy(app, arg(a, "paths")?)),
        _ => Err(format!("Luna does not know \"{cmd}\"")),
      }
    }
    #[cfg(not(windows))]
    _ => Err(format!("Luna does not know \"{cmd}\"")),
  }
}

fn asked<T>(work: impl FnOnce(&mut HashMap<u64, mpsc::Sender<Answer>>) -> T) -> T {
  work(ASKED.lock().unwrap_or_else(PoisonError::into_inner).get_or_insert_default())
}

pub(crate) fn ask(app: &AppHandle, event: &str, action: Value) -> Answer {
  let id = NEXT.fetch_add(1, Ordering::Relaxed);
  let wait = if action["type"] == "dictate" { DICTATE_WAIT } else { ANSWER_WAIT };
  let (tx, rx) = mpsc::channel();
  asked(|a| a.insert(id, tx));
  let sent = app.emit_to("main", event, json!({ "id": id, "action": action })).map_err(|e| e.to_string());
  let answer = sent.and_then(|()| rx.recv_timeout(wait).unwrap_or_else(|_| Err("Luna did not answer. Open it and try again.".into())));
  asked(|a| a.remove(&id));
  answer
}

#[tauri::command]
pub async fn taskbar_info(app: AppHandle) -> Result<Info, String> {
  info(&app)
}

#[tauri::command]
pub async fn taskbar_set(app: AppHandle, changes: Map<String, Value>) -> Result<Info, String> {
  if !cfg!(windows) {
    return Err("The taskbar needs Windows.".into());
  }
  let on = changes.get("enabled") == Some(&Value::Bool(true));
  let dir = dir(&app)?;
  change(&dir, changes)?;
  if on && !link::connected() {
    let begun = app.clone();
    if let Err(err) = tauri::async_runtime::spawn_blocking(move || start(&begun)).await.map_err(|e| e.to_string())? {
      let gone = taken();
      if !gone {
        let _ = change(&dir, Map::from_iter([("enabled".to_string(), Value::Bool(false))]));
      }
      rest(&app);
      return Err(if gone { MISSING.into() } else { err });
    }
  }
  info(&app)
}

const STYLED: [(&str, &str); 3] = [("taskbar", FILE), ("files", "files.json"), ("terminal", "terminal.json")];

fn style_in(dir: &Path, file: &str) -> Value {
  load_from(&dir.join(file), "look").ok().and_then(|mut c| c.remove("style")).filter(Value::is_object).unwrap_or_else(|| json!({}))
}

fn fits_style(style: &Map<String, Value>) -> bool {
  style.iter().all(|(key, value)| {
    let Some(text) = value.as_str() else { return false };
    match key.as_str() {
      "accent" | "good" | "warn" | "bad" => text.is_empty() || text.len() == 7 && text.starts_with('#') && text[1..].bytes().all(|b| b.is_ascii_hexdigit()),
      "font" => text.chars().count() <= 60 && !text.chars().any(char::is_control),
      _ => false,
    }
  })
}

#[tauri::command]
pub async fn program_styles(app: AppHandle) -> Result<Value, String> {
  let dir = dir(&app)?;
  Ok(Value::Object(STYLED.iter().map(|(name, file)| (name.to_string(), style_in(&dir, file))).collect()))
}

#[tauri::command]
pub async fn program_style_set(app: AppHandle, program: String, style: Map<String, Value>) -> Result<Value, String> {
  let (_, file) = STYLED.iter().find(|(name, _)| *name == program).ok_or("That program has no look settings.")?;
  if !fits_style(&style) {
    return Err("That colour or font cannot be used.".into());
  }
  let dir = dir(&app)?;
  change_in(&dir.join(file), "look", Map::from_iter([("style".to_string(), Value::Object(style))]))?;
  Ok(style_in(&dir, file))
}

#[tauri::command]
pub async fn taskbar_times(app: AppHandle) -> Result<Value, String> {
  let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("taskbar");
  let read = |name: &str| -> Value {
    std::fs::read(dir.join(name)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_else(|| json!({}))
  };
  Ok(json!({ "apps": read("screen-time.json"), "active": read("active-times.json") }))
}

#[tauri::command]
pub async fn taskbar_share(key: String, value: Value) -> Result<(), String> {
  if !matches!(key.as_str(), "snapshot" | "today") {
    return Err(format!("\"{key}\" is not shared from here"));
  }
  link::share(&key, value);
  Ok(())
}

#[tauri::command]
pub async fn taskbar_reply(id: u64, value: Option<Value>, error: Option<String>) {
  if let Some(waiting) = asked(|a| a.remove(&id)) {
    let _ = waiting.send(error.map_or(Ok(value.unwrap_or_default()), Err));
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn map(v: Value) -> Map<String, Value> {
    serde_json::from_value(v).unwrap()
  }

  #[test]
  fn a_program_style_takes_only_colours_and_a_font_and_keeps_the_rest() {
    let style = |v: Value| fits_style(&map(v));
    assert!(style(json!({ "accent": "#12abEF", "good": "", "font": "Consolas" })));
    for bad in [json!({ "accent": "red" }), json!({ "accent": "#\u{e9}1234" }), json!({ "font": 4 }), json!({ "font": "a".repeat(61) }), json!({ "tone": "dark" })] {
      assert!(!style(bad));
    }
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("terminal.json");
    std::fs::write(&file, r#"{"size":16}"#).unwrap();
    change_in(&file, "look", map(json!({ "style": { "accent": "#ff0000", "font": "Consolas" } }))).unwrap();
    change_in(&file, "look", map(json!({ "style": { "accent": "" } }))).unwrap();
    assert_eq!(style_in(dir.path(), "terminal.json"), json!({ "accent": "", "font": "Consolas" }));
    assert_eq!(load_from(&file, "look").unwrap()["size"], json!(16));
    assert_eq!(style_in(dir.path(), "files.json"), json!({}));
  }

  #[test]
  fn a_change_keeps_what_it_does_not_name() {
    let dir = tempfile::tempdir().unwrap();
    assert!(!enabled(&load(dir.path()).unwrap()));
    change(dir.path(), map(json!({ "enabled": true, "pins": ["a"], "takeover": { "start": true, "quick": true } }))).unwrap();
    change(dir.path(), map(json!({ "hide": "always", "takeover": { "quick": false }, "pins": ["b"] }))).unwrap();
    let now = load(dir.path()).unwrap();
    assert!(enabled(&now));
    assert_eq!(Value::Object(now), json!({ "enabled": true, "pins": ["b"], "takeover": { "start": true, "quick": false }, "hide": "always" }));
  }

  #[test]
  fn damaged_settings_start_over_instead_of_failing() {
    let dir = tempfile::tempdir().unwrap();
    for text in ["", "{", "[]"] {
      std::fs::write(dir.path().join(FILE), text).unwrap();
      assert_eq!(load(dir.path()), Ok(Map::new()));
    }
    change(dir.path(), map(json!({ "enabled": true }))).unwrap();
    assert!(enabled(&load(dir.path()).unwrap()));
    let names: Vec<_> = std::fs::read_dir(dir.path()).unwrap().flatten().map(|f| f.file_name().to_string_lossy().into_owned()).collect();
    assert!(names.len() == 2 && names.iter().any(|n| n.starts_with("taskbar.json.damaged-")), "{names:?}");
  }

  #[test]
  fn missing_arguments_are_named() {
    let mut args = json!({ "allow": true });
    assert_eq!(arg::<bool>(&mut args, "allow"), Ok(true));
    assert_eq!(arg::<Option<String>>(&mut args, "answers"), Ok(None));
    assert!(arg::<u64>(&mut args, "request").unwrap_err().contains("request"));
  }
}
