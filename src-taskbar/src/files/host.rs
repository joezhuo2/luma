use super::archive;
use super::act::{self, Chord, Cmd, Do, Field};
use super::app::{App, Band, Incoming, Over, Shift, Want, Win};
use super::drag::{self, Hover, How};
use super::flow::Step;
use super::icons::Icons;
use super::ipc;
use super::look::{COLUMN_LEAST, COLUMN_MOST};
use super::paths;
use super::peek::Pull;
use super::place::Place;
use super::sheet::{key_of, Sheet, PLACE};
use super::store::{KeptWindow, SETTINGS};
use super::views;
use super::work::{self, Msg, Post};
use crate::act::Act;
use crate::canvas::{pcw, Gpu};
use crate::config;
use crate::keys;
use crate::run::{edit_key, look, point};
use crate::theme::Theme;
use crate::ui::*;
use crate::uia;
use std::cell::{Cell, RefCell};
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Receiver};
use std::time::{Duration, Instant};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Dwm::*;
use windows::Win32::Graphics::Gdi::{ClientToScreen, GetMonitorInfoW, MonitorFromRect, ScreenToClient, ValidateRect, MONITORINFO, MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTONULL};
use windows::Win32::System::DataExchange::AddClipboardFormatListener;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::ProcessStatus::EmptyWorkingSet;
use windows::Win32::System::Threading::GetCurrentProcess;
use windows::Win32::UI::Controls::WM_MOUSELEAVE;
use windows::Win32::UI::HiDpi::{GetDpiForSystem, GetDpiForWindow, GetSystemMetricsForDpi};
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::*;

const SHEET: PCWSTR = w!("LunaFilesWindow");
const APPS_TONE: &str = "AppsUseLightTheme";
const BLINK: Duration = Duration::from_millis(530);
const FAR: f32 = 6.0;
const FIRST_WINDOW: Duration = Duration::from_secs(10);
const FIRST: (f32, f32) = (1080.0, 700.0);
const TAB_OPENS: Duration = Duration::from_millis(600);

#[derive(Clone, Copy, Debug, PartialEq)]
enum Button {
  Left,
  Middle,
  Right,
}

enum Ev {
  Move(isize, (f32, f32)),
  Leave(isize),
  Down(isize, Button, u32),
  Up(isize, Button),
  Lost(isize),
  Wheel(isize, f32),
  Key(isize, Chord),
  Char(isize, char),
  Cmd(isize, Cmd),
  Size(isize),
  Moved(isize),
  Front(isize, bool),
  Dirty(isize),
  Theme,
  Copied,
  Drives,
  Names,
  Press(isize, String),
  Close(isize),
  Quit,
}

thread_local! {
  static EVENTS: RefCell<VecDeque<Ev>> = const { RefCell::new(VecDeque::new()) };
  static HOST: RefCell<Option<Host>> = const { RefCell::new(None) };
  static CURSOR: Cell<PCWSTR> = const { Cell::new(IDC_ARROW) };
  static HALF: Cell<u16> = const { Cell::new(0) };
}

fn push(e: Ev) {
  EVENTS.with_borrow_mut(|q| {
    if let (Ev::Move(w, _), Some(Ev::Move(o, _))) = (&e, q.back()) {
      if w == o {
        q.pop_back();
      }
    }
    q.push_back(e);
  });
}

fn with<T>(f: impl FnOnce(&mut Host) -> T) -> Option<T> {
  HOST.with(|h| h.try_borrow_mut().ok().and_then(|mut h| h.as_mut().map(f)))
}

fn held(k: VIRTUAL_KEY) -> bool {
  unsafe { GetKeyState(k.0 as i32) < 0 }
}

pub fn mods() -> (bool, bool, bool) {
  (held(VK_CONTROL), held(VK_SHIFT), held(VK_MENU))
}

fn hwnd(id: isize) -> HWND {
  HWND(id as _)
}

unsafe extern "system" fn main_proc(w: HWND, m: u32, a: WPARAM, l: LPARAM) -> LRESULT {
  match m {
    WM_COPYDATA => {
      let done = ipc::received(l).and_then(|(what, text)| with(|h| match what {
        ipc::OPEN => h.open_from(&text),
        ipc::SHOW => h.show_from(&text),
        _ => h.adopt(text.parse().ok()),
      }));
      turn();
      return LRESULT(done.unwrap_or(false) as isize);
    }
    WM_CLIPBOARDUPDATE => push(Ev::Copied),
    WM_DEVICECHANGE => match a.0 as u32 {
      DBT_DEVICEQUERYREMOVE => {
        let h = (l.0 as *const DEV_BROADCAST_HANDLE).as_ref().filter(|h| h.dbch_devicetype == DBT_DEVTYP_HANDLE.0).map_or(0, |h| h.dbch_handle.0 as isize);
        with(|x| x.a.removed(h));
        return LRESULT(1);
      }
      DBT_DEVICEARRIVAL | DBT_DEVICEREMOVECOMPLETE => push(Ev::Drives),
      _ => {}
    },
    WM_SETTINGCHANGE | WM_THEMECHANGED | WM_SYSCOLORCHANGE => push(Ev::Theme),
    WM_CLOSE => push(Ev::Quit),
    WM_ENDSESSION if a.0 != 0 => {
      with(|h| h.leave());
    }
    _ => return DefWindowProcW(w, m, a, l),
  }
  LRESULT(0)
}

pub fn caption(hit: u32) -> bool {
  matches!(hit, HTMINBUTTON | HTMAXBUTTON | HTCLOSE)
}

pub fn frame_of(w: HWND) -> i32 {
  unsafe {
    let dpi = GetDpiForWindow(w).max(96);
    GetSystemMetricsForDpi(SM_CYSIZEFRAME, dpi) + GetSystemMetricsForDpi(SM_CXPADDEDBORDER, dpi)
  }
}

unsafe extern "system" fn sheet_proc(w: HWND, m: u32, a: WPARAM, l: LPARAM) -> LRESULT {
  let id = w.0 as isize;
  let client = |l: LPARAM| {
    let p = point(l);
    let mut p = POINT { x: p.0 as i32, y: p.1 as i32 };
    let _ = ScreenToClient(w, &mut p);
    (p.x as f32, p.y as f32)
  };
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
      let at = client(l);
      return LRESULT(with(|h| h.part(id, at)).unwrap_or(HTCLIENT) as isize);
    }
    WM_NCMOUSEMOVE if caption(a.0 as u32) => {
      let mut t = TRACKMOUSEEVENT { cbSize: size_of::<TRACKMOUSEEVENT>() as u32, dwFlags: TME_LEAVE | TME_NONCLIENT, hwndTrack: w, dwHoverTime: 0 };
      let _ = TrackMouseEvent(&mut t);
      push(Ev::Move(id, client(l)));
    }
    WM_NCMOUSEMOVE => {
      push(Ev::Leave(id));
      return DefWindowProcW(w, m, a, l);
    }
    WM_NCLBUTTONDOWN | WM_NCLBUTTONDBLCLK if caption(a.0 as u32) => {
      push(Ev::Move(id, client(l)));
      push(Ev::Down(id, Button::Left, 1));
    }
    WM_NCLBUTTONUP if caption(a.0 as u32) => {
      push(Ev::Move(id, client(l)));
      push(Ev::Up(id, Button::Left));
    }
    WM_MOUSEMOVE => {
      let mut t = TRACKMOUSEEVENT { cbSize: size_of::<TRACKMOUSEEVENT>() as u32, dwFlags: TME_LEAVE, hwndTrack: w, dwHoverTime: 0 };
      let _ = TrackMouseEvent(&mut t);
      push(Ev::Move(id, point(l)));
    }
    WM_MOUSELEAVE | WM_NCMOUSELEAVE => push(Ev::Leave(id)),
    WM_LBUTTONDOWN | WM_LBUTTONDBLCLK => {
      SetCapture(w);
      push(Ev::Move(id, point(l)));
      push(Ev::Down(id, Button::Left, if m == WM_LBUTTONDBLCLK { 2 } else { 1 }));
    }
    WM_LBUTTONUP => {
      push(Ev::Move(id, point(l)));
      push(Ev::Up(id, Button::Left));
      let _ = ReleaseCapture();
    }
    WM_MBUTTONDOWN | WM_RBUTTONDOWN => {
      push(Ev::Move(id, point(l)));
      push(Ev::Down(id, if m == WM_MBUTTONDOWN { Button::Middle } else { Button::Right }, 1));
    }
    WM_MBUTTONUP | WM_RBUTTONUP => {
      push(Ev::Move(id, point(l)));
      push(Ev::Up(id, if m == WM_MBUTTONUP { Button::Middle } else { Button::Right }));
    }
    WM_CAPTURECHANGED if l.0 != id => push(Ev::Lost(id)),
    WM_XBUTTONUP => {
      push(Ev::Cmd(id, if a.0 >> 16 & 1 != 0 { Cmd::Back } else { Cmd::Forward }));
      return LRESULT(1);
    }
    WM_MOUSEWHEEL => {
      push(Ev::Move(id, client(l)));
      push(Ev::Wheel(id, (a.0 >> 16 & 0xffff) as i16 as f32 / 120.0));
    }
    WM_KEYDOWN | WM_SYSKEYDOWN if !matches!(VIRTUAL_KEY(a.0 as u16), VK_CONTROL | VK_SHIFT | VK_MENU | VK_LWIN | VK_RWIN) => {
      let (ctrl, shift, alt) = mods();
      let key = a.0 as u16;
      if key == VK_SPACE.0 && l.0 >> 30 & 1 == 1 {
        return LRESULT(0);
      }
      if m == WM_SYSKEYDOWN && (key == VK_F4.0 || key == VK_SPACE.0) {
        return DefWindowProcW(w, m, a, l);
      }
      push(Ev::Key(id, Chord { ctrl, shift, alt, key }));
    }
    WM_SYSCHAR if a.0 as u16 != VK_SPACE.0 => {}
    WM_CHAR => {
      let unit = a.0 as u16;
      let c = match unit {
        0xd800..0xdc00 => {
          HALF.set(unit);
          None
        }
        0xdc00..0xe000 => char::decode_utf16([HALF.replace(0), unit]).next().and_then(Result::ok),
        u => char::from_u32(u as u32),
      };
      if let Some(c) = c.filter(|c| !c.is_control()) {
        push(Ev::Char(id, c));
      }
    }
    WM_SETCURSOR if l.0 as u32 & 0xffff == HTCLIENT => {
      SetCursor(LoadCursorW(None, CURSOR.get()).ok());
      return LRESULT(1);
    }
    WM_GETMINMAXINFO => {
      let k = GetDpiForWindow(w).max(96) as f32 / 96.0;
      let i = &mut *(l.0 as *mut MINMAXINFO);
      let f = frame_of(w);
      i.ptMinTrackSize = POINT { x: (views::LEAST.0 * k) as i32 + f * 2, y: (views::LEAST.1 * k) as i32 + f };
    }
    WM_SIZE => {
      push(Ev::Size(id));
      turn();
    }
    WM_MOVE => push(Ev::Moved(id)),
    WM_DPICHANGED => {
      let r = &*(l.0 as *const RECT);
      let _ = SetWindowPos(w, None, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_NOZORDER | SWP_NOACTIVATE);
      push(Ev::Size(id));
    }
    WM_ACTIVATE => {
      push(Ev::Front(id, a.0 & 0xffff != WA_INACTIVE as usize));
      return DefWindowProcW(w, m, a, l);
    }
    WM_PAINT => {
      let _ = ValidateRect(Some(w), None);
      push(Ev::Dirty(id));
    }
    WM_GETOBJECT => return uia::answer(w, a, l).unwrap_or_else(|| DefWindowProcW(w, m, a, l)),
    WM_ERASEBKGND => return LRESULT(1),
    WM_CLOSE => push(Ev::Close(id)),
    _ => return DefWindowProcW(w, m, a, l),
  }
  LRESULT(0)
}

