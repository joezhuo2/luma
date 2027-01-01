use crate::canvas::pcw;
use crate::config::Tone;
use crate::edit::{Edit, Move};
use crate::files::act::Chord;
use crate::sys::clip;
use crate::theme::{hex, Style, Theme};
use crate::uia;
use std::cell::Cell;
use std::collections::VecDeque;
use std::sync::mpsc::Sender;
use std::time::Duration;
use windows::core::PCWSTR;
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Dwm::*;
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, GetSysColor, MonitorFromRect, ScreenToClient, ValidateRect, COLOR_WINDOW, MONITORINFO, MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTONULL};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Accessibility::{HCF_HIGHCONTRASTON, HIGHCONTRASTW};
use windows::Win32::UI::Controls::WM_MOUSELEAVE;
use windows::Win32::UI::HiDpi::{GetDpiForSystem, GetDpiForWindow, GetSystemMetricsForDpi};
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::*;

const FIRST: (f32, f32) = (1080.0, 700.0);
pub const APPS_TONE: &str = "AppsUseLightTheme";
pub const FAR: f32 = 6.0;
pub const BLINK: Duration = Duration::from_millis(530);

thread_local! {
  static CURSOR: Cell<PCWSTR> = const { Cell::new(IDC_ARROW) };
  static HALF: Cell<u16> = const { Cell::new(0) };
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Button {
  Left,
  Middle,
  Right,
}

pub struct Post<M> {
  pub tx: Sender<M>,
  pub wake: isize,
}

impl<M> Clone for Post<M> {
  fn clone(&self) -> Self {
    Post { tx: self.tx.clone(), wake: self.wake }
  }
}

impl<M> Post<M> {
  pub fn send(&self, m: M) {
    if self.tx.send(m).is_ok() && self.wake != 0 {
      let _ = unsafe { PostMessageW(Some(hwnd(self.wake)), WM_APP, WPARAM(0), LPARAM(0)) };
    }
  }

  #[cfg(test)]
  pub fn quiet() -> (Post<M>, std::sync::mpsc::Receiver<M>) {
    let (tx, rx) = std::sync::mpsc::channel();
    (Post { tx, wake: 0 }, rx)
  }
}

pub enum On {
  Move((f32, f32)),
  Leave,
  Down(Button, u32),
  Up(Button),
  Lost,
  Wheel(f32),
  Key(Chord),
  Char(char),
  Size,
  Moved,
  Front(bool),
  Dirty,
  Close,
}

pub struct Desk {
  pub push: fn(isize, On),
  pub part: fn(isize, (f32, f32)) -> Option<u32>,
  pub turn: fn(),
  pub least: fn(f32) -> (f32, f32),
}

pub fn queue<E>(q: &mut VecDeque<E>, e: E, moved: fn(&E) -> Option<isize>) {
  if moved(&e).is_some() && q.back().and_then(moved) == moved(&e) {
    q.pop_back();
  }
  q.push_back(e);
}

pub fn hwnd(id: isize) -> HWND {
  HWND(id as _)
}

fn held(k: VIRTUAL_KEY) -> bool {
  unsafe { GetKeyState(k.0 as i32) < 0 }
}

pub fn mods() -> (bool, bool, bool) {
  (held(VK_CONTROL), held(VK_SHIFT), held(VK_MENU))
}

pub fn point(l: LPARAM) -> (f32, f32) {
  ((l.0 & 0xffff) as i16 as f32, (l.0 >> 16 & 0xffff) as i16 as f32)
}

pub fn client(w: HWND, l: LPARAM) -> (f32, f32) {
  let p = point(l);
  let mut p = POINT { x: p.0 as i32, y: p.1 as i32 };
  let _ = unsafe { ScreenToClient(w, &mut p) };
  (p.x as f32, p.y as f32)
}

pub fn track(w: HWND, flags: TRACKMOUSEEVENT_FLAGS) {
  let mut t = TRACKMOUSEEVENT { cbSize: size_of::<TRACKMOUSEEVENT>() as u32, dwFlags: flags, hwndTrack: w, dwHoverTime: 0 };
  let _ = unsafe { TrackMouseEvent(&mut t) };
}

pub fn notches(a: WPARAM) -> f32 {
  (a.0 >> 16 & 0xffff) as i16 as f32 / 120.0
}

pub fn letter(unit: u16) -> Option<char> {
  match unit {
    0xd800..0xdc00 => {
      HALF.set(unit);
      None
    }
    0xdc00..0xe000 => char::decode_utf16([HALF.replace(0), unit]).next().and_then(Result::ok),
    u => char::from_u32(u as u32),
  }
}

pub fn cursor(c: PCWSTR) {
  CURSOR.set(c);
}

fn caption(hit: u32) -> bool {
  matches!(hit, HTMINBUTTON | HTMAXBUTTON | HTCLOSE)
}

fn frame_of(w: HWND) -> i32 {
  unsafe {
    let dpi = GetDpiForWindow(w).max(96);
    GetSystemMetricsForDpi(SM_CYSIZEFRAME, dpi) + GetSystemMetricsForDpi(SM_CXPADDEDBORDER, dpi)
  }
}

pub unsafe fn sheet_proc(d: &Desk, w: HWND, m: u32, a: WPARAM, l: LPARAM) -> LRESULT {
  let id = w.0 as isize;
  let push = |on: On| (d.push)(id, on);
  match m {
    WM_NCCALCSIZE if a.0 != 0 => {
      let p = l.0 as *mut NCCALCSIZE_PARAMS;
      let top = (*p).rgrc[0].top;
      let r = DefWindowProcW(w, m, a, l);
      (*p).rgrc[0].top = top + if IsZoomed(w).as_bool() { frame_of(w) } else { 0 };
      return r;
    }
    WM_NCHITTEST => {
      let r = DefWindowProcW(w, m, a, l);
      if r.0 != HTCLIENT as isize {
        return r;
      }
      let at = client(w, l);
      return LRESULT((d.part)(id, at).unwrap_or(HTCLIENT) as isize);
    }
    WM_NCMOUSEMOVE if caption(a.0 as u32) => {
      track(w, TME_LEAVE | TME_NONCLIENT);
      push(On::Move(client(w, l)));
    }
    WM_NCMOUSEMOVE => {
      push(On::Leave);
      return DefWindowProcW(w, m, a, l);
    }
    WM_NCLBUTTONDOWN | WM_NCLBUTTONDBLCLK if caption(a.0 as u32) => {
      push(On::Move(client(w, l)));
      push(On::Down(Button::Left, 1));
    }
    WM_NCLBUTTONUP if caption(a.0 as u32) => {
      push(On::Move(client(w, l)));
      push(On::Up(Button::Left));
    }
    WM_MOUSEMOVE => {
      track(w, TME_LEAVE);
      push(On::Move(point(l)));
    }
    WM_MOUSELEAVE | WM_NCMOUSELEAVE => push(On::Leave),
    WM_LBUTTONDOWN | WM_LBUTTONDBLCLK => {
      SetCapture(w);
      push(On::Move(point(l)));
      push(On::Down(Button::Left, if m == WM_LBUTTONDBLCLK { 2 } else { 1 }));
    }
    WM_LBUTTONUP => {
      push(On::Move(point(l)));
      push(On::Up(Button::Left));
      let _ = ReleaseCapture();
    }
    WM_MBUTTONDOWN | WM_RBUTTONDOWN => {
      push(On::Move(point(l)));
      push(On::Down(if m == WM_MBUTTONDOWN { Button::Middle } else { Button::Right }, 1));
    }
    WM_MBUTTONUP | WM_RBUTTONUP => {
      push(On::Move(point(l)));
      push(On::Up(if m == WM_MBUTTONUP { Button::Middle } else { Button::Right }));
    }
    WM_CAPTURECHANGED if l.0 != id => push(On::Lost),
    WM_MOUSEWHEEL => {
      push(On::Move(client(w, l)));
      push(On::Wheel(notches(a)));
    }
    WM_KEYDOWN | WM_SYSKEYDOWN if !matches!(VIRTUAL_KEY(a.0 as u16), VK_CONTROL | VK_SHIFT | VK_MENU | VK_LWIN | VK_RWIN) => {
      let (ctrl, shift, alt) = mods();
      let key = a.0 as u16;
      if m == WM_SYSKEYDOWN && (key == VK_F4.0 || key == VK_SPACE.0) {
        return DefWindowProcW(w, m, a, l);
      }
      push(On::Key(Chord { ctrl, shift, alt, key }));
    }
    WM_CHAR => {
      if let Some(c) = letter(a.0 as u16) {
        push(On::Char(c));
      }
    }
    WM_SETCURSOR if l.0 as u32 & 0xffff == HTCLIENT => {
      SetCursor(LoadCursorW(None, CURSOR.get()).ok());
      return LRESULT(1);
    }
    WM_GETMINMAXINFO => {
      let least = (d.least)(scale(w));
      let i = &mut *(l.0 as *mut MINMAXINFO);
      let f = frame_of(w);
      i.ptMinTrackSize = POINT { x: least.0 as i32 + f * 2, y: least.1 as i32 + f };
    }
    WM_SIZE => {
      push(On::Size);
      (d.turn)();
    }
    WM_MOVE => push(On::Moved),
    WM_DPICHANGED => {
      let r = &*(l.0 as *const RECT);
      let _ = SetWindowPos(w, None, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_NOZORDER | SWP_NOACTIVATE);
      push(On::Size);
    }
    WM_ACTIVATE => {
      push(On::Front(a.0 & 0xffff != WA_INACTIVE as usize));
      return DefWindowProcW(w, m, a, l);
    }
    WM_PAINT => {
      let _ = ValidateRect(Some(w), None);
      push(On::Dirty);
    }
    WM_GETOBJECT => return uia::answer(w, a, l).unwrap_or_else(|| DefWindowProcW(w, m, a, l)),
    WM_ERASEBKGND => return LRESULT(1),
    WM_CLOSE => push(On::Close),
    _ => return DefWindowProcW(w, m, a, l),
  }
  LRESULT(0)
}

pub type Proc = unsafe extern "system" fn(HWND, u32, WPARAM, LPARAM) -> LRESULT;

pub fn register(main: &[u16], main_proc: Proc, sheet: PCWSTR, sheet_proc: Proc) {
  unsafe {
    let me = GetModuleHandleW(None).unwrap_or_default();
    let icon = LoadIconW(Some(me.into()), PCWSTR(1 as _)).unwrap_or_default();
    RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(main_proc), hInstance: me.into(), lpszClassName: pcw(main), ..Default::default() });
    RegisterClassW(&WNDCLASSW { style: CS_DBLCLKS, lpfnWndProc: Some(sheet_proc), hInstance: me.into(), hIcon: icon, lpszClassName: sheet, ..Default::default() });
  }
}

