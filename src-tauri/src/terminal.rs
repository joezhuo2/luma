//! Terminal tab: up to `MAX_SESSIONS` PowerShell sessions, each on its own
//! pseudoconsole (ConPTY on Windows), streamed to xterm.js in the webview.
//!
//! Sessions live here rather than in the view, so switching tabs does not
//! kill the shells; `terminal_attach` hands back the scrollback to redraw.
//!
//! A child process inherits the app's environment, which is frozen at launch,
//! so a package installed later is missing from PATH. `terminal_restart` reads
//! the machine and user environment from the registry again before starting
//! the new shell.

mod env;

use std::io::{Read, Write};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use env::named_shell;
pub(crate) use env::fresh_env;

const OUTPUT_EVENT: &str = "terminal://output";
const EXIT_EVENT: &str = "terminal://exit";

/// Shells that can run at once.
pub const MAX_SESSIONS: usize = 5;

/// Output kept for redrawing the view after a tab switch.
const SCROLLBACK_BYTES: usize = 256 * 1024;

const EMIT_BATCH_BYTES: usize = 64 * 1024;

struct Session {
  id: u64,
  shell: String,
  /// The shell menu's id for it, so a restart starts the same one.
  kind: String,
  /// Taken once the shell exits; dropping it closes the pseudoconsole.
  master: Option<Box<dyn MasterPty + Send>>,
  writer: Box<dyn Write + Send>,
  killer: Box<dyn ChildKiller + Send + Sync>,
  scrollback: Arc<Mutex<Scrollback>>,
}

/// Recent output plus the total bytes ever written, so the view can skip
/// events already included in a scrollback it replayed.
#[derive(Default)]
struct Scrollback {
  text: String,
  end: u64,
}

#[derive(Default)]
pub struct TerminalState {
  /// In tab order. Restart replaces a session in place.
  sessions: Mutex<Vec<Session>>,
  next_id: AtomicU64,
}

/// Mirrors `TerminalInfo` in src/lib/native/terminalNative.ts.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalInfo {
  id: u64,
  shell: String,
  scrollback: String,
  /// Output offset the scrollback runs up to.
  scrollback_end: u64,
  exited: bool,
}

/// Mirrors `TerminalSummary` in src/lib/native/terminalNative.ts.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalSummary {
  id: u64,
  shell: String,
  exited: bool,
}

#[derive(Serialize, Clone)]
struct OutputPayload {
  id: u64,
  data: String,
  /// Output offset just after `data`.
  end: u64,
}

#[derive(Serialize, Clone)]
struct ExitPayload {
  id: u64,
  code: Option<u32>,
}

impl Session {
  fn info(&self) -> TerminalInfo {
    let scrollback = self.scrollback.lock().unwrap();
    TerminalInfo {
      id: self.id,
      shell: self.shell.clone(),
      scrollback: scrollback.text.clone(),
      scrollback_end: scrollback.end,
      exited: self.master.is_none(),
    }
  }

  fn summary(&self) -> TerminalSummary {
    TerminalSummary { id: self.id, shell: self.shell.clone(), exited: self.master.is_none() }
  }

  fn kill(mut self) {
    let _ = self.killer.kill();
    drop(self.master.take());
  }
}

fn pty_size(cols: u16, rows: u16) -> PtySize {
  PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 }
}

/* ------------------------------------------------------------------ *
 * Session
 * ------------------------------------------------------------------ */

/// Decodes a PTY read, holding back a multi-byte character split across reads.
fn decode_chunk(pending: &mut Vec<u8>, chunk: &[u8]) -> String {
  pending.extend_from_slice(chunk);
  let mut out = String::new();
  loop {
    match std::str::from_utf8(pending) {
      Ok(s) => {
        out.push_str(s);
        pending.clear();
        return out;
      }
      Err(err) => {
        let valid = err.valid_up_to();
        out.push_str(std::str::from_utf8(&pending[..valid]).unwrap());
        match err.error_len() {
          Some(len) => {
            out.push('\u{FFFD}');
            pending.drain(..valid + len);
          }
          None => {
            pending.drain(..valid);
            return out;
          }
        }
      }
    }
  }
}