struct Press {
  id: isize,
  key: String,
  act: Act,
  from: (f32, f32),
  button: Button,
  only: Option<(u64, u32)>,
}

pub struct Host {
  a: App,
  rx: Receiver<Msg>,
  gpu: Option<Gpu>,
  sheets: Vec<Sheet>,
  theme: Theme,
  reduced: bool,
  blink: Instant,
  pressed: Option<Press>,
  hover_tab: Option<(usize, Instant)>,
  carried: Option<(Vec<PathBuf>, bool)>,
  drag_out: Option<(isize, Vec<PathBuf>)>,
  luna: Option<u32>,
  took: bool,
  quit: bool,
  rested: bool,
  waiting: Option<Instant>,
}

fn register() {
  unsafe {
    let me = GetModuleHandleW(None).unwrap_or_default();
    let icon = LoadIconW(Some(me.into()), PCWSTR(1 as _)).unwrap_or_default();
    let class = ipc::class();
    RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(main_proc), hInstance: me.into(), lpszClassName: pcw(&class), ..Default::default() });
    RegisterClassW(&WNDCLASSW { style: CS_DBLCLKS, lpfnWndProc: Some(sheet_proc), hInstance: me.into(), hIcon: icon, lpszClassName: SHEET, ..Default::default() });
  }
}

fn turn_folders(on: bool) -> bool {
  ipc::testing() || ipc::takeover().zip(std::env::current_exe().ok()).is_some_and(|(t, exe)| if on { t.take(&exe) } else { t.give_back() }.is_ok() && t.on(&exe) == on)
}

impl Host {
  fn new(luna: Option<u32>) -> windows::core::Result<Host> {
    register();
    uia::tell(|a| match a {
      uia::Asked::Names => push(Ev::Names),
      uia::Asked::Press(w, key) => push(Ev::Press(w, key)),
    });
    let class = ipc::class();
    let main = unsafe { CreateWindowExW(WS_EX_TOOLWINDOW, pcw(&class), w!("Luna Files"), WS_POPUP, 0, 0, 0, 0, None, None, Some(GetModuleHandleW(None)?.into()), None)? };
    let _ = unsafe { AddClipboardFormatListener(main) };
    let (tx, rx) = channel();
    let post = Post { tx, wake: main.0 as isize };
    let dir = config::dir();
    let _ = std::fs::create_dir_all(&dir);
    let _ = std::fs::create_dir_all(config::cache_dir());
    let told = post.clone();
    crate::sys::watch::folder(&dir, move |names| {
      if names.is_empty() || names.iter().any(|n| n.eq_ignore_ascii_case(SETTINGS)) {
        told.send(Msg::Settings);
      }
    });
    let mut a = App::new(post.clone(), dir, Icons::start(&post), true);
    a.know(super::drives::known(), super::drives::clouds(), super::drives::linux());
    work::places(&post);
    crate::sys::worker("sweep", || archive::sweep(archive::OLD, true));
    crate::canvas::use_fonts(&a.set.style.font, "");
    let (theme, reduced) = look(a.set.tone, APPS_TONE, &a.set.style);
    let mut h = Host { a, rx, gpu: None, sheets: vec![], theme, reduced, blink: Instant::now(), pressed: None, hover_tab: None, carried: None, drag_out: None, luna: None, took: false, quit: false, rested: false, waiting: Some(Instant::now() + FIRST_WINDOW) };
    if luna.is_some() {
      h.gpu = Gpu::new().ok();
      h.adopt(luna);
    }
    Ok(h)
  }

  fn adopt(&mut self, luna: Option<u32>) -> bool {
    let Some(pid) = luna else { return false };
    (self.luna, self.waiting) = (Some(pid), None);
    let post = self.a.post.clone();
    let _ = std::thread::Builder::new().name("luna".into()).stack_size(64 << 10).spawn(move || {
      ipc::wait_for(pid);
      post.send(Msg::LunaLeft);
    });
    self.settle();
    true
  }

  fn kept(&self) -> bool {
    self.luna.is_some() && self.a.set.enabled
  }

  fn settle(&mut self) {
    self.luna = self.luna.filter(|p| alive(*p));
    let want = self.kept();
    if want != self.took {
      if turn_folders(want) {
        self.took = want;
      } else {
        eprintln!("the folder setting could not be changed");
      }
      self.win_e(want);
    }
    crate::canvas::use_fonts(&self.a.set.style.font, "");
    if let Some(g) = &mut self.gpu {
      g.dress();
    }
    let (theme, reduced) = look(self.a.set.tone, APPS_TONE, &self.a.set.style);
    (self.theme, self.reduced) = (theme, reduced);
    self.sheets.iter_mut().for_each(|s| {
      s.dirty = true;
      dress(s.w, theme.dark);
    });
  }

  fn win_e(&self, on: bool) {
    static STARTED: std::sync::Once = std::sync::Once::new();
    if on && !ipc::testing() {
      let post = self.a.post.clone();
      STARTED.call_once(|| keys::start(move |_| post.send(Msg::Open(None))));
    }
    keys::take(keys::Taken { files: on && !ipc::testing(), ..Default::default() });
  }

  fn leave(&mut self) {
    keys::take(Default::default());
    self.a.save();
    for wait in [0, 50, 200] {
      std::thread::sleep(Duration::from_millis(wait));
      if turn_folders(false) {
        self.took = false;
        break;
      }
    }
  }

  fn at(&self, id: isize) -> Option<(usize, usize)> {
    Some((self.a.win(id)?, self.sheets.iter().position(|s| s.w.0 as isize == id)?))
  }

  fn open_from(&mut self, path: &str) -> bool {
    self.a.on(Msg::Open((!path.is_empty()).then(|| path.into())));
    let had = self.sheets.len();
    self.wants();
    self.frame();
    self.sheets.len() > had
  }

  fn show_from(&mut self, file: &str) -> bool {
    let file = Path::new(file);
    let (Some(dir), Some(name)) = (file.parent(), file.file_name()) else { return false };
    if !self.open_from(&dir.to_string_lossy()) {
      return false;
    }
    if let Some(w) = self.a.wins.last_mut() {
      w.book.pane_mut().reveal = vec![name.to_string_lossy().into_owned()];
    }
    true
  }

