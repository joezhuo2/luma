use super::takeover::Takeover;
use super::{hand, paths};
use crate::canvas::{pcw, wide};
use crate::config;
use crate::guard;
use std::path::PathBuf;
use std::time::{Duration, Instant};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, WPARAM};
use windows::Win32::System::DataExchange::COPYDATASTRUCT;
use windows::Win32::System::Environment::GetCommandLineW;
use windows::Win32::System::Threading::*;
use windows::Win32::UI::WindowsAndMessaging::*;

pub const OPEN: usize = 0x4c46_0001;
pub const ADOPT: usize = 0x4c46_0002;
pub const SHOW: usize = 0x4c46_0003;
const STARTING: Duration = Duration::from_secs(10);
const ANSWER: u32 = 4000;
const NEW_WINDOW: [&str; 2] = ["{52205fd8-5dfb-447d-801a-d0b52f2e83e1}", "{f874310e-b6b7-47dc-bc84-b9e6b38f5903}"];

pub fn testing() -> bool {
  std::env::var_os("LUNA_BAR_DIR").is_some()
}

pub fn class() -> Vec<u16> {
  wide(if testing() { "LunaFilesTry" } else { "LunaFilesHost" })
}

pub fn takeover() -> Option<Takeover> {
  if testing() {
    return None;
  }
  Takeover::real(&config::dir()).ok()
}

pub fn host() -> Option<HWND> {
  unsafe { FindWindowW(pcw(&class()), None) }.ok().filter(|w| !w.is_invalid())
}

pub fn rest_of(line: &str, flag: &str) -> String {
  let Some(at) = line.find(&format!(" {flag}")) else { return String::new() };
  let rest = line[at + flag.len() + 1..].trim();
  let rest = rest.strip_prefix('"').unwrap_or(rest);
  rest.strip_suffix('"').unwrap_or(rest).to_string()
}

pub fn line() -> String {
  unsafe { GetCommandLineW().to_string() }.unwrap_or_default()
}

#[derive(Clone, Debug, PartialEq)]
pub enum Target {
  Last,
  Folder(PathBuf),
  Windows(String),
}

pub fn target(arg: &str) -> Target {
  let low = arg.to_lowercase();
  if arg.is_empty() || arg == "%1" || NEW_WINDOW.iter().any(|c| low.trim_end_matches('\\').ends_with(c)) && low.starts_with("::") {
    return Target::Last;
  }
  if super::bin::is(arg.as_ref()) {
    return Target::Folder(arg.into());
  }
  match paths::read(arg, &paths::home()) {
    paths::Typed::Folder(p) => Target::Folder(p),
    _ => Target::Windows(arg.into()),
  }
}

fn process_of(w: HWND) -> u32 {
  let mut pid = 0;
  unsafe { GetWindowThreadProcessId(w, Some(&mut pid)) };
  pid
}

pub fn send(w: HWND, what: usize, text: &str) -> bool {
  let data: Vec<u16> = text.encode_utf16().collect();
  let c = COPYDATASTRUCT { dwData: what, cbData: (data.len() * 2) as u32, lpData: data.as_ptr() as _ };
  let mut answer = 0;
  unsafe {
    let _ = AllowSetForegroundWindow(process_of(w));
    SendMessageTimeoutW(w, WM_COPYDATA, WPARAM(0), LPARAM(&c as *const _ as isize), SMTO_ABORTIFHUNG, ANSWER, Some(&mut answer));
  }
  answer == 1
}

pub fn received(l: LPARAM) -> Option<(usize, String)> {
  let c = unsafe { (l.0 as *const COPYDATASTRUCT).as_ref()? };
  if !matches!(c.dwData, OPEN | ADOPT | SHOW) || c.cbData > 128 << 10 {
    return None;
  }
  let text = if c.cbData == 0 { String::new() } else { String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(c.lpData as *const u16, c.cbData as usize / 2) }) };
  Some((c.dwData, text))
}

