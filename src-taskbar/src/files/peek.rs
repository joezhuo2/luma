use super::app::{App, Over};
use super::list::{self, Entry};
use super::ops::{Job, Kind};
use super::work::Post;
use super::{drives, paths};
use crate::canvas::{font, Font, Gpu, Image};
use crate::geom::Rect;
use crate::ui::Memory;
use hold::Hold;
use load::{Ask, Fact, Link, Part, Say};
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};
use text::Doc;
use windows::Win32::UI::Input::KeyboardAndMouse::{VIRTUAL_KEY, VK_END, VK_HOME, VK_NEXT, VK_PRIOR};

pub mod hold;
pub mod kind;
pub mod load;
pub mod pages;
pub mod play;
pub mod text;
#[cfg(test)]
mod tries;

pub const LEAST: f32 = 200.0;
pub const MOST: f32 = 720.0;
pub const FIRST: f32 = 304.0;
pub const TEXT: &str = "peek-text";
pub const LINE: f32 = 18.0;
pub const CODE: Font = font(12.0, 400).mono();
const HURRY: Duration = Duration::from_millis(250);
const REST: Duration = Duration::from_millis(120);
const TURNED: Duration = Duration::from_millis(200);
const TOO_LONG: Duration = Duration::from_secs(20);
const THREADS: usize = 12;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Bad {
  Online,
  Empty,
  NoAccess,
  Gone,
  Busy,
  Offline,
  TooLarge(u32, u32),
  NoDecoder,
  Heif,
  Password,
  Picture,
  Pdf,
  Media,
  Slow,
  Unreadable,
}

impl Bad {
  pub fn from_code(code: u32) -> Bad {
    match (code, list::Fail::from(code)) {
      (32 | 33, _) => Bad::Busy,
      (_, list::Fail::NoAccess) => Bad::NoAccess,
      (_, list::Fail::Gone) => Bad::Gone,
      (_, list::Fail::Offline | list::Fail::NotReady) => Bad::Offline,
      _ => Bad::Unreadable,
    }
  }

  pub fn words(self) -> (&'static str, String) {
    let (title, more) = match self {
      Bad::Online => ("This file is only online", "It is downloaded when you ask for it"),
      Bad::Empty => ("This file is empty", ""),
      Bad::NoAccess => ("You don't have permission to read this file", ""),
      Bad::Gone => ("This file is gone", "It was moved, renamed or deleted"),
      Bad::Busy => ("Another app is using this file", "Close it there, then try again"),
      Bad::Offline => ("This file's drive did not answer", "Check the drive or your connection"),
      Bad::TooLarge(w, h) => return ("This picture is too large to preview", format!("It is {w} by {h}. Open it in its own app")),
      Bad::NoDecoder => ("Windows can't show this kind of file", "Open it in its own app"),
      Bad::Heif => ("Windows can't show this picture yet", "HEIF Image Extensions from the Microsoft Store adds it"),
      Bad::Password => ("This PDF needs a password", "Open it in its own app"),
      Bad::Picture => ("This picture could not be shown", "It may be damaged"),
      Bad::Pdf => ("This PDF could not be shown", "It may be damaged"),
      Bad::Media => ("This could not be played", "It may be damaged, or Windows has no decoder for it"),
      Bad::Slow => ("This is taking too long", "The drive may be busy"),
      Bad::Unreadable => ("This file could not be read", ""),
    };
    (title, more.into())
  }

  pub fn again(self) -> bool {
    matches!(self, Bad::Busy | Bad::Offline | Bad::Slow | Bad::Unreadable | Bad::Gone)
  }
}

