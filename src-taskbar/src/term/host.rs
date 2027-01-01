use super::app::{App, Do, Over, Want, Win};
use super::keys;
use super::shells::{self, Shell};
use super::tree::Zone;
use super::view;
use super::work::{Msg, Post};
use super::Ask;
use crate::act::{Act, Field};
use crate::canvas::{pcw, wide, Early, Gpu};
use crate::files::act::Chord;
use crate::files::drag::{self, Hover, How};
use crate::files::host::{caption, dress, frame_of, mods, place, pump, step_focus, INFINITE_WAIT};
use crate::files::ipc;
use crate::files::sheet::Sheet;
use crate::files::views::chrome::slot_at;
use crate::files::views::{LEAST, TITLE_BAR};
use crate::geom::Rect;
use crate::run::{edit_key, look, point};
use crate::theme::Theme;
use crate::ui::*;
use crate::uia;
use alacritty_terminal::grid::Scroll as Roll;
use alacritty_terminal::selection::SelectionType;
use alacritty_terminal::term::TermMode;
use std::cell::{Cell, RefCell};
use std::collections::{HashMap, VecDeque};
use std::sync::mpsc::{channel, Receiver};
use std::time::{Duration, Instant};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Gdi::{ScreenToClient, ValidateRect};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Controls::WM_MOUSELEAVE;
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::*;

const SHEET: PCWSTR = w!("LunaTerminalWindow");
const APPS_TONE: &str = "AppsUseLightTheme";
const BLINK: Duration = Duration::from_millis(530);
const BLINKS: Duration = Duration::from_secs(10);
const ROLL: Duration = Duration::from_millis(30);
const FAR: f32 = 6.0;
const LUNA_LEFT: u32 = WM_APP + 2;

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
  Alt(isize, char),
  Size(isize),
  Moved(isize),
  Front(isize, bool),
  Dirty(isize),
  Theme,
  Env,
  Names,
  Press(isize, String),
  Close(isize),
  Adopt(u32),
  LunaLeft(u32),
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

fn hwnd(id: isize) -> HWND {
  HWND(id as _)
}

unsafe extern "system" fn main_proc(w: HWND, m: u32, a: WPARAM, l: LPARAM) -> LRESULT {
  match m {
    WM_COPYDATA => {
      let ask = ipc::received(l).and_then(|(what, text)| if what == ipc::OPEN { serde_json::from_str::<Ask>(&text).ok() } else { None });
      let done = ask.and_then(|a| with(|h| h.open(a)));
      turn();
      return LRESULT(done.unwrap_or(false) as isize);
    }
    WM_SETTINGCHANGE | WM_THEMECHANGED | WM_SYSCOLORCHANGE => {
      if m == WM_SETTINGCHANGE && l.0 != 0 && PCWSTR(l.0 as _).to_string().is_ok_and(|s| s == "Environment") {
        push(Ev::Env);
      }
      push(Ev::Theme);
    }
    super::ADOPT => push(Ev::Adopt(a.0 as u32)),
    LUNA_LEFT => push(Ev::LunaLeft(a.0 as u32)),
    WM_CLOSE => push(Ev::Quit),
    WM_ENDSESSION if a.0 != 0 => {
      with(|h| h.a.save());
    }
    _ => return DefWindowProcW(w, m, a, l),
  }
  LRESULT(0)
}

