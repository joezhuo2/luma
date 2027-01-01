mod commands;
mod jobs;
mod places;
mod typing;

use super::act::{action, Cmd, Do, Field, Seen};
use super::drives::{Drive, Known, Marks};
use super::engine::{Hooks, Progress, Why};
use super::icons::Icons;
use super::list::{self, Fail};
use super::look::{Look, View};
use super::menu::{self, Face, Plan};
use super::model::{Book, Got, Pane, Tab, Visit};
use super::ops::{Choice, Clash, History, Job, Kind, Record, Report};
use super::paths::{self, Typed};
use super::peek::{Peek, Pull};
use super::place::Place;
use super::store::{self, KeptTab, KeptWindow, Settings, State};
use super::watch::Watch;
use super::work::{self, Msg, Post};
use super::inside::Then;
use super::{archive, bin, fresh, hand, holders, luna, names, search, sizes};
use crate::edit::Edit;
use crate::sys::clip;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::mpsc::Sender;
use std::time::{Duration, Instant};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::DataExchange::{GetClipboardSequenceNumber};

pub const SLOW: Duration = Duration::from_millis(150);
pub const NOTE: Duration = Duration::from_secs(7);
pub const JOB_SHOWN: Duration = Duration::from_millis(400);
const SETTLE: Duration = Duration::from_millis(200);
const SIDE: Duration = Duration::from_secs(2);
const SAVE: Duration = Duration::from_millis(1500);
const MANY: usize = 15;
const BACK: usize = 100;
const LISTED: usize = 5000;

#[derive(Clone, Debug, PartialEq)]
pub struct Line {
  pub icon: char,
  pub name: String,
  pub keys: String,
  pub act: Do,
  pub on: Option<bool>,
  pub danger: bool,
  pub gap: bool,
  pub face: Face,
  pub more: bool,
  pub dim: bool,
  pub wait: bool,
  pub tag: Option<u32>,
}

pub fn line(icon: char, name: &str, act: Do) -> Line {
  Line { icon, name: name.into(), keys: String::new(), act, on: None, danger: false, gap: false, face: Face::Glyph, more: false, dim: false, wait: false, tag: None }
}

