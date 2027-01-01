mod pointer;
mod sheets;
mod typing;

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
use super::sheet::{self, key_of, step_focus, Sheet, PLACE};
use super::store::{KeptWindow, SETTINGS};
use super::views;
use super::work::{self, Msg, Post};
use crate::act::Act;
use crate::canvas::{pcw, Gpu};
use crate::config;
use crate::keys;
use crate::window::{self, dress, edit_key, hwnd, look, mods, place, pump, Button, Desk, On, APPS_TONE, BLINK, FAR};
use crate::theme::Theme;
use crate::ui::*;
use crate::uia;
use std::cell::RefCell;
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Receiver};
use std::time::{Duration, Instant};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Dwm::*;
use windows::Win32::Graphics::Gdi::{ClientToScreen, ScreenToClient};
use windows::Win32::System::DataExchange::AddClipboardFormatListener;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::ProcessStatus::EmptyWorkingSet;
use windows::Win32::System::Threading::GetCurrentProcess;
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::*;

const SHEET: PCWSTR = w!("LunaFilesWindow");
const FIRST_WINDOW: Duration = Duration::from_secs(10);
const TAB_OPENS: Duration = Duration::from_millis(600);

enum Ev {
  On(isize, On),
  Cmd(isize, Cmd),
  Theme,
  Copied,
  Drives,
  Names,
  Press(isize, String),
  Quit,
}

thread_local! {
  static EVENTS: RefCell<VecDeque<Ev>> = const { RefCell::new(VecDeque::new()) };
  static HOST: RefCell<Option<Host>> = const { RefCell::new(None) };
}

fn push(e: Ev) {
  EVENTS.with_borrow_mut(|q| window::queue(q, e, |e| if let Ev::On(w, On::Move(_)) = e { Some(*w) } else { None }));
}

const DESK: Desk = Desk {
  push: |id, on| {
    if !matches!(on, On::Char(c) if c.is_control()) {
      push(Ev::On(id, on));
    }
  },
  part: |id, at| with(|h| h.part(id, at)),
  turn: || _ = turn(),
  least: |k| (views::LEAST.0 * k, views::LEAST.1 * k),
};

fn with<T>(f: impl FnOnce(&mut Host) -> T) -> Option<T> {
  HOST.with(|h| h.try_borrow_mut().ok().and_then(|mut h| h.as_mut().map(f)))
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

unsafe extern "system" fn sheet_proc(w: HWND, m: u32, a: WPARAM, l: LPARAM) -> LRESULT {
  match m {
    WM_XBUTTONUP => {
      push(Ev::Cmd(w.0 as isize, if a.0 >> 16 & 1 != 0 { Cmd::Back } else { Cmd::Forward }));
      LRESULT(1)
    }
    WM_KEYDOWN | WM_SYSKEYDOWN if a.0 as u16 == VK_SPACE.0 && l.0 >> 30 & 1 == 1 => LRESULT(0),
    WM_SYSCHAR if a.0 as u16 != VK_SPACE.0 => LRESULT(0),
    _ => window::sheet_proc(&DESK, w, m, a, l),
  }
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

fn turn_folders(on: bool) -> bool {
  ipc::testing() || ipc::takeover().zip(std::env::current_exe().ok()).is_some_and(|(t, exe)| if on { t.take(&exe) } else { t.give_back() }.is_ok() && t.on(&exe) == on)
}

impl Host {
  fn new(luna: Option<u32>) -> windows::core::Result<Host> {
    window::register(&ipc::class(), main_proc, SHEET, sheet_proc);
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

  fn awake(&mut self, s: usize) {
    self.blink = Instant::now();
    self.sheets[s].memory.caret_on = true;
    self.sheets[s].dirty = true;
  }

  fn event(&mut self, e: Ev) {
    match e {
      Ev::On(id, On::Move(at)) => self.on_move(id, at),
      Ev::On(id, On::Leave) => {
        if let Some((_, s)) = self.at(id).filter(|_| self.pressed.is_none()) {
          self.sheets[s].memory.mouse = None;
          self.sheets[s].hover(None);
        }
      }
      Ev::On(id, On::Down(b, n)) => self.on_down(id, b, n),
      Ev::On(id, On::Up(b)) => self.on_up(id, b),
      Ev::On(id, On::Lost) => {
        if let Some((w, s)) = self.at(id) {
          self.a.wins[w].band = None;
          self.sheets[s].memory.down = None;
          self.sheets[s].dirty = true;
          self.drop_shift(w);
        }
      }
      Ev::On(id, On::Wheel(by)) => self.on_wheel(id, by),
      Ev::On(id, On::Key(c)) => self.on_key(id, c),
      Ev::On(id, On::Char(c)) => self.on_char(id, c),
      Ev::Cmd(id, c) => {
        if let Some((w, s)) = self.at(id).filter(|x| self.a.wins[x.0].over.is_none()) {
          self.a.run(w, c);
          self.sheets[s].dirty = true;
        }
      }
      Ev::On(id, On::Size) => self.resized(id),
      Ev::On(id, On::Moved) => self.moved(id),
      Ev::On(id, On::Front(on)) => {
        if let Some((w, _)) = self.at(id) {
          self.a.wins[w].front = on;
          if on {
            self.a.fronted(w);
            self.a.git_front(w);
          }
          self.dirty(id);
        }
      }
      Ev::On(id, On::Dirty) => self.dirty(id),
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
      Ev::On(id, On::Close) => self.a.wants.push(Want::Close(id)),
      Ev::Quit => self.quit = true,
    }
  }

  fn wants(&mut self) {
    while !self.a.wants.is_empty() {
      match self.a.wants.remove(0) {
        Want::Window(k) => _ = self.open_window(k),
        Want::Close(id) => self.shut(id),
        Want::Minimize(id) => window::minimize(hwnd(id)),
        Want::Maximize(id) => window::maximize(hwnd(id)),
        Want::Front(id) => unsafe {
          if GetForegroundWindow() != hwnd(id) {
            window::flash(hwnd(id));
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
      s.time_tip(&mut next);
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
      sheet::tell(&self.sheets);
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

fn alive(pid: u32) -> bool {
  use windows::Win32::System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE};
  unsafe {
    let Ok(p) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) else { return false };
    let there = WaitForSingleObject(p, 0) == WAIT_TIMEOUT;
    let _ = CloseHandle(p);
    there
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
    window::rest(wait);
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
    s.close();
  }
  HOST.take();
  super::peek::finish();
  0
}

fn p_key(p: &Option<Press>) -> String {
  p.as_ref().map(|p| p.key.clone()).unwrap_or_default()
}