impl From<windows::core::Error> for Bad {
  fn from(e: windows::core::Error) -> Bad {
    match e.code().0 as u32 {
      0x88982f50 | 0x88982f07 => Bad::NoDecoder,
      0x8007052b => Bad::Password,
      _ => Bad::Unreadable,
    }
  }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub enum Of {
  #[default]
  Nothing,
  Many(usize, usize, u64),
  File { path: PathBuf, name: String, ext: String, size: u64, when: i64, folder: bool, online: bool, packed: bool },
}

impl Of {
  fn path(&self) -> Option<&Path> {
    match self {
      Of::File { path, .. } => Some(path),
      _ => None,
    }
  }
}

#[derive(Default)]
pub enum Body {
  #[default]
  Wait,
  Plain,
  Still { image: Rc<Image>, full: (u32, u32) },
  Moving { image: Option<Rc<Image>>, full: (u32, u32), on: bool },
  Pages { image: Option<Rc<Image>>, n: u32, of: u32, drawn: Option<u32> },
  Text(Rc<Doc>),
  Media { image: Option<Rc<Image>>, video: bool, full: (u32, u32), long: f64, at: f64, on: bool },
  Failed(Bad),
  Held,
}

struct Load {
  gen: u64,
  hold: Arc<Hold>,
  tell: Sender<Say>,
  ahead: Arc<AtomicUsize>,
}

impl Drop for Load {
  fn drop(&mut self) {
    self.hold.let_go();
    let _ = self.tell.send(Say::Free);
  }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Tap {
  Play,
  Quiet,
  Page(i32),
  Fetch,
  Again,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Pull {
  Seek,
  Volume,
  Text,
}

#[derive(Default)]
pub struct Rows {
  pub cols: usize,
  pub list: Vec<(u32, u32)>,
}

pub struct Peek {
  pub of: Of,
  pub body: Body,
  pub facts: Vec<Fact>,
  pub since: Instant,
  pub shown: u64,
  pub sound: (f64, bool),
  pub rows: Rows,
  pub mark: Option<(usize, usize)>,
  pub paper: Rect,
  pub box_at: Rect,
  pub bars: [Rect; 2],
  pub room: f32,
  pub top: bool,
  view: u32,
  viewed: Instant,
  asked: u32,
  fetch: bool,
  due: Option<Instant>,
  turned: Option<Instant>,
  load: Option<Load>,
  user_on: bool,
  pub slow: bool,
  wheel: f32,
}

impl Default for Peek {
  fn default() -> Peek {
    let now = Instant::now();
    Peek { of: Of::Nothing, body: Body::Wait, facts: vec![], since: now, shown: 0, sound: (0.6, false), rows: Rows::default(), mark: None, paper: Rect::default(), box_at: Rect::default(), bars: Default::default(), room: 0.0, top: false, view: 0, viewed: now, asked: 0, fetch: false, due: None, turned: None, load: None, user_on: true, slow: false, wheel: 0.0 }
  }
}

fn next_gen() -> u64 {
  static NEXT: AtomicU64 = AtomicU64::new(1);
  NEXT.fetch_add(1, Ordering::Relaxed)
}

fn threads() -> &'static Arc<()> {
  static LIVE: std::sync::OnceLock<Arc<()>> = std::sync::OnceLock::new();
  LIVE.get_or_init(Default::default)
}

pub fn finish() {
  let end = Instant::now() + Duration::from_secs(1);
  while Arc::strong_count(threads()) > 1 && Instant::now() < end {
    std::thread::sleep(Duration::from_millis(5));
  }
}

fn touches(job: &Job, path: &Path) -> bool {
  let any = |l: &[PathBuf]| l.iter().any(|p| paths::holds(p, path));
  match job {
    Job::Put(k, l, to) => *k == Kind::Move && any(l) || path.parent().is_some_and(|u| paths::same(u, to)) && l.iter().any(|p| p.file_name() == path.file_name()),
    Job::Bin(l) | Job::Erase(l) => any(l),
    Job::Names(l) | Job::Restore(l) | Job::Clear(l) => l.iter().any(|(a, b)| paths::holds(a, path) || paths::holds(b, path)),
    Job::Rename(p, _) => paths::holds(p, path),
    Job::Undo(r) | Job::Redo(r) => any(&r.touches()),
    Job::NewFolder(..) | Job::NewFile(..) | Job::Pack(..) | Job::Unpack(..) | Job::Lend(..) => false,
  }
}

impl Peek {
  pub fn playing(&self) -> bool {
    self.load.is_some() && matches!(self.body, Body::Media { on: true, .. } | Body::Moving { on: true, .. })
  }

