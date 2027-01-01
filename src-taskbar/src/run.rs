use crate::act::{Act, Field, Panel, Tab, TABS};
use crate::app::{self, App, Carried, Msg, Post, Want, Work};
use crate::canvas::{Gpu, Image};
use crate::config::{self, Edge, Hide, Tone};
use crate::edit::{Edit, Move};
use crate::keys::{self, Taken};
use crate::link::Link;
use crate::marks::{self, Mark, Tool};
use crate::pane::{no_region, Pane, TALL};
use crate::sys::{self, audio, clip, drops, find, light, load, media, net, notes, pictures, tray, wallpaper, watch, windows as win};
use crate::theme::{hex, Style, Theme};
use crate::ui::*;
use crate::views::{self, BAR};
use crate::{dock, geom::rect, guard, uia};
use std::cell::{Cell, RefCell};
use std::collections::VecDeque;
use std::rc::Rc;
use std::sync::mpsc::{channel, Receiver};
use std::time::{Duration, Instant};
use windows::core::w;
use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::System::DataExchange::{AddClipboardFormatListener, RemoveClipboardFormatListener};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Accessibility::{SetWinEventHook, UnhookWinEvent, HCF_HIGHCONTRASTON, HIGHCONTRASTW, HWINEVENTHOOK};
use windows::Win32::UI::Controls::WM_MOUSELEAVE;
use windows::Win32::UI::Shell::ABN_FULLSCREENAPP;
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::Graphics::Gdi::ScreenToClient;
use windows::Win32::UI::WindowsAndMessaging::*;

const MAIN: windows::core::PCWSTR = w!("LunaBarMain");
const SHOW: windows::core::PCWSTR = w!("LunaBarShow");
const INPUT: windows::core::PCWSTR = w!("LunaBarInput");
const PREVIEW_AFTER: Duration = Duration::from_millis(320);
const PREVIEW_GONE: Duration = Duration::from_millis(260);
const BAR_TONE: &str = "SystemUsesLightTheme";
const BLINK: Duration = Duration::from_millis(530);

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Button {
  Left,
  Middle,
  Right,
}

pub enum Ev {
  BarBack,
  Move(isize, f32, f32),
  Leave(isize),
  Down(isize, Button),
  Up(isize, Button),
  Wheel(isize, f32, (f32, f32)),
  Key(u16),
  Char(char),
  Lost(isize),
  Windows,
  Flash(isize, bool),
  Copied,
  Look,
  Screens,
  Explorer,
  Press(isize, String),
  Drop(isize, drops::Drop),
  Quit,
}

thread_local! {
  static EVENTS: RefCell<VecDeque<Ev>> = const { RefCell::new(VecDeque::new()) };
  static SHELL: Cell<(u32, u32)> = const { Cell::new((0, 0)) };
  static HALF: Cell<u16> = const { Cell::new(0) };
  static HOST: RefCell<Option<Host>> = const { RefCell::new(None) };
}

pub fn push(e: Ev) {
  EVENTS.with_borrow_mut(|q| {
    if let (Ev::Move(w, ..), Some(Ev::Move(o, ..))) = (&e, q.back()) {
      if w == o {
        q.pop_back();
      }
    }
    q.push_back(e);
  });
}

pub fn point(l: LPARAM) -> (f32, f32) {
  ((l.0 & 0xffff) as i16 as f32, (l.0 >> 16 & 0xffff) as i16 as f32)
}

unsafe extern "system" fn main_proc(w: HWND, m: u32, a: WPARAM, l: LPARAM) -> LRESULT {
  let (shell, created) = SHELL.get();
  match m {
    _ if shell != 0 && m == shell => match a.0 as u32 & 0xffff {
      HSHELL_REDRAW => {
        push(if a.0 as u32 & 0x8000 != 0 { Ev::Flash(l.0, true) } else { Ev::Windows });
      }
      _ if a.0 as u32 == 0x8006 => push(Ev::Flash(l.0, true)),
      _ => push(Ev::Windows),
    },
    _ if created != 0 && m == created && a.0 != tray::OUR_WORD => push(Ev::Explorer),
    WM_CLIPBOARDUPDATE => push(Ev::Copied),
    WM_SETTINGCHANGE if a.0 as u32 == SPI_SETWORKAREA.0 => push(Ev::Screens),
    WM_SETTINGCHANGE | WM_THEMECHANGED | WM_SYSCOLORCHANGE | WM_DWMCOLORIZATIONCOLORCHANGED => push(Ev::Look),
    WM_DISPLAYCHANGE => push(Ev::Screens),
    WM_CLOSE => push(Ev::Quit),
    WM_ENDSESSION if a.0 != 0 => {
      if HOST.with(|h| h.try_borrow_mut().ok().and_then(|mut h| h.as_mut().map(Host::leave))).is_none() {
        guard::restore();
      }
      push(Ev::Quit);
    }
    _ => return DefWindowProcW(w, m, a, l),
  }
  LRESULT(0)
}

unsafe extern "system" fn input_proc(w: HWND, m: u32, a: WPARAM, l: LPARAM) -> LRESULT {
  let id = w.0 as isize;
  if matches!(m, WM_LBUTTONDOWN | WM_LBUTTONDBLCLK | WM_LBUTTONUP | WM_MBUTTONDOWN | WM_MBUTTONUP | WM_RBUTTONDOWN | WM_RBUTTONUP) {
    let p = point(l);
    push(Ev::Move(id, p.0, p.1));
  }
  match m {
    WM_MOUSEMOVE => {
      let p = point(l);
      let mut t = TRACKMOUSEEVENT { cbSize: size_of::<TRACKMOUSEEVENT>() as u32, dwFlags: TME_LEAVE, hwndTrack: w, dwHoverTime: 0 };
      let _ = TrackMouseEvent(&mut t);
      push(Ev::Move(id, p.0, p.1));
    }
    WM_MOUSELEAVE => push(Ev::Leave(id)),
    dock::TOLD if a.0 as u32 == ABN_FULLSCREENAPP => push(Ev::Windows),
    WM_LBUTTONDOWN | WM_LBUTTONDBLCLK => {
      SetCapture(w);
      push(Ev::Down(id, Button::Left));
    }
    WM_LBUTTONUP => {
      push(Ev::Up(id, Button::Left));
      let _ = ReleaseCapture();
    }
    WM_MBUTTONDOWN => push(Ev::Down(id, Button::Middle)),
    WM_MBUTTONUP => push(Ev::Up(id, Button::Middle)),
    WM_RBUTTONDOWN => push(Ev::Down(id, Button::Right)),
    WM_RBUTTONUP => push(Ev::Up(id, Button::Right)),
    WM_MOUSEWHEEL => {
      let p = point(l);
      let mut p = POINT { x: p.0 as i32, y: p.1 as i32 };
      let _ = ScreenToClient(w, &mut p);
      push(Ev::Wheel(id, (a.0 >> 16 & 0xffff) as i16 as f32 / 120.0, (p.x as f32, p.y as f32)));
    }
    WM_MOUSEACTIVATE => return LRESULT(MA_NOACTIVATE as isize),
    WM_KEYDOWN | WM_SYSKEYDOWN if a.0 as u16 != VK_F4.0 => push(Ev::Key(a.0 as u16)),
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
        push(Ev::Char(c));
      }
    }
    WM_ACTIVATE if a.0 & 0xffff == WA_INACTIVE as usize => push(Ev::Lost(l.0)),
    WM_DPICHANGED => push(Ev::Screens),
    WM_GETOBJECT => {
      if let Some(r) = uia::answer(w, a, l) {
        return r;
      }
      return DefWindowProcW(w, m, a, l);
    }
    WM_ERASEBKGND => return LRESULT(1),
    WM_CLOSE => {}
    _ => return DefWindowProcW(w, m, a, l),
  }
  LRESULT(0)
}

unsafe extern "system" fn show_proc(w: HWND, m: u32, a: WPARAM, l: LPARAM) -> LRESULT {
  DefWindowProcW(w, m, a, l)
}

unsafe extern "system" fn on_event(_: HWINEVENTHOOK, _: u32, w: HWND, object: i32, child: i32, _: u32, _: u32) {
  if object == 0 && child == 0 && !w.is_invalid() {
    push(Ev::Windows);
  }
}

