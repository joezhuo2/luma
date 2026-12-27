use crate::canvas::{pcw, wide};
use crate::config::{cache_dir, write_whole};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use windows::core::BOOL;
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, WAIT_OBJECT_0};
use windows::Win32::System::Threading::{GetExitCodeProcess, OpenProcess, WaitForSingleObject, INFINITE, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE};
use windows::Win32::UI::Shell::{SHAppBarMessage, ABM_GETSTATE, ABM_SETSTATE, ABS_AUTOHIDE, APPBARDATA};
use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetClassNameW, ShowWindow, ShowWindowAsync, SW_HIDE, SW_SHOWNOACTIVATE};

pub const LEFT_ON_PURPOSE: u32 = 0;
const CRASHED_TOO_SOON: Duration = Duration::from_secs(60);

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
struct Before {
  state: u32,
}

fn note() -> PathBuf {
  cache_dir().join("windows-taskbar.json")
}

fn remembered(path: &Path) -> Option<Before> {
  serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

fn from_explorer(w: HWND) -> bool {
  use crate::sys::windows::{exe_of, process_of};
  exe_of(process_of(w)).to_lowercase().ends_with("\\explorer.exe")
}

fn class(w: HWND) -> String {
  let mut name = [0u16; 64];
  let n = unsafe { GetClassNameW(w, &mut name) }.max(0) as usize;
  String::from_utf16_lossy(&name[..n])
}

pub fn is_windows_bar(w: HWND) -> bool {
  matches!(class(w).as_str(), "Shell_TrayWnd" | "Shell_SecondaryTrayWnd") && from_explorer(w)
}

pub fn bars() -> Vec<HWND> {
  unsafe extern "system" fn each(w: HWND, out: LPARAM) -> BOOL {
    let name = class(w);
    if (name == "Shell_TrayWnd" || name == "Shell_SecondaryTrayWnd") && from_explorer(w) {
      let all = &mut *(out.0 as *mut Vec<HWND>);
      all.insert(if name == "Shell_TrayWnd" { 0 } else { all.len() }, w);
    }
    true.into()
  }
  let mut found: Vec<HWND> = vec![];
  let _ = unsafe { EnumWindows(Some(each), LPARAM(&mut found as *mut _ as isize)) };
  found
}

fn data() -> APPBARDATA {
  let main = bars().first().copied().unwrap_or_default();
  APPBARDATA { cbSize: size_of::<APPBARDATA>() as u32, hWnd: main, ..Default::default() }
}

fn state() -> u32 {
  unsafe { SHAppBarMessage(ABM_GETSTATE, &mut data()) as u32 }
}

fn set_state(state: u32) {
  let mut d = data();
  d.lParam = LPARAM(state as isize);
  unsafe { SHAppBarMessage(ABM_SETSTATE, &mut d) };
}

pub fn hide_windows_bar() -> std::io::Result<()> {
  let path = note();
  if remembered(&path).is_none() {
    write_whole(&path, &serde_json::to_vec(&Before { state: state() })?)?;
  }
  set_state(ABS_AUTOHIDE);
  hide_again();
  Ok(())
}

pub fn hide_again() {
  for w in bars() {
    let _ = unsafe { ShowWindowAsync(w, SW_HIDE) };
  }
}

pub fn restore() -> bool {
  let path = note();
  let Some(before) = remembered(&path) else {
    if path.exists() {
      let _ = std::fs::remove_file(&path);
      show_bars();
      return true;
    }
    return false;
  };
  set_state(before.state);
  for wait in [0, 150, 400] {
    std::thread::sleep(Duration::from_millis(wait));
    show_bars();
  }
  let _ = std::fs::remove_file(&path);
  true
}

pub fn show_bars() {
  for w in bars() {
    let _ = unsafe { ShowWindow(w, SW_SHOWNOACTIVATE) };
  }
}

pub fn detached(args: &[&str]) -> std::io::Result<std::process::Child> {
  use std::os::windows::process::CommandExt;
  const DETACHED: u32 = 0x0000_0008;
  const NEW_GROUP: u32 = 0x0000_0200;
  const BREAKAWAY: u32 = 0x0100_0000;
  let start = |flags: u32| std::process::Command::new(std::env::current_exe()?).args(args).creation_flags(flags).spawn();
  start(DETACHED | NEW_GROUP | BREAKAWAY).or_else(|_| start(DETACHED | NEW_GROUP))
}

pub fn should_restart(code: u32, lived: Duration) -> bool {
  code != LEFT_ON_PURPOSE && lived >= CRASHED_TOO_SOON
}

pub fn watch(pid: u32, mode: &str) {
  let began = Instant::now();
  let mut code = 1u32;
  unsafe {
    if let Ok(p) = OpenProcess(PROCESS_SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
      if WaitForSingleObject(p, INFINITE) == WAIT_OBJECT_0 {
        let _ = GetExitCodeProcess(p, &mut code);
      }
      let _ = CloseHandle(p);
    }
  }
  restore();
  if should_restart(code, began.elapsed()) {
    let _ = detached(&[mode]);
  }
}

pub fn single(name: &str) -> bool {
  use windows::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS};
  use windows::Win32::System::Threading::CreateMutexW;
  let name = wide(name);
  unsafe {
    match CreateMutexW(None, false, pcw(&name)) {
      Ok(h) => {
        let first = GetLastError() != ERROR_ALREADY_EXISTS;
        if !first {
          let _ = windows::Win32::Foundation::CloseHandle(h);
        }
        first
      }
      Err(_) => false,
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn restarts_only_after_a_late_crash() {
    assert!(!should_restart(0, Duration::from_secs(600)));
    assert!(!should_restart(1, Duration::from_secs(5)));
    assert!(should_restart(1, Duration::from_secs(61)));
    assert!(should_restart(0xc0000005, Duration::from_secs(61)));
  }

  #[test]
  fn a_damaged_note_is_not_trusted() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("n.json");
    assert_eq!(remembered(&p), None);
    std::fs::write(&p, b"{\"sta").unwrap();
    assert_eq!(remembered(&p), None);
    std::fs::write(&p, b"{\"state\":2}").unwrap();
    assert_eq!(remembered(&p), Some(Before { state: 2 }));
  }
}