  fn say(&self, s: Say) {
    if let Some(l) = &self.load {
      let _ = l.tell.send(s);
    }
  }

  fn clear(&mut self) {
    self.load = None;
    self.body = Body::Wait;
    self.facts.clear();
    self.rows = Rows::default();
    self.mark = None;
    (self.asked, self.fetch, self.user_on, self.slow, self.wheel) = (0, false, true, false, 0.0);
  }

  pub fn turn_to(&mut self, of: Of, now: Instant) {
    let same = self.of.path().is_some() && self.of.path() == of.path();
    let hurry = self.turned.is_some_and(|t| now - t < HURRY);
    let sure = self.fetch && same;
    let kept = (same && matches!(self.body, Body::Still { .. } | Body::Text(_))).then(|| (std::mem::take(&mut self.body), std::mem::take(&mut self.facts), std::mem::take(&mut self.rows)));
    self.clear();
    self.fetch = sure;
    if let Some(k) = kept {
      (self.body, self.facts, self.rows) = k;
    }
    (self.since, self.turned) = (now, Some(now));
    if !same {
      (self.top, self.shown) = (true, next_gen());
    }
    self.due = None;
    match &of {
      Of::File { folder: true, .. } | Of::File { packed: true, .. } => self.body = Body::Plain,
      Of::File { online: true, .. } if !self.fetch => self.body = Body::Failed(Bad::Online),
      Of::File { .. } => self.due = Some(if hurry { now + REST } else { now }),
      _ => {}
    }
    self.of = of;
  }

  pub fn let_go(&mut self) {
    if self.load.is_some() || self.due.is_some() {
      self.clear();
      (self.body, self.due) = (Body::Held, None);
    }
  }

  pub fn seen(&mut self, side: f32) {
    let side = side.ceil().max(0.0) as u32;
    if side != self.view {
      (self.view, self.viewed) = (side, Instant::now());
    }
  }

  fn need(&self) -> u32 {
    if self.view == 0 { 1024 } else { self.view.next_multiple_of(256).clamp(512, 4096) }
  }

  fn begin(&mut self, post: &Post, calm: bool) {
    let Of::File { path, ext, .. } = &self.of else { return };
    let need = self.need();
    let (tell, rx) = channel();
    let l = Load { gen: next_gen(), hold: Default::default(), tell: tell.clone(), ahead: Default::default() };
    let link = Link { gen: l.gen, post: post.clone(), hold: l.hold.clone(), ahead: l.ahead.clone(), _ticket: threads().clone(), back: tell };
    let ask = Ask { path: path.clone(), ext: ext.clone(), need, fetch: self.fetch, calm, sound: self.sound };
    (self.asked, self.load) = (need, Some(l));
    load::start(ask, link, rx);
  }

  fn step(&mut self, post: &Post, calm: bool, front: bool, now: Instant, next: &mut Vec<Duration>) -> bool {
    if let Some(at) = self.due {
      if at > now {
        next.push(at - now);
      } else if Arc::strong_count(threads()) > THREADS {
        next.push(REST);
      } else {
        self.due = None;
        self.begin(post, calm);
      }
    }
    if matches!(self.body, Body::Wait) && self.of.path().is_some() {
      let gone = now - self.since;
      if gone < super::app::SLOW {
        next.push(super::app::SLOW - gone);
      } else if !self.slow {
        self.slow = true;
        return true;
      } else if gone >= TOO_LONG && !self.fetch {
        self.load = None;
        self.body = Body::Failed(Bad::Slow);
        return true;
      } else if !self.fetch {
        next.push(TOO_LONG - gone);
      }
    }
    let need = self.need();
    let more = match &self.body {
      Body::Still { full, .. } => full.0.max(full.1) > self.asked,
      Body::Pages { .. } => true,
      Body::Media { full, .. } | Body::Moving { full, .. } => full.0.max(full.1) > self.asked,
      _ => false,
    };
    if more && need > self.asked && self.due.is_none() {
      let settled = self.viewed + TURNED;
      if settled > now {
        next.push(settled - now);
      } else if matches!(self.body, Body::Still { .. }) {
        self.begin(post, calm);
      } else {
        self.asked = need;
        self.say(Say::Size(need));
      }
    }
    if let Body::Moving { on, .. } = &self.body {
      let want = self.user_on && front;
      if want != *on {
        self.say(Say::Play(want));
        if let Body::Moving { on, .. } = &mut self.body {
          *on = want;
        }
      }
    }
    false
  }