impl Scrollback {
  /// Appends `data` and returns the output offset just after it.
  fn push(&mut self, data: &str) -> u64 {
    self.end += data.len() as u64;
    self.text.push_str(data);
    if self.text.len() > SCROLLBACK_BYTES {
      let mut cut = self.text.len() - SCROLLBACK_BYTES;
      while !self.text.is_char_boundary(cut) {
        cut += 1;
      }
      self.text.drain(..cut);
    }
    self.end
  }
}

/// Starts in `cwd` when given, otherwise in the home folder.
fn spawn_session(app: &AppHandle, state: &TerminalState, cols: u16, rows: u16, cwd: Option<&str>, kind: &str) -> Result<Session, String> {
  if let Some(dir) = cwd.filter(|dir| !std::path::Path::new(dir).is_dir()) {
    return Err(format!("{dir} is not a folder."));
  }
  let pair = native_pty_system().openpty(pty_size(cols, rows)).map_err(|e| e.to_string())?;

  let env = fresh_env();
  let shell = named_shell(kind, &env)?;
  let mut cmd = CommandBuilder::new(&shell.program);
  cmd.args(shell.args);
  cmd.env_clear();
  for (key, value) in &env {
    cmd.env(key, value);
  }
  if let Some(dir) = cwd {
    cmd.cwd(dir);
  } else if let Ok(home) = app.path().home_dir() {
    cmd.cwd(home);
  }

  let mut child = pair
    .slave
    .spawn_command(cmd)
    .map_err(|e| format!("Could not start {}: {e}", shell.name))?;
  drop(pair.slave);

  let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
  let writer = pair.master.take_writer().map_err(|e| e.to_string())?;
  let killer = child.clone_killer();
  let id = state.next_id.fetch_add(1, Ordering::Relaxed) + 1;
  let scrollback = Arc::new(Mutex::new(Scrollback::default()));

  let (chunks, received) = std::sync::mpsc::channel::<String>();
  std::thread::spawn(move || {
    let mut buf = [0u8; 8192];
    let mut pending = Vec::new();
    while let Ok(n) = reader.read(&mut buf) {
      if n == 0 {
        break;
      }
      let data = decode_chunk(&mut pending, &buf[..n]);
      if !data.is_empty() && chunks.send(data).is_err() {
        break;
      }
    }
  });
  let reader_thread = {
    let app = app.clone();
    let scrollback = scrollback.clone();
    std::thread::spawn(move || {
      while let Ok(mut data) = received.recv() {
        while data.len() < EMIT_BATCH_BYTES {
          match received.try_recv() {
            Ok(more) => data.push_str(&more),
            Err(_) => break,
          }
        }
        // Emitted while holding the lock so events leave in offset order.
        let mut scrollback = scrollback.lock().unwrap();
        let end = scrollback.push(&data);
        let _ = app.emit(OUTPUT_EVENT, OutputPayload { id, data, end });
      }
    })
  };

  // ConPTY keeps the reader open after the shell exits, so wait on the child
  // and close the pseudoconsole here, which lets the reader drain and finish.
  let app_handle = app.clone();
  std::thread::spawn(move || {
    let code = child.wait().ok().map(|status| status.exit_code());
    let master = {
      let state = app_handle.state::<TerminalState>();
      let mut sessions = state.sessions.lock().unwrap();
      sessions.iter_mut().find(|s| s.id == id).and_then(|s| s.master.take())
    };
    drop(master);
    let _ = reader_thread.join();
    let _ = app_handle.emit(EXIT_EVENT, ExitPayload { id, code });
  });

  Ok(Session {
    id,
    shell: shell.name.to_string(),
    kind: kind.to_string(),
    master: Some(pair.master),
    writer,
    killer,
    scrollback,
  })
}