unsafe extern "system" fn on_shown(_: HWINEVENTHOOK, _: u32, w: HWND, object: i32, child: i32, _: u32, _: u32) {
  if object == 0 && child == 0 && guard::is_windows_bar(w) {
    push(Ev::BarBack);
  }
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
  let dark = if contrast { let c = unsafe { windows::Win32::Graphics::Gdi::GetSysColor(windows::Win32::Graphics::Gdi::COLOR_WINDOW) }; c & 0xff < 128 } else { dark };
  (Theme::new(dark, contrast, accent()).styled(style), !moves.as_bool())
}

pub struct Host {
  pub a: App,
  rx: Receiver<Msg>,
  gpu: Gpu,
  panes: Vec<Pane>,
  theme: Theme,
  reduced: bool,
  trial: bool,
  hold: bool,
  before: isize,
  pressed: Option<(isize, String, (f32, f32), Button)>,
  sliding: Option<Slide>,
  drawing: bool,
  hover: Option<(String, Instant)>,
  leaving: Option<Instant>,
  blink: Instant,
  look_at: Option<Instant>,
  screens_at: Option<Instant>,
  repaper: bool,
  shown_hook: HWINEVENTHOOK,
  tick_at: Instant,
  drop_over: Option<(Act, Instant)>,
  tray_on: bool,
  took: bool,
  dock: std::sync::mpsc::Sender<dock::Ask>,
  guard: Option<std::process::Child>,
  was_open: bool,
  quit: bool,
  rested: bool,
  gen: u64,
  frames: u64,
}

fn register() {
  unsafe {
    let me = GetModuleHandleW(None).unwrap_or_default().into();
    let arrow = LoadCursorW(None, IDC_ARROW).unwrap_or_default();
    for (name, proc) in [(MAIN, main_proc as unsafe extern "system" fn(HWND, u32, WPARAM, LPARAM) -> LRESULT), (SHOW, show_proc), (INPUT, input_proc)] {
      RegisterClassW(&WNDCLASSW { style: CS_DBLCLKS, lpfnWndProc: Some(proc), hInstance: me, hCursor: arrow, lpszClassName: name, ..Default::default() });
    }
  }
}

fn window(class: windows::core::PCWSTR, ex: WINDOW_EX_STYLE, at: RECT) -> HWND {
  unsafe {
    let me = GetModuleHandleW(None).unwrap_or_default();
    let title = if class == INPUT { w!("Luna taskbar") } else { w!("") };
    CreateWindowExW(ex, class, title, WS_POPUP, at.left, at.top, at.right - at.left, at.bottom - at.top, None, None, Some(me.into()), None).unwrap_or_default()
  }
}

pub fn running() -> Option<HWND> {
  unsafe { FindWindowW(MAIN, None) }.ok().filter(|w| !w.is_invalid())
}

pub fn work(post: &Post, dir: &std::path::Path, cache: &std::path::Path) -> Work {
  let (p, q) = (post.clone(), post.clone());
  let (ask, asks) = channel::<String>();
  let shots = app::shots_dir();
  let post2 = post.clone();
  sys::worker("pictures", move || {
    while let Ok(key) = asks.recv() {
      let i = picture(&key);
      post2.send(Msg::Picture(key, i));
    }
  });
  watch::folder(dir, post.with(Msg::Changed));
  let (told, found) = (post.with(Msg::Shots), post.with(Msg::Shots));
  if shots.is_dir() {
    watch::folder(&shots, told);
  } else if shots.parent().is_some() {
    sys::worker("shots", move || {
      while !shots.is_dir() {
        std::thread::sleep(Duration::from_secs(5));
      }
      watch::folder(&shots, told);
      found(std::fs::read_dir(&shots).into_iter().flatten().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect());
    });
  }
  let nova = std::path::PathBuf::from(std::env::var_os("APPDATA").unwrap_or_default()).join("nova");
  let nova_link = Link::new(nova.join("status-channel.json"), post.with(Msg::Nova));
  let again = nova_link.clone();
  if nova.exists() {
    watch::folder(&nova, move |names| {
      if names.is_empty() || names.iter().any(|n| n.eq_ignore_ascii_case("status-channel.json")) {
        again.look_again();
      }
    });
  }
  Work {
    media: media::start(post.with(Msg::Media)),
    sound: audio::start(post.with(Msg::Sound)),
    notes: notes::start(post.with(Msg::Notes)),
    net: net::start(post.with(Msg::Net)),
    light: light::start(post.with(Msg::Light)),
    load: load::start(post.with(Msg::Load)),
    find: find::start(cache.join("files.list"), move |w, l| p.send(Msg::Found(w, l))),
    pictures: ask,
    luna: Some(Link::new(dir.join("taskbar-link.json"), q.with(Msg::Luna))),
    nova: Some(nova_link),
    post: post.clone(),
  }
}

fn picture(key: &str) -> Option<Image> {
  let (kind, id) = key.split_once(':')?;
  match kind {
    "app" if crate::files::is_us(id) => pictures::from_ico(include_bytes!("../res/luna-files.ico"), 48).ok(),
    "app" => pictures::from_shell(&if sys::apps::is_path(id) { id.into() } else { sys::apps::shell_name(id) }, 48, false),
    "file" => pictures::from_shell(id, 96, true),
    "img" => pictures::from_file(id, 640).ok(),
    "wall" => pictures::from_file(id, 320).ok(),
    "win" => pictures::from_window(win::handle(id.parse().ok()?)),
    _ => None,
  }
}

impl Host {
  pub fn new(trial: bool) -> windows::core::Result<Host> {
    register();
    uia::tell(|a| match a {
      uia::Asked::Names => {
        push(Ev::Windows);
        push(Ev::Look);
      }
      uia::Asked::Press(w, key) => push(Ev::Press(w, key)),
    });
    let main = window(MAIN, WS_EX_TOOLWINDOW, RECT::default());
    let (tx, rx) = channel();
    let post = Post { tx, wake: main.0 as isize };
    let dir = config::dir();
    let _ = std::fs::create_dir_all(&dir);
    let _ = std::fs::create_dir_all(config::cache_dir());
    unsafe {
      let shell = RegisterWindowMessageW(w!("SHELLHOOK"));
      let created = RegisterWindowMessageW(w!("TaskbarCreated"));
      SHELL.set((shell, created));
      let _ = RegisterShellHookWindow(main);
      let _ = AddClipboardFormatListener(main);
      for (from, to) in [(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND), (EVENT_SYSTEM_MOVESIZEEND, EVENT_SYSTEM_MOVESIZEEND), (EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZEEND), (EVENT_OBJECT_CLOAKED, EVENT_OBJECT_UNCLOAKED)] {
        SetWinEventHook(from, to, None, Some(on_event), 0, 0, WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS);
      }
    }
    let work = work(&post, &dir, &config::cache_dir());
    let mut a = App::new(work, dir, config::cache_dir());
    if trial {
      a.cfg.takeover = Default::default();
      a.cfg.enabled = true;
    }
    crate::canvas::use_fonts(&a.cfg.style.font, "");
    let (theme, reduced) = look(a.cfg.tone, BAR_TONE, &a.cfg.style);
    let p = post.clone();
    load::watch_privacy(move |m, c| p.send(Msg::Private(m, c)));
    let p = post.clone();
    keys::start(move |k| p.send(Msg::Key(k)));
    a.reload_apps();
    a.want_level();
    a.tidy_watch();
    let p = post.clone();
    sys::trash::watch(move |held| p.send(Msg::Bin(held)));
    let mut h = Host {
      a, rx, gpu: Gpu::new()?, panes: vec![], theme, reduced, trial, hold: false, before: 0, pressed: None, sliding: None, drawing: false, hover: None, leaving: None, blink: Instant::now(),
      look_at: None, screens_at: None, repaper: false, shown_hook: HWINEVENTHOOK::default(), tick_at: Instant::now(), drop_over: None, tray_on: false, took: false, dock: dock::start(), guard: None, was_open: false, quit: false, rested: false, gen: 0, frames: 0,
    };
    h.take_over();
    h.a.look_at_windows();
    h.arrange();
    Ok(h)
  }