  pub fn on(&mut self, gen: u64, part: Part, pulling: bool) -> bool {
    if self.load.as_ref().is_none_or(|l| l.gen != gen) {
      return false;
    }
    match part {
      Part::About(l) => {
        self.facts.retain(|f| !l.iter().any(|n| n.0 == f.0));
        self.facts.extend(l.into_iter().filter(|f| !f.1.is_empty()));
      }
      Part::Still { image, full } => {
        self.body = Body::Still { image: Rc::new(image), full };
        self.fact("Dimensions", format!("{} × {}", full.0, full.1));
      }
      Part::Moving { full, on } => {
        self.user_on = on;
        self.body = Body::Moving { image: None, full, on };
        self.fact("Dimensions", format!("{} × {}", full.0, full.1));
      }
      Part::Pages(of) => {
        self.body = Body::Pages { image: None, n: 0, of, drawn: None };
        self.fact("Pages", super::app::thousands(of as usize));
      }
      Part::Page { n: got, image: i } => {
        if let Body::Pages { image, drawn, .. } = &mut self.body {
          (*image, *drawn) = (i.map(Rc::new), Some(got));
        }
      }
      Part::Text(d) => {
        if !d.part {
          self.fact("Lines", super::app::thousands(d.lines()));
        }
        self.fact("Text", d.coding.into());
        (self.rows, self.mark) = (Rows::default(), None);
        self.body = Body::Text(Rc::new(d));
      }
      Part::Media { video, full, long } => {
        self.body = Body::Media { image: None, video, full, long, at: 0.0, on: false };
        if video {
          self.fact("Dimensions", format!("{} × {}", full.0, full.1));
        }
        if long > 0.0 {
          self.fact("Length", crate::ui::clock(long.round() as i64));
        }
      }
      Part::Frame(i) => {
        if let Some(l) = &self.load {
          l.ahead.fetch_sub(1, Ordering::Relaxed);
        }
        if let Body::Media { image, .. } | Body::Moving { image, .. } = &mut self.body {
          *image = Some(Rc::new(i));
        }
      }
      Part::Clock { at: to, on: is } => match &mut self.body {
        Body::Media { on, .. } if pulling => *on = is,
        Body::Media { at, on, .. } => (*at, *on) = (to, is),
        Body::Moving { on, .. } => *on = is,
        _ => {}
      },
      Part::Plain => {
        self.load = None;
        self.body = Body::Plain;
      }
      Part::Failed(why) => {
        self.load = None;
        self.body = Body::Failed(why);
      }
    }
    true
  }

  fn fact(&mut self, name: &'static str, what: String) {
    self.facts.retain(|f| f.0 != name);
    self.facts.insert(0, (name, what));
  }

