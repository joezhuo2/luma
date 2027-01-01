mod pointer;
mod sheets;
mod typing;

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
use crate::files::ipc;
use crate::files::sheet::{self, step_focus, Sheet};
use crate::files::views::chrome::slot_at;
use crate::files::views::{LEAST, TITLE_BAR};
use crate::geom::Rect;
use crate::window::{self, dress, edit_key, hwnd, look, mods, place, Button, Desk, On, APPS_TONE, BLINK, FAR};
use crate::theme::Theme;
use crate::ui::*;
use crate::uia;
use alacritty_terminal::grid::Scroll as Roll;
use alacritty_terminal::selection::SelectionType;
use alacritty_terminal::term::TermMode;
use std::cell::RefCell;
use std::collections::{HashMap, VecDeque};
use std::sync::mpsc::{channel, Receiver};
use std::time::{Duration, Instant};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::*;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::*;

const SHEET: PCWSTR = w!("LunaTerminalWindow");
const BLINKS: Duration = Duration::from_secs(10);
const ROLL: Duration = Duration::from_millis(30);
const LUNA_LEFT: u32 = WM_APP + 2;

enum Ev {
  On(isize, On),
  Alt(isize, char),
  Theme,
  Env,
  Names,
  Press(isize, String),
  Adopt(u32),
  LunaLeft(u32),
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
  push: |id, on| push(Ev::On(id, on)),
  part: |id, at| with(|h| h.part(id, at)),
  turn: || _ = turn(),
  least: |k| (LEAST.0 * k, LEAST.1 * k * 0.7),
};

fn with<T>(f: impl FnOnce(&mut Host) -> T) -> Option<T> {
  HOST.with(|h| h.try_borrow_mut().ok().and_then(|mut h| h.as_mut().map(f)))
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
  match m {
    WM_SYSCHAR if a.0 as u16 != VK_SPACE.0 => {
      if let Some(c) = char::from_u32(a.0 as u32).filter(|c| !c.is_control()) {
        push(Ev::Alt(w.0 as isize, c));
      }
      LRESULT(0)
    }
    _ => window::sheet_proc(&DESK, w, m, a, l),
  }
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

impl Host {
  fn new(admin: bool, early: Early) -> windows::core::Result<Host> {
    let class = super::class(admin);
    window::register(&class, main_proc, SHEET, sheet_proc);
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

  fn event(&mut self, e: Ev) {
    match e {
      Ev::On(id, On::Move(at)) => self.on_move(id, at),
      Ev::On(id, On::Leave) => {
        if let Some((w, s)) = self.at(id).filter(|_| self.pressed.is_none() && self.grab.is_none()) {
          self.sheets[s].memory.mouse = None;
          self.sheets[s].hover(None);
          self.sheets[s].dirty |= self.a.wins[w].link.take().is_some();
        }
      }
      Ev::On(id, On::Down(b, n)) => self.on_down(id, b, n),
      Ev::On(id, On::Up(b)) => self.on_up(id, b),
      Ev::On(id, On::Lost) => {
        if let Some((w, s)) = self.at(id) {
          let win = &mut self.a.wins[w];
          (win.carried, win.drop) = (None, None);
          (self.grab, self.pressed) = (None, None);
          self.sheets[s].memory.down = None;
          self.sheets[s].dirty = true;
        }
      }
      Ev::On(id, On::Wheel(by)) => self.on_wheel(id, by),
      Ev::On(id, On::Key(c)) => self.eat = self.on_key(id, c),
      Ev::On(id, On::Char(c)) => self.on_char(id, c, false),
      Ev::Alt(id, c) => self.on_char(id, c, true),
      Ev::On(id, On::Size) => self.resized(id),
      Ev::On(id, On::Moved) => self.moved(id),
      Ev::On(id, On::Front(on)) => {
        if let Some((w, s)) = self.at(id) {
          self.a.wins[w].front = on;
          let pane = self.a.wins[w].pane();
          if let Some(p) = self.a.pane(pane).filter(|p| p.mode().contains(TermMode::FOCUS_IN_OUT)) {
            p.write(if on { "\x1b[I" } else { "\x1b[O" });
          }
          self.awake(s);
        }
      }
      Ev::On(id, On::Dirty) => self.dirty(id),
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
      Ev::On(id, On::Close) => {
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
            sheet.close();
            self.quit |= self.sheets.is_empty() && self.luna.is_none();
            self.rested = false;
          }
        }
        Want::Minimize(id) => window::minimize(hwnd(id)),
        Want::Maximize(id) => window::maximize(hwnd(id)),
        Want::Flash(id) => window::flash(hwnd(id)),
        Want::Look => self.settle(),
      }
    }
  }

  fn timers(&mut self) -> Option<Duration> {
    let mut next = vec![];
    let busy = self.typed.elapsed() < BLINKS;
    let left = BLINK.saturating_sub(self.blink.elapsed());
    for s in &mut self.sheets {
      s.time_tip(&mut next);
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
      sheet::tell(&self.sheets);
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
    window::rest(wait);
    wait = turn();
  }
  let sheets = with(|h| {
    h.a.save();
    std::mem::take(&mut h.sheets)
  });
  for s in sheets.unwrap_or_default() {
    s.close();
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