pub fn make(class: PCWSTR, title: PCWSTR) -> Option<HWND> {
  unsafe {
    let me = GetModuleHandleW(None).unwrap_or_default();
    CreateWindowExW(WS_EX_NOREDIRECTIONBITMAP, class, title, WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT, CW_USEDEFAULT, CW_USEDEFAULT, None, None, Some(me.into()), None).ok()
  }
}

pub fn lay(w: HWND, r: RECT) {
  let mut p = WINDOWPLACEMENT { length: size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
  unsafe {
    let _ = GetWindowPlacement(w, &mut p);
    (p.showCmd, p.rcNormalPosition) = (SW_HIDE.0 as u32, r);
    let _ = SetWindowPlacement(w, &p);
  }
}

pub fn laid(w: HWND) -> Option<[i32; 4]> {
  let mut p = WINDOWPLACEMENT { length: size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
  unsafe { GetWindowPlacement(w, &mut p) }.ok()?;
  let r = p.rcNormalPosition;
  Some([r.left, r.top, r.right, r.bottom])
}

pub fn scale(w: HWND) -> f32 {
  unsafe { GetDpiForWindow(w) }.max(96) as f32 / 96.0
}

pub fn minimize(w: HWND) {
  let _ = unsafe { ShowWindow(w, SW_MINIMIZE) };
}

pub fn maximize(w: HWND) {
  let _ = unsafe { ShowWindow(w, if IsZoomed(w).as_bool() { SW_RESTORE } else { SW_MAXIMIZE }) };
}

pub fn flash(w: HWND) {
  let f = FLASHWINFO { cbSize: size_of::<FLASHWINFO>() as u32, hwnd: w, dwFlags: FLASHW_TRAY | FLASHW_TIMERNOFG, uCount: 3, ..Default::default() };
  let _ = unsafe { FlashWindowEx(&f) };
}

pub fn front(w: HWND) {
  unsafe {
    if !SetForegroundWindow(w).as_bool() {
      crate::sys::windows::unlock_focus();
      let _ = SetForegroundWindow(w);
    }
  }
}

pub fn wheel_lines() -> u32 {
  let mut lines = 3u32;
  let _ = unsafe { SystemParametersInfoW(SPI_GETWHEELSCROLLLINES, 0, Some(&mut lines as *mut _ as _), Default::default()) };
  lines.clamp(1, 20)
}

pub fn dress(w: HWND, dark: bool) {
  let on = windows::core::BOOL::from(dark);
  let _ = unsafe { DwmSetWindowAttribute(w, DWMWA_USE_IMMERSIVE_DARK_MODE, &on as *const _ as _, size_of_val(&on) as u32) };
}

pub fn place(kept: Option<[i32; 4]>, last: Option<[i32; 4]>, beside: bool) -> RECT {
  let of = |r: [i32; 4]| RECT { left: r[0], top: r[1], right: r[2], bottom: r[3] };
  let k = unsafe { GetDpiForSystem() }.max(96) as f32 / 96.0;
  let mut r = kept.or(last).map(of).filter(|r| r.right - r.left > 100 && r.bottom - r.top > 100 && !unsafe { MonitorFromRect(r, MONITOR_DEFAULTTONULL) }.is_invalid());
  if let Some(r) = r.as_mut().filter(|_| beside) {
    let by = (32.0 * k) as i32;
    (r.left, r.top, r.right, r.bottom) = (r.left + by, r.top + by, r.right + by, r.bottom + by);
  }
  let near = r.unwrap_or_default();
  let mut i = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
  let _ = unsafe { GetMonitorInfoW(MonitorFromRect(&near, MONITOR_DEFAULTTONEAREST), &mut i) };
  let area = i.rcWork;
  let (aw, ah) = (area.right - area.left, area.bottom - area.top);
  match r {
    Some(r) => {
      let (w, h) = ((r.right - r.left).min(aw), (r.bottom - r.top).min(ah));
      let (x, y) = (r.left.clamp(area.left - w / 2, area.right - w / 2), r.top.clamp(area.top, (area.bottom - 64).max(area.top)));
      RECT { left: x, top: y, right: x + w, bottom: y + h }
    }
    None => {
      let (w, h) = (((FIRST.0 * k) as i32).min(aw), ((FIRST.1 * k) as i32).min(ah));
      let (x, y) = (area.left + (aw - w) / 2, area.top + (ah - h) / 2);
      RECT { left: x, top: y, right: x + w, bottom: y + h }
    }
  }
}

pub fn pump(ms: u32) {
  unsafe {
    MsgWaitForMultipleObjectsEx(None, ms, QS_ALLINPUT, MWMO_INPUTAVAILABLE);
    let mut m = MSG::default();
    while PeekMessageW(&mut m, None, 0, 0, PM_REMOVE).as_bool() {
      let _ = TranslateMessage(&m);
      DispatchMessageW(&m);
    }
  }
}

pub fn rest(wait: Option<Duration>) {
  pump(wait.map_or(u32::MAX, |d| if d.is_zero() { 0 } else { (d.as_millis() as u32).saturating_add(1) }));
}

pub fn accent() -> crate::theme::Color {
  let v: Option<u32> = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER).open_subkey("Software\\Microsoft\\Windows\\DWM").ok().and_then(|k| k.get_value("AccentColor").ok());
  hex(v.map(|c| (c & 0xff) << 16 | c & 0xff00 | c >> 16 & 0xff).unwrap_or(0x0078d4))
}

pub fn look(tone: Tone, which: &str, style: &Style) -> (Theme, bool) {
  let light: Option<u32> = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER).open_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize").ok().and_then(|k| k.get_value(which).ok());
  let dark = match tone {
    Tone::System => light != Some(1),
    Tone::Dark => true,
    Tone::Light => false,
  };
  let mut h = HIGHCONTRASTW { cbSize: size_of::<HIGHCONTRASTW>() as u32, ..Default::default() };
  let mut moves = windows::core::BOOL(1);
  unsafe {
    let _ = SystemParametersInfoW(SPI_GETHIGHCONTRAST, h.cbSize, Some(&mut h as *mut _ as _), Default::default());
    let _ = SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, Some(&mut moves as *mut _ as _), Default::default());
  }
  let contrast = h.dwFlags.contains(HCF_HIGHCONTRASTON);
  let dark = if contrast { let c = unsafe { GetSysColor(COLOR_WINDOW) }; c & 0xff < 128 } else { dark };
  (Theme::new(dark, contrast, accent()).styled(style), !moves.as_bool())
}

pub fn edit_key(window: HWND, e: &mut Edit, key: VIRTUAL_KEY, ctrl: bool, shift: bool) -> bool {
  match key {
    VK_LEFT => e.go(if ctrl { Move::WordLeft } else { Move::Left }, shift),
    VK_RIGHT => e.go(if ctrl { Move::WordRight } else { Move::Right }, shift),
    VK_HOME => e.go(Move::Home, shift),
    VK_END => e.go(Move::End, shift),
    VK_A if ctrl => e.all(),
    VK_BACK => {
      e.delete(if ctrl { Move::WordLeft } else { Move::Left });
      return true;
    }
    VK_DELETE => {
      e.delete(if ctrl { Move::WordRight } else { Move::Right });
      return true;
    }
    VK_C | VK_X if ctrl && !e.picked().is_empty() => {
      if clip::write_text(window, e.picked_text()) && key == VK_X {
        e.insert("");
        return true;
      }
    }
    VK_V if ctrl => {
      if let Some((clip::Got::Text(t), _)) = clip::read(window) {
        e.insert(&t);
        return true;
      }
    }
    _ => {}
  }
  false
}
