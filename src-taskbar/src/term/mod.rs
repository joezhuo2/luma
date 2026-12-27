pub mod app;
mod host;
mod keys;
mod marks;
mod paint;
mod pty;
mod screen;
mod shells;
mod suggest;
mod tree;
mod view;
mod work;

pub use app::Do;
pub use shells::{found, Shell};

use crate::canvas::{pcw, wide};
use crate::files::ipc;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, WPARAM};
use windows::Win32::System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE};
use windows::Win32::UI::WindowsAndMessaging::{FindWindowW, GetWindowThreadProcessId, PostMessageW, WM_APP, WM_CLOSE};

const APP: windows::core::PCWSTR = windows::core::w!("com.luna.terminal");
const STARTING: Duration = Duration::from_secs(10);
pub const ADOPT: u32 = WM_APP + 1;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Ask {
  pub shell: Option<Shell>,
  pub dir: Option<PathBuf>,
  pub run: Option<String>,
  pub window: bool,
}

pub fn is_us(id: &str) -> bool {
  let id = id.to_lowercase();
  id == "com.luna.terminal" || id.ends_with("\\luna-terminal.exe")
}

fn exe() -> Option<PathBuf> {
  std::env::current_exe().ok().map(|e| e.with_file_name("luna-terminal.exe")).filter(|e| e.is_file())
}

fn class(admin: bool) -> Vec<u16> {
  wide(match (ipc::testing(), admin) {
    (false, false) => "LunaTerminalHost",
    (false, true) => "LunaTerminalAdmin",
    (true, false) => "LunaTerminalTry",
    (true, true) => "LunaTerminalAdminTry",
  })
}

fn host(admin: bool) -> Option<HWND> {
  unsafe { FindWindowW(pcw(&class(admin)), None) }.ok().filter(|w| !w.is_invalid())
}

fn told(admin: bool, ask: &Ask) -> bool {
  let text = serde_json::to_string(ask).unwrap_or_default();
  host(admin).is_some_and(|w| ipc::send(w, ipc::OPEN, &text))
}

fn quoted(s: &str) -> String {
  let ends = s.chars().rev().take_while(|c| *c == '\\').count();
  format!("\"{}{}\"", s.replace('"', ""), "\\".repeat(ends))
}

fn line(ask: &Ask, admin: bool) -> String {
  let mut l = String::from("--open");
  if admin {
    l += " --admin";
  }
  if ask.window {
    l += " --window";
  }
  if let Some(s) = ask.shell {
    l += &format!(" --shell {}", s.id());
  }
  if let Some(d) = &ask.dir {
    l += &format!(" --dir {}", quoted(&d.to_string_lossy()));
  }
  l
}

pub fn open(ask: &Ask) -> bool {
  told(false, ask) || exe().is_some_and(|e| crate::sys::apps::open(&e.to_string_lossy(), &line(ask, false), None))
}

pub fn open_admin(dir: &Path) -> bool {
  let ask = Ask { dir: Some(dir.into()), window: true, ..Ask::default() };
  exe().is_some_and(|e| crate::sys::apps::open(&e.to_string_lossy(), &line(&ask, true), Some("runas")))
}

fn read(args: &[String], admin: bool) -> Ask {
  let of = |flag: &str| args.iter().position(|a| a == flag).and_then(|i| args.get(i + 1)).cloned();
  let dir = of("--dir").map(PathBuf::from).filter(|d| d.is_absolute() && d.is_dir());
  Ask { shell: of("--shell").and_then(|s| Shell::read(&s)), dir, run: of("--run").filter(|r| !admin && !r.contains(|c: char| c.is_control())), window: args.is_empty() || args.iter().any(|a| a == "--window") }
}

fn current() -> bool {
  exe().is_some_and(|e| crate::sys::windows::exe_of(std::process::id()).eq_ignore_ascii_case(&e.to_string_lossy()))
}

fn start(ask: Option<Ask>, luna: Option<u32>, admin: bool) -> i32 {
  let began = Instant::now();
  while began.elapsed() < STARTING {
    let there = match (&ask, luna) {
      (Some(a), _) => told(admin, a),
      (None, l) => host(admin).is_some_and(|w| unsafe { PostMessageW(Some(w), ADOPT, WPARAM(l.unwrap_or(0) as usize), LPARAM(0)) }.is_ok()),
    };
    if there {
      return 0;
    }
    if crate::guard::single(match (ipc::testing(), admin) {
      (false, false) => "LunaTerminal",
      (false, true) => "LunaTerminalAdmin",
      (true, false) => "LunaTerminalTry",
      (true, true) => "LunaTerminalAdminTry",
    }) {
      return host::run(ask, luna, admin);
    }
    std::thread::sleep(Duration::from_millis(50));
  }
  3
}

fn quit() {
  let Some(w) = host(false) else { return };
  unsafe {
    let mut pid = 0;
    GetWindowThreadProcessId(w, Some(&mut pid));
    let p = OpenProcess(PROCESS_SYNCHRONIZE, false, pid);
    let _ = PostMessageW(Some(w), WM_CLOSE, WPARAM(0), LPARAM(0));
    if let Ok(p) = p {
      WaitForSingleObject(p, 5_000);
      let _ = CloseHandle(p);
    }
  }
}

pub fn main() {
  let _ = unsafe { windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID(APP) };
  let args: Vec<String> = std::env::args().skip(1).collect();
  if args.first().is_some_and(|a| a == "--quit") {
    quit();
    std::process::exit(0);
  }
  let admin = crate::sys::elevated::is_admin();
  if args.first().is_some_and(|a| a == "--ready") {
    let luna = args.get(1).and_then(|p| p.parse().ok()).filter(|_| !admin);
    std::process::exit(if luna.is_some() { start(None, luna, admin) } else { 2 });
  }
  std::process::exit(start(Some(read(&args, admin)), None, admin));
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn what_is_asked_for_survives_the_command_line() {
    let ask = Ask { shell: Some(Shell::Bash), dir: Some("C:\\".into()), run: None, window: true };
    assert_eq!(line(&ask, false), "--open --window --shell bash --dir \"C:\\\\\"");
    let of = |a: &[&str], admin| read(&a.iter().map(|s| s.to_string()).collect::<Vec<_>>(), admin);
    assert_eq!(of(&["--open", "--window", "--shell", "bash", "--dir", "C:\\"], false), ask);
    assert_eq!(of(&["--run", "claude /login"], false).run.as_deref(), Some("claude /login"));
    assert_eq!(of(&["--run", "claude /login"], true).run, None);
    assert_eq!(of(&["--run", "a\rb"], false).run, None);
    assert_eq!(of(&["--dir", "\\\\host\\share"], false).dir, None);
  }
}
