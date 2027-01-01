mod dropping;
mod pointer;
mod screens;
mod typing;

use crate::act::{Act, Field, Panel, Tab, TABS};
use crate::app::{self, App, Carried, Msg, Post, Want, Work};
use crate::canvas::{Gpu, Image};
use crate::config::{self, Edge, Hide};
use crate::keys::{self, Taken};
use crate::link::Link;
use crate::marks::{self, Mark, Tool};
use crate::pane::{no_region, Pane, TALL};
use crate::sys::{self, audio, clip, drops, find, light, load, media, net, notes, pictures, tray, wallpaper, watch, windows as win};
use crate::theme::Theme;
use crate::ui::*;
use crate::views::{self, BAR};
use crate::window::{self, client, edit_key, letter, look, notches, point, track, Button, BLINK};
use crate::{dock, geom::rect, guard, uia};
use std::cell::{Cell, RefCell};
use std::collections::VecDeque;
use std::rc::Rc;
use std::sync::mpsc::{channel, Receiver};
use std::time::{Duration, Instant};
use windows::core::w;
use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::System::DataExchange::{AddClipboardFormatListener, RemoveClipboardFormatListener};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK};
use windows::Win32::UI::Controls::WM_MOUSELEAVE;
use windows::Win32::UI::Shell::ABN_FULLSCREENAPP;
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::*;

const MAIN: windows::core::PCWSTR = w!("LunaBarMain");
const SHOW: windows::core::PCWSTR = w!("LunaBarShow");
const INPUT: windows::core::PCWSTR = w!("LunaBarInput");
const PREVIEW_AFTER: Duration = Duration::from_millis(320);
const PREVIEW_GONE: Duration = Duration::from_millis(260);
const BAR_TONE: &str = "SystemUsesLightTheme";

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
  static HOST: RefCell<Option<Host>> = const { RefCell::new(None) };
}

pub fn push(e: Ev) {
  EVENTS.with_borrow_mut(|q| window::queue(q, e, |e| if let Ev::Move(w, ..) = e { Some(*w) } else { None }));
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
      track(w, TME_LEAVE);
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
      push(Ev::Wheel(id, notches(a), client(w, l)));
    }
    WM_MOUSEACTIVATE => return LRESULT(MA_NOACTIVATE as isize),
    WM_KEYDOWN | WM_SYSKEYDOWN if a.0 as u16 != VK_F4.0 => push(Ev::Key(a.0 as u16)),
    WM_CHAR => {
      if let Some(c) = letter(a.0 as u16) {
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

pub fn down(k: VIRTUAL_KEY) -> bool {
  unsafe { GetAsyncKeyState(k.0 as i32) < 0 }
}

pub fn shift() -> bool {
  down(VK_SHIFT)
}