  fn take_over(&mut self) {
    let t = self.a.cfg.takeover.clone();
    if !self.trial && !self.took {
      if self.guard.is_none() {
        self.guard = guard::detached(&["--guard", &std::process::id().to_string()]).ok();
      }
      if self.guard.is_some() && guard::hide_windows_bar().is_ok() {
        self.took = true;
        self.watch_explorer();
        tray::start(self.a.work.post.with(Msg::Tray));
        self.tray_on = true;
      } else {
        self.a.say('\u{E783}', "The Windows taskbar was kept", "Luna could not start its safety check", app::Mood::Bad);
      }
    }
    if self.took && self.a.cfg.bin {
      guard::hide_desktop_bin();
    } else if self.took {
      guard::show_desktop_bin();
    }
    let chord = |key: &str| if t.capture { keys::chord(key) } else { 0 };
    keys::take(Taken { print: t.capture, shot: chord(&self.a.cfg.capture_key), film: chord(&self.a.cfg.record_key), start: t.start, slots: self.took, clipboard: t.clipboard, quick: t.quick, switcher: t.switcher, same_app: t.same_app, copy_text: t.copy_text, files: false, terminal: self.a.cfg.terminal, talk: self.a.cfg.dictation.key() });
  }

  fn watch_explorer(&mut self) {
    unsafe {
      if !self.shown_hook.is_invalid() {
        let _ = UnhookWinEvent(self.shown_hook);
      }
      let pid = guard::bars().first().map(|w| win::process_of(*w)).unwrap_or(0);
      self.shown_hook = if pid == 0 { HWINEVENTHOOK::default() } else { SetWinEventHook(EVENT_OBJECT_SHOW, EVENT_OBJECT_SHOW, None, Some(on_shown), pid, 0, WINEVENT_OUTOFCONTEXT) };
    }
  }

  fn give_back(&mut self) {
    if self.tray_on {
      tray::stop();
      self.tray_on = false;
      self.a.tray.clear();
    }
    if self.took {
      dock::free(&self.dock);
      guard::restore();
      self.took = false;
    }
  }

  fn arrange(&mut self) {
    for p in &mut self.panes {
      p.drop_thumbs();
      p.surface = None;
      drops::refuse(p.input);
      unsafe {
        let _ = DestroyWindow(p.show);
        let _ = DestroyWindow(p.input);
      }
    }
    self.panes.clear();
    let screens = win::screens();
    self.a.screens = screens.clone();
    self.a.shut();
    let mut strips = vec![];
    for s in screens.into_iter().filter(|s| self.a.cfg.all_screens || s.main) {
      let area = s.area;
      let bar = (BAR * s.scale).round() as i32;
      let top = self.a.cfg.edge == Edge::Top;
      let input = window(INPUT, WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW, area);
      let mut edge = if top { area.top } else { area.bottom };
      let keep = self.a.cfg.hide == Hide::Never;
      if !self.took {
        edge = if top { s.work.top } else { s.work.bottom };
      } else if keep {
        let at = if top { RECT { bottom: area.top + bar, ..area } } else { RECT { top: area.bottom - bar, ..area } };
        strips.push(dock::Strip { window: input.0 as isize, at, top });
      }
      let tall = ((TALL * s.scale) as i32).min(if top { area.bottom - edge } else { edge - area.top });
      let place = if top { RECT { top: edge, bottom: edge + tall, ..area } } else { RECT { top: edge - tall, bottom: edge, ..area } };
      let show = window(SHOW, WS_EX_NOREDIRECTIONBITMAP | WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, place);
      unsafe {
        no_region(input);
        let _ = SetLayeredWindowAttributes(input, COLORREF(0), 1, LWA_ALPHA);
        let _ = SetWindowPos(input, Some(HWND_TOPMOST), place.left, place.top, place.right - place.left, place.bottom - place.top, SWP_NOACTIVATE);
        let _ = SetLayeredWindowAttributes(show, COLORREF(0), 255, LWA_ALPHA);
      }
      let mut p = Pane::new(s, show, input, place);
      p.surface = self.gpu.surface(show, (place.right - place.left) as u32, tall as u32).ok();
      let id = input.0 as isize;
      drops::accept(input, move |d| {
        push(Ev::Drop(id, d));
        true
      });
      p.look_covered(&self.a);
      self.panes.push(p);
    }
    let _ = self.dock.send(dock::Ask::Hold(strips));
    self.scenes();
    self.fullscreen(true);
  }

  fn scenes(&mut self) {
    self.gen += 1;
    for p in &self.panes {
      let (id, area, gen, post) = (p.screen.id, p.screen.area, self.gen, self.a.work.post.clone());
      sys::worker("wallpaper", move || {
        let s = wallpaper::scene(area);
        post.send(Msg::Scene(id, gen, s));
      });
    }
  }

  fn fullscreen(&mut self, all: bool) {
    let front = win::front();
    for p in &mut self.panes {
      let full = win::covers(front, p.screen.area) && self.a.open.is_none();
      unsafe {
        let shown = IsWindowVisible(p.show).as_bool();
        if shown == full || all {
          let how = if full { SW_HIDE } else { SW_SHOWNOACTIVATE };
          let _ = ShowWindow(p.show, how);
          let _ = ShowWindow(p.input, how);
          p.dirty = !full;
        }
      }
    }
  }

  fn follow_open(&mut self) {
    let open = self.a.open.is_some();
    if std::mem::replace(&mut self.was_open, open) != open {
      self.fullscreen(false);
    }
  }

  fn pane(&self, input: isize) -> Option<usize> {
    self.panes.iter().position(|p| p.input.0 as isize == input)
  }

  fn open_pane(&self) -> Option<usize> {
    let s = self.a.open.as_ref()?.screen;
    self.panes.iter().position(|p| p.screen.id == s)
  }

  fn all_dirty(&mut self) {
    for p in &mut self.panes {
      p.dirty = true;
    }
  }

  fn do_act(&mut self, act: Act, key: &str) {
    self.a.clicked = key.strip_prefix("bar/").unwrap_or("").to_string();
    self.a.clicked_at = self.panes.iter().find_map(|p| p.on_screen(key)).unwrap_or_default();
    let at = self.panes.iter().find_map(|p| p.memory.mouse.map(|m| (p.screen.id, m)));
    match &act {
      Act::AppMenu(_) | Act::BarMenu | Act::BinMenu(_) | Act::TerminalMenu | Act::Tidy(crate::tidy::Do::Other(_)) => {
        self.a.act(act);
        if self.a.menu.is_empty() {
          return;
        }
        let (screen, m) = at.unwrap_or((self.panes.first().map_or(0, |p| p.screen.id), (S24, S24)));
        self.a.show(Panel::Menu, screen, key, Some(m));
      }
      Act::NextLimit if shift() || self.a.limit_shown().is_some_and(|l| !l.1) => self.a.act(Act::Open(Panel::Limits)),
      Act::Edit(f) => {
        if let Some(i) = self.open_pane() {
          let p = &mut self.panes[i].memory;
          p.focus = p.hits.iter().find(|h| h.act == Act::Edit(*f)).map(|h| h.key.clone());
        }
      }
      _ => self.a.act(act),
    }
    self.a.clicked.clear();
    self.all_dirty();
  }

  fn first_field(&mut self) {
    let Some(i) = self.open_pane() else { return };
    let m = &mut self.panes[i].memory;
    if m.focus.is_none() {
      m.focus = m.hits.iter().find(|h| h.role == Role::Field && h.on).map(|h| h.key.clone());
      if m.focus.is_some() {
        self.blink = Instant::now();
        m.caret_on = true;
        self.panes[i].dirty = true;
      }
    }
  }

  fn field(&self) -> Option<Field> {
    if self.a.over.is_some() {
      return None;
    }
    let m = &self.panes[self.open_pane()?].memory;
    let k = m.focus.as_ref()?;
    m.hits.iter().find(|h| h.key == *k).and_then(|h| if let Act::Edit(f) = h.act { Some(f) } else { None })
  }