  fn open_window(&mut self, k: KeptWindow) -> bool {
    let scale = |w: HWND| unsafe { GetDpiForWindow(w) }.max(96) as f32 / 96.0;
    let made = unsafe {
      let me = GetModuleHandleW(None).unwrap_or_default();
      CreateWindowExW(WS_EX_NOREDIRECTIONBITMAP, SHEET, w!("Luna Files"), WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT, CW_USEDEFAULT, CW_USEDEFAULT, None, None, Some(me.into()), None)
    };
    let Ok(w) = made else { return false };
    let last = self.a.wins.last().and_then(|w| w.place).or_else(|| self.a.state.windows.last().and_then(|w| w.place));
    let r = place(k.place, last, k.place.is_none() && !self.a.wins.is_empty());
    let max = k.max || k.place.is_none() && self.a.wins.is_empty() && self.a.state.windows.last().is_some_and(|w| w.max);
    unsafe {
      let mut p = WINDOWPLACEMENT { length: size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
      let _ = GetWindowPlacement(w, &mut p);
      p.showCmd = SW_HIDE.0 as u32;
      p.rcNormalPosition = r;
      let _ = SetWindowPlacement(w, &p);
    }
    dress(w, self.theme.dark);
    let id = w.0 as isize;
    drag::accept(w, move |h| hovered(id, h));
    let mut win = Win::new(id);
    (win.max, win.place) = (max, k.place);
    self.a.wins.push(win);
    let i = self.a.wins.len() - 1;
    self.a.open_kept(i, &k.tabs, k.on);
    if self.a.wins[i].book.tabs.is_empty() {
      self.a.new_tab(i, paths::home());
    }
    self.sheets.push(Sheet::new(w, scale(w)));
    self.a.changed();
    self.rested = false;
    self.waiting = None;
    true
  }

  fn show(&mut self, s: usize) {
    let w = self.sheets[s].w;
    self.sheets[s].shown = true;
    let id = w.0 as isize;
    let max = self.a.win(id).is_some_and(|w| self.a.wins[w].max);
    let fade = |off: bool| {
      let off = windows::core::BOOL::from(off);
      let _ = unsafe { DwmSetWindowAttribute(w, DWMWA_TRANSITIONS_FORCEDISABLED, &off as *const _ as _, size_of_val(&off) as u32) };
    };
    fade(true);
    unsafe {
      let _ = ShowWindow(w, if max { SW_SHOWMAXIMIZED } else { SW_SHOWNORMAL });
      fade(false);
      if !SetForegroundWindow(w).as_bool() {
        crate::sys::windows::unlock_focus();
        let _ = SetForegroundWindow(w);
      }
    }
  }

  fn resized(&mut self, id: isize) {
    let Some((w, s)) = self.at(id) else { return };
    let mut r = RECT::default();
    let _ = unsafe { GetClientRect(hwnd(id), &mut r) };
    let sheet = &mut self.sheets[s];
    let small = unsafe { IsIconic(hwnd(id)) }.as_bool();
    self.a.wins[w].low = small;
    if !small {
      sheet.size = (r.right.max(0) as u32, r.bottom.max(0) as u32);
      sheet.scale = unsafe { GetDpiForWindow(hwnd(id)) }.max(96) as f32 / 96.0;
      sheet.dirty = true;
      if sheet.shown {
        self.a.wins[w].max = unsafe { IsZoomed(hwnd(id)) }.as_bool();
      }
    }
    self.moved(id);
  }

  fn moved(&mut self, id: isize) {
    let Some((w, s)) = self.at(id) else { return };
    if !self.sheets[s].shown {
      return;
    }
    let mut p = WINDOWPLACEMENT { length: size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
    if unsafe { GetWindowPlacement(hwnd(id), &mut p) }.is_ok() {
      let r = p.rcNormalPosition;
      let to = Some([r.left, r.top, r.right, r.bottom]);
      if self.a.wins[w].place != to {
        self.a.wins[w].place = to;
        self.a.changed();
      }
    }
  }

  fn part(&self, id: isize, at: (f32, f32)) -> u32 {
    let Some((w, s)) = self.at(id) else { return HTCLIENT };
    let sheet = &self.sheets[s];
    let p = (at.0 / sheet.scale, at.1 / sheet.scale);
    let wide = sheet.area().0;
    if !self.a.wins[w].max && p.1 < 6.0 {
      return if p.0 < 12.0 { HTTOPLEFT } else if p.0 > wide - 12.0 { HTTOPRIGHT } else { HTTOP };
    }
    let hits = || sheet.memory.hits.iter().rev().filter(|h| h.at.has(p));
    if let Some(h) = hits().find(|h| h.key.starts_with("w/cap-")) {
      return match h.key.as_str() {
        "w/cap-min" => HTMINBUTTON,
        "w/cap-max" => HTMAXBUTTON,
        _ => HTCLOSE,
      };
    }
    let free = hits().all(|h| !h.on || h.key == "w/over-ground");
    if p.1 < views::TITLE_BAR && free { HTCAPTION } else { HTCLIENT }
  }

  fn dirty(&mut self, id: isize) {
    if let Some((_, s)) = self.at(id) {
      self.sheets[s].dirty = true;
    }
  }

  fn all_dirty(&mut self) {
    self.sheets.iter_mut().for_each(|s| s.dirty = true);
  }

  fn do_act(&mut self, id: isize, act: Act, key: &str) {
    let Some((w, s)) = self.at(id) else { return };
    let sheet = &mut self.sheets[s];
    sheet.drop_tip();
    sheet.dirty = true;
    let mouse = sheet.memory.mouse.unwrap_or((S24, S24));
    let at = match sheet.memory.hits.iter().find(|h| h.key == key) {
      Some(h) if matches!(act, Act::Files(Do::Views | Do::Sets)) || matches!(act, Act::Files(Do::Sift(_, a)) if a.opens()) => (h.at.x, h.at.b() + S4),
      _ => mouse,
    };
    if let Act::Files(d) = act {
      if let Do::Row(p, i) = d {
        if self.a.is_side(w, p) {
          self.a.cols_step(w, p, Some(i));
          return;
        }
        self.a.wins[w].book.focus(p);
        self.a.wins[w].book.pane_mut().only(i);
        return self.a.open(w);
      }
      self.a.act(w, d, at);
    }
    self.blink = Instant::now();
  }

  fn on_move(&mut self, id: isize, px: (f32, f32)) {
    let Some((w, s)) = self.at(id) else { return };
    let k = self.sheets[s].scale;
    let at = (px.0 / k, px.1 / k);
    self.sheets[s].memory.mouse = Some(at);
    if self.a.wins[w].shift.is_some() {
      return self.shifting(w, s, at);
    }
    if self.a.wins[w].band.is_some() {
      return self.banding(w, s, at);
    }
    if let Some(p) = self.pressed.as_ref().filter(|p| p.id == id && p.button == Button::Left) {
      if (at.0 - p.from.0).abs().max((at.1 - p.from.1).abs()) > FAR && self.pulled(w, s, at) {
        return;
      }
    }
    let hit = self.sheets[s].under(at);
    let cursor = match hit.map(|h| (&h.act, h.role)) {
      Some((_, Role::Field)) => IDC_IBEAM,
      Some((Act::Files(Do::Grab(Shift::Divider | Shift::Side | Shift::Peek | Shift::Width(..))), _)) => IDC_SIZEWE,
      Some((Act::Files(Do::Grab(Shift::Pull(Pull::Text))), _)) => IDC_IBEAM,
      _ => IDC_ARROW,
    };
    CURSOR.set(cursor);
    let key = hit.map(|h| h.key.clone());
    self.sheets[s].hover(key);
  }

  fn pulled(&mut self, w: usize, s: usize, at: (f32, f32)) -> bool {
    let Some(p) = &self.pressed else { return false };
    let (id, from) = (p.id, p.from);
    match &p.act {
      Act::Files(Do::Row(pane, item)) => {
        let (pane, item) = (*pane, *item);
        if self.a.wins[w].book.by_id(pane).is_some_and(|p| p.place.archive().is_some()) {
          self.pressed = None;
          self.sheets[s].memory.down = None;
          self.a.cols_step(w, pane, Some(item));
          self.a.lend(w, super::inside::Then::Drag);
          return true;
        }
        let side = self.a.is_side(w, pane);
        let files = self.a.wins[w].book.by_id(pane).filter(|p| p.place != Place::Bin).map(|p| if side { vec![p.path(item)] } else { p.paths() }).unwrap_or_default();
        self.pressed = None;
        self.sheets[s].memory.down = None;
        if !files.is_empty() {
          self.drag_out = Some((id, files));
        }
        true
      }
      Act::Files(Do::Go(path)) if p.key.starts_with("w/crumb") && p.key != "w/crumb-more" => {
        let Some(files) = self.a.pull_crumb(w, path) else { return false };
        self.pressed = None;
        self.sheets[s].memory.down = None;
        if !files.is_empty() {
          self.drag_out = Some((id, files));
        }
        true
      }
      Act::Files(Do::Tab(i)) => {
        let i = *i;
        self.a.act(w, Do::Tab(i), at);
        let x = self.sheets[s].memory.hits.iter().find(|h| h.key == p_key(&self.pressed)).map_or(0.0, |h| h.at.x);
        self.a.wins[w].shift = Some(Shift::Tab(x));
        if let Some(p) = &mut self.pressed {
          p.from.0 = from.0 - x;
        }
        true
      }
      Act::Files(Do::Sort(pane, by)) => {
        let (pane, by) = (*pane, *by);
        let x = self.sheets[s].memory.hits.iter().find(|h| h.key == p_key(&self.pressed)).map_or(0.0, |h| h.at.x);
        self.a.wins[w].shift = Some(Shift::Column(pane, by, x));
        if let Some(p) = &mut self.pressed {
          p.from.0 = from.0 - x;
        }
        true
      }
      _ => self.pull_text(w, s, at),
    }
  }

  fn pull_text(&mut self, w: usize, s: usize, at: (f32, f32)) -> bool {
    match self.pressed.as_ref().map(|p| p.act.clone()) {
      Some(Act::Edit(crate::act::Field::Files(f))) => {
        self.caret_at(w, s, f, at.0, true);
        true
      }
      _ => false,
    }
  }

  fn caret_at(&mut self, w: usize, s: usize, f: Field, x: f32, select: bool) {
    let key = key_of(f);
    let Some(at) = self.sheets[s].memory.hits.iter().find(|h| h.key == key).map(|h| h.at) else { return };
    let Some(gpu) = &self.gpu else { return };
    let start = at.x + S12 + if matches!(f, Field::Jump | Field::Search | Field::Filter) { 22.0 } else { 0.0 };
    let width = at.r() - S12 - start;
    let e = self.a.wins[w].edit(f);
    let (full, before) = (gpu.width(&e.text, BODY), gpu.width(&e.text[..e.caret], BODY));
    let shift = if full <= width { 0.0 } else { (before - width * 0.8).clamp(0.0, full - width + 2.0) };
    let n = gpu.hit_text(&e.text, BODY, x - start + shift);
    e.put(n, select);
    self.awake(s);
  }

  fn awake(&mut self, s: usize) {
    self.blink = Instant::now();
    self.sheets[s].memory.caret_on = true;
    self.sheets[s].dirty = true;
  }

  fn held_tab(&self, w: usize) -> Option<usize> {
    let p = self.pressed.as_ref()?;
    self.a.wins[w].book.tabs.iter().position(|t| p.key == format!("{PLACE}/tab{}", t.id))
  }

  fn landing(&self, w: usize, s: usize, at: (f32, f32), grab: f32) -> Option<(usize, Incoming)> {
    let k = self.sheets[s].scale;
    let mut p = POINT { x: (at.0 * k) as i32, y: (at.1 * k) as i32 };
    let under = unsafe {
      let _ = ClientToScreen(self.sheets[s].w, &mut p);
      WindowFromPoint(p)
    };
    let (to, sheet) = self.at(under.0 as isize).filter(|t| t.0 != w && [w, t.0].iter().all(|i| self.a.wins[*i].over.is_none()))?;
    let _ = unsafe { ScreenToClient(under, &mut p) };
    let k = self.sheets[sheet].scale;
    let title = views::areas(&self.a, to, self.sheets[sheet].area()).title;
    let win = &self.a.wins[to];
    let tab = self.a.wins[w].book.tabs[self.held_tab(w)?].id;
    let (x, at) = views::chrome::land(p.x as f32 / k, grab, title.w, win.book.tabs.len(), win.incoming.map_or(win.book.on, |c| c.at));
    title.has((p.x as f32 / k, p.y as f32 / k)).then_some((to, Incoming { tab, x, at }))
  }

  fn aim(&mut self, to: Option<(usize, Incoming)>) {
    for w in 0..self.a.wins.len() {
      let new = to.filter(|t| t.0 == w).map(|t| t.1);
      if self.a.wins[w].incoming != new {
        self.a.wins[w].incoming = new;
        self.dirty(self.a.wins[w].id);
      }
    }
  }

  fn land_tab(&mut self, w: usize) {
    let Some((to, c)) = self.a.wins.iter().enumerate().find_map(|(i, x)| Some((i, x.incoming?))) else { return };
    let (old, new) = (self.a.wins[w].id, self.a.wins[to].id);
    self.aim(None);
    self.a.give_tab(w, c.tab, to, c.at);
    let _ = unsafe { SetForegroundWindow(hwnd(new)) };
    if self.a.wins[w].book.tabs.is_empty() {
      self.shut(old);
    }
  }

  fn drop_shift(&mut self, w: usize) {
    if let (Some(Shift::Tab(_)), Some(now)) = (self.a.wins[w].shift, self.held_tab(w)) {
      if let Some(Act::Files(Do::Tab(first))) = self.pressed.as_ref().map(|p| &p.act) {
        self.a.wins[w].book.move_tab(now, *first);
        self.a.changed();
      }
    }
    self.a.wins[w].shift = None;
    self.pressed = None;
    self.aim(None);
  }

  fn shifting(&mut self, w: usize, s: usize, at: (f32, f32)) {
    let from = self.pressed.as_ref().map_or((0.0, 0.0), |p| p.from);
    if matches!(self.a.wins[w].shift, Some(Shift::Tab(_))) {
      let to = self.landing(w, s, at, from.0);
      self.aim(to);
      if to.is_some() {
        return;
      }
    }
    let area = views::areas(&self.a, w, self.sheets[s].area());
    let dirty = &mut self.sheets[s].dirty;
    *dirty = true;
    let win = &mut self.a.wins[w];
    match win.shift {
      Some(Shift::Tab(_)) => {
        let x = at.0 - from.0;
        win.shift = Some(Shift::Tab(x));
        let on = win.book.on;
        let to = views::chrome::slot_at(x, area.title.w, win.book.tabs.len(), on, views::chrome::KEEP);
        if to == on {
          return;
        }
        win.book.move_tab(on, to);
        self.a.changed();
      }
      Some(Shift::Divider) => {
        win.book.tab_mut().part = ((at.0 - area.body.x - S4) / (area.body.w - S8).max(1.0)).clamp(0.2, 0.8);
        self.a.changed();
      }
      Some(Shift::Side) => {
        self.a.state.side = at.0.clamp(160.0, 400.0);
        self.a.changed();
      }
      Some(Shift::Peek) => {
        self.a.state.peek = (self.sheets[s].area().0 - S8 - S4 - at.0).clamp(super::peek::LEAST, super::peek::MOST);
        self.a.changed();
      }
      Some(Shift::Pull(Pull::Text)) => {
        if let Some(g) = &self.gpu {
          win.peek.mark_to(g, at);
        }
      }
      Some(Shift::Pull(p)) => {
        let bar = win.peek.bars[(p == Pull::Volume) as usize];
        win.peek.pull(p, (at.0 - bar.x) / bar.w.max(1.0));
      }
      Some(Shift::Width(pane, by)) => {
        let Some(p) = win.book.by_id(pane) else { return };
        let left = p.body.x;
        let cells = p.look.cells(p.body.w - S8);
        let name = cells.iter().position(|c| c.0 == super::list::By::Name).unwrap_or(0);
        let Some(i) = cells.iter().position(|c| c.0 == by) else { return };
        let to = if i > name { left + cells[i].1 + cells[i].2 - at.0 } else { at.0 - left - cells[i].1 };
        let others: f32 = cells.iter().filter(|c| c.0 != by && c.0 != super::list::By::Name).map(|c| c.2).sum();
        let most = COLUMN_MOST.min(p.body.w - S8 - super::look::NAME_LEAST - others).max(COLUMN_LEAST);
        if let Some(c) = p.look.columns.iter_mut().find(|c| c.0 == by) {
          c.1 = to.clamp(COLUMN_LEAST, most);
        }
      }
      Some(Shift::Column(pane, by, _)) => {
        let x = at.0 - from.0;
        win.shift = Some(Shift::Column(pane, by, x));
        let Some(p) = win.book.by_id(pane) else { return };
        let cells = p.look.cells(p.body.w - S8);
        let Some(i) = cells.iter().position(|c| c.0 == by) else { return };
        let mid = x - p.body.x + cells[i].2 / 2.0;
        let to = if i > 0 && mid < cells[i - 1].1 + cells[i - 1].2 / 2.0 { i - 1 } else if i + 1 < cells.len() && mid > cells[i + 1].1 + cells[i + 1].2 / 2.0 { i + 1 } else { return };
        let to = p.look.columns.iter().position(|c| c.0 == cells[to].0).unwrap_or(to);
        p.look.move_column(by, to);
      }
      Some(Shift::Bar(pane)) => {
        let Some(p) = win.book.by_id(pane) else { return };
        let (_, h) = views::list::thumb(p, p.body.h);
        let part = (at.1 - from.1 - p.body.y) as f64 / (p.body.h - h).max(1.0) as f64;
        p.scroll_to(part * (p.flow.full - p.body.h as f64));
        (p.shown, p.last) = (p.scroll, p.scroll);
      }
      None => {}
    }
  }

  fn banding(&mut self, w: usize, s: usize, at: (f32, f32)) {
    let (ctrl, ..) = mods();
    let win = &mut self.a.wins[w];
    let Some(mut b) = win.band.take() else { return };
    if let Some(p) = win.book.by_id(b.pane) {
      if at.1 < p.body.y {
        p.scroll_to(p.scroll - ((p.body.y - at.1) as f64 / 4.0).min(24.0));
      } else if at.1 > p.body.b() {
        p.scroll_to(p.scroll + ((at.1 - p.body.b()) as f64 / 4.0).min(24.0));
      }
      let y = at.1.clamp(p.body.y, p.body.b());
      b.to = ((at.0 - p.body.x) as f64, (y - p.body.y) as f64 + p.shown);
      let rows: Vec<u32> = p.flow.within((b.from.0, b.to.0), (b.from.1, b.to.1)).into_iter().flat_map(|r| p.sorted.rows[r].to_vec()).collect();
      p.picked = b.before.clone();
      for r in &rows {
        p.picked.set(*r, !ctrl || !b.before.has(*r));
      }
      if let Some(l) = rows.last() {
        (p.focus, p.anchor) = (Some(*l), p.anchor.or(rows.first().copied()));
      }
    }
    win.band = Some(b);
    self.sheets[s].dirty = true;
  }

  fn on_down(&mut self, id: isize, b: Button, clicks: u32) {
    let Some((w, s)) = self.at(id) else { return };
    let (ctrl, shift, _) = mods();
    let sheet = &mut self.sheets[s];
    sheet.drop_tip();
    (sheet.dirty, sheet.memory.show_focus) = (true, false);
    let Some(at) = sheet.memory.mouse else { return };
    let hit = sheet.under(at).cloned();
    let key = hit.as_ref().map(|h| h.key.clone()).unwrap_or_default();
    if matches!(self.a.wins[w].over, Some(Over::Menu { .. })) && !key.starts_with("w/menu") {
      self.a.back(w);
      if b == Button::Left {
        self.pressed = None;
        return;
      }
    }
    let own = self.a.wins[w].typing.map(key_of);
    if own.is_some() && self.a.wins[w].over.is_none() && own.as_ref() != Some(&key) && !key.starts_with("w/suggest") && !key.starts_with("w/note") {
      self.a.leave_field(w);
    }
    self.a.wins[w].peek.mark = None;
    let Some(h) = hit else { return };
    self.sheets[s].memory.down = Some(h.key.clone());
    self.sheets[s].memory.focus = None;
    self.pressed = Some(Press { id, key: h.key.clone(), act: h.act.clone(), from: at, button: b, only: None });
    if b == Button::Middle {
      return;
    }
    let again = std::mem::take(&mut self.a.wins[w].book.pane_mut().cols.stepped);
    if again && clicks == 2 && b == Button::Left && matches!(h.act, Act::Files(Do::Row(..) | Do::Ground(_))) {
      self.pressed = None;
      return self.a.open(w);
    }
    match h.act {
      Act::Files(Do::Row(pane, _) | Do::Ground(pane)) if self.a.is_side(w, pane) => self.a.wins[w].book.focus(pane),
      Act::Files(Do::Row(pane, item)) => {
        let win = &mut self.a.wins[w];
        win.book.focus(pane);
        let p = win.book.pane_mut();
        if b == Button::Right {
          return;
        }
        if clicks == 2 && !ctrl && !shift {
          p.only(item);
          self.pressed = None;
          return self.a.open(w);
        }
        if shift {
          p.reach(item, ctrl);
        } else if ctrl {
          let on = !p.picked.has(item);
          p.picked.set(item, on);
          (p.focus, p.anchor) = (Some(item), Some(item));
        } else if p.picked.has(item) {
          p.focus = Some(item);
          if let Some(x) = &mut self.pressed {
            x.only = Some((pane, item));
          }
        } else {
          p.only(item);
        }
      }
      Act::Files(Do::Ground(pane)) if b == Button::Left => {
        let win = &mut self.a.wins[w];
        win.book.focus(pane);
        let p = win.book.pane_mut();
        if !ctrl && !shift {
          p.picked.clear();
        }
        if !p.fresh && at.1 >= p.body.y {
          let from = ((at.0 - p.body.x) as f64, (at.1 - p.body.y) as f64 + p.shown);
          win.band = Some(Band { pane, from, to: from, before: p.picked.clone() });
        }
      }
      Act::Files(Do::Grab(g)) if b == Button::Left => {
        self.a.wins[w].shift = Some(g);
        if let (Shift::Bar(pane), Some(p)) = (g, self.pressed.as_mut()) {
          if let Some(x) = self.a.wins[w].book.by_id(pane) {
            let (y, tall) = views::list::thumb(x, x.body.h);
            let on = at.1 - x.body.y - y;
            p.from.1 = if (0.0..tall).contains(&on) { on } else { tall / 2.0 };
          }
          self.shifting(w, s, at);
        }
        if matches!(g, Shift::Pull(_)) {
          self.shifting(w, s, at);
        }
      }
      Act::Edit(crate::act::Field::Files(f)) if b == Button::Left => {
        self.a.wins[w].typing = Some(f);
        if clicks == 2 {
          self.a.wins[w].edit(f).all();
          return self.awake(s);
        }
        self.caret_at(w, s, f, at.0, shift);
      }
      _ => {}
    }
  }

  fn on_up(&mut self, id: isize, b: Button) {
    let Some((w, s)) = self.at(id) else { return };
    self.sheets[s].memory.down = None;
    self.sheets[s].dirty = true;
    let pressed = self.pressed.take();
    if let Some(g) = self.a.wins[w].shift.take() {
      if matches!(g, Shift::Width(..) | Shift::Column(..)) {
        self.a.keep_look(w);
      }
      return self.land_tab(w);
    }
    if self.a.wins[w].band.take().is_some() {
      return;
    }
    let Some(p) = pressed.filter(|p| p.button == b && p.id == id) else { return };
    let Some(at) = self.sheets[s].memory.mouse else { return };
    let Some(h) = self.sheets[s].under(at).filter(|h| h.key == p.key).cloned() else { return };
    match b {
      Button::Left => match h.act {
        Act::Edit(_) | Act::None => {}
        Act::Files(Do::Row(pane, item)) if self.a.is_side(w, pane) => _ = self.a.cols_step(w, pane, Some(item)),
        Act::Files(Do::Ground(pane)) if self.a.is_side(w, pane) => _ = self.a.cols_step(w, pane, None),
        Act::Files(Do::Row(..)) => {
          if let Some(x) = p.only.and_then(|(pane, i)| Some((self.a.wins[w].book.by_id(pane)?, i))) {
            x.0.only(x.1);
          }
        }
        Act::Files(Do::Ground(_) | Do::Grab(_)) => {}
        act => self.do_act(id, act, &h.key),
      },
      Button::Middle => {
        if let Some(m) = h.middle {
          self.do_act(id, m, &h.key);
        }
      }
      Button::Right => {
        if let Some(m) = h.menu {
          self.do_act(id, m, &h.key);
        }
      }
    }
  }

  fn on_wheel(&mut self, id: isize, by: f32) {
    let Some((w, s)) = self.at(id) else { return };
    let Some(at) = self.sheets[s].memory.mouse else { return };
    if matches!(self.a.wins[w].over, None | Some(Over::Peek)) && self.a.wins[w].peek.wheel(at, by) {
      self.sheets[s].dirty = true;
      return;
    }
    let mut lines = 3u32;
    let _ = unsafe { SystemParametersInfoW(SPI_GETWHEELSCROLLLINES, 0, Some(&mut lines as *mut _ as _), Default::default()) };
    let by = by * lines.clamp(1, 20) as f32 * BUTTON;
    if self.a.wins[w].over.is_none() {
      let tab = self.a.wins[w].book.tab_mut();
      if let Some(p) = tab.panes.iter_mut().find_map(|p| p.under(at)) {
        p.scroll_to(p.scroll - by as f64);
        self.sheets[s].dirty = true;
        return;
      }
    }
    self.sheets[s].scroll_by(at, by);
  }

  fn on_key(&mut self, id: isize, c: Chord) {
    let Some((w, s)) = self.at(id) else { return };
    self.awake(s);
    let key = VIRTUAL_KEY(c.key);
    if key == VK_ESCAPE && matches!(self.a.wins[w].shift, Some(Shift::Tab(_))) {
      self.drop_shift(w);
      let _ = unsafe { ReleaseCapture() };
      return;
    }
    let typing = self.a.wins[w].typing;
    let over = self.a.wins[w].over.is_some();
    if typing.is_none() && self.peek_key(w, s, c) {
      return;
    }
    match key {
      VK_ESCAPE => {
        self.sheets[s].memory.show_focus = false;
        self.sheets[s].memory.focus = None;
        return self.a.back(w);
      }
      VK_TAB if !c.ctrl => {
        if typing == Some(Field::Address) && !self.a.wins[w].found.list.is_empty() {
          return self.a.complete(w);
        }
        if typing == Some(Field::Rename) {
          self.a.finish_rename(w);
          return;
        }
        return self.tab_focus(w, s, c.shift);
      }
      VK_RETURN if !c.ctrl && !c.alt => {
        let m = &self.sheets[s].memory;
        let on = m.focus.as_ref().filter(|_| m.show_focus && typing.is_none()).and_then(|k| m.hits.iter().find(|h| h.key == *k)).map(|h| (h.act.clone(), h.key.clone()));
        if let Some((act, key)) = on {
          return self.do_act(id, act, &key);
        }
        if typing.is_some() || over {
          return self.a.enter_key(w);
        }
      }
      VK_SPACE if typing.is_none() && !c.ctrl => {
        let m = &self.sheets[s].memory;
        let on = m.focus.as_ref().filter(|_| m.show_focus).and_then(|k| m.hits.iter().find(|h| h.key == *k)).map(|h| (h.act.clone(), h.key.clone()));
        if let Some((act, key)) = on {
          return self.do_act(id, act, &key);
        }
      }
      VK_DOWN if !over && matches!(typing, Some(Field::Search | Field::Filter)) => return self.a.into_list(w),
      VK_UP | VK_DOWN if over || matches!(typing, Some(Field::Address | Field::Jump)) => {
        self.a.pick(w, if key == VK_UP { -1 } else { 1 });
        if let Some((list, y, tall)) = views::over::picked(&self.a.wins[w]) {
          if let Some(x) = self.sheets[s].memory.scrolls.get_mut(list) {
            x.to = x.to.min(y).max(y + tall - x.view);
          }
        }
        return;
      }
      _ => {}
    }
    if let Some(f) = typing {
      let app = c.ctrl && matches!(key, VK_T | VK_W | VK_TAB | VK_N | VK_L | VK_P | VK_F) || c.alt || matches!(key, VK_F3 | VK_F5 | VK_F6);
      if !app {
        if edit_key(self.sheets[s].w, self.a.wins[w].edit(f), key, c.ctrl, c.shift) {
          self.a.typed(w, f);
        }
        return;
      }
    }
    if over && !matches!(self.a.wins[w].over, Some(Over::Jump)) {
      return;
    }
    if typing.is_none() && self.steer(w, c) {
      let m = &mut self.sheets[s].memory;
      (m.focus, m.show_focus) = (None, false);
      return uia::focus_moved(self.sheets[s].w);
    }
    if key == VK_APPS || key == VK_F10 && c.shift {
      return self.menu_by_key(w, s);
    }
    if key == VK_OEM_2 && !c.ctrl && !c.alt {
      return;
    }
    if c.ctrl && !c.alt && !c.shift && (VK_1.0..=VK_9.0).contains(&c.key) {
      let i = (c.key - VK_1.0) as usize;
      let n = self.a.wins[w].book.tabs.len();
      return self.a.act(w, Do::Tab(if i == 8 { n - 1 } else { i.min(n - 1) }), (0.0, 0.0));
    }
    if let Some(cmd) = act::pressed(c) {
      self.a.run(w, cmd);
    }
  }

  fn peek_key(&mut self, w: usize, s: usize, c: Chord) -> bool {
    let key = VIRTUAL_KEY(c.key);
    let m = &mut self.sheets[s].memory;
    let on = m.focus.as_ref().filter(|_| m.show_focus).and_then(|k| m.hits.iter().find(|h| h.key == *k)).map(|h| h.act.clone());
    let win = &mut self.a.wins[w];
    if let (Some(Act::Files(Do::Grab(Shift::Pull(p)))), VK_LEFT | VK_RIGHT) = (&on, key) {
      win.peek.nudge(*p, if key == VK_LEFT { -1.0 } else { 1.0 });
      return true;
    }
    if c.ctrl && key == VK_C && !c.shift && !c.alt {
      if let Some(t) = win.peek.marked() {
        if !crate::sys::clip::write_text(hwnd(win.id), &t) {
          win.say("The clipboard is busy. Try again", true, None);
        }
        return true;
      }
    }
    if key == VK_SPACE && win.over.is_none() && !c.ctrl && win.typing_ahead() {
      return true;
    }
    if !matches!(win.over, Some(Over::Peek)) || matches!(key, VK_ESCAPE | VK_TAB | VK_RETURN) || on.is_some() && key == VK_SPACE {
      return false;
    }
    let grid = win.book.pane().look.view == super::look::View::Grid;
    match key {
      VK_SPACE => self.a.back(w),
      _ if win.peek.page_key(m, key) => {}
      VK_LEFT if !grid => _ = self.steer(w, Chord { key: VK_UP.0, ctrl: false, shift: false, alt: false }),
      VK_RIGHT if !grid => _ = self.steer(w, Chord { key: VK_DOWN.0, ctrl: false, shift: false, alt: false }),
      VK_UP | VK_DOWN | VK_LEFT | VK_RIGHT | VK_PRIOR | VK_NEXT | VK_HOME | VK_END => _ = self.steer(w, Chord { ctrl: false, shift: false, alt: false, ..c }),
      _ => {}
    }
    true
  }

  fn menu_by_key(&mut self, w: usize, s: usize) {
    let p = self.a.wins[w].book.pane();
    let k = p.focus.filter(|f| p.picked.has(*f)).map(|f| format!("w/r{}:{f}", p.id));
    let at = k.and_then(|k| self.sheets[s].memory.hits.iter().find(|h| h.key == k)).map_or((p.body.x + S24, p.body.y + S24), |h| (h.at.x + S32, h.at.b()));
    self.a.menu(w, at);
    self.a.pick(w, 1);
  }

  fn steer(&mut self, w: usize, c: Chord) -> bool {
    if c.alt {
      return false;
    }
    let p = self.a.wins[w].book.pane_mut();
    let grid = p.look.view == super::look::View::Grid;
    let cols = p.look.view == super::look::View::Columns && !c.ctrl && !c.shift;
    let step = match VIRTUAL_KEY(c.key) {
      VK_LEFT if cols => {
        self.a.run(w, Cmd::Up);
        return true;
      }
      VK_RIGHT if cols && p.picked.len() > 0 => {
        self.a.cols_in(w);
        return true;
      }
      VK_RIGHT if cols => Step::Down,
      VK_UP => Step::Up,
      VK_DOWN => Step::Down,
      VK_LEFT if grid => Step::Left,
      VK_RIGHT if grid => Step::Right,
      VK_PRIOR if !c.ctrl => Step::PageUp,
      VK_NEXT if !c.ctrl => Step::PageDown,
      VK_HOME => Step::First,
      VK_END => Step::Last,
      VK_SPACE if c.ctrl => {
        if let Some(f) = p.focus.filter(|_| !p.fresh) {
          let on = !p.picked.has(f);
          p.picked.set(f, on);
          p.anchor = Some(f);
        }
        return true;
      }
      _ => return false,
    };
    if p.fresh || p.sorted.rows.is_empty() {
      return true;
    }
    let now = p.focus.and_then(|f| p.row_of(f));
    let to = match now {
      Some(n) => p.flow.go(n, step, p.body.h as f64),
      None => if step == Step::Last { p.sorted.rows.len() - 1 } else { 0 },
    };
    let item = p.sorted.rows[to];
    match (c.shift, c.ctrl) {
      (true, _) => p.reach(item, c.ctrl),
      (_, true) => p.focus = Some(item),
      _ => p.only(item),
    }
    p.show_focus();
    true
  }

  fn tab_focus(&mut self, w: usize, s: usize, back: bool) {
    let over = self.a.wins[w].over.is_some();
    self.a.wins[w].typing = match step_focus(&mut self.sheets[s].memory, over, back) {
      Some(Act::Edit(crate::act::Field::Files(f))) => Some(f),
      _ => None,
    };
    uia::focus_moved(self.sheets[s].w);
  }

  fn on_char(&mut self, id: isize, c: char) {
    let Some((w, s)) = self.at(id) else { return };
    let (ctrl, _, alt) = mods();
    if ctrl != alt {
      return;
    }
    self.awake(s);
    if let Some(f) = self.a.wins[w].typing {
      self.a.wins[w].edit(f).insert(&c.to_string());
      return self.a.typed(w, f);
    }
    if c == '/' && self.a.wins[w].over.is_none() {
      return self.a.run(w, Cmd::Jump);
    }
    self.a.letters(w, c);
  }

  fn on_side(&mut self, w: usize, s: usize, at: (f32, f32), files: &[PathBuf], hit: Option<&crate::ui::Hit>, drop: bool) -> Option<How> {
    let m = &mut self.sheets[s].memory;
    let bar = m.hits.iter().find(|h| h.on && h.key == "w/side-edge").map(|h| h.at).filter(|r| at.0 < r.r() && (r.y..r.b()).contains(&at.1));
    if let Some((r, side)) = bar.zip(m.scrolls.get_mut("w/side")) {
      let by = if at.1 < r.y + S16 { -10.0 } else if at.1 > r.b() - S16 { 10.0 } else { 0.0 };
      if by != 0.0 {
        side.to += by;
        self.sheets[s].dirty = true;
      }
    }
    if self.carried.as_ref().is_none_or(|c| c.0 != files) {
      let binned = |f: &Path| f.components().any(|c| c.as_os_str().eq_ignore_ascii_case("$RECYCLE.BIN"));
      self.carried = Some((files.to_vec(), !files.is_empty() && files.iter().all(|f| !archive::is_lent(f) && !binned(f) && f.is_dir())));
    }
    let folders = self.carried.as_ref().is_some_and(|c| c.1);
    let spot = bar.filter(|_| folders).and_then(|_| super::views::side::pin_spot(&self.a.state.pins, hit, at.1));
    let new = spot.filter(|_| !drop).map(|i| super::app::Pinning { name: super::app::folders_name(files), at: i });
    if self.a.wins[w].pinning != new {
      self.a.wins[w].pinning = new;
      self.sheets[s].dirty = true;
    }
    let i = spot?;
    self.a.wins[w].drop = None;
    self.hover_tab = None;
    self.sheets[s].hover(None);
    if drop {
      self.sheets[s].memory.anims.jump(&format!("w/{}", super::views::side::gap_key(i)), 0.0);
      self.a.pin_at(w, files, i);
      self.sheets[s].dirty = true;
    }
    Some(How::Link)
  }

  fn on_hover(&mut self, id: isize, h: Hover) -> How {
    let Some((w, s)) = self.at(id) else { return How::No };
    let (at, files, keys, drop) = match h {
      Hover::Over(at, f, k) => (at, f, k, false),
      Hover::Drop(at, f, k) => (at, f, k, true),
      Hover::Gone => {
        self.a.wins[w].drop = None;
        self.a.wins[w].pinning = None;
        self.carried = None;
        self.hover_tab = None;
        self.sheets[s].hover(None);
        self.sheets[s].dirty = true;
        return How::No;
      }
    };
    let k = self.sheets[s].scale;
    let at = (at.0 / k, at.1 / k);
    self.sheets[s].memory.mouse = Some(at);
    let hit = self.sheets[s].memory.hits.iter().rev().find(|h| h.on && h.at.has(at) && !matches!(h.act, Act::Files(Do::Unfold(_) | Do::Eject(_)))).cloned();
    if let Some(how) = self.on_side(w, s, at, files, hit.as_ref(), drop) {
      return how;
    }
    let b = &mut self.a.wins[w].book;
    if let Some((id, h)) = hit.as_ref().and_then(|h| if let Act::Files(Do::Go(p)) = &h.act { Some((super::place::tag_in(p)?, h)) } else { None }) {
      self.a.wins[w].drop = None;
      self.sheets[s].hover(Some(h.key.clone()));
      if files.is_empty() || files.iter().any(|f| archive::is_lent(f)) {
        return How::No;
      }
      if drop {
        self.a.tag(files, id, Some(true));
        self.sheets[s].dirty = true;
      }
      return How::Link;
    }
    let to = match hit.as_ref().map(|h| &h.act) {
      Some(Act::Files(Do::Row(p, i))) => b.by_id(*p).filter(|p| p.place.archive().is_none()).and_then(|p| if p.place != Place::Bin && p.list.all[*i as usize].folder() { Some((p.path(*i), true)) } else { Some((p.place.takes_files()?, false)) }),
      Some(Act::Files(Do::Ground(p) | Do::Pane(p))) => b.by_id(*p).and_then(|p| Some((p.place.takes_files()?, false))),
      Some(Act::Files(Do::Go(p))) => Some((p.clone(), true)).filter(|_| archive::first_in(p).is_none() && super::place::tag_in(p).is_none()),
      Some(Act::Files(Do::Tab(i))) => b.tabs.get(*i).and_then(|t| Some((t.panes[t.on].place.takes_files()?, true))),
      _ => None,
    };
    if let Some(Act::Files(Do::Tab(i))) = hit.as_ref().map(|h| &h.act) {
      if self.hover_tab.is_none_or(|h| h.0 != *i) {
        self.hover_tab = Some((*i, Instant::now()));
      } else if self.hover_tab.is_some_and(|h| h.1.elapsed() >= TAB_OPENS) && self.a.wins[w].book.on != *i {
        self.a.act(w, Do::Tab(*i), at);
        self.sheets[s].dirty = true;
      }
    } else {
      self.hover_tab = None;
    }
    if let Some(p) = self.a.wins[w].book.tab_mut().panes.iter_mut().find_map(|p| p.under(at)).filter(|p| p.body.has(at)) {
      let by = if at.1 < p.body.y + S24 { -10.0 } else if at.1 > p.body.b() - S24 { 10.0 } else { 0.0 };
      if by != 0.0 {
        p.scroll_to(p.scroll + by);
        self.sheets[s].dirty = true;
      }
    }
    let (Some((to, own)), Some(h)) = (to, hit) else {
      self.sheets[s].dirty |= self.a.wins[w].drop.take().is_some();
      return How::No;
    };
    let how = drag::how(files, &to, keys);
    let key = match &h.act {
      Act::Files(Do::Row(p, _)) if !own => format!("w/g{p}"),
      _ => h.key.clone(),
    };
    let mark = (how != How::No).then(|| (Do::Go(to.clone()), key.clone()));
    if self.a.wins[w].drop != mark {
      self.a.wins[w].drop = mark;
      self.sheets[s].dirty = true;
    }
    self.sheets[s].hover((how != How::No && own).then_some(key));
    if drop && how != How::No {
      let kind = match how {
        How::Put(k) => Some(k),
        _ => None,
      };
      if let Act::Files(Do::Row(p, _) | Do::Ground(p)) = h.act {
        self.a.wins[w].book.focus(p);
      }
      self.a.put(w, kind, files.to_vec(), to);
    }
    how
  }

  fn event(&mut self, e: Ev) {
    match e {
      Ev::Move(id, at) => self.on_move(id, at),
      Ev::Leave(id) => {
        if let Some((_, s)) = self.at(id).filter(|_| self.pressed.is_none()) {
          self.sheets[s].memory.mouse = None;
          self.sheets[s].hover(None);
        }
      }
      Ev::Down(id, b, n) => self.on_down(id, b, n),
      Ev::Up(id, b) => self.on_up(id, b),
      Ev::Lost(id) => {
        if let Some((w, s)) = self.at(id) {
          self.a.wins[w].band = None;
          self.sheets[s].memory.down = None;
          self.sheets[s].dirty = true;
          self.drop_shift(w);
        }
      }
      Ev::Wheel(id, by) => self.on_wheel(id, by),
      Ev::Key(id, c) => self.on_key(id, c),
      Ev::Char(id, c) => self.on_char(id, c),
      Ev::Cmd(id, c) => {
        if let Some((w, s)) = self.at(id).filter(|x| self.a.wins[x.0].over.is_none()) {
          self.a.run(w, c);
          self.sheets[s].dirty = true;
        }
      }
      Ev::Size(id) => self.resized(id),
      Ev::Moved(id) => self.moved(id),
      Ev::Front(id, on) => {
        if let Some((w, _)) = self.at(id) {
          self.a.wins[w].front = on;
          if on {
            self.a.fronted(w);
            self.a.git_front(w);
          }
          self.dirty(id);
        }
      }
      Ev::Dirty(id) => self.dirty(id),
      Ev::Theme => self.settle(),
      Ev::Copied => {
        if self.a.clipboard_changed() {
          self.all_dirty();
        }
      }
      Ev::Drives => work::drives_again(&self.a.post),
      Ev::Names => self.all_dirty(),
      Ev::Press(id, key) => {
        let hit = self.at(id).and_then(|(_, s)| self.sheets[s].memory.hits.iter().find(|h| h.key == key).cloned());
        match hit.map(|h| h.act) {
          Some(Act::Files(Do::Row(p, i))) => {
            if let Some((w, _)) = self.at(id).filter(|x| self.a.is_side(x.0, p)) {
              self.a.cols_step(w, p, Some(i));
              self.dirty(id);
            } else if let Some((w, _)) = self.at(id) {
              self.a.wins[w].book.focus(p);
              let pane = self.a.wins[w].book.pane_mut();
              if pane.picked.len() == 1 && pane.picked.has(i) { self.a.open(w) } else { pane.only(i) }
              self.dirty(id);
            }
          }
          Some(act) => self.do_act(id, act, &key),
          None => {}
        }
      }
      Ev::Close(id) => self.a.wants.push(Want::Close(id)),
      Ev::Quit => self.quit = true,
    }
  }

  fn shut(&mut self, id: isize) {
    let Some((w, s)) = self.at(id) else { return };
    if self.pressed.as_ref().is_some_and(|p| p.id == id) {
      self.drop_shift(w);
    }
    self.a.close(w);
    let sheet = self.sheets.remove(s);
    if self.sheets.is_empty() && archive::anything_lent() {
      crate::sys::worker("sweep", || archive::sweep(archive::OLD, false));
    }
    self.rested = false;
    unsafe {
      let _ = windows::Win32::System::Ole::RevokeDragDrop(sheet.w);
      let _ = DestroyWindow(sheet.w);
    }
  }

  fn wants(&mut self) {
    while !self.a.wants.is_empty() {
      match self.a.wants.remove(0) {
        Want::Window(k) => _ = self.open_window(k),
        Want::Close(id) => self.shut(id),
        Want::Minimize(id) => _ = unsafe { ShowWindow(hwnd(id), SW_MINIMIZE) },
        Want::Maximize(id) => _ = unsafe { ShowWindow(hwnd(id), if IsZoomed(hwnd(id)).as_bool() { SW_RESTORE } else { SW_MAXIMIZE }) },
        Want::Front(id) => unsafe {
          if GetForegroundWindow() != hwnd(id) {
            let mut f = FLASHWINFO { cbSize: size_of::<FLASHWINFO>() as u32, hwnd: hwnd(id), dwFlags: FLASHW_TRAY | FLASHW_TIMERNOFG, ..Default::default() };
            f.uCount = 3;
            let _ = FlashWindowEx(&f);
          }
        },
        Want::Settings => self.settle(),
        Want::Drag(id, files) => {
          if unsafe { GetAsyncKeyState(VK_LBUTTON.0 as i32) } < 0 {
            self.drag_out = Some((id, files));
          } else if let Some((w, _)) = self.at(id) {
            self.a.wins[w].say("The files are out of the archive now. Drag them again", false, None);
            self.dirty(id);
          }
        }
      }
    }
  }

  fn timers(&mut self) -> Option<Duration> {
    let mut next = vec![];
    if self.a.timers(&mut next) {
      self.all_dirty();
    }
    for s in &mut self.sheets {
      if let Some(t) = s.next_tip() {
        if t <= Duration::from_millis(1) { s.dirty = true } else { next.push(t) }
      }
      let Some(w) = self.a.wins.iter().find(|w| w.id == s.w.0 as isize) else { continue };
      if w.typing.is_some() && w.front {
        let left = BLINK.saturating_sub(self.blink.elapsed());
        if left.is_zero() {
          self.blink = Instant::now();
          s.memory.caret_on ^= true;
          s.dirty = true;
        }
        next.push(if left.is_zero() { BLINK } else { left });
      }
    }
    let banding: Vec<isize> = self.a.wins.iter().filter(|w| w.band.is_some()).map(|w| w.id).collect();
    for id in banding {
      let Some((w, s)) = self.at(id) else { continue };
      let Some(at) = self.sheets[s].memory.mouse else { continue };
      let out = self.a.wins[w].band.as_ref().map(|b| b.pane).and_then(|p| self.a.wins[w].book.by_id(p)).is_some_and(|p| at.1 < p.body.y || at.1 > p.body.b());
      if out {
        self.banding(w, s, at);
      }
    }
    next.into_iter().min()
  }

  fn frame(&mut self) -> bool {
    let mut drew = false;
    let mut again = false;
    for s in 0..self.sheets.len() {
      let id = self.sheets[s].w.0 as isize;
      let Some(w) = self.a.win(id) else { continue };
      if !self.sheets[s].shown {
        self.resized(id);
      } else if !self.sheets[s].dirty || unsafe { IsIconic(hwnd(id)).as_bool() } {
        continue;
      }
      if self.gpu.as_ref().is_none_or(|g| g.lost()) {
        self.sheets.iter_mut().for_each(|s| s.surface = None);
        self.gpu = Gpu::new().ok();
      }
      let Some(gpu) = &self.gpu else { continue };
      if !self.sheets[s].draw(gpu, &mut self.a, w, self.theme, self.reduced) {
        self.sheets[s].surface = None;
        again = true;
      }
      drew = true;
      let title: Vec<u16> = crate::canvas::wide(&format!("{} - Luna Files", self.a.wins[w].book.pane().place.name()));
      if self.a.wins[w].title != title {
        let _ = unsafe { SetWindowTextW(hwnd(id), pcw(&title)) };
        self.a.wins[w].title = title;
      }
      if !self.sheets[s].shown {
        self.show(s);
      }
    }
    if again {
      std::thread::sleep(Duration::from_millis(50));
    }
    if drew {
      self.rested = false;
      let mut places = vec![];
      for s in &self.sheets {
        let mut at = POINT::default();
        let _ = unsafe { ClientToScreen(s.w, &mut at) };
        places.push((s.w, RECT { left: at.x, top: at.y, right: at.x + s.size.0 as i32, bottom: at.y + s.size.1 as i32 }, s.scale, &s.memory));
      }
      uia::keep(places.into_iter());
    }
    drew
  }

  fn step(&mut self) -> Option<Duration> {
    while let Some(e) = EVENTS.with_borrow_mut(|q| q.pop_front()) {
      self.event(e);
    }
    let mut changed = false;
    while let Ok(m) = self.rx.try_recv() {
      let one = if let Msg::Peek(gen, _) = &m { self.a.peek_window(*gen) } else { None };
      match (self.a.on(m), one) {
        (true, Some(id)) => self.dirty(id),
        (on, _) => changed |= on,
      }
    }
    if changed {
      self.all_dirty();
    }
    self.wants();
    let wait = self.timers();
    if self.frame() || !self.a.wants.is_empty() {
      return Some(Duration::ZERO);
    }
    let mut wait = wait;
    if self.sheets.is_empty() && self.a.jobs.is_empty() && !self.kept() && self.a.save_at.is_none() {
      let left = self.waiting.map_or(Duration::ZERO, |t| t.saturating_duration_since(Instant::now()));
      if left.is_zero() {
        self.quit = true;
      }
      wait = Some(wait.map_or(left, |w| w.min(left)));
    }
    if !self.rested && !self.a.peek_playing() {
      self.rested = true;
      if let Some(g) = &self.gpu {
        g.rest();
      }
      if self.sheets.is_empty() {
        self.a.icons.forget();
        self.a.kids.clear();
        self.a.forget_sizes();
        unsafe {
          let _ = EmptyWorkingSet(GetCurrentProcess());
        }
      }
    }
    wait
  }
}

fn p_key(p: &Option<Press>) -> String {
  p.as_ref().map(|p| p.key.clone()).unwrap_or_default()
}

fn alive(pid: u32) -> bool {
  use windows::Win32::System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE};
  unsafe {
    let Ok(p) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) else { return false };
    let there = WaitForSingleObject(p, 0) == WAIT_TIMEOUT;
    let _ = CloseHandle(p);
    there
  }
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

fn hovered(id: isize, h: Hover) -> How {
  let temp = std::env::temp_dir();
  let foreign = !drag::ours() && matches!(&h, Hover::Drop(_, f, _) if f.iter().any(|f| paths::holds(&temp, f)));
  let before = with(|h| h.a.jobs.last().map(|j| j.id));
  let how = with(|x| x.on_hover(id, h)).unwrap_or(How::No);
  turn();
  let job = with(|h| h.a.jobs.last().map(|j| j.id)).flatten();
  if foreign && job.is_some() && Some(job) != before {
    while with(|h| h.a.jobs.iter().any(|j| Some(j.id) == job)).unwrap_or(false) {
      pump(100);
      turn();
    }
  }
  how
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

fn turn() -> Option<Duration> {
  let wait = with(Host::step).flatten();
  if let Some((id, files)) = with(|h| h.drag_out.take()).flatten() {
    drag::out(hwnd(id), &files);
    with(|h| {
      h.a.hold_again();
      h.dirty(id);
    });
    return Some(Duration::ZERO);
  }
  wait
}

pub fn run(luna: Option<u32>) -> i32 {
  let _ = unsafe { windows::Win32::System::Ole::OleInitialize(None) };
  match Host::new(luna) {
    Ok(h) => HOST.set(Some(h)),
    Err(e) => {
      eprintln!("Luna Files could not start: {e}");
      return 2;
    }
  }
  let mut wait = turn();
  while with(|h| !h.quit).unwrap_or(false) {
    pump(wait.map_or(INFINITE_WAIT, |d| if d.is_zero() { 0 } else { (d.as_millis() as u32).saturating_add(1) }));
    wait = turn();
  }
  with(|h| {
    h.a.jobs.iter().for_each(|j| j.hooks.stop.store(true, std::sync::atomic::Ordering::Relaxed));
    h.leave();
  });
  let until = Instant::now() + Duration::from_secs(5);
  while Instant::now() < until && with(|h| !h.a.jobs.is_empty()).unwrap_or(false) {
    pump(50);
    with(|h| while let Ok(m) = h.rx.try_recv() { h.a.on(m); });
  }
  let sheets = with(|h| { h.a.keep = false; std::mem::take(&mut h.sheets) }).unwrap_or_default();
  for s in sheets {
    unsafe {
      let _ = windows::Win32::System::Ole::RevokeDragDrop(s.w);
      let _ = DestroyWindow(s.w);
    }
  }
  HOST.take();
  super::peek::finish();
  0
}

pub const INFINITE_WAIT: u32 = u32::MAX;

pub fn step_focus(m: &mut Memory, over: bool, back: bool) -> Option<Act> {
  let hidden = |h: &Hit| over && h.at.h <= 0.0 && matches!(h.act, Act::Files(Do::Names(_)) | Act::Edit(crate::act::Field::Files(_)));
  let list: Vec<&Hit> = m.hits.iter().filter(|h| (h.on || hidden(h)) && h.role != Role::Still && !h.key.starts_with("w/r") && !(over && h.key.starts_with("w/cap-"))).collect();
  if list.is_empty() {
    return None;
  }
  let now = m.focus.as_ref().and_then(|k| list.iter().position(|h| h.key == *k));
  let to = match (now, back) {
    (Some(n), false) if n + 1 < list.len() => Some(n + 1),
    (Some(n), true) if n > 0 => Some(n - 1),
    (Some(_), false) if over => Some(0),
    (Some(_), true) if over => Some(list.len() - 1),
    (Some(_), _) => None,
    (None, false) => Some(0),
    (None, true) => Some(list.len() - 1),
  };
  let next = to.map(|t| (list[t].key.clone(), list[t].act.clone()));
  let place = to.map(|t| list[t].at);
  if let Some(at) = place.filter(|_| over) {
    reveal(m, at, to == Some(0));
  }
  m.focus = next.as_ref().map(|n| n.0.clone());
  m.show_focus = true;
  next.map(|n| n.1)
}

fn reveal(m: &mut Memory, at: crate::geom::Rect, first: bool) {
  let inside = |s: &Scroll| s.full > s.view + 1.0 && s.at.w > 0.0 && at.x >= s.at.x - 1.0 && at.r() <= s.at.r() + 1.0 && at.b() > s.at.y - 1.0;
  let Some((k, s)) = m.scrolls.iter_mut().find(|(k, s)| k.starts_with("w/names-") && inside(s)) else { return };
  if at.y >= s.at.b() && at.h > 0.0 {
    return;
  }
  let now = m.anims.value(&format!("{k}~s")).unwrap_or(s.to);
  if first {
    s.to = 0.0;
  } else if at.b() >= s.at.b() {
    s.to = now + at.y + BUTTON + S8 - s.at.b();
  } else if at.y <= s.at.y {
    s.to = now - BUTTON * 3.0;
  }
}