fn started() -> bool {
  let Ok(mut child) = guard::detached(&["--host"]) else { return false };
  let began = Instant::now();
  while began.elapsed() < STARTING {
    if host().is_some() {
      return true;
    }
    if child.try_wait().is_ok_and(|s| s.is_some()) {
      return host().is_some();
    }
    std::thread::sleep(Duration::from_millis(10));
  }
  false
}

pub fn show(file: &str) -> u32 {
  crate::sys::com_ui();
  let shown = |w: Option<HWND>| w.is_some_and(|w| send(w, SHOW, file));
  if shown(host()) || started() && shown(host()) {
    return 0;
  }
  !hand::point_at(file) as u32
}

pub fn open(arg: &str) -> u32 {
  crate::sys::com_ui();
  let path = match target(arg) {
    Target::Windows(s) => return !hand::explorer(&s) as u32,
    Target::Last => String::new(),
    Target::Folder(p) => p.to_string_lossy().into_owned(),
  };
  let shown = |w: Option<HWND>| w.is_some_and(|w| send(w, OPEN, &path));
  if shown(host()) || started() && shown(host()) {
    return 0;
  }
  if let Some(t) = takeover() {
    let _ = t.give_back();
  }
  let to = if path.is_empty() { paths::home().to_string_lossy().into_owned() } else { path };
  !hand::explorer(&to) as u32
}

pub fn quit() {
  let Some(w) = host() else { return };
  unsafe {
    let p = OpenProcess(PROCESS_SYNCHRONIZE, false, process_of(w));
    let _ = PostMessageW(Some(w), WM_CLOSE, WPARAM(0), LPARAM(0));
    if let Ok(p) = p {
      WaitForSingleObject(p, 8_000);
      let _ = CloseHandle(p);
    }
  }
}

pub fn wait_for(pid: u32) -> u32 {
  unsafe {
    let Ok(p) = OpenProcess(PROCESS_SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return 0 };
    let mut code = 0;
    WaitForSingleObject(p, INFINITE);
    let _ = GetExitCodeProcess(p, &mut code);
    let _ = CloseHandle(p);
    code
  }
}

pub fn adopt(luna: u32) -> Option<u32> {
  let w = host()?;
  let pid = process_of(w);
  send(w, ADOPT, &luna.to_string()).then(|| wait_for(pid))
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_drive_keeps_its_slash_and_spaces_stay() {
    let of = |l: &str| rest_of(l, "--open");
    assert_eq!(of(r#""C:\Program Files\Luna\luna-files.exe" --open "C:\""#), "C:\\");
    assert_eq!(of(r#""C:\l.exe" --open "D:\a b\ü""#), "D:\\a b\\ü");
    assert_eq!(of(r#"l.exe --open C:\plain path"#), "C:\\plain path");
    assert_eq!((of("l.exe --open"), of("l.exe")), (String::new(), String::new()));
  }

  #[test]
  fn places_that_are_not_folders_go_to_windows() {
    assert_eq!(target("C:\\Windows"), Target::Folder("C:\\Windows".into()));
    assert_eq!(target("C:\\gone for good"), Target::Folder("C:\\gone for good".into()));
    for last in ["", "%1", "::{52205FD8-5DFB-447D-801A-D0B52F2E83E1}", "::{f874310e-b6b7-47dc-bc84-b9e6b38f5903}"] {
      assert_eq!(target(last), Target::Last, "{last}");
    }
    for other in ["::{20D04FE0-3AEA-1069-A2D8-08002B30309D}", "shell:AppsFolder", "search-ms:query=x", "ftp://host/x", "C:\\Windows\\notepad.exe", "::{26EE0668-A00A-44D7-9371-BEB064C98683}\\0"] {
      assert_eq!(target(other), Target::Windows(other.into()), "{other}");
    }
  }
}