unsafe extern "system" fn sheet_proc(w: HWND, m: u32, a: WPARAM, l: LPARAM) -> LRESULT {
  let id = w.0 as isize;
  let client = |l: LPARAM| {
    let p = point(l);
    let mut p = POINT { x: p.0 as i32, y: p.1 as i32 };
    let _ = ScreenToClient(w, &mut p);
    (p.x as f32, p.y as f32)
  };
  let track = |flags: TRACKMOUSEEVENT_FLAGS| {
    let mut t = TRACKMOUSEEVENT { cbSize: size_of::<TRACKMOUSEEVENT>() as u32, dwFlags: flags, hwndTrack: w, dwHoverTime: 0 };
    let _ = TrackMouseEvent(&mut t);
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
      track(TME_LEAVE | TME_NONCLIENT);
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
      track(TME_LEAVE);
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
    WM_MOUSEWHEEL => {
      push(Ev::Move(id, client(l)));
      push(Ev::Wheel(id, (a.0 >> 16 & 0xffff) as i16 as f32 / 120.0));
    }
    WM_KEYDOWN | WM_SYSKEYDOWN if !matches!(VIRTUAL_KEY(a.0 as u16), VK_CONTROL | VK_SHIFT | VK_MENU | VK_LWIN | VK_RWIN) => {
      let (ctrl, shift, alt) = mods();
      let key = a.0 as u16;
      if m == WM_SYSKEYDOWN && (key == VK_F4.0 || key == VK_SPACE.0) {
        return DefWindowProcW(w, m, a, l);
      }
      push(Ev::Key(id, Chord { ctrl, shift, alt, key }));
    }
    WM_SYSCHAR if a.0 as u16 != VK_SPACE.0 => {
      if let Some(c) = char::from_u32(a.0 as u32).filter(|c| !c.is_control()) {
        push(Ev::Alt(id, c));
      }
    }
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
      if let Some(c) = c {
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
      i.ptMinTrackSize = POINT { x: (LEAST.0 * k) as i32 + f * 2, y: (LEAST.1 * k * 0.7) as i32 + f };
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

#[derive(Clone, Copy, Debug, PartialEq)]
enum Grab {
  Select(u64),
  Report(u64, u8),
  Bar(u64, f32),
  Divider(u64),
  Tab(u64, f32, Option<u64>),
}

struct Press {
  id: isize,
  key: String,
  from: (f32, f32),
  button: Button,
  tab: Option<u64>,
}

struct Click {
  at: (f32, f32),
  when: Instant,
  n: u32,
}

pub struct Host {
  a: App,
  rx: Receiver<Msg>,
  gpu: Option<Gpu>,
  early: Option<Early>,
  luna: Option<u32>,
  sheets: Vec<Sheet>,
  theme: Theme,
  reduced: bool,
  blink: Instant,
  typed: Instant,
  pressed: Option<Press>,
  grab: Option<(isize, Grab)>,
  click: Option<Click>,
  wheel: f32,
  spot: Option<(usize, usize)>,
  eat: bool,
  rested: bool,
  quit: bool,
  main: isize,
}

fn register(class: &[u16]) {
  unsafe {
    let me = GetModuleHandleW(None).unwrap_or_default();
    let icon = LoadIconW(Some(me.into()), PCWSTR(1 as _)).unwrap_or_default();
    RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(main_proc), hInstance: me.into(), lpszClassName: pcw(class), ..Default::default() });
    RegisterClassW(&WNDCLASSW { style: CS_DBLCLKS, lpfnWndProc: Some(sheet_proc), hInstance: me.into(), hIcon: icon, lpszClassName: SHEET, ..Default::default() });
  }
}

impl Host {
  fn new(admin: bool, early: Early) -> windows::core::Result<Host> {
    let class = super::class(admin);
    register(&class);
    uia::tell(|a| match a {
      uia::Asked::Names => push(Ev::Names),
      uia::Asked::Press(w, key) => push(Ev::Press(w, key)),
    });
    let main = unsafe { CreateWindowExW(WS_EX_TOOLWINDOW, pcw(&class), w!("Luna Terminal"), WS_POPUP, 0, 0, 0, 0, None, None, Some(GetModuleHandleW(None)?.into()), None)? };
    let (tx, rx) = channel();
    let _ = std::fs::create_dir_all(crate::config::dir());
    let a = App::new(Post { tx, wake: main.0 as isize }, admin);
    crate::canvas::use_fonts("", &a.set.style.font);
    let id = main.0 as isize;
    crate::sys::watch::folder(&crate::config::dir(), move |names| {
      if names.is_empty() || names.iter().any(|n| n.eq_ignore_ascii_case(super::app::FILE)) {
        let _ = unsafe { PostMessageW(Some(hwnd(id)), WM_THEMECHANGED, WPARAM(0), LPARAM(0)) };
      }
    });
    let (theme, reduced) = look(a.set.tone, APPS_TONE, &a.set.style);
    let now = Instant::now();
    Ok(Host { a, rx, gpu: None, early: Some(early), luna: None, sheets: vec![], theme, reduced, blink: now, typed: now, pressed: None, grab: None, click: None, wheel: 0.0, spot: None, eat: false, rested: false, quit: false, main: main.0 as isize })
  }

  fn ready(&mut self) {
    if self.gpu.as_ref().is_none_or(|g| g.lost()) {
      self.sheets.iter_mut().for_each(|s| s.surface = None);
      self.gpu = self.early.take().map_or_else(Gpu::new, Early::gpu).ok();
    }
  }

  fn adopt(&mut self, luna: u32) {
    if self.a.admin || self.luna == Some(luna) || !super::current() {
      return;
    }
    self.luna = Some(luna);
    let main = self.main;
    crate::sys::worker("luna", move || {
      ipc::wait_for(luna);
      let _ = unsafe { PostMessageW(Some(hwnd(main)), LUNA_LEFT, WPARAM(luna as usize), LPARAM(0)) };
    });
  }

  fn at(&self, id: isize) -> Option<(usize, usize)> {
    Some((self.a.win(id)?, self.sheets.iter().position(|s| s.w.0 as isize == id)?))
  }

  fn open(&mut self, ask: Ask) -> bool {
    let dir = ask.dir.filter(|d| d.is_absolute() && d.is_dir());
    let run = ask.run.filter(|r| !self.a.admin && !r.contains(|c: char| c.is_control()));
    self.a.shells = shells::found(self.a.admin);
    let shell = ask.shell.filter(|s| self.a.shells.contains(s));
    let last = self.a.wins.iter().position(|w| w.front).or(self.a.wins.len().checked_sub(1));
    match last.filter(|_| !ask.window) {
      Some(w) => {
        self.a.new_tab(w, shell, dir, run);
        let id = self.a.wins[w].id;
        self.dirty(id);
        unsafe {
          if IsIconic(hwnd(id)).as_bool() {
            let _ = ShowWindow(hwnd(id), SW_RESTORE);
          }
        }
        front(hwnd(id));
        true
      }
      None => {
        let made = self.open_window(shell, dir, run);
        self.frame();
        made
      }
    }
  }

  fn open_window(&mut self, shell: Option<Shell>, dir: Option<std::path::PathBuf>, run: Option<String>) -> bool {
    let made = unsafe {
      let me = GetModuleHandleW(None).unwrap_or_default();
      CreateWindowExW(WS_EX_NOREDIRECTIONBITMAP, SHEET, w!("Luna Terminal"), WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT, CW_USEDEFAULT, CW_USEDEFAULT, None, None, Some(me.into()), None)
    };
    let Ok(w) = made else { return false };
    let more = !self.a.wins.is_empty();
    let r = place(None, self.a.set.place, more);
    unsafe {
      let mut p = WINDOWPLACEMENT { length: size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
      let _ = GetWindowPlacement(w, &mut p);
      (p.showCmd, p.rcNormalPosition) = (SW_HIDE.0 as u32, r);
      let _ = SetWindowPlacement(w, &p);
    }
    dress(w, self.theme.dark);
    let id = w.0 as isize;
    drag::accept(w, move |h| {
      let how = with(|x| x.on_hover(id, h)).unwrap_or(How::No);
      turn();
      how
    });
    let mut win = Win::new(id);
    win.max = !more && self.a.set.max;
    self.a.wins.push(win);
    self.a.new_tab(self.a.wins.len() - 1, shell, dir, run);
    self.sheets.push(Sheet::new(w, unsafe { GetDpiForWindow(w) }.max(96) as f32 / 96.0));
    self.typed = Instant::now();
    true
  }

  fn show(&mut self, s: usize) {
    self.sheets[s].shown = true;
    let w = self.sheets[s].w;
    let max = self.a.win(w.0 as isize).is_some_and(|w| self.a.wins[w].max);
    let _ = unsafe { ShowWindow(w, if max { SW_SHOWMAXIMIZED } else { SW_SHOWNORMAL }) };
    front(w);
  }

  fn resized(&mut self, id: isize) {
    let Some((w, s)) = self.at(id) else { return };
    if unsafe { IsIconic(hwnd(id)) }.as_bool() {
      return;
    }
    let mut r = RECT::default();
    let _ = unsafe { GetClientRect(hwnd(id), &mut r) };
    let sheet = &mut self.sheets[s];
    sheet.size = (r.right.max(0) as u32, r.bottom.max(0) as u32);
    sheet.scale = unsafe { GetDpiForWindow(hwnd(id)) }.max(96) as f32 / 96.0;
    sheet.dirty = true;
    if sheet.shown {
      self.a.wins[w].max = unsafe { IsZoomed(hwnd(id)) }.as_bool();
    }
    self.moved(id);
  }

  fn moved(&mut self, id: isize) {
    let Some((w, _)) = self.at(id).filter(|x| self.sheets[x.1].shown) else { return };
    let mut p = WINDOWPLACEMENT { length: size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
    if unsafe { GetWindowPlacement(hwnd(id), &mut p) }.is_ok() {
      let r = p.rcNormalPosition;
      (self.a.set.place, self.a.set.max) = (Some([r.left, r.top, r.right, r.bottom]), self.a.wins[w].max);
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
    if p.1 < TITLE_BAR && free { HTCAPTION } else { HTCLIENT }
  }

  fn dirty(&mut self, id: isize) {
    if let Some(s) = self.sheets.iter_mut().find(|s| s.w.0 as isize == id) {
      s.dirty = true;
    }
  }

  fn all_dirty(&mut self) {
    self.sheets.iter_mut().for_each(|s| s.dirty = true);
  }

  fn awake(&mut self, s: usize) {
    (self.blink, self.typed) = (Instant::now(), Instant::now());
    self.sheets[s].memory.caret_on = true;
    self.sheets[s].dirty = true;
  }

  fn settle(&mut self) {
    self.a.restyle();
    crate::canvas::use_fonts("", &self.a.set.style.font);
    if let Some(g) = &mut self.gpu {
      g.dress();
    }
    self.a.wins.iter_mut().for_each(|w| w.cell = None);
    (self.theme, self.reduced) = look(self.a.set.tone, APPS_TONE, &self.a.set.style);
    let dark = self.theme.dark;
    self.sheets.iter_mut().for_each(|s| {
      s.dirty = true;
      dress(s.w, dark);
    });
  }

  fn cell_of(&self, w: usize, s: usize, pane: u64) -> Option<(f32, f32)> {
    let win = &self.a.wins[w];
    let r = win.places.iter().find(|p| p.0 == pane)?.1;
    Some(win.cell?.2.at(r, self.sheets[s].memory.mouse?))
  }

  fn place_of(&self, w: usize, pane: u64) -> Option<Rect> {
    self.a.wins[w].places.iter().find(|p| p.0 == pane).map(|p| p.1)
  }

  fn do_act(&mut self, id: isize, d: Do, key: &str) {
    let Some((w, s)) = self.at(id) else { return };
    let m = &mut self.sheets[s].memory;
    let below = matches!(d, Do::Shells | Do::Sets).then(|| m.hits.iter().find(|h| h.key == key)).flatten().map(|h| (h.at.x, h.at.b() + S4));
    let at = below.or(m.mouse).unwrap_or((S24, TITLE_BAR + S24));
    (m.focus, m.show_focus) = (None, false);
    self.sheets[s].drop_tip();
    if let Do::Bar(_) | Do::Divider(_) = d {
      return;
    }
    self.a.act(w, d, at);
    self.all_dirty();
    self.awake(s);
  }

  fn menu_by_key(&mut self, w: usize, s: usize) {
    let on = self.a.wins[w].pane();
    let Some(r) = self.place_of(w, on) else { return };
    self.a.act(w, Do::PaneMenu(on), (r.x + S24, r.y + S24));
    self.a.pick(w, 1);
    self.sheets[s].dirty = true;
  }

  fn reports(&self, pane: u64) -> bool {
    !mods().1 && self.a.pane(pane).is_some_and(|p| p.left.is_none() && p.mode().intersects(TermMode::MOUSE_MODE))
  }

  fn report(&mut self, w: usize, s: usize, pane: u64, button: u8, down: bool) {
    let Some(c) = self.cell_of(w, s, pane) else { return };
    let (_, _, alt) = mods();
    let ctrl = mods().0;
    if let Some(p) = self.a.pane(pane) {
      let at = ((c.0.max(0.0) as usize).min(p.cells.0 - 1), (c.1.max(0.0) as usize).min(p.cells.1 - 1));
      p.write(keys::mouse(button + 8 * alt as u8 + 16 * ctrl as u8, down, at, p.mode().contains(TermMode::SGR_MOUSE)));
      self.spot = Some(at);
    }
  }

  fn on_move(&mut self, id: isize, px: (f32, f32)) {
    let Some((w, s)) = self.at(id) else { return };
    let k = self.sheets[s].scale;
    let at = (px.0 / k, px.1 / k);
    if self.sheets[s].memory.mouse == Some(at) {
      return;
    }
    self.sheets[s].memory.mouse = Some(at);
    if let Some((_, g)) = self.grab.filter(|g| g.0 == id) {
      return self.pulled(w, s, g, at);
    }
    if let Some((tab, from)) = self.pressed.as_ref().filter(|p| p.id == id && p.button == Button::Left).and_then(|p| Some((p.tab?, p.from))) {
      if (at.0 - from.0).abs().max((at.1 - from.1).abs()) > FAR {
        let key = format!("w/tab{tab}");
        let x = self.sheets[s].memory.hits.iter().find(|h| h.key == key).map_or(from.0, |h| h.at.x);
        let before = self.a.wins[w].tab().map(|t| t.id).filter(|t| *t != tab);
        self.a.act(w, Do::Tab(tab), at);
        (self.pressed, self.sheets[s].memory.down) = (None, None);
        let g = Grab::Tab(tab, from.0 - x, before);
        self.grab = Some((id, g));
        return self.pulled(w, s, g, at);
      }
    }
    let hit = self.sheets[s].under(at).cloned();
    let mut link = None;
    let mut cursor = IDC_ARROW;
    match hit.as_ref().map(|h| (&h.act, h.role)) {
      Some((_, Role::Field)) => cursor = IDC_IBEAM,
      Some((Act::Term(Do::Divider(d)), _)) => cursor = if self.a.wins[w].dividers.iter().any(|x| x.id == *d && x.down) { IDC_SIZENS } else { IDC_SIZEWE },
      Some((Act::Term(Do::Pane(p)), _)) => {
        let p = *p;
        let reports = self.reports(p);
        cursor = if reports { IDC_ARROW } else { IDC_IBEAM };
        if mods().0 {
          link = self.cell_of(w, s, p).and_then(|c| self.a.pane(p).and_then(|x| x.link(x.point(c.0, c.1).0))).map(|l| (p, l));
        }
        if link.is_some() {
          cursor = IDC_HAND;
        } else if reports && self.a.pane(p).is_some_and(|x| x.mode().contains(TermMode::MOUSE_MOTION)) {
          let spot = self.cell_of(w, s, p).map(|c| (c.0.max(0.0) as usize, c.1.max(0.0) as usize));
          if spot != self.spot {
            self.report(w, s, p, 35, true);
            self.spot = spot;
          }
        }
      }
      _ => {}
    }
    CURSOR.set(cursor);
    if self.a.wins[w].link != link {
      self.a.wins[w].link = link;
      self.sheets[s].dirty = true;
    }
    self.sheets[s].hover(hit.map(|h| h.key));
  }

  fn pulled(&mut self, w: usize, s: usize, g: Grab, at: (f32, f32)) {
    self.sheets[s].dirty = true;
    match g {
      Grab::Select(p) => {
        if let (Some(c), Some(x)) = (self.cell_of(w, s, p), self.a.pane_mut(p)) {
          let to = x.point(c.0, c.1);
          x.select_to(to);
        }
      }
      Grab::Report(p, b) => {
        let spot = self.cell_of(w, s, p).map(|c| (c.0.max(0.0) as usize, c.1.max(0.0) as usize));
        if spot != self.spot && self.a.pane(p).is_some_and(|x| x.mode().intersects(TermMode::MOUSE_DRAG | TermMode::MOUSE_MOTION)) {
          self.report(w, s, p, b + 32, true);
          self.spot = spot;
        }
      }
      Grab::Bar(p, on) => {
        let (Some(r), Some(x)) = (self.place_of(w, p), self.a.pane_mut(p)) else { return };
        let history = alacritty_terminal::grid::Dimensions::history_size(x.hold().term.grid());
        let t = view::thumb(r, x.cells.1, history, 0);
        x.scroll_part((at.1 - on - r.y) / (r.h - t.h).max(1.0));
      }
      Grab::Divider(d) => {
        let win = &mut self.a.wins[w];
        let Some(part) = win.dividers.iter().find(|x| x.id == d).map(|x| if x.down { (at.1 - x.whole.y) / x.whole.h.max(1.0) } else { (at.0 - x.whole.x) / x.whole.w.max(1.0) }) else { return };
        let on = win.on;
        win.tabs[on].root.pull(d, part);
      }
      Grab::Tab(tab, dx, before) => {
        let wide = self.sheets[s].area().0;
        let win = &mut self.a.wins[w];
        let Some(i) = win.tabs.iter().position(|t| t.id == tab) else { return };
        if at.1 <= TITLE_BAR + S16 || win.tabs.len() < 2 {
          (win.drop, win.on) = (None, i);
          let x = at.0 - dx;
          win.carried = Some((tab, x));
          let to = slot_at(x, wide, win.tabs.len(), i, view::KEEP);
          if to != i {
            let t = win.tabs.remove(i);
            win.tabs.insert(to, t);
            win.on = to;
          }
          return;
        }
        win.carried = None;
        win.on = before.and_then(|b| win.tabs.iter().position(|t| t.id == b)).unwrap_or(if i > 0 { i - 1 } else { 1 });
        let shown = win.tabs[win.on].root.panes();
        win.drop = win.places.iter().find(|p| p.1.has(at) && shown.contains(&p.0)).map(|p| (p.0, Zone::of(p.1, at)));
      }
    }
  }

  fn on_down(&mut self, id: isize, b: Button, clicks: u32) {
    let Some((w, s)) = self.at(id) else { return };
    self.awake(s);
    let sheet = &mut self.sheets[s];
    sheet.drop_tip();
    sheet.memory.show_focus = false;
    let Some(at) = sheet.memory.mouse else { return };
    let hit = sheet.under(at).cloned();
    let key = hit.as_ref().map(|h| h.key.clone()).unwrap_or_default();
    if matches!(self.a.wins[w].over, Some(Over::Menu { .. })) && !key.starts_with("w/menu") {
      self.a.wins[w].over = None;
      if b == Button::Left {
        self.pressed = None;
        return;
      }
    }
    let field = matches!(hit.as_ref().map(|h| &h.act), Some(Act::Edit(Field::Term)));
    if let Some(f) = self.a.wins[w].find.as_mut().filter(|_| !key.starts_with("w/find")) {
      f.typing = field;
    }
    let Some(h) = hit else { return };
    self.sheets[s].memory.down = Some(h.key.clone());
    let tab = if let Act::Term(Do::Tab(t)) = h.act { Some(t) } else { None };
    self.pressed = Some(Press { id, key: h.key.clone(), from: at, button: b, tab });
    match h.act {
      Act::Term(Do::Pane(p)) => {
        self.a.focus(w, p);
        if let Some((_, l)) = self.a.wins[w].link.clone().filter(|l| b == Button::Left && l.0 == p && mods().0) {
          return self.a.open(w, &l);
        }
        if self.reports(p) {
          let n = b as u8;
          self.report(w, s, p, n, true);
          self.pressed = None;
          self.grab = Some((id, Grab::Report(p, n)));
          return;
        }
        if b != Button::Left {
          return;
        }
        let again = self.click.as_ref().filter(|c| (c.at.0 - at.0).abs() < 4.0 && (c.at.1 - at.1).abs() < 4.0 && c.when.elapsed() < Duration::from_millis(500)).map_or(0, |c| c.n);
        let n = if clicks == 2 { 2 } else { again % 3 + 1 };
        self.click = Some(Click { at, when: Instant::now(), n });
        let shift = mods().1;
        if let (Some(c), Some(x)) = (self.cell_of(w, s, p), self.a.pane_mut(p)) {
          let spot = x.point(c.0, c.1);
          if shift && x.selected().is_some() {
            x.select_to(spot);
          } else {
            x.select([SelectionType::Simple, SelectionType::Semantic, SelectionType::Lines][n as usize - 1], spot);
          }
        }
        self.pressed = None;
        self.grab = Some((id, Grab::Select(p)));
      }
      Act::Term(Do::Bar(p)) if b == Button::Left => {
        let Some((r, x)) = self.place_of(w, p).zip(self.a.pane(p)) else { return };
        let (offset, history) = {
          let h = x.hold();
          (h.term.grid().display_offset(), alacritty_terminal::grid::Dimensions::history_size(h.term.grid()))
        };
        let t = view::thumb(r, x.cells.1, history, offset);
        let on = if t.has((t.x, at.1)) { at.1 - t.y } else { t.h / 2.0 };
        let g = Grab::Bar(p, on);
        self.grab = Some((id, g));
        self.pulled(w, s, g, at);
      }
      Act::Term(Do::Divider(d)) if b == Button::Left => self.grab = Some((id, Grab::Divider(d))),
      Act::Edit(Field::Term) if b == Button::Left => {
        let (Some(gpu), Some(f)) = (&self.gpu, self.a.wins[w].find.as_mut()) else { return };
        f.typing = true;
        if clicks == 2 {
          return f.edit.all();
        }
        let start = h.at.x + S12 + 22.0;
        let width = h.at.r() - S12 - start;
        let (full, before) = (gpu.width(&f.edit.text, BODY), gpu.width(&f.edit.text[..f.edit.caret], BODY));
        let shift = if full <= width { 0.0 } else { (before - width * 0.8).clamp(0.0, full - width + 2.0) };
        let n = gpu.hit_text(&f.edit.text, BODY, at.0 - start + shift);
        f.edit.put(n, mods().1);
      }
      _ => {}
    }
  }

  fn on_up(&mut self, id: isize, b: Button) {
    let Some((w, s)) = self.at(id) else { return };
    self.sheets[s].memory.down = None;
    self.sheets[s].dirty = true;
    let pressed = self.pressed.take();
    if let Some((_, g)) = self.grab.take_if(|g| g.0 == id) {
      let win = &mut self.a.wins[w];
      win.carried = None;
      let drop = win.drop.take();
      match g {
        Grab::Tab(tab, ..) => match drop {
          Some((p, z)) => self.a.merge(w, tab, p, z),
          None => self.a.act(w, Do::Tab(tab), (0.0, 0.0)),
        },
        Grab::Report(p, n) => self.report(w, s, p, n, false),
        Grab::Select(p) if self.a.set.copy_on_select && self.a.pane(p).is_some_and(|p| p.selected().is_some()) => _ = self.a.copy(w),
        _ => {}
      }
      return;
    }
    let Some(p) = pressed.filter(|p| p.button == b && p.id == id) else { return };
    let Some(at) = self.sheets[s].memory.mouse else { return };
    let Some(h) = self.sheets[s].under(at).filter(|h| h.key == p.key).cloned() else { return };
    let act = match b {
      Button::Left => Some(h.act),
      Button::Middle => h.middle,
      Button::Right => h.menu,
    };
    if let Some(Act::Term(d)) = act {
      self.do_act(id, d, &h.key);
    }
  }

  fn on_wheel(&mut self, id: isize, by: f32) {
    let Some((w, s)) = self.at(id) else { return };
    let Some(at) = self.sheets[s].memory.mouse else { return };
    self.sheets[s].dirty = true;
    if self.a.wins[w].over.is_some() {
      self.sheets[s].scroll_by(at, by * BUTTON * 3.0);
      return;
    }
    let Some(p) = self.a.wins[w].places.iter().find(|p| p.1.has(at)).map(|p| p.0) else { return };
    if mods().0 {
      return self.a.act(w, Do::Zoom(if by > 0.0 { 1 } else { -1 }), at);
    }
    let mut lines = 3u32;
    let _ = unsafe { SystemParametersInfoW(SPI_GETWHEELSCROLLLINES, 0, Some(&mut lines as *mut _ as _), Default::default()) };
    self.wheel += by * lines.clamp(1, 20) as f32;
    let n = self.wheel.trunc() as i32;
    self.wheel -= n as f32;
    if n == 0 {
      return;
    }
    if self.reports(p) {
      for _ in 0..(n.unsigned_abs().div_ceil(lines.clamp(1, 20))) {
        self.report(w, s, p, if n > 0 { 64 } else { 65 }, true);
      }
      return;
    }
    let Some(x) = self.a.pane_mut(p) else { return };
    let mode = x.mode();
    if mode.contains(TermMode::ALT_SCREEN | TermMode::ALTERNATE_SCROLL) {
      let one = match (n > 0, mode.contains(TermMode::APP_CURSOR)) {
        (true, true) => "\x1bOA",
        (true, false) => "\x1b[A",
        (false, true) => "\x1bOB",
        (false, false) => "\x1b[B",
      };
      x.write(one.repeat(n.unsigned_abs() as usize));
    } else {
      x.scroll(Roll::Delta(n));
    }
  }

  fn shortcut(&mut self, w: usize, c: Chord) -> bool {
    let key = VIRTUAL_KEY(c.key);
    let on = self.a.wins[w].pane();
    let alt = self.a.pane(on).is_some_and(|p| p.mode().contains(TermMode::ALT_SCREEN));
    if key == VK_C && (c.ctrl, c.shift, c.alt) == (true, false, false) && self.a.copy(w) {
      if let Some(p) = self.a.pane_mut(on) {
        p.unselect();
      }
      return true;
    }
    let mut go = |d: Do| {
      self.a.act(w, d, (0.0, 0.0));
      true
    };
    match (c.ctrl, c.shift, c.alt) {
      (true, true, false) => match key {
        VK_T => go(Do::New(None)),
        VK_N => go(Do::Window(None)),
        VK_W => go(Do::ClosePane(on)),
        VK_F => go(Do::Find),
        VK_C => go(Do::Copy),
        VK_V => go(Do::Paste),
        VK_A => go(Do::All),
        VK_TAB => {
          self.a.step(w, true);
          true
        }
        VK_OEM_PLUS | VK_ADD => go(Do::Zoom(1)),
        _ => false,
      },
      (true, false, false) => match key {
        VK_TAB => {
          self.a.step(w, false);
          true
        }
        VK_V => go(Do::Paste),
        VK_OEM_PLUS | VK_ADD => go(Do::Zoom(1)),
        VK_OEM_MINUS | VK_SUBTRACT => go(Do::Zoom(-1)),
        VK_0 | VK_NUMPAD0 => go(Do::Zoom(0)),
        VK_UP | VK_DOWN if !alt => self.a.pane_mut(on).is_some_and(|p| p.jump(key == VK_DOWN)),
        VK_SPACE if self.a.pane(on).is_some_and(|p| p.typed().is_some()) => {
          self.a.suggest(on, true);
          true
        }
        _ if (VK_1.0..=VK_9.0).contains(&c.key) => {
          self.a.nth(w, (c.key - VK_1.0) as usize);
          true
        }
        _ => false,
      },
      (false, true, false) => {
        let roll = match key {
          VK_INSERT => return go(Do::Paste),
          VK_PRIOR => Roll::PageUp,
          VK_NEXT => Roll::PageDown,
          VK_HOME => Roll::Top,
          VK_END => Roll::Bottom,
          _ => return false,
        };
        if alt {
          return false;
        }
        if let Some(p) = self.a.pane_mut(on) {
          p.scroll(roll);
        }
        true
      }
      (false, true, true) => match key {
        VK_OEM_PLUS | VK_ADD => go(Do::Split(false)),
        VK_OEM_MINUS | VK_SUBTRACT => go(Do::Split(true)),
        _ => false,
      },
      (false, false, true) if self.a.wins[w].places.len() > 1 => {
        let z = match key {
          VK_LEFT => Zone::Left,
          VK_RIGHT => Zone::Right,
          VK_UP => Zone::Up,
          VK_DOWN => Zone::Down,
          _ => return false,
        };
        self.a.toward(w, z);
        true
      }
      _ => false,
    }
  }

  fn over_key(&mut self, id: isize, w: usize, s: usize, c: Chord) {
    let m = &self.sheets[s].memory;
    let on = m.focus.as_ref().filter(|_| m.show_focus).and_then(|k| m.hits.iter().find(|h| h.key == *k)).cloned();
    match VIRTUAL_KEY(c.key) {
      VK_ESCAPE => self.do_act(id, Do::Shut, ""),
      VK_TAB => {
        step_focus(&mut self.sheets[s].memory, true, c.shift);
        uia::focus_moved(self.sheets[s].w);
      }
      VK_UP | VK_DOWN => {
        self.a.pick(w, if c.key == VK_UP.0 { -1 } else { 1 });
        if let Some(Over::Menu { lines, pick: Some(p), .. }) = &self.a.wins[w].over {
          let y = view::picked(lines, *p);
          if let Some(x) = self.sheets[s].memory.scrolls.get_mut("w/menu-list") {
            x.to = x.to.min(y).max(y + BUTTON - x.view);
          }
        }
      }
      VK_RETURN | VK_SPACE => match on {
        Some(Hit { act: Act::Term(d), key, .. }) => self.do_act(id, d, &key),
        _ => {
          if let Some(d) = self.a.enter(w) {
            self.do_act(id, d, "");
          }
        }
      },
      _ => {}
    }
  }

  fn on_key(&mut self, id: isize, c: Chord) -> bool {
    let Some((w, s)) = self.at(id) else { return true };
    self.awake(s);
    let key = VIRTUAL_KEY(c.key);
    if self.a.wins[w].over.is_some() {
      self.over_key(id, w, s, c);
      return true;
    }
    if self.a.wins[w].find.as_ref().is_some_and(|f| f.typing) {
      match key {
        VK_ESCAPE => self.a.wins[w].find = None,
        VK_RETURN => self.a.look_for(w, !c.shift, false),
        _ if c.ctrl && c.shift || c.ctrl && key == VK_TAB => return self.shortcut(w, c),
        _ => {
          let window = self.sheets[s].w;
          let Some(f) = self.a.wins[w].find.as_mut() else { return true };
          if edit_key(window, &mut f.edit, key, c.ctrl, c.shift) {
            self.a.look_for(w, true, true);
          }
          return c.ctrl && !c.alt;
        }
      }
      return true;
    }
    if key == VK_APPS || key == VK_F10 && c.shift {
      self.menu_by_key(w, s);
      return true;
    }
    let on = self.a.wins[w].pane();
    let bare = !c.ctrl && !c.alt && !c.shift;
    if let Some(p) = self.a.pane_mut(on).filter(|p| bare && p.pick.is_some()) {
      let k = p.pick.as_mut().unwrap();
      match key {
        VK_TAB => {
          let i = k.on.unwrap_or(0);
          p.accept(i);
          return true;
        }
        VK_RETURN if k.on.is_some() => {
          let i = k.on.unwrap();
          p.accept(i);
          return true;
        }
        VK_DOWN => {
          k.on = Some(k.on.map_or(0, |i| (i + 1) % k.items.len()));
          return true;
        }
        VK_UP if k.on.is_some() => {
          k.on = k.on.and_then(|i| i.checked_sub(1));
          return true;
        }
        VK_ESCAPE => {
          p.pick = None;
          return true;
        }
        _ => {}
      }
    }
    if self.shortcut(w, c) {
      self.all_dirty();
      return true;
    }
    if key == VK_ESCAPE && self.a.wins[w].find.take().is_some() {
      return true;
    }
    let Some(p) = self.a.pane_mut(on) else { return true };
    if p.left.is_some() {
      if key == VK_RETURN {
        self.a.act(w, Do::Again(on), (0.0, 0.0));
      }
      return true;
    }
    if key == VK_RETURN && bare {
      p.enter();
      return true;
    }
    match keys::encode(c, p.mode().contains(TermMode::APP_CURSOR), !p.shell.unix()) {
      Some(t) => {
        p.press(t);
        true
      }
      None => false,
    }
  }

  fn on_char(&mut self, id: isize, c: char, alt: bool) {
    if std::mem::take(&mut self.eat) {
      return;
    }
    let Some((w, s)) = self.at(id) else { return };
    if self.a.wins[w].over.is_some() {
      return;
    }
    self.awake(s);
    if let Some(f) = self.a.wins[w].find.as_mut().filter(|f| f.typing) {
      if !c.is_control() && !alt {
        f.edit.insert(&c.to_string());
        self.a.look_for(w, true, true);
      }
      return;
    }
    let on = self.a.wins[w].pane();
    if let Some(p) = self.a.pane_mut(on).filter(|p| p.left.is_none()) {
      p.press(if alt { format!("\x1b{c}") } else { c.to_string() });
    }
  }

  fn on_hover(&mut self, id: isize, h: Hover) -> How {
    let Some((w, s)) = self.at(id) else { return How::No };
    let (at, files, drop) = match h {
      Hover::Over(at, f, _) => (at, f, false),
      Hover::Drop(at, f, _) => (at, f, true),
      Hover::Gone => {
        self.a.wins[w].files = None;
        self.sheets[s].dirty = true;
        return How::No;
      }
    };
    let k = self.sheets[s].scale;
    let at = (at.0 / k, at.1 / k);
    let win = &mut self.a.wins[w];
    let to = win.places.iter().find(|p| p.1.has(at)).map(|p| p.0).filter(|_| win.over.is_none() && !files.is_empty());
    if win.files != to {
      win.files = to;
      self.sheets[s].dirty = true;
    }
    let Some(p) = to else { return How::No };
    if drop {
      self.a.wins[w].files = None;
      self.a.focus(w, p);
      if let Some(p) = self.a.pane_mut(p).filter(|p| p.left.is_none()) {
        let text: Vec<String> = files.iter().map(|f| shells::quote_path(&f.to_string_lossy(), p.shell)).collect();
        p.paste(&(text.join(" ") + " "));
      }
      front(hwnd(id));
      self.sheets[s].dirty = true;
    }
    How::Link
  }

  fn event(&mut self, e: Ev) {
    match e {
      Ev::Move(id, at) => self.on_move(id, at),
      Ev::Leave(id) => {
        if let Some((w, s)) = self.at(id).filter(|_| self.pressed.is_none() && self.grab.is_none()) {
          self.sheets[s].memory.mouse = None;
          self.sheets[s].hover(None);
          self.sheets[s].dirty |= self.a.wins[w].link.take().is_some();
        }
      }
      Ev::Down(id, b, n) => self.on_down(id, b, n),
      Ev::Up(id, b) => self.on_up(id, b),
      Ev::Lost(id) => {
        if let Some((w, s)) = self.at(id) {
          let win = &mut self.a.wins[w];
          (win.carried, win.drop) = (None, None);
          (self.grab, self.pressed) = (None, None);
          self.sheets[s].memory.down = None;
          self.sheets[s].dirty = true;
        }
      }
      Ev::Wheel(id, by) => self.on_wheel(id, by),
      Ev::Key(id, c) => self.eat = self.on_key(id, c),
      Ev::Char(id, c) => self.on_char(id, c, false),
      Ev::Alt(id, c) => self.on_char(id, c, true),
      Ev::Size(id) => self.resized(id),
      Ev::Moved(id) => self.moved(id),
      Ev::Front(id, on) => {
        if let Some((w, s)) = self.at(id) {
          self.a.wins[w].front = on;
          let pane = self.a.wins[w].pane();
          if let Some(p) = self.a.pane(pane).filter(|p| p.mode().contains(TermMode::FOCUS_IN_OUT)) {
            p.write(if on { "\x1b[I" } else { "\x1b[O" });
          }
          self.awake(s);
        }
      }
      Ev::Dirty(id) => self.dirty(id),
      Ev::Theme => self.settle(),
      Ev::Env => {
        if let Some((_, path)) = super::pty::fresh_env().into_iter().find(|v| v.0.eq_ignore_ascii_case("PATH")) {
          std::env::set_var("PATH", path);
        }
      }
      Ev::Names => self.all_dirty(),
      Ev::Press(id, key) => {
        let hit = self.at(id).and_then(|(_, s)| self.sheets[s].memory.hits.iter().find(|h| h.key == key && h.on).cloned());
        if let Some(Act::Term(d)) = hit.map(|h| h.act) {
          self.do_act(id, d, &key);
        }
      }
      Ev::Close(id) => {
        if let Some((w, s)) = self.at(id) {
          self.a.close_window(w);
          self.sheets[s].dirty = true;
        }
      }
      Ev::Adopt(luna) => self.adopt(luna),
      Ev::LunaLeft(luna) if self.luna == Some(luna) => {
        self.luna = None;
        self.quit |= self.sheets.is_empty();
      }
      Ev::LunaLeft(_) => {}
      Ev::Quit => self.quit = true,
    }
  }

  fn wants(&mut self) {
    while !self.a.wants.is_empty() {
      match self.a.wants.remove(0) {
        Want::Window(shell, dir, run) => _ = self.open_window(shell, Some(dir), run),
        Want::Close(id) => {
          if let Some((w, s)) = self.at(id) {
            self.a.save();
            self.a.gone(w);
            let sheet = self.sheets.remove(s);
            unsafe {
              let _ = windows::Win32::System::Ole::RevokeDragDrop(sheet.w);
              let _ = DestroyWindow(sheet.w);
            }
            self.quit |= self.sheets.is_empty() && self.luna.is_none();
            self.rested = false;
          }
        }
        Want::Minimize(id) => _ = unsafe { ShowWindow(hwnd(id), SW_MINIMIZE) },
        Want::Maximize(id) => _ = unsafe { ShowWindow(hwnd(id), if IsZoomed(hwnd(id)).as_bool() { SW_RESTORE } else { SW_MAXIMIZE }) },
        Want::Flash(id) => {
          let f = FLASHWINFO { cbSize: size_of::<FLASHWINFO>() as u32, hwnd: hwnd(id), dwFlags: FLASHW_TRAY | FLASHW_TIMERNOFG, uCount: 3, ..Default::default() };
          let _ = unsafe { FlashWindowEx(&f) };
        }
        Want::Look => self.settle(),
      }
    }
  }

  fn timers(&mut self) -> Option<Duration> {
    let mut next = vec![];
    let busy = self.typed.elapsed() < BLINKS;
    let left = BLINK.saturating_sub(self.blink.elapsed());
    for s in &mut self.sheets {
      if let Some(t) = s.next_tip() {
        if t <= Duration::from_millis(1) { s.dirty = true } else { next.push(t) }
      }
      let Some(w) = self.a.wins.iter_mut().find(|w| w.id == s.w.0 as isize) else { continue };
      if let Some(n) = &w.note {
        let left = view::NOTE.saturating_sub(n.1.elapsed());
        if left.is_zero() {
          (w.note, s.dirty) = (None, true);
        } else {
          next.push(left);
        }
      }
      if !w.front || !s.shown {
        continue;
      }
      if busy {
        if left.is_zero() {
          s.memory.caret_on ^= true;
          s.dirty = true;
        }
        next.push(if left.is_zero() { BLINK } else { left });
      } else if !s.memory.caret_on {
        (s.memory.caret_on, s.dirty) = (true, true);
      }
    }
    if left.is_zero() {
      self.blink = Instant::now();
    }
    if let Some((id, Grab::Select(p))) = self.grab {
      if let Some((s, c)) = self.at(id).and_then(|(w, s)| Some((s, self.cell_of(w, s, p)?))) {
        let rows = self.a.pane(p).map_or(0, |p| p.cells.1) as f32;
        if c.1 < 0.0 || c.1 > rows {
          if let Some(x) = self.a.pane_mut(p) {
            x.scroll(Roll::Delta(if c.1 < 0.0 { 1 } else { -1 }));
            let to = x.point(c.0, c.1);
            x.select_to(to);
          }
          self.sheets[s].dirty = true;
          next.push(ROLL);
        }
      }
    }
    next.into_iter().min()
  }

  fn frame(&mut self) -> bool {
    let (mut drew, mut again) = (false, false);
    for s in 0..self.sheets.len() {
      let id = self.sheets[s].w.0 as isize;
      let Some(w) = self.a.win(id) else { continue };
      if !self.sheets[s].shown {
        self.resized(id);
      } else if !self.sheets[s].dirty || unsafe { IsIconic(hwnd(id)).as_bool() } {
        continue;
      }
      self.ready();
      let Some(gpu) = &self.gpu else { continue };
      let (a, t) = (&mut self.a, self.theme);
      if !self.sheets[s].render(gpu, self.reduced, |s, c| paint(s, c, a, w, t)) {
        self.sheets[s].surface = None;
        again = true;
      }
      drew = true;
      let name = self.a.pane(self.a.wins[w].pane()).map(|p| p.name() + " - ").unwrap_or_default();
      let title = wide(&format!("{}{name}Luna Terminal", if self.a.admin { "Administrator: " } else { "" }));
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
      let places: Vec<_> = self.sheets.iter().map(|s| {
        let mut at = POINT::default();
        let _ = unsafe { windows::Win32::Graphics::Gdi::ClientToScreen(s.w, &mut at) };
        (s.w, RECT { left: at.x, top: at.y, right: at.x + s.size.0 as i32, bottom: at.y + s.size.1 as i32 }, s.scale, &s.memory)
      }).collect();
      uia::keep(places.into_iter());
    }
    drew
  }

  fn step(&mut self) -> Option<Duration> {
    while let Some(e) = EVENTS.with_borrow_mut(|q| q.pop_front()) {
      self.event(e);
    }
    let mut touched = vec![];
    while let Ok(m) = self.rx.try_recv() {
      let was = if let Msg::Left(p, _) = &m { self.a.holder(*p).map(|h| self.a.wins[h.0].id) } else { None };
      touched.extend(was);
      if let Some(p) = self.a.on(m) {
        touched.extend(self.a.holder(p).map(|h| self.a.wins[h.0].id));
      }
    }
    touched.into_iter().for_each(|id| self.dirty(id));
    self.wants();
    let wait = self.timers();
    if self.frame() || !self.a.wants.is_empty() {
      return Some(Duration::ZERO);
    }
    if !self.rested {
      self.rested = true;
      if let Some(g) = &self.gpu {
        g.rest();
      }
    }
    wait
  }
}

pub fn paint(s: &mut Sheet, c: &mut crate::canvas::Canvas, a: &mut App, w: usize, t: Theme) {
  let size = s.area();
  let key = format!("{}/{:?}", crate::files::sheet::PLACE, Field::Term);
  let find = a.wins[w].find.as_ref();
  let m = &mut s.memory;
  if find.is_some_and(|f| f.typing) && a.wins[w].over.is_none() {
    m.focus = Some(key);
  } else if m.focus.as_ref() == Some(&key) {
    m.focus = None;
  }
  let fields: HashMap<Field, crate::edit::Edit> = find.map(|f| (Field::Term, f.edit.clone())).into_iter().collect();
  let bounds = crate::geom::rect(0.0, 0.0, size.0, size.1);
  view::draw(&mut Ui { c, t, m, fields: &fields, off: (0.0, 0.0), bounds, alive: true }, a, w, size, s.scale);
  s.tips(c, t);
}

fn front(w: HWND) {
  unsafe {
    if !SetForegroundWindow(w).as_bool() {
      crate::sys::windows::unlock_focus();
      let _ = SetForegroundWindow(w);
    }
  }
}

fn turn() -> Option<Duration> {
  with(Host::step).flatten()
}

pub fn run(ask: Option<Ask>, luna: Option<u32>, admin: bool) -> i32 {
  let early = Early::start();
  let _ = unsafe { windows::Win32::System::Ole::OleInitialize(None) };
  match Host::new(admin, early) {
    Ok(h) => HOST.set(Some(h)),
    Err(e) => {
      eprintln!("Luna Terminal could not start: {e}");
      return 2;
    }
  }
  let ready = with(|h| {
    if let Some(l) = luna {
      h.adopt(l);
      h.ready();
    }
    ask.is_none_or(|a| h.open(a))
  });
  if !ready.unwrap_or(false) {
    return 2;
  }
  let mut wait = turn();
  while with(|h| !h.quit).unwrap_or(false) {
    pump(wait.map_or(INFINITE_WAIT, |d| if d.is_zero() { 0 } else { (d.as_millis() as u32).saturating_add(1) }));
    wait = turn();
  }
  let sheets = with(|h| {
    h.a.save();
    std::mem::take(&mut h.sheets)
  });
  for s in sheets.unwrap_or_default() {
    unsafe {
      let _ = windows::Win32::System::Ole::RevokeDragDrop(s.w);
      let _ = DestroyWindow(s.w);
    }
  }
  HOST.take();
  0
}

#[cfg(test)]
mod tests {
  use super::super::app::Settings;
  use super::*;

  #[test]
  fn every_part_draws_inside_the_window() {
    let gpu = Gpu::new().unwrap();
    let (post, _rx) = Post::quiet();
    let mut a = App::new(post, true);
    a.set = Settings { shell: Shell::Cmd, ..Settings::default() };
    a.wins.push(Win::new(1));
    a.new_tab(0, None, Some("C:\\".into()), None);
    let mut s = Sheet::new(HWND::default(), 1.25);
    s.size = (1000, 700);
    let (theme, _) = look(crate::config::Tone::Dark, APPS_TONE, &Default::default());
    let mut draw = |a: &mut App| {
      s.begin(true);
      gpu.picture(1000, 700, 1.25, |c| paint(&mut s, c, a, 0, theme)).unwrap();
      s.end();
      s.memory.hits.iter().map(|h| (h.key.clone(), h.at)).collect::<Vec<_>>()
    };
    let has = |hits: &[(String, Rect)], k: &str| hits.iter().any(|h| h.0 == k && h.1.w > 0.0 && h.1.r() <= 800.5 && h.1.b() <= 560.5);
    let one = a.wins[0].pane();
    a.act(0, Do::Split(false), (0.0, 0.0));
    let two = a.wins[0].pane();
    a.act(0, Do::Find, (0.0, 0.0));
    let hits = draw(&mut a);
    for k in [format!("w/p{one}"), format!("w/p{two}"), "w/find-back".into(), "w/sets".into(), "w/cap-close".into(), "w/Term".into()] {
      assert!(has(&hits, &k), "{k}");
    }
    a.act(0, Do::FindShut, (0.0, 0.0));
    a.wins[0].say("A note");
    a.act(0, Do::PaneMenu(two), (790.0, 550.0));
    let hits = draw(&mut a);
    assert!(has(&hits, "w/menu") && has(&hits, "w/menu0") && has(&hits, "w/note"));
    a.paste(0, "one\r\ntwo\r\n");
    assert!(has(&draw(&mut a), "w/over-b1"));
    a.act(0, Do::Shut, (0.0, 0.0));
    a.on(Msg::Left(two, 3));
    assert!(has(&draw(&mut a), &format!("w/left{two}0")));
  }
}