pub enum Over {
  Menu { at: (f32, f32), lines: Vec<Line>, pick: Option<usize> },
  Clash { clash: Clash, every: bool, tell: Sender<Option<(Choice, bool)>> },
  Erase(Vec<PathBuf>),
  Held(holders::Held),
  Clear { list: Vec<super::ops::Pair>, size: u64, whole: bool },
  Names(Box<names::Bulk>),
  Missed { title: String, list: Vec<(String, &'static str)>, admin: bool, undo: bool },
  Jump,
  Name,
  Peek,
  Tag(u32),
}

pub struct Note {
  pub words: String,
  pub bad: bool,
  pub act: Option<(&'static str, Do)>,
  pub since: Instant,
}

pub struct Running {
  pub id: u64,
  pub window: isize,
  pub pane: u64,
  pub job: Option<Job>,
  pub hooks: Hooks,
  pub at: Progress,
  pub since: Instant,
  pub rename: bool,
  pub cut: Option<u32>,
}

pub enum Want {
  Window(KeptWindow),
  Close(isize),
  Minimize(isize),
  Maximize(isize),
  Front(isize),
  Settings,
  Drag(isize, Vec<PathBuf>),
}

#[derive(Default)]
pub struct Found {
  pub text: String,
  pub list: Vec<PathBuf>,
  pub pick: Option<usize>,
}

pub struct Win {
  pub id: isize,
  pub book: Book,
  pub over: Option<Over>,
  pub note: Option<Note>,
  pub fields: HashMap<crate::act::Field, Edit>,
  pub typing: Option<Field>,
  pub rename: Option<(u64, u32, String)>,
  pub open: HashSet<String>,
  pub found: Found,
  pub band: Option<Band>,
  pub shift: Option<Shift>,
  pub max: bool,
  pub front: bool,
  pub place: Option<[i32; 4]>,
  pub drop: Option<(Do, String)>,
  pub pinning: Option<Pinning>,
  pub incoming: Option<Incoming>,
  pub letters: (String, Option<Instant>),
  pub into: Option<PathBuf>,
  pub title: Vec<u16>,
  pub low: bool,
  pub peek: Peek,
  pub everywhere: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Incoming {
  pub tab: u64,
  pub x: f32,
  pub at: usize,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Pinning {
  pub name: String,
  pub at: usize,
}

#[derive(Clone, Debug)]
pub struct Band {
  pub pane: u64,
  pub from: (f64, f64),
  pub to: (f64, f64),
  pub before: super::model::Picks,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Shift {
  Tab(f32),
  Divider,
  Side,
  Width(u64, list::By),
  Column(u64, list::By, f32),
  Bar(u64),
  Peek,
  Pull(Pull),
}

pub fn folders_name(folders: &[PathBuf]) -> String {
  match folders {
    [one] => paths::name(one),
    all => format!("{} folders", all.len()),
  }
}

impl Win {
  pub fn new(id: isize) -> Win {
    Win { id, book: Book::default(), over: None, note: None, fields: HashMap::new(), typing: None, rename: None, open: HashSet::new(), found: Found::default(), band: None, shift: None, max: false, front: true, place: None, drop: None, pinning: None, incoming: None, letters: (String::new(), None), into: None, title: vec![], everywhere: false, low: false, peek: Peek::default() }
  }

  pub fn text(&self, f: Field) -> &str {
    self.fields.get(&crate::act::Field::Files(f)).map_or("", |e| e.text.as_str())
  }

  pub fn edit(&mut self, f: Field) -> &mut Edit {
    self.fields.entry(crate::act::Field::Files(f)).or_default()
  }

  pub fn say(&mut self, words: impl Into<String>, bad: bool, act: Option<(&'static str, Do)>) {
    self.note = Some(Note { words: words.into(), bad, act, since: Instant::now() });
  }

  pub fn typing_ahead(&self) -> bool {
    !self.letters.0.is_empty() && self.letters.1.is_some_and(|t| t.elapsed() <= Duration::from_millis(1000))
  }

  pub fn start_typing(&mut self, f: Field, text: &str, all: bool) {
    let e = self.edit(f);
    e.set(text);
    if all {
      e.all();
    }
    self.typing = Some(f);
  }

  pub fn stop_typing(&mut self) {
    self.typing = None;
    self.rename = None;
    self.found = Found::default();
    if matches!(self.over, Some(Over::Jump | Over::Name | Over::Tag(_))) {
      self.over = None;
    }
  }
}

pub struct App {
  pub post: Post,
  pub dir: PathBuf,
  pub set: Settings,
  pub state: State,
  pub drives: Vec<Drive>,
  pub known: Vec<Known>,
  pub clouds: Vec<Known>,
  pub linux: Vec<Known>,
  pub marks: Marks,
  pub kids: HashMap<String, Vec<String>>,
  pub icons: Icons,
  pub history: History,
  pub jobs: Vec<Running>,
  pub sizes: sizes::Shared,
  pub weighing: Vec<sizes::Weighing>,
  pub wins: Vec<Win>,
  pub wants: Vec<Want>,
  pub cut: HashSet<String>,
  cut_at: u32,
  pub again: Option<Job>,
  pub plan: Plan,
  pub kinds: Option<Vec<fresh::Kind>>,
  pub sub: Option<menu::Sub>,
  pub held: Option<holders::Held>,
  asks: Vec<(u64, Clash, Sender<Option<(Choice, bool)>>)>,
  pub save_at: Option<Instant>,
  pub live: bool,
  pub keep: bool,
  pub lent: super::inside::Lent,
  pub tags: super::tags::Tags,
  pub ready: Option<super::cols::Ready>,
  next: u64,
}

fn seen_as_bad(w: Why) -> bool {
  w != Why::Stopped
}

pub fn items(n: usize) -> String {
  if n == 1 { "1 item".into() } else { format!("{} items", thousands(n)) }
}

pub fn thousands(n: usize) -> String {
  let s = n.to_string();
  let mut out = String::new();
  for (i, c) in s.chars().enumerate() {
    if i > 0 && (s.len() - i) % 3 == 0 {
      out.push(',');
    }
    out.push(c);
  }
  out
}

impl App {
  pub fn new(post: Post, dir: PathBuf, icons: Icons, live: bool) -> App {
    let (set, state) = (Settings::load(&dir), State::load(&dir));
    let sizes = sizes::Sizes::new(&dir);
    let tags = super::tags::Tags::load(&dir);
    let plan = Plan::load(&dir);
    App { post, dir, lent: Default::default(), tags, ready: None, sizes, weighing: vec![], set, state, drives: vec![], known: vec![], clouds: vec![], linux: vec![], marks: Marks::default(), kids: HashMap::new(), icons, history: History::default(), jobs: vec![], wins: vec![], wants: vec![], cut: HashSet::new(), cut_at: 0, again: None, plan, kinds: None, sub: None, held: None, asks: vec![], save_at: None, live, keep: true, next: 0 }
  }

  pub fn id(&mut self) -> u64 {
    self.next += 1;
    self.next
  }

  pub fn know(&mut self, known: Vec<Known>, clouds: Vec<Known>, linux: Vec<Known>) {
    self.marks = Marks::of(&known);
    (self.known, self.clouds, self.linux) = (known, clouds, linux);
  }

  pub fn win(&self, id: isize) -> Option<usize> {
    self.wins.iter().position(|w| w.id == id)
  }

  pub fn changed(&mut self) {
    self.save_at.get_or_insert_with(|| Instant::now() + SAVE);
  }

  pub fn save(&mut self) {
    self.save_at = None;
    if !self.wins.is_empty() {
      self.state.windows = self.wins.iter().map(|w| KeptWindow { place: w.place, max: w.max, ..w.book.kept() }).collect();
    }
    if self.live {
      let _ = self.state.save(&self.dir);
    }
    self.save_tags();
  }

  pub fn look_for(&self, place: &Place) -> (Look, bool) {
    match self.state.look(place.key()) {
      Some(l) => (l.clone(), false),
      None => {
        let mut l = Look::first(place, &self.marks);
        self.cols_look(place, &mut l);
        (l, true)
      }
    }
  }

  pub fn pane(&mut self, place: Place) -> Pane {
    let (look, guessed) = self.look_for(&place);
    let mut p = Pane::new(place, look, guessed);
    self.enter(&mut p, None);
    p
  }

  pub fn on(&mut self, m: Msg) -> bool {
    match m {
      Msg::Listed { pane, gen, list, sorted, whole } => self.listed(pane, gen, list, sorted, whole),
      Msg::Failed { pane, gen, why } => {
        let Some(p) = self.find(pane).filter(|p| p.gen == gen) else { return false };
        p.take(super::model::empty_list(), Default::default());
        (p.got, p.fresh, p.reading, p.watch) = (Got::Failed(why), false, false, None);
      }
      Msg::Placed(pane, gen, place) => {
        let Some(at) = self.wins.iter().position(|w| w.book.every().any(|p| p.id == pane && p.gen == gen)) else { return false };
        self.with(at, pane, |a, p| {
          p.place = place;
          p.git.entered(&p.place);
          a.watch(p);
        });
      }
      Msg::Changed(pane) => {
        let least = if (0..self.wins.len()).any(|w| self.is_side(w, pane)) { SIDE } else { SETTLE };
        let Some(p) = self.find(pane) else { return false };
        let wait = least.max(p.took * 8);
        p.stale.get_or_insert_with(|| Instant::now() + wait);
        return false;
      }
      Msg::Peek(gen, part) => return self.peeked(gen, part),
      Msg::Icon(k, i) => self.icons.put(k, i),
      Msg::Drives(l) => {
        let same = self.drives == l;
        self.drives = l;
        return !same;
      }
      Msg::Known(k, c, l) => self.know(k, c, l),
      Msg::Git(pane, turn, took, state) => return self.git_came(pane, turn, took, state),
      Msg::GitMoved(pane) => {
        self.git_soon(pane);
        return false;
      }
      Msg::Untag(window, id, gone) => self.untag(window, id, gone),
      Msg::Kids(p, l) => _ = self.kids.insert(store::key(&p), l),
      Msg::Progress(id, p) => {
        let Some(j) = self.jobs.iter_mut().find(|j| j.id == id) else { return false };
        j.at = p;
        return j.since.elapsed() >= JOB_SHOWN;
      }
      Msg::Ask(job, clash, tell) => self.asks.push((job, clash, tell)),
      Msg::Done(id, r) => self.done(id, r),
      Msg::Suggest(window, text, list) => {
        let Some(w) = self.win(window).map(|w| &mut self.wins[w]).filter(|w| w.typing == Some(Field::Address) && w.text(Field::Address) == text) else { return false };
        w.found = Found { text, list, pick: None };
      }
      Msg::Typed(window, pane, text, here, what) => {
        let Some(w) = self.win(window).filter(|w| self.wins[*w].typing == Some(Field::Address) && self.wins[*w].text(Field::Address) == text && self.wins[*w].book.pane().id == pane) else { return false };
        self.typed_came(w, pane, here, what);
      }
      Msg::Found(window, text, list) => {
        let Some(w) = self.win(window).map(|w| &mut self.wins[w]).filter(|w| w.typing == Some(Field::Jump) && w.text(Field::Jump) == text) else { return false };
        w.found = Found { pick: (!list.is_empty()).then_some(0), text, list };
      }
      Msg::Enter(window, pane, to) => {
        if let Some(w) = self.win(window) {
          self.go(w, pane, Place::Folder(to), None);
        }
      }
      Msg::Say(window, words) => {
        if let Some(w) = self.win(window) {
          self.wins[w].say(words, true, None);
        }
      }
      Msg::Told(window, words) => {
        if let Some(w) = self.win(window) {
          self.wins[w].say(words, false, None);
        }
      }
      Msg::Kinds(l) => self.on_kinds(l),
      Msg::Topics(window, got) => self.on_topics(window, got),
      Msg::Holders(id, l) => self.on_holders(id, l),
      Msg::Closed(id, done) => self.on_closed(id, done),
      Msg::Windows(id, told) => self.on_windows(id, told),
      Msg::Settings => {
        let Some(set) = Settings::again(&self.dir) else { return false };
        self.plan = Plan::load(&self.dir);
        let old = std::mem::replace(&mut self.set, set);
        if old == self.set {
          return false;
        }
        if old.hidden != self.set.hidden {
          self.resort_all();
        }
        self.wants.push(Want::Settings);
      }
      Msg::LunaLeft => self.wants.push(Want::Settings),
      Msg::NewList => self.new_list(),
      Msg::Sifted(id, list, sorted) => return self.sifted(id, list, sorted),
      Msg::Weighed(id, done, bytes) => return self.weighed(id, done, bytes),
      Msg::WeighedAll(id) => return self.weighed_all(id),
      Msg::Named(window, turn, p) => return self.named(window, turn, p),
      Msg::Open(p) => match p {
        Some(p) => self.wants.push(Want::Window(one(p))),
        None => {
          let last = self.state.windows.clone();
          if last.is_empty() || !self.wins.is_empty() || self.state.opening {
            self.wants.push(Want::Window(one(paths::home())));
          } else {
            self.state.opening = true;
            self.save();
            self.wants.extend(last.into_iter().map(Want::Window));
          }
        }
      },
    }
    true
  }

  pub fn timers(&mut self, next: &mut Vec<Duration>) -> bool {
    let now = Instant::now();
    self.resize_due();
    let mut dirty = self.ask_next();
    self.drop_sub();
    let due = |at: Instant, next: &mut Vec<Duration>| {
      if at <= now {
        return true;
      }
      next.push(at - now);
      false
    };
    if self.save_at.is_some_and(|t| due(t, next)) {
      self.state.opening = false;
      self.save();
    }
    let mut stale = vec![];
    for (w, win) in self.wins.iter_mut().enumerate() {
      if win.note.as_ref().is_some_and(|n| due(n.since + NOTE, next)) {
        win.note = None;
        dirty = true;
      }
      let on = win.book.on;
      for (t, tab) in win.book.tabs.iter_mut().enumerate() {
        let mut check = |p: &mut Pane| {
          match p.got {
            Got::Loading(since) if t == on && !p.slow => {
              if due(since + SLOW, next) {
                p.slow = true;
                dirty = true;
              }
            }
            Got::Ready => p.slow = false,
            _ => {}
          }
          if (t == on || p.stale.is_some_and(|s| s <= now)) && !matches!(p.got, Got::Loading(_)) && p.stale.is_some_and(|s| due(s, next)) {
            stale.push((w, p.id));
          }
        };
        for p in &mut tab.panes {
          p.cols.all_mut().for_each(&mut check);
          check(p);
        }
      }
    }
    self.tidy_archives();
    dirty |= self.cols_due(next);
    self.git_due(next);
    for (w, id) in stale {
      self.with(w, id, |a, p| a.load(p, None));
    }
    for j in &self.jobs {
      if due(j.since + JOB_SHOWN, next) && j.since.elapsed() < JOB_SHOWN * 2 {
        dirty = true;
        next.push(JOB_SHOWN);
      }
    }
    dirty |= self.peek_turn(now, next);
    dirty
  }

  pub fn close(&mut self, w: usize) {
    self.leave_field(w);
    if let Some(Over::Clash { tell, .. }) = self.wins[w].over.take() {
      let _ = tell.send(None);
    }
    let id = self.wins[w].id;
    self.stop_weighing(|x| x.window == id);
    self.save();
    self.wins.remove(w);
    if !self.wins.is_empty() {
      self.save();
    }
  }

  pub fn removed(&mut self, handle: isize) -> bool {
    let mut any = false;
    let mut left = vec![];
    self.wins.iter_mut().for_each(|w| w.book.every_mut(|p| {
      if p.git.holds(handle) {
        p.git.close();
        any = true;
      }
      if p.watch.as_ref().is_some_and(|w| w.holds(handle)) {
        if let Some(w) = p.watch.take() {
          w.close();
        }
        left.push(p.place.folder().to_path_buf());
        any = true;
      }
    }));
    left.iter().for_each(|f| self.peek_unplug(f));
    any
  }
}

pub fn one(p: PathBuf) -> KeptWindow {
  KeptWindow { tabs: vec![KeptTab { panes: vec![p], on: 0, part: 0.5 }], ..Default::default() }
}

pub fn no_access(p: &Pane) -> bool {
  matches!(p.got, Got::Failed(Fail::NoAccess))
}
