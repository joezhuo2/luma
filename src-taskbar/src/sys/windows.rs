use crate::sys::{take, text};
use windows::core::{BOOL, PWSTR};
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, MonitorFromWindow, HDC, HMONITOR, MONITORINFO, MONITORINFOEXW, MONITOR_DEFAULTTONEAREST};
use windows::Win32::Storage::EnhancedStorage::PKEY_AppUserModel_ID;
use windows::Win32::Storage::Packaging::Appx::GetApplicationUserModelId;
use windows::Win32::System::Threading::*;
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VIRTUAL_KEY};
use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, SHGetPropertyStoreForWindow};
use windows::Win32::UI::WindowsAndMessaging::*;

#[derive(Clone, Debug, PartialEq)]
pub struct Win {
  pub id: isize,
  pub title: String,
  pub app: String,
  pub exe: String,
  pub screen: isize,
  pub minimized: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Screen {
  pub id: isize,
  pub area: RECT,
  pub work: RECT,
  pub scale: f32,
  pub main: bool,
}

pub fn handle(id: isize) -> HWND {
  HWND(id as _)
}

pub fn screens() -> Vec<Screen> {
  unsafe extern "system" fn each(m: HMONITOR, _: HDC, _: *mut RECT, out: LPARAM) -> BOOL {
    let mut info = MONITORINFOEXW { monitorInfo: MONITORINFO { cbSize: size_of::<MONITORINFOEXW>() as u32, ..Default::default() }, ..Default::default() };
    if GetMonitorInfoW(m, &mut info as *mut _ as *mut MONITORINFO).as_bool() {
      let (mut x, mut y) = (96, 96);
      let _ = GetDpiForMonitor(m, MDT_EFFECTIVE_DPI, &mut x, &mut y);
      let i = info.monitorInfo;
      (*(out.0 as *mut Vec<Screen>)).push(Screen { id: m.0 as isize, area: i.rcMonitor, work: i.rcWork, scale: x as f32 / 96.0, main: i.dwFlags & 1 != 0 });
    }
    true.into()
  }
  let mut out: Vec<Screen> = vec![];
  let _ = unsafe { EnumDisplayMonitors(None, None, Some(each), LPARAM(&mut out as *mut _ as isize)) };
  out.sort_by_key(|s| (!s.main, s.area.left, s.area.top));
  out
}

fn cloaked(w: HWND) -> bool {
  let mut v = 0u32;
  unsafe { DwmGetWindowAttribute(w, DWMWA_CLOAKED, &mut v as *mut _ as _, 4).is_ok() && v != 0 }
}

pub fn title(w: HWND) -> String {
  let mut buf = [0u16; 512];
  let n = unsafe { GetWindowTextW(w, &mut buf) }.max(0) as usize;
  String::from_utf16_lossy(&buf[..n])
}

pub fn class(w: HWND) -> String {
  let mut buf = [0u16; 128];
  let n = unsafe { GetClassNameW(w, &mut buf) }.max(0) as usize;
  String::from_utf16_lossy(&buf[..n])
}

pub fn process_of(w: HWND) -> u32 {
  let mut pid = 0;
  unsafe { GetWindowThreadProcessId(w, Some(&mut pid)) };
  pid
}

pub fn exe_of(pid: u32) -> String {
  unsafe {
    let Ok(p) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return String::new() };
    let mut buf = vec![0u16; 1024];
    let mut n = buf.len() as u32;
    let ok = QueryFullProcessImageNameW(p, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut n).is_ok();
    let _ = CloseHandle(p);
    if ok { text(&buf[..n as usize]) } else { String::new() }
  }
}

fn package_app(pid: u32) -> Option<String> {
  unsafe {
    let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
    let mut n = 256u32;
    let mut buf = [0u16; 256];
    let r = GetApplicationUserModelId(p, &mut n, Some(PWSTR(buf.as_mut_ptr())));
    let _ = CloseHandle(p);
    (r == ERROR_SUCCESS).then(|| text(&buf)).filter(|s| !s.is_empty())
  }
}

fn stated_app(w: HWND) -> Option<String> {
  unsafe {
    let s: IPropertyStore = SHGetPropertyStoreForWindow(w).ok()?;
    let v = s.GetValue(&PKEY_AppUserModel_ID).ok()?;
    let p = windows::Win32::System::Com::StructuredStorage::PropVariantToStringAlloc(&v).ok()?;
    Some(take(p)).filter(|s| !s.is_empty())
  }
}

pub fn with_windows() -> std::collections::HashSet<u32> {
  unsafe extern "system" fn each(w: HWND, out: LPARAM) -> BOOL {
    unsafe {
      let tool = WINDOW_EX_STYLE(GetWindowLongPtrW(w, GWL_EXSTYLE) as u32).contains(WS_EX_TOOLWINDOW);
      if IsWindowVisible(w).as_bool() && !tool && GetWindowTextLengthW(w) > 0 {
        (*(out.0 as *mut std::collections::HashSet<u32>)).insert(process_of(w));
      }
    }
    true.into()
  }
  let mut out = Default::default();
  let _ = unsafe { EnumWindows(Some(each), LPARAM(&mut out as *mut std::collections::HashSet<u32> as isize)) };
  out
}