  fn on_move(&mut self, i: usize, x: f32, y: f32) {
    let k = self.panes[i].scale();
    let at = (x / k, y / k);
    let p = &mut self.panes[i];
    p.memory.mouse = Some(at);
    p.near = p.near || p.hidden;
    if let Some(s) = self.sliding {
      return self.slide(i, s);
    }
    if self.drawing {
      let to = self.on_shot(i, at);
      if let Some(l) = self.a.shot.as_mut().and_then(|s| s.marks.last_mut()) {
        l.drag(to);
        self.panes[i].dirty = true;
      }
      return;
    }
    if let Some((w, key, from, Button::Left)) = self.pressed.clone() {
      if w == self.panes[i].input.0 as isize && self.dragged(i, &key, from, at) {
        return;
      }
    }
    let p = &mut self.panes[i];
    let hot = p.under(at).cloned();
    let key = hot.as_ref().map(|h| h.key.clone());
    if p.memory.hot != key {
      p.memory.hot = key.clone();
      p.dirty = true;
      if let Some(h) = hot.as_ref().filter(|h| h.tip && !h.name.is_empty()) {
        let wait = if h.name.contains('\n') { Duration::from_millis(80) } else { crate::pane::TIP_AFTER };
        p.tip = Some(crate::pane::Tip { key: h.key.clone(), text: h.name.clone(), at: h.at, since: Instant::now().checked_sub(crate::pane::TIP_AFTER - wait).unwrap_or_else(Instant::now), left: None });
      } else {
        p.leave_tip();
      }
      let hand = hot.as_ref().is_some_and(|h| h.role == Role::Field);
      unsafe { SetCursor(LoadCursorW(None, if hand { IDC_IBEAM } else { IDC_ARROW }).ok()) };
    }
    self.preview_hover(i, key);
  }

  fn preview_hover(&mut self, i: usize, key: Option<String>) {
    let peek = matches!(key.as_deref(), Some("bar/cpu" | "bar/ram" | "bar/igpu" | "bar/gpu" | "bar/disk"));
    if peek != self.a.peek {
      self.a.peek = peek;
      self.a.want_level();
    }
    let app = key.as_deref().and_then(|k| k.strip_prefix("bar/app:")).filter(|id| self.a.slots.iter().any(|s| s.id == **id && !s.windows.is_empty())).map(String::from);
    let open = self.a.open.as_ref().map(|o| o.panel);
    match (app, open) {
      (Some(id), Some(Panel::Preview)) => {
        self.leaving = None;
        if self.a.preview.as_ref() != Some(&id) {
          self.a.preview = Some(id.clone());
          if let Some(o) = &mut self.a.open {
            o.from = format!("app:{id}");
            o.screen = self.panes[i].screen.id;
          }
          self.panes[i].dirty = true;
        }
      }
      (Some(id), None) if self.pressed.is_none() => {
        if self.hover.as_ref().map(|h| &h.0) != Some(&id) {
          self.hover = Some((id, Instant::now()));
        }
      }
      (None, Some(Panel::Preview)) => {
        self.hover = None;
        let over = key.is_some_and(|k| k.starts_with("Preview/"));
        self.leaving = if over { None } else { self.leaving.or(Some(Instant::now())) };
      }
      _ => self.hover = None,
    }
  }

  fn pins_before(&self, i: usize, id: &str, x: f32) -> usize {
    let pins = self.a.pins();
    let cells = self.panes[i].memory.hits.iter().filter_map(|h| Some((h.key.strip_prefix("bar/app:")?, h.at.mid().0)));
    cells.filter(|(c, at)| *at < x && !c.eq_ignore_ascii_case(id) && pins.iter().any(|p| p.eq_ignore_ascii_case(c))).count()
  }

  fn dragged(&mut self, i: usize, key: &str, from: (f32, f32), at: (f32, f32)) -> bool {
    let far = (at.0 - from.0).abs().max((at.1 - from.1).abs()) > 6.0;
    let hit = self.panes[i].memory.hits.iter().find(|h| h.key == key).cloned();
    if let Some((id, _)) = self.a.drag_pin.clone() {
      self.a.drag_pin = Some((id.clone(), at.0));
      let to = self.pins_before(i, &id, at.0);
      if self.a.pins().iter().position(|p| *p == id).is_some_and(|n| n != to) {
        self.a.move_pin(&id, to);
      }
      self.panes[i].dirty = true;
      return true;
    }
    if let Some(mut c) = self.a.carried.take() {
      let bar = self.panes[i].pieces.first().copied().unwrap_or_default();
      c.at = at;
      c.to = (at.1 >= bar.y - S8 && at.1 <= bar.b() + S8).then(|| self.pins_before(i, &c.id, at.0));
      self.a.carried = Some(c);
      self.panes[i].dirty = true;
      return true;
    }
    match hit.and_then(|h| h.drag.map(|d| (d, h.role)).or(None)) {
      Some((Drag::Pin(id), _)) if far => {
        let on_bar = key.starts_with("bar/");
        if on_bar && self.a.pins().iter().any(|p| p.eq_ignore_ascii_case(&id)) {
          self.a.drag_pin = Some((id, at.0));
        } else if !on_bar || (at.0 - from.0).abs() > 24.0 {
          self.a.carried = Some(Carried { id, at, to: None, screen: self.panes[i].screen.id });
        }
        self.panes[i].dirty = true;
        true
      }
      Some((Drag::Files(f), _)) if far => {
        self.pressed = None;
        self.panes[i].memory.down = None;
        self.a.wants.push(Want::DragOut(f));
        true
      }
      _ => {
        if let Some(f) = self.field().filter(|f| key.ends_with(&format!("/{f:?}"))) {
          self.caret_at(i, f, key, at, true);
        }
        false
      }
    }
  }

  fn caret_at(&mut self, i: usize, f: Field, key: &str, (x, y): (f32, f32), select: bool) {
    let Some(at) = self.panes[i].memory.hits.iter().find(|h| h.key == key).map(|h| h.at) else { return };
    if f == Field::NoteText {
      let inner = at.pad(S12);
      if let Some(e) = self.a.fields.get_mut(&f) {
        let shift = crate::ui::area_shift(self.gpu.spot(&e.text, BODY, inner.w, e.caret), inner.h);
        e.put(self.gpu.hit_page(&e.text, BODY, inner.w, (x - inner.x, y - inner.y + shift)), select);
      }
      return self.show_caret(i);
    }
    let icon = f != Field::ClaudeMessage;
    let start = at.x + S12 + if icon { 22.0 } else { 0.0 };
    let width = at.r() - S12 - start;
    if let Some(e) = self.a.fields.get_mut(&f) {
      let full = self.gpu.width(&e.text, BODY);
      let before = self.gpu.width(&e.text[..e.caret], BODY);
      let shift = if full <= width { 0.0 } else { (before - width * 0.8).clamp(0.0, full - width + 2.0) };
      let n = self.gpu.hit_text(&e.text, BODY, x - start + shift);
      e.put(n, select);
      self.show_caret(i);
    }
  }

  fn show_caret(&mut self, i: usize) {
    self.blink = Instant::now();
    self.panes[i].memory.caret_on = true;
    self.panes[i].dirty = true;
  }

  fn line_up(&mut self, by: f32) {
    let Some(i) = self.open_pane() else { return };
    let Some(w) = self.panes[i].memory.hits.iter().find(|h| h.act == Act::Edit(Field::NoteText)).map(|h| h.at.w - S24) else { return };
    if let Some(e) = self.a.fields.get_mut(&Field::NoteText) {
      let at = self.gpu.spot(&e.text, BODY, w, e.caret);
      let y = at.mid().1 + by * at.h;
      let n = if y < 0.0 { 0 } else { self.gpu.hit_page(&e.text, BODY, w, (at.x, y)) };
      e.put(n, shift());
    }
  }

  fn on_shot(&self, i: usize, at: (f32, f32)) -> (f32, f32) {
    let (Some(s), Some(h)) = (&self.a.shot, self.panes[i].memory.hits.iter().find(|h| h.key == "Shot/canvas")) else { return at };
    let r = views::over::fit(s, h.at);
    let k = s.image.w as f32 / r.w.max(1.0);
    ((at.0 - r.x) * k, (at.1 - r.y) * k)
  }

  fn slide(&mut self, i: usize, s: Slide) {
    let Some((_, key, ..)) = &self.pressed else { return };
    let m = &self.panes[i].memory;
    let (Some(r), Some(x)) = (m.hits.iter().find(|h| h.key == *key).map(|h| h.at), m.mouse.map(|m| m.0)) else { return };
    self.set_slide(s, ((x - r.x) / r.w.max(1.0)).clamp(0.0, 1.0));
  }