  pub fn tap(&mut self, t: Tap) {
    match t {
      Tap::Play => match &mut self.body {
        Body::Media { on, .. } => {
          *on = !*on;
          let to = *on;
          self.say(Say::Play(to));
        }
        Body::Moving { .. } => self.user_on = !self.user_on,
        _ => {}
      },
      Tap::Quiet => {
        self.sound.1 = !self.sound.1;
        self.say(Say::Sound(self.sound.0, self.sound.1));
      }
      Tap::Page(by) => {
        let need = self.need().max(self.asked);
        if let Body::Pages { n, of, .. } = &mut self.body {
          let to = (*n as i64 + by as i64).clamp(0, *of as i64 - 1) as u32;
          if to != *n {
            *n = to;
            self.asked = need;
            self.say(Say::Page(to, need));
          }
        }
      }
      Tap::Fetch | Tap::Again => {
        let of = std::mem::take(&mut self.of);
        self.turn_to(of, Instant::now());
        self.fetch |= t == Tap::Fetch;
        (self.body, self.due) = (Body::Wait, Some(Instant::now()));
      }
    }
  }

  pub fn pull(&mut self, what: Pull, part: f32) {
    let part = part.clamp(0.0, 1.0) as f64;
    match what {
      Pull::Seek => {
        if let Body::Media { at, long, .. } = &mut self.body {
          *at = *long * part;
          let to = *at;
          self.say(Say::Seek(to));
        }
      }
      Pull::Volume => {
        self.sound = (part, part == 0.0);
        self.say(Say::Sound(part, part == 0.0));
      }
      Pull::Text => {}
    }
  }

  pub fn nudge(&mut self, what: Pull, by: f32) {
    let part = match (&self.body, what) {
      (Body::Media { at, long, .. }, Pull::Seek) if *long > 0.0 => (at / long) as f32 + by * (5.0 / *long as f32),
      (_, Pull::Volume) => self.sound.0 as f32 + by * 0.05,
      _ => return,
    };
    self.pull(what, part);
  }

  pub fn wheel(&mut self, at: (f32, f32), by: f32) -> bool {
    if !matches!(self.body, Body::Pages { .. }) || !self.box_at.has(at) {
      return false;
    }
    self.wheel += by;
    while self.wheel.abs() >= 1.0 {
      let one = self.wheel.signum();
      self.wheel -= one;
      self.tap(Tap::Page(-one as i32));
    }
    true
  }

  pub fn mark_to(&mut self, gpu: &Gpu, at: (f32, f32)) {
    let Body::Text(d) = &self.body else { return };
    let y = ((at.1 - self.paper.y) / LINE).floor().max(0.0) as usize;
    let Some((a, b)) = self.rows.list.get(y.min(self.rows.list.len().saturating_sub(1))).map(|r| (r.0 as usize, r.1 as usize)) else { return };
    let to = a + gpu.hit_text(&d.text[a..b], CODE, at.0 - self.paper.x);
    self.mark = Some((self.mark.map_or(to, |m| m.0), to));
  }

  pub fn page_key(&mut self, m: &mut Memory, key: VIRTUAL_KEY) -> bool {
    let by = match key {
      VK_PRIOR => -1,
      VK_NEXT => 1,
      VK_HOME => -9999,
      VK_END => 9999,
      _ => return false,
    };
    match &self.body {
      Body::Pages { .. } => self.tap(Tap::Page(by)),
      Body::Text(_) => {
        if let Some(s) = m.scrolls.get_mut(&format!("w/{TEXT}")) {
          s.to = (s.to + by as f32 * (s.view - LINE)).clamp(0.0, (s.full - s.view).max(0.0));
        }
      }
      _ => return false,
    }
    true
  }

  pub fn marked(&self) -> Option<String> {
    let (Body::Text(d), Some((a, b))) = (&self.body, self.mark) else { return None };
    let t = d.text.get(a.min(b)..a.max(b)).filter(|t| !t.is_empty())?;
    Some(t.replace('\n', "\r\n"))
  }
}

impl App {
  fn peek_of(&self, w: usize) -> Of {
    let over = matches!(self.wins[w].over, Some(Over::Peek));
    let p = self.wins[w].book.pane();
    let n = p.picked.len();
    if p.fresh || n == 0 {
      return Of::Nothing;
    }
    if n > 1 && !over {
      let (folders, size) = p.sizes();
      return Of::Many(n, folders, size);
    }
    let Some(i) = p.focus.filter(|f| p.picked.has(*f)).or_else(|| p.picked.all().next()).filter(|i| (*i as usize) < p.list.len()) else { return Of::Nothing };
    let e: Entry = p.list.all[i as usize];
    Of::File { path: p.path(i), name: p.list.name(i as usize), ext: p.list.ext(i as usize), size: e.size, when: e.when, folder: e.folder(), online: e.online_only(), packed: p.place.archive().is_some() }
  }