pub fn belongs_on_bar(w: HWND) -> bool {
  unsafe {
    if !IsWindowVisible(w).as_bool() || GetWindowTextLengthW(w) == 0 {
      return false;
    }
    let style = WINDOW_EX_STYLE(GetWindowLongPtrW(w, GWL_EXSTYLE) as u32);
    if style.contains(WS_EX_TRANSPARENT | WS_EX_LAYERED) {
      return false;
    }
    if style.contains(WS_EX_APPWINDOW) {
      return !cloaked(w);
    }
    if style.contains(WS_EX_TOOLWINDOW) || style.contains(WS_EX_NOACTIVATE) {
      return false;
    }
    if GetWindow(w, GW_OWNER).is_ok_and(|o| !o.is_invalid() && IsWindowVisible(o).as_bool()) {
      return false;
    }
    !cloaked(w)
  }
}

pub fn describe(w: HWND) -> Option<Win> {
  let pid = process_of(w);
  if pid == std::process::id() || !belongs_on_bar(w) {
    return None;
  }
  let exe = exe_of(pid);
  let app = stated_app(w).or_else(|| package_app(pid)).unwrap_or_else(|| exe.clone());
  if app.is_empty() {
    return None;
  }
  unsafe {
    let screen = MonitorFromWindow(w, MONITOR_DEFAULTTONEAREST).0 as isize;
    Some(Win { id: w.0 as isize, title: title(w), app, exe, screen, minimized: IsIconic(w).as_bool() })
  }
}

pub fn list() -> Vec<Win> {
  unsafe extern "system" fn each(w: HWND, out: LPARAM) -> BOOL {
    (*(out.0 as *mut Vec<HWND>)).push(w);
    true.into()
  }
  let mut all: Vec<HWND> = vec![];
  let _ = unsafe { EnumWindows(Some(each), LPARAM(&mut all as *mut _ as isize)) };
  all.into_iter().filter_map(describe).collect()
}

pub fn unlock_focus() {
  let key = |up: bool| INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(0xE8), dwFlags: if up { KEYEVENTF_KEYUP } else { Default::default() }, dwExtraInfo: crate::keys::OURS, ..Default::default() } } };
  unsafe { SendInput(&[key(false), key(true)], size_of::<INPUT>() as i32) };
}

pub fn focus(id: isize) {
  let w = handle(id);
  unsafe {
    if IsIconic(w).as_bool() {
      let _ = ShowWindowAsync(w, SW_RESTORE);
    }
    if !SetForegroundWindow(w).as_bool() {
      unlock_focus();
      let _ = SetForegroundWindow(w);
    }
    let _ = BringWindowToTop(w);
  }
}

pub fn minimize(id: isize) {
  let _ = unsafe { ShowWindowAsync(handle(id), SW_MINIMIZE) };
}

pub fn close(id: isize) {
  let _ = unsafe { PostMessageW(Some(handle(id)), WM_CLOSE, WPARAM(0), LPARAM(0)) };
}

pub fn front() -> isize {
  unsafe { GetForegroundWindow().0 as isize }
}

pub fn frame(id: isize) -> Option<RECT> {
  let mut r = RECT::default();
  unsafe { DwmGetWindowAttribute(handle(id), DWMWA_EXTENDED_FRAME_BOUNDS, &mut r as *mut _ as _, size_of::<RECT>() as u32).ok()? };
  Some(r)
}

pub fn covers(id: isize, area: RECT) -> bool {
  let w = handle(id);
  let c = class(w);
  if id == 0 || matches!(c.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "XamlExplorerHostIslandWindow" | "Windows.UI.Core.CoreWindow" | "ForegroundStaging" | "MultitaskingViewFrame") || process_of(w) == std::process::id() {
    return false;
  }
  let framed = unsafe { GetWindowLongPtrW(w, GWL_STYLE) } as u32 & WS_CAPTION.0 == WS_CAPTION.0;
  if framed && unsafe { IsZoomed(w).as_bool() } {
    return false;
  }
  frame(id).is_some_and(|r| r.left <= area.left && r.top <= area.top && r.right >= area.right && r.bottom >= area.bottom) && !unsafe { IsIconic(w).as_bool() }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn there_is_one_main_screen() {
    let s = screens();
    assert_eq!(s.iter().filter(|s| s.main).count(), 1);
    assert!(s[0].main && s.iter().all(|s| s.scale >= 0.5));
  }

  #[test]
  fn listing_never_shows_our_own_or_nameless_windows() {
    crate::sys::com_worker();
    for w in list() {
      assert!(!w.title.is_empty() && !w.app.is_empty());
      assert_ne!(process_of(handle(w.id)), std::process::id());
    }
  }
}