  fn set_slide(&mut self, s: Slide, v: f32) {
    let a = &mut self.a;
    match s {
      Slide::Seek => {
        if let Some(p) = &mut a.playing {
          (p.at, p.taken) = (p.length * v as f64, Instant::now());
        }
      }
      Slide::Volume => {
        a.sound.volume = v;
        let _ = a.work.sound.send(audio::Ask::Volume(v));
      }
      Slide::AppVolume(pid) => {
        if let Some(x) = a.sound.apps.iter_mut().find(|x| x.pid == pid) {
          x.volume = v;
        }
        let _ = a.work.sound.send(audio::Ask::AppVolume(pid, v));
      }
      Slide::Brightness(n) => {
        if let Some(x) = a.light.screens.get_mut(n) {
          x.1 = v;
        }
        let _ = a.work.light.send(light::Ask::Set(n, v));
      }
      Slide::Zoom => {
        if let Some(s) = &mut a.shot {
          s.zoom = 1.0 + v * 4.0;
          if v == 0.0 {
            s.pan = (0.0, 0.0);
          }
        }
      }
      Slide::Mood => {
        if let Some(o) = a.today_data.orbit.as_mut().filter(|_| a.luna_up) {
          o.mood = Some(views::luna::mood_at(v));
        }
      }
    }
    self.all_dirty();
  }

  fn slid(&mut self, s: Slide) {
    if let (Slide::Seek, Some(p)) = (s, &self.a.playing) {
      let _ = self.a.work.media.send(media::Ask::Seek(p.at));
    }
    if let (Slide::Mood, true, Some(mood)) = (s, self.a.luna_up, self.a.today_data.orbit.as_ref().and_then(|o| o.mood)) {
      self.a.act(Act::Luna(serde_json::json!({ "type": "mood", "value": mood })));
    }
  }

  fn on_down(&mut self, i: usize, b: Button) {
    let p = &mut self.panes[i];
    if p.memory.hot.as_deref() != Some("bar/limits") {
      p.tip = None;
      p.tip_shown = false;
    }
    p.memory.show_focus = false;
    let Some(at) = p.memory.mouse else { return };
    let hit = p.under(at).cloned();
    if !hit.as_ref().is_some_and(|h| h.key.starts_with("Menu/")) && self.a.over.take().is_some() {
      p.dirty = true;
      if b == Button::Left && !hit.as_ref().is_some_and(|h| h.key.starts_with("bar/")) {
        self.pressed = None;
        return;
      }
    }
    p.memory.down = hit.as_ref().map(|h| h.key.clone());
    p.dirty = true;
    self.hover = None;
    self.pressed = hit.as_ref().map(|h| (self.panes[i].input.0 as isize, h.key.clone(), at, b));
    let Some(h) = hit.filter(|_| b == Button::Left) else { return };
    if let Some(s) = h.slide {
      self.sliding = Some(s);
      self.slide(i, s);
    } else if let Act::Edit(f) = h.act {
      self.panes[i].memory.focus = Some(h.key.clone());
      self.caret_at(i, f, &h.key, at, shift());
    } else if h.key == "Shot/canvas" && self.a.shot.as_ref().is_some_and(|s| s.drawing) {
      let from = self.on_shot(i, at);
      if let Some(s) = &mut self.a.shot {
        let text = self.a.fields.get(&Field::ShotText).map(|e| e.text.trim().to_string()).unwrap_or_default();
        if s.tool != Tool::Text || !text.is_empty() {
          s.marks.push(Mark::new(s.tool, from, s.colour, &text));
          self.drawing = true;
        }
      }
    }
  }

  fn on_up(&mut self, i: usize, b: Button) {
    let p = &mut self.panes[i];
    p.memory.down = None;
    p.dirty = true;
    if std::mem::take(&mut self.drawing) {
      if let Some(s) = &mut self.a.shot {
        if s.marks.last_mut().is_some_and(|m| !m.done(&s.image)) {
          s.marks.pop();
        }
        if s.marks.last().is_some_and(Mark::is_text) {
          self.a.set_text(Field::ShotText, "");
        }
      }
    }
    let pressed = self.pressed.take();
    if let Some(s) = self.sliding.take() {
      return self.slid(s);
    }
    if self.a.drag_pin.take().is_some() {
      return;
    }
    if self.a.carried.is_some() {
      return self.a.put_down();
    }
    let Some((_, key, _, _)) = pressed.filter(|p| p.3 == b) else { return };
    let p = &self.panes[i];
    let Some(at) = p.memory.mouse else { return };
    let Some(h) = p.under(at).filter(|h| h.key == key).cloned() else { return };
    match b {
      Button::Left if matches!(h.act, Act::Edit(_)) => {}
      Button::Left => self.do_act(h.act, &h.key),
      Button::Middle => {
        if let Some(m) = h.middle {
          self.do_act(m, &h.key);
        }
      }
      Button::Right => match h.menu {
        Some(m) => self.do_act(m, &h.key),
        None if key.starts_with("bar/") => self.do_act(Act::BarMenu, &h.key),
        None => {}
      },
    }
  }

  fn on_wheel(&mut self, i: usize, by: f32, at: (f32, f32)) {
    let p = &mut self.panes[i];
    let at = (at.0 / p.scale(), at.1 / p.scale());
    let key = p.under(at).map(|h| h.key.clone()).unwrap_or_default();
    if key == "bar/quick" || key == "Quick/volume" {
      let v = (self.a.sound.volume + by * 0.04).clamp(0.0, 1.0);
      return self.set_slide(Slide::Volume, v);
    }
    if key == "Shot/canvas" {
      if let Some(s) = &mut self.a.shot {
        let old = s.zoom;
        s.zoom = (s.zoom * (1.0 + by * 0.15)).clamp(1.0, 5.0);
        if let Some(h) = p.memory.hits.iter().find(|h| h.key == key) {
          let m = (at.0 - h.at.mid().0, at.1 - h.at.mid().1);
          let k = s.zoom / old;
          s.pan = if s.zoom <= 1.0 { (0.0, 0.0) } else { (m.0 - (m.0 - s.pan.0) * k, m.1 - (m.1 - s.pan.1) * k) };
        }
        p.dirty = true;
      }
      return;
    }
    p.scroll_by(at, by * 96.0);
  }

  fn enter(&mut self, f: Option<Field>) {
    let panel = self.a.top();
    let a = &mut self.a;
    let act = match (f, panel) {
      (Some(Field::Start), _) => Act::RunIndex(a.pick),
      (Some(Field::Clips), _) => a.clips_shown().get(a.pick).map(|c| Act::Clip(c.id)).unwrap_or(Act::None),
      (Some(Field::QuickAdd), _) => Act::QuickAdd,
      (Some(Field::ClaudeMessage), _) => Act::ClaudeSend,
      (Some(Field::NoteText | Field::NoteFile), _) => Act::NoteSave,
      (Some(Field::Ticker), _) => Act::StockAdd,
      (Some(Field::WifiKey), _) => a.saved.reveal.clone().map(Act::WifiJoin).unwrap_or(Act::None),
      (None, Some(Panel::Menu)) if a.menu_pick < a.menu.len() => a.menu[a.menu_pick].act.clone(),
      _ => Act::None,
    };
    if act != Act::None {
      return self.do_act(act, "");
    }
    if f.is_none() {
      if let Some(i) = self.open_pane() {
        let m = &self.panes[i].memory;
        let hit = m.focus.as_ref().and_then(|k| m.hits.iter().find(|h| h.key == *k)).cloned();
        if let Some(h) = hit {
          self.do_act(h.act, &h.key);
        }
      }
    }
  }