  pub fn peek_shown(&self, w: usize) -> bool {
    self.state.peek_shown && self.wins[w].peek.room >= LEAST
  }

  pub fn peek_turn(&mut self, now: Instant, next: &mut Vec<Duration>) -> bool {
    let mut dirty = false;
    for w in 0..self.wins.len() {
      let open = !self.wins[w].low && (matches!(self.wins[w].over, Some(Over::Peek)) || self.peek_shown(w));
      let of = if open { self.peek_of(w) } else { Of::Nothing };
      let held = of.path().is_some_and(|p| self.jobs.iter().filter_map(|j| j.job.as_ref()).any(|j| touches(j, p)));
      let win = &mut self.wins[w];
      let calls = win.peek.playing() && win.peek.of.path() == of.path() && of.path().is_some();
      if held {
        win.peek.let_go();
      } else if win.peek.of != of && !calls || matches!(win.peek.body, Body::Held) {
        win.peek.turn_to(of, now);
        dirty = true;
      }
      if self.live && !held {
        let front = self.wins[w].front;
        dirty |= self.wins[w].peek.step(&self.post, self.set.calm, front, now, next);
      }
    }
    dirty
  }

  pub fn peek_window(&self, gen: u64) -> Option<isize> {
    self.wins.iter().find(|w| w.peek.load.as_ref().is_some_and(|l| l.gen == gen)).map(|w| w.id)
  }

  pub fn peeked(&mut self, gen: u64, part: Part) -> bool {
    let Some(w) = self.wins.iter_mut().find(|w| w.peek.load.as_ref().is_some_and(|l| l.gen == gen)) else { return false };
    let pulling = w.shift == Some(super::app::Shift::Pull(Pull::Seek));
    w.peek.on(gen, part, pulling)
  }

  pub fn peek_let_go(&mut self, which: impl Fn(&Path) -> bool) {
    for w in &mut self.wins {
      if w.peek.of.path().is_some_and(&which) {
        w.peek.let_go();
      }
    }
  }

  pub fn peek_let_go_for(&mut self, job: &Job) {
    self.peek_let_go(|p| touches(job, p));
  }

  pub fn peek_let_go_drive(&mut self, root: &str) {
    self.peek_let_go(|p| drives::drive_of(p).as_deref() == Some(root));
  }

  pub fn peek_unplug(&mut self, folder: &Path) {
    for w in &mut self.wins {
      if w.peek.load.is_some() && w.peek.of.path().is_some_and(|p| paths::holds(folder, p)) {
        w.peek.clear();
        w.peek.body = Body::Failed(Bad::Offline);
      }
    }
  }

  pub fn peek_playing(&self) -> bool {
    self.wins.iter().any(|w| w.peek.playing())
  }

  pub fn peek_over(&mut self, w: usize) {
    let p = self.wins[w].book.pane_mut();
    if p.fresh {
      return;
    }
    if p.picked.len() == 0 {
      match p.focus.or(p.sorted.rows.first().copied()) {
        Some(i) => p.only(i),
        None => return self.wins[w].say("There is nothing here to preview", false, None),
      }
      p.show_focus();
    }
    self.leave_field(w);
    self.wins[w].over = Some(Over::Peek);
  }

  pub fn peek_pane(&mut self, w: usize) {
    if self.wins[w].peek.room < LEAST {
      return self.wins[w].say("There is no room for the preview pane. Make the window wider, or press Space to preview a file", false, None);
    }
    self.state.peek_shown = !self.state.peek_shown;
    self.changed();
  }
}