/// Kills every shell. Called when the app exits.
pub fn shutdown(app: &AppHandle) {
  let sessions = std::mem::take(&mut *app.state::<TerminalState>().sessions.lock().unwrap());
  sessions.into_iter().for_each(Session::kill);
}

fn limit_error(open: usize) -> Option<String> {
  (open >= MAX_SESSIONS).then(|| format!("At most {MAX_SESSIONS} terminals can run at once."))
}

fn no_session(id: u64) -> String {
  format!("Terminal {id} is not running.")
}

/* ------------------------------------------------------------------ *
 * Commands
 * ------------------------------------------------------------------ */

/// The running sessions in tab order, without their scrollback.
#[tauri::command]
pub fn terminal_list(state: State<'_, TerminalState>) -> Vec<TerminalSummary> {
  state.sessions.lock().unwrap().iter().map(Session::summary).collect()
}

/// Starts a new shell as the last tab, in `cwd` when given.
#[tauri::command]
pub fn terminal_open(
  app: AppHandle,
  state: State<'_, TerminalState>,
  cols: u16,
  rows: u16,
  cwd: Option<String>,
  shell: Option<String>,
) -> Result<TerminalInfo, String> {
  if let Some(err) = limit_error(state.sessions.lock().unwrap().len()) {
    return Err(err);
  }
  let next = spawn_session(&app, &state, cols, rows, cwd.as_deref(), shell.as_deref().unwrap_or("default"))?;
  let info = next.info();
  let mut sessions = state.sessions.lock().unwrap();
  // Checked again: another open may have finished while this shell started.
  if let Some(err) = limit_error(sessions.len()) {
    drop(sessions);
    next.kill();
    return Err(err);
  }
  sessions.push(next);
  Ok(info)
}

/// Resizes session `id` to the view and returns it with its scrollback.
#[tauri::command]
pub fn terminal_attach(state: State<'_, TerminalState>, id: u64, cols: u16, rows: u16) -> Result<TerminalInfo, String> {
  let sessions = state.sessions.lock().unwrap();
  let session = sessions.iter().find(|s| s.id == id).ok_or_else(|| no_session(id))?;
  if let Some(master) = session.master.as_ref() {
    let _ = master.resize(pty_size(cols, rows));
  }
  Ok(session.info())
}

/// Kills session `id` and starts a new shell in its place, with PATH and the
/// other variables read again from the registry. The new session has a new id.
#[tauri::command]
pub fn terminal_restart(app: AppHandle, state: State<'_, TerminalState>, id: u64, cols: u16, rows: u16) -> Result<TerminalInfo, String> {
  let kind = {
    let sessions = state.sessions.lock().unwrap();
    sessions.iter().find(|s| s.id == id).map(|s| s.kind.clone()).ok_or_else(|| no_session(id))?
  };
  let next = spawn_session(&app, &state, cols, rows, None, &kind)?;
  let info = next.info();
  let mut sessions = state.sessions.lock().unwrap();
  let Some(slot) = sessions.iter_mut().find(|s| s.id == id) else {
    drop(sessions);
    next.kill();
    return Err(no_session(id));
  };
  let old = std::mem::replace(slot, next);
  drop(sessions);
  old.kill();
  Ok(info)
}

/// Kills session `id` and removes its tab. Closing one that is gone is not an error.
#[tauri::command]
pub fn terminal_close(state: State<'_, TerminalState>, id: u64) {
  let mut sessions = state.sessions.lock().unwrap();
  if let Some(index) = sessions.iter().position(|s| s.id == id) {
    let session = sessions.remove(index);
    drop(sessions);
    session.kill();
  }
}

#[tauri::command]
pub fn terminal_write(state: State<'_, TerminalState>, id: u64, data: String) -> Result<(), String> {
  let mut sessions = state.sessions.lock().unwrap();
  match sessions.iter_mut().find(|s| s.id == id) {
    Some(s) if s.master.is_some() => {
      s.writer.write_all(data.as_bytes()).map_err(|e| e.to_string())?;
      s.writer.flush().map_err(|e| e.to_string())
    }
    _ => Ok(()),
  }
}