  fn step_pick(&mut self, by: i32) {
    let a = &mut self.a;
    let (n, key, tall) = match a.top() {
      Some(Panel::Start) => (a.hits.len(), "Start/found", 52.0),
      Some(Panel::Clips) => (a.clips_shown().len(), "Clips/list", 0.0),
      Some(Panel::Menu) => (a.menu.len(), "", 0.0),
      _ => return,
    };
    if n == 0 {
      return;
    }
    let next = |pick: usize| if pick >= n { if by > 0 { 0 } else { n - 1 } } else { (pick as i32 + by).rem_euclid(n as i32) as usize };
    if key.is_empty() {
      a.menu_pick = next(a.menu_pick);
      return;
    }
    a.pick = next(a.pick);
    let tops: Vec<f32> = if key.starts_with("Clips") { a.clips_shown().iter().map(|c| if matches!(c.what, clip::What::Picture { .. }) { 104.0 } else { 64.0 }).collect() } else { vec![tall; n] };
    let pick = a.pick;
    if let Some(i) = self.open_pane() {
      if let Some(s) = self.panes[i].memory.scrolls.get_mut(key) {
        let y: f32 = tops[..pick].iter().sum();
        s.to = s.to.max(y + tops[pick] - s.view).min(y).max(0.0);
      }
    }
  }

  fn tab_focus(&mut self, back: bool) {
    let Some(i) = self.open_pane() else { return };
    let menu = self.a.over.is_some();
    let m = &mut self.panes[i].memory;
    let list: Vec<&Hit> = m.hits.iter().filter(|h| h.role != Role::Still && (h.on || h.at.h <= 0.0)).filter(|h| h.key.contains('/') && !h.key.starts_with("bar/") && (!menu || h.key.starts_with("Menu/"))).collect();
    if list.is_empty() {
      return;
    }
    let now = m.focus.as_ref().and_then(|k| list.iter().position(|h| h.key == *k));
    let n = list.len() as i32;
    let to = match (now, back) {
      (Some(x), false) => (x as i32 + 1).rem_euclid(n),
      (Some(x), true) => (x as i32 - 1).rem_euclid(n),
      (None, false) => 0,
      (None, true) => n - 1,
    } as usize;
    let (key, at) = (list[to].key.clone(), list[to].at);
    let place = m.scrolls.iter().filter(|(_, s)| s.full > s.view + 1.0 && at.x >= s.at.x - 1.0 && at.x < s.at.r()).map(|(k, s)| (k.clone(), s.at)).next();
    m.focus = Some(key);
    m.show_focus = true;
    if let Some((k, r)) = place {
      let full = list_at(m, to_key(&m.focus));
      if let (Some(s), Some(f)) = (m.scrolls.get_mut(&k), full) {
        if f.b() > r.b() - S8 && f.y < r.b() + 200.0 {
          s.to = (s.to + f.b() - r.b() + S32 * 2.0).min(s.full - s.view);
        } else if f.y < r.y + S8 && f.b() > r.y - 200.0 {
          s.to = (s.to - (r.y - f.y) - S32 * 2.0).max(0.0);
        }
      }
    }
    self.panes[i].dirty = true;
    uia::focus_moved(self.panes[i].input);
  }

  fn on_key(&mut self, vk: u16) {
    let f = self.field();
    let ctrl = down(VK_CONTROL);
    let key = VIRTUAL_KEY(vk);
    self.all_dirty();
    self.blink = Instant::now();
    for p in &mut self.panes {
      p.memory.caret_on = true;
    }
    match key {
      VK_ESCAPE => return self.a.back(),
      VK_TAB if ctrl => {
        if self.a.is_open(Panel::Home) {
          let i = TABS.iter().position(|t| t.0 == self.a.tab).unwrap_or(0) as i32;
          let to = (i + if shift() { -1 } else { 1 }).rem_euclid(TABS.len() as i32) as usize;
          self.a.act(Act::Tab(TABS[to].0));
        }
        return;
      }
      VK_TAB => return self.tab_focus(shift()),
      VK_RETURN if f == Some(Field::NoteText) && !ctrl => {
        if let Some(e) = self.a.fields.get_mut(&Field::NoteText) {
          e.insert("\n");
        }
        return self.a.typed(Field::NoteText);
      }
      VK_RETURN => return self.enter(f),
      VK_UP | VK_DOWN if f == Some(Field::NoteText) => return self.line_up(if key == VK_UP { -1.0 } else { 1.0 }),
      VK_UP | VK_DOWN => return self.step_pick(if key == VK_UP { -1 } else { 1 }),
      VK_SPACE if f.is_none() => return self.enter(None),
      _ => {}
    }
    let Some(f) = f else {
      if let (VK_LEFT | VK_RIGHT, Some(i)) = (key, self.open_pane()) {
        let m = &self.panes[i].memory;
        let hit = m.focus.as_ref().and_then(|k| m.hits.iter().find(|h| h.key == *k)).and_then(|h| h.slide.map(|s| (s, h.role)));
        if let Some((s, Role::Slider(v))) = hit {
          let by = if s == Slide::Mood { 0.1 } else { 0.05 };
          self.set_slide(s, (v as f32 / 100.0 + if key == VK_LEFT { -by } else { by }).clamp(0.0, 1.0));
          self.slid(s);
        }
      }
      return;
    };
    if key == VK_DELETE && f == Field::Clips && self.a.text(f).is_empty() {
      if let Some(id) = self.a.clips_shown().get(self.a.pick).map(|c| c.id) {
        self.a.act(Act::ClipDelete(id));
      }
      return;
    }
    let window = win::handle(self.a.work.post.wake);
    if key == VK_V && ctrl && f == Field::NoteText {
      if let Some((clip::Got::Files(l), _)) = clip::read(window) {
        return self.a.saved.drafts.files.extend(l);
      }
    }
    let Some(e) = self.a.fields.get_mut(&f) else { return };
    let changed = edit_key(window, e, key, ctrl, shift());
    if changed {
      self.a.typed(f);
    }
  }

  fn on_char(&mut self, c: char) {
    if c.is_control() || down(VK_CONTROL) && !down(VK_MENU) {
      return;
    }
    if self.field().is_none() {
      let words = self.a.is_open(Panel::Shot) && self.a.shot.as_ref().is_some_and(|s| s.drawing && s.tool == Tool::Text);
      if self.a.over.is_some() || c == ' ' || !words && !matches!(self.a.open.as_ref().map(|o| o.panel), Some(Panel::Start | Panel::Clips)) {
        return;
      }
      if let Some(i) = self.open_pane() {
        self.panes[i].memory.focus = None;
      }
      self.first_field();
    }
    if let Some(f) = self.field() {
      if let Some(e) = self.a.fields.get_mut(&f) {
        e.insert(&c.to_string());
      }
      self.a.typed(f);
      self.all_dirty();
    }
  }

  fn on_drop(&mut self, i: usize, d: drops::Drop) {
    let k = self.panes[i].scale();
    match d {
      drops::Drop::Over(x, y, files) => {
        let at = (x / k, y / k);
        let on = self.drop_on(i, at);
        if self.a.dropping != Some(files) || self.a.drop_on != on {
          self.a.dropping = Some(files);
          self.a.drop_on = on;
          self.all_dirty();
        }
        let p = &mut self.panes[i];
        p.memory.mouse = Some(at);
        p.dirty = true;
        let hit = p.under(at).map(|h| (h.key.clone(), h.act.clone()));
        p.memory.hot = hit.as_ref().map(|h| h.0.clone());
        let over = match hit {
          Some((k, _)) if k == "bar/pill" && self.a.open.is_none() => Some(Act::Many(vec![Act::Tab(Tab::Stash), Act::Open(Panel::Home)])),
          Some((k, a)) if k == "bar/convert" && (self.a.tab != Tab::Convert || !self.a.is_open(Panel::Home)) => Some(if self.a.is_open(Panel::Home) { Act::Tab(Tab::Convert) } else { a }),
          Some((_, Act::Tab(t))) if t != self.a.tab => Some(Act::Tab(t)),
          _ => None,
        };
        self.drop_over = match (over, self.drop_over.take()) {
          (Some(a), Some((b, t))) if a == b => Some((b, t)),
          (Some(a), _) => Some((a, Instant::now())),
          (None, _) => None,
        };
      }
      drops::Drop::Gone => {
        self.a.dropping = None;
        self.drop_over = None;
        if self.a.open.is_some() {
          self.a.wants.push(Want::Keyboard);
        }
        self.all_dirty();
      }
      drops::Drop::Files(x, y, f) => self.dropped((x / k, y / k), i, f, String::new()),
      drops::Drop::Text(x, y, t) => self.dropped((x / k, y / k), i, vec![], t),
    }
  }

  fn dropped(&mut self, at: (f32, f32), i: usize, files: Vec<String>, text: String) {
    let on = self.drop_on(i, at);
    if let Some((k, a)) = self.panes[i].under(at).map(|h| (h.key.clone(), h.act.clone())) {
      if k == "bar/convert" && !files.is_empty() && !self.a.is_open(Panel::Home) {
        self.do_act(a, &k);
      }
    }
    self.a.dropped(on, files, text);
    self.all_dirty();
  }

  fn drop_on(&self, i: usize, at: (f32, f32)) -> Option<Act> {
    let home = self.a.is_open(Panel::Home);
    match self.panes[i].under(at).map(|h| (h.key.clone(), h.act.clone())) {
      Some((k, a @ Act::App(_))) if k.starts_with("bar/app:") => Some(a),
      Some((_, a @ (Act::BinOpen | Act::TerminalOpen))) => Some(a),
      Some((k, _)) if k == "bar/convert" => Some(Act::Tab(Tab::Convert)),
      Some((_, a @ Act::Tab(_))) if home => Some(a),
      Some((k, _)) if home && !k.starts_with("bar/") => match self.a.tab {
        Tab::Convert => Some(Act::Tab(Tab::Convert)),
        Tab::Agents => Some(Act::Tab(Tab::Agents)),
        Tab::Notes => Some(Act::NoteAttach),
        _ => None,
      },
      _ => None,
    }
  }

  fn event(&mut self, e: Ev) {
    match e {
      Ev::Move(w, x, y) => {
        if let Some(i) = self.pane(w) {
          self.on_move(i, x, y);
        }
      }
      Ev::Leave(w) => {
        if let Some(i) = self.pane(w).filter(|_| self.sliding.is_none()) {
          let p = &mut self.panes[i];
          (p.memory.mouse, p.memory.hot, p.near) = (None, None, false);
          p.leave_tip();
          p.dirty = true;
          self.preview_hover(i, None);
        }
      }
      Ev::Down(w, b) => {
        if let Some(i) = self.pane(w) {
          self.on_down(i, b);
        }
      }
      Ev::Up(w, b) => {
        if let Some(i) = self.pane(w) {
          self.on_up(i, b);
        }
      }
      Ev::Wheel(w, by, at) => {
        if let Some(i) = self.pane(w) {
          self.on_wheel(i, by, at);
        }
      }
      Ev::Key(vk) => self.on_key(vk),
      Ev::Char(c) => self.on_char(c),
      Ev::Lost(to) => {
        let ours = self.pane(to).is_some();
        if !ours && self.a.dropping.is_none() && !self.hold && self.a.open.as_ref().is_some_and(|o| o.panel != Panel::Preview && o.panel != Panel::Switcher) {
          self.a.shut();
          self.all_dirty();
        }
      }
      Ev::Windows => self.look_at = self.look_at.or(Some(Instant::now() + Duration::from_millis(40))),
      Ev::Flash(w, on) => {
        if on && w != win::front() {
          self.a.loud.insert(w);
          self.all_dirty();
        }
      }
      Ev::Copied => {
        let (post, dir) = (self.a.work.post.clone(), self.a.clips.path(""));
        sys::worker("clip", move || {
          if let Some((what, from)) = clip::take(&dir) {
            post.send(Msg::Clip(what, from));
          }
        });
      }
      Ev::Look => {
        (self.theme, self.reduced) = look(self.a.cfg.tone, BAR_TONE, &self.a.cfg.style);
        self.repaper = true;
        self.screens_at = Some(Instant::now() + Duration::from_millis(400));
        self.all_dirty();
      }
      Ev::Screens => self.screens_at = Some(Instant::now() + Duration::from_millis(400)),
      Ev::Explorer => {
        if self.took {
          guard::hide_again();
          tray::raise();
          self.watch_explorer();
          self.a.screens.clear();
        }
        self.repaper = true;
        self.screens_at = Some(Instant::now() + Duration::from_millis(800));
      }
      Ev::BarBack => {
        if self.took {
          guard::hide_again();
          tray::raise();
          self.screens_at = self.screens_at.or(Some(Instant::now() + Duration::from_millis(400)));
        }
      }
      Ev::Press(w, key) => {
        if let Some(i) = self.pane(w) {
          if let Some(h) = self.panes[i].memory.hits.iter().find(|h| h.key == key).cloned() {
            self.do_act(h.act, &h.key);
          }
        }
      }
      Ev::Drop(w, d) => {
        if let Some(i) = self.pane(w) {
          self.on_drop(i, d);
        }
      }
      Ev::Quit => self.quit = true,
    }
  }

  fn check_screens(&mut self) {
    let now = win::screens();
    let same = now.len() == self.a.screens.len() && now.iter().zip(&self.a.screens).all(|(x, y)| x.id == y.id && x.area == y.area && x.scale == y.scale && (self.took || x.work == y.work || self.a.cfg.hide == Hide::Never));
    if !same {
      return self.arrange();
    }
    if std::mem::take(&mut self.repaper) {
      self.scenes();
    }
  }

  fn want(&mut self, w: Want) {
    match w {
      Want::Keyboard => {
        if self.a.dropping.is_some() {
          return;
        }
        if let Some(i) = self.open_pane() {
          let input = self.panes[i].input;
          let front = win::front();
          if self.pane(front).is_none() {
            self.before = front;
          }
          win::unlock_focus();
          unsafe {
            let _ = SetForegroundWindow(input);
            let _ = SetFocus(Some(input));
          }
        }
      }
      Want::LetGo => {
        if self.pane(win::front()).is_some() && self.before != 0 {
          win::focus(self.before);
        }
      }
      Want::PasteAfter => {
        let (to, post) = (self.before, self.a.work.post.clone());
        win::focus(to);
        sys::worker("paste", move || {
          for _ in 0..40 {
            if win::front() == to && !down(VK_LWIN) && !down(VK_RWIN) && !down(VK_CONTROL) && !down(VK_RETURN) {
              break;
            }
            std::thread::sleep(Duration::from_millis(15));
          }
          if to != 0 && win::front() == to {
            clip::paste();
          } else {
            post.send(Msg::Say("Copied, press Ctrl+V".into(), false));
          }
        });
      }
      Want::Type(text, to) => {
        let there = win::front() == to;
        self.a.written(&text, there);
        if there {
          sys::worker("type", move || clip::type_out(&text));
        }
      }
      Want::DragOut(files) => {
        self.hold = true;
        let _ = unsafe { ReleaseCapture() };
        drops::drag(files);
        self.hold = false;
      }
      Want::Settings => {
        if self.trial {
          self.a.cfg.takeover = Default::default();
          self.a.cfg.enabled = true;
        }
        if !self.a.cfg.enabled {
          self.quit = true;
          return;
        }
        crate::canvas::use_fonts(&self.a.cfg.style.font, "");
        self.gpu.dress();
        (self.theme, self.reduced) = look(self.a.cfg.tone, BAR_TONE, &self.a.cfg.style);
        self.take_over();
        self.arrange();
      }
      Want::SaveShot(copy) => self.save_shot(copy),
      Want::Quit => self.quit = true,
    }
    self.all_dirty();
  }

  fn save_shot(&mut self, copy: bool) {
    let Some(s) = &self.a.shot else { return };
    let part = marks::kept(&s.marks, &s.image);
    let (w, h) = (part.right - part.left, part.bottom - part.top);
    let path = if s.marks.is_empty() {
      s.path.clone()
    } else {
      let drawn = self.gpu.picture(w, h, 1.0, |c| {
        let at = (-(part.left as f32), -(part.top as f32));
        c.image(&s.image, rect(at.0, at.1, s.image.w as f32, s.image.h as f32), 0.0, 1.0, false);
        marks::draw(c, &s.marks, &s.image, at, 1.0, false);
      });
      let base = s.path.strip_suffix(".png").unwrap_or(&s.path).trim_end_matches(" (drawn)").to_string();
      let mut to = format!("{base} (drawn).png");
      let mut n = 2;
      while std::path::Path::new(&to).exists() {
        to = format!("{base} (drawn {n}).png");
        n += 1;
      }
      let Some(i) = drawn.ok().and_then(|px| Image::new(w, h, px)) else {
        return self.a.say('\u{E783}', "The drawing was not saved", "", app::Mood::Bad);
      };
      if pictures::save_png(std::path::Path::new(&to), &i).is_err() {
        return self.a.say('\u{E783}', "The drawing was not saved", "Check that your disk is not full", app::Mood::Bad);
      }
      if let Some(s) = &mut self.a.shot {
        (s.path, s.image, s.marks) = (to.clone(), Rc::new(i), vec![]);
      }
      to
    };
    let done = !copy || clip::write_picture(win::handle(self.a.work.post.wake), std::path::Path::new(&path));
    if done { self.a.say('\u{E73E}', if copy { "Copied" } else { "Saved" }, "", app::Mood::Good) } else { self.a.say('\u{E783}', "Could not copy", "", app::Mood::Bad) }
    if copy && done {
      self.a.shut();
    }
  }