#[tauri::command]
pub fn terminal_resize(state: State<'_, TerminalState>, id: u64, cols: u16, rows: u16) -> Result<(), String> {
  let sessions = state.sessions.lock().unwrap();
  if let Some(master) = sessions.iter().find(|s| s.id == id).and_then(|s| s.master.as_ref()) {
    master.resize(pty_size(cols, rows)).map_err(|e| e.to_string())?;
  }
  Ok(())
}

fn window_args(shell: Option<String>, dir: Option<String>, run: Option<String>) -> Result<Vec<String>, String> {
  let mut args = vec!["--open".to_string()];
  if let Some(s) = shell {
    if !["powershell", "cmd", "bash", "wsl"].contains(&s.as_str()) {
      return Err("Luna Terminal does not know this shell".into());
    }
    args.extend(["--shell".into(), s]);
  }
  if let Some(d) = dir {
    args.extend(["--dir".into(), d]);
  }
  if let Some(r) = run {
    if r.contains(|c: char| c.is_control()) {
      return Err("A command must be one line".into());
    }
    args.extend(["--run".into(), r]);
  }
  Ok(args)
}

pub fn keep_ready() {
  std::thread::spawn(|| {
    std::thread::sleep(std::time::Duration::from_secs(5));
    let Some(program) = crate::taskbar::native("luna-terminal.exe") else { return };
    if let Err(e) = std::process::Command::new(program).args(["--ready", &std::process::id().to_string()]).spawn() {
      log::warn!("[terminal] could not be kept ready: {e}");
    }
  });
}

#[tauri::command]
pub async fn terminal_window(shell: Option<String>, dir: Option<String>, run: Option<String>) -> Result<(), String> {
  if !cfg!(windows) {
    return Err("Luna Terminal needs Windows".into());
  }
  let args = window_args(shell, dir, run)?;
  let program = crate::taskbar::native("luna-terminal.exe").ok_or("The Luna Terminal program is missing. Install Luna again")?;
  std::process::Command::new(program).args(args).spawn().map(|_| ()).map_err(|e| format!("Luna Terminal could not start: {e}"))
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_window_takes_known_shells_and_one_line() {
    let of = |s: &str, r: &str| window_args(Some(s.into()), Some("C:\\a b".into()), Some(r.into()));
    assert_eq!(of("powershell", "codex login").unwrap(), ["--open", "--shell", "powershell", "--dir", "C:\\a b", "--run", "codex login"]);
    assert!(of("calc", "x").is_err() && of("cmd", "a\rb").is_err());
  }

  #[test]
  fn limits_open_sessions() {
    assert_eq!(limit_error(MAX_SESSIONS - 1), None);
    assert!(limit_error(MAX_SESSIONS).is_some());
  }

  #[test]
  fn decode_holds_back_split_characters() {
    let mut pending = Vec::new();
    let bytes = "é✓".as_bytes();
    assert_eq!(decode_chunk(&mut pending, &bytes[..1]), "");
    assert_eq!(decode_chunk(&mut pending, &bytes[1..3]), "é");
    assert_eq!(decode_chunk(&mut pending, &bytes[3..]), "✓");
    assert_eq!(decode_chunk(&mut pending, &[0xff, b'a']), "\u{FFFD}a");
    assert!(pending.is_empty());
  }

  #[test]
  fn scrollback_is_capped_on_a_char_boundary() {
    let mut scrollback = Scrollback::default();
    scrollback.push(&"✓".repeat(SCROLLBACK_BYTES / 3 + 10));
    let end = scrollback.push("x");
    assert!(scrollback.text.len() <= SCROLLBACK_BYTES);
    assert!(scrollback.text.ends_with('x'));
    assert_eq!(end, (3 * (SCROLLBACK_BYTES / 3 + 10) + 1) as u64);
  }
}