  fn timers(&mut self) -> Option<Duration> {
    let now = Instant::now();
    let mut next: Vec<Duration> = vec![];
    let due = |t: &mut Option<Instant>, next: &mut Vec<Duration>| match *t {
      Some(at) if at <= now => {
        *t = None;
        true
      }
      Some(at) => {
        next.push(at - now);
        false
      }
      None => false,
    };
    if due(&mut self.look_at, &mut next) {
      let changed = self.a.look_at_windows();
      if self.tray_on {
        tray::raise();
      }
      let mut covered = false;
      for p in &mut self.panes {
        covered |= p.look_covered(&self.a);
      }
      self.fullscreen(false);
      if changed || covered {
        self.all_dirty();
      }
    }
    if due(&mut self.screens_at, &mut next) {
      self.check_screens();
    }
    if self.tick_at <= now {
      if self.a.tick() {
        self.all_dirty();
      }
      self.tick_at = now + self.a.next_tick();
    }
    self.tick_at = self.tick_at.min(now + self.a.next_tick());
    next.push(self.tick_at.saturating_duration_since(now));
    if let Some((id, t)) = self.hover.clone() {
      let left = PREVIEW_AFTER.saturating_sub(t.elapsed());
      if left.is_zero() {
        self.hover = None;
        let i = self.panes.iter().position(|p| p.memory.mouse.is_some());
        if let Some(i) = i.filter(|_| self.a.open.is_none()) {
          self.a.show(Panel::Preview, self.panes[i].screen.id, &format!("app:{id}"), None);
          self.a.preview = Some(id);
          self.panes[i].dirty = true;
        }
      } else {
        next.push(left);
      }
    }
    if let Some(t) = self.leaving {
      let left = PREVIEW_GONE.saturating_sub(t.elapsed());
      if left.is_zero() {
        self.leaving = None;
        if self.a.is_open(Panel::Preview) {
          self.a.shut();
          self.all_dirty();
        }
      } else {
        next.push(left);
      }
    }
    if let Some((act, t)) = self.drop_over.clone() {
      let left = Duration::from_millis(450).saturating_sub(t.elapsed());
      if left.is_zero() {
        self.drop_over = None;
        self.do_act(act, "bar/pill");
      } else {
        next.push(left);
      }
    }
    for p in &mut self.panes {
      if let Some(t) = p.next_tip() {
        if t <= Duration::from_millis(1) { p.dirty = true } else { next.push(t) }
      }
    }
    if self.field().is_some() {
      let left = BLINK.saturating_sub(self.blink.elapsed());
      if left.is_zero() {
        self.blink = now;
        if let Some(i) = self.open_pane() {
          self.panes[i].memory.caret_on ^= true;
          self.panes[i].dirty = true;
        }
        next.push(BLINK);
      } else {
        next.push(left);
      }
    }
    next.into_iter().min()
  }

  fn frame(&mut self) -> bool {
    let mut moving = false;
    let mut waving = false;
    let mut lost = self.gpu.lost();
    for p in &mut self.panes {
      if (p.dirty || p.waving) && unsafe { IsWindowVisible(p.show).as_bool() } {
        let fine = if p.dirty {
          moving = true;
          p.draw(&self.gpu, &self.a, self.theme, self.reduced)
        } else {
          waving = true;
          p.wave(&self.gpu, &self.a, self.theme, self.reduced)
        };
        lost |= !fine;
        self.frames += 1;
      }
    }
    if lost {
      if let Ok(g) = Gpu::new() {
        self.gpu = g;
        self.arrange();
      }
    }
    if moving && self.a.open.is_some() {
      let wanted = matches!(self.a.open.as_ref().map(|o| o.panel), Some(Panel::Start | Panel::Clips));
      if wanted {
        self.first_field();
      }
    }
    if moving {
      let front = self.panes.iter().map(|p| (p.input, p.place, p.scale(), &p.memory));
      uia::keep(front);
    }
    if moving {
      self.rested = false;
    }
    moving || waving
  }

  pub fn run(self) {
    HOST.set(Some(self));
    let mut m = MSG::default();
    let mut stats = (Instant::now(), 0u64);
    let speak = std::env::var_os("LUNA_BAR_FRAMES").is_some();
    let mut worst = Duration::ZERO;
    loop {
      let began = Instant::now();
      unsafe {
        while PeekMessageW(&mut m, None, 0, 0, PM_REMOVE).as_bool() {
          if m.message == WM_QUIT {
            push(Ev::Quit);
          }
          let _ = TranslateMessage(&m);
          DispatchMessageW(&m);
        }
      }
      let Some((frames, wait)) = HOST.with_borrow_mut(|h| h.as_mut().and_then(Host::turn)) else { break };
      worst = worst.max(began.elapsed());
      if speak && stats.0.elapsed().as_secs() >= 5 {
        eprintln!("{} frames in 5 s, longest step {:?}", frames - stats.1, worst);
        worst = Duration::ZERO;
        stats = (Instant::now(), frames);
      }
      if let Some(ms) = wait {
        unsafe { MsgWaitForMultipleObjectsEx(None, ms, QS_ALLINPUT, MWMO_INPUTAVAILABLE) };
      }
    }
    if let Some(h) = HOST.take() {
      h.end();
    }
  }

  fn turn(&mut self) -> Option<(u64, Option<u32>)> {
    while let Some(e) = EVENTS.with_borrow_mut(|q| q.pop_front()) {
      self.event(e);
    }
    while let Ok(m) = self.rx.try_recv() {
      if let Msg::Scene(id, gen, s) = m {
        if let Some(p) = self.panes.iter_mut().find(|p| p.screen.id == id && gen == self.gen) {
          p.set_scene(s);
        }
        continue;
      }
      let wave = matches!(m, Msg::Sound(audio::Told::Wave(_)));
      if self.a.on(m) {
        if wave {
          self.panes.iter_mut().for_each(|p| p.waving |= p.memory.waves || p.memory.wave_apart);
        } else {
          self.all_dirty();
        }
      }
    }
    while !self.a.wants.is_empty() {
      self.follow_open();
      let w = self.a.wants.remove(0);
      self.want(w);
    }
    if self.quit {
      return None;
    }
    let wait = self.timers();
    self.follow_open();
    if self.frame() {
      return Some((self.frames, None));
    }
    if !self.rested {
      self.rested = true;
      self.a.rest();
      self.gpu.rest();
    }
    Some((self.frames, Some(wait.map_or(INFINITE_WAIT, |d| (d.as_millis() as u32).saturating_add(1)))))
  }

  fn leave(&mut self) {
    self.a.leave();
    keys::take(Taken::default());
    self.give_back();
    self.quit = true;
  }

  fn end(mut self) {
    self.leave();
    for p in &mut self.panes {
      p.drop_thumbs();
      drops::refuse(p.input);
      unsafe {
        let _ = DestroyWindow(p.show);
        let _ = DestroyWindow(p.input);
      }
    }
    unsafe {
      let main = win::handle(self.a.work.post.wake);
      let _ = RemoveClipboardFormatListener(main);
      let _ = DestroyWindow(main);
    }
  }
}

const INFINITE_WAIT: u32 = 60_000;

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

fn to_key(k: &Option<String>) -> String {
  k.clone().unwrap_or_default()
}

fn list_at(m: &Memory, key: String) -> Option<crate::geom::Rect> {
  m.hits.iter().find(|h| h.key == key).map(|h| h.at)
}

pub fn down(k: VIRTUAL_KEY) -> bool {
  unsafe { GetAsyncKeyState(k.0 as i32) < 0 }
}

pub fn shift() -> bool {
  down(VK_SHIFT)
}

