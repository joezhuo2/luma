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

  pub fn enter(&mut self, p: &mut Pane, as_admin: Option<isize>) {
    p.fresh = true;
    p.picked.clear();
    (p.focus, p.anchor, p.watch) = (None, None, None);
    p.git.entered(&p.place);
    p.got = Got::Loading(Instant::now());
    let known = self.known.iter().any(|k| p.place.is(&k.path)) || p.place.up().is_none();
    if !known && self.keep && p.place.real() {
      self.state.visited(p.place.folder());
    }
    self.changed();
    self.load(p, as_admin);
  }

  pub fn load(&mut self, p: &mut Pane, as_admin: Option<isize>) {
    p.stop.store(true, Ordering::Relaxed);
    p.stop = Default::default();
    p.gen += 1;
    p.stale = None;
    if !self.live {
      return;
    }
    p.reading = true;
    p.began = Instant::now();
    if p.watch.is_none() {
      self.watch(p);
    }
    if let Place::Tag { id, .. } = p.place {
      return self.load_tag(id, p.id, p.gen, self.how(p), p.stop.clone());
    }
    work::read(&self.post, p.id, p.gen, self.how(p), p.stop.clone(), as_admin);
  }

  fn watch(&self, p: &mut Pane) {
    let (post, id, ago) = (self.post.clone(), p.id, p.began.elapsed());
    p.watch = p.place.watched().and_then(|at| Watch::new(&at, ago, self.post.wake, move || post.send(Msg::Changed(id))));
  }

  pub fn how(&self, p: &Pane) -> work::How {
    work::How { place: p.place.clone(), order: p.look.order(self.set.hidden), sieve: p.sift.clone(), sizes: self.sizes.clone() }
  }

  pub fn with(&mut self, w: usize, id: u64, f: impl FnOnce(&mut App, &mut Pane)) {
    let blank = Pane::new(Place::Folder(PathBuf::new()), Look::default(), true);
    let hole = blank.id;
    let Some(mut p) = self.wins[w].book.by_id(id).map(|p| std::mem::replace(p, blank)) else { return };
    f(self, &mut p);
    if let Some(at) = self.wins[w].book.by_id(hole) {
      *at = p;
    }
  }

  pub fn resort(&mut self, w: usize, id: u64) {
    self.with(w, id, |a, p| {
      if !matches!(p.got, Got::Ready) || p.reading || !a.live {
        return if a.live { a.load(p, None) };
      }
      p.gen += 1;
      work::sort(&a.post, p.id, p.gen, p.list.clone(), a.how(p));
    });
  }

  pub fn open_kept(&mut self, w: usize, tabs: &[KeptTab], on: usize) {
    for t in tabs {
      let panes: Vec<Pane> = t.panes.iter().map(|p| self.pane(self.place(p.clone()))).collect();
      if panes.is_empty() {
        continue;
      }
      let mut tab = Tab::new(panes);
      (tab.on, tab.part) = (t.on.min(tab.panes.len() - 1), t.part);
      let b = &mut self.wins[w].book;
      b.tabs.push(tab);
    }
    let b = &mut self.wins[w].book;
    b.on = on.min(b.tabs.len().saturating_sub(1));
  }

  pub fn go(&mut self, w: usize, id: u64, to: Place, reveal: Option<String>) {
    self.leave_field(w);
    self.wins[w].into = None;
    self.with(w, id, |a, p| {
      if p.place == to && matches!(p.got, Got::Ready) {
        return p.reveal.extend(reveal);
      }
      a.push_back(p);
      a.turn(p, to, None);
      p.reveal = reveal.into_iter().collect();
    });
    self.cols_fill();
  }

  pub fn push_back(&self, p: &mut Pane) {
    p.back.push(p.visit());
    let extra = p.back.len().saturating_sub(BACK);
    p.back.drain(..extra);
    p.next.clear();
  }

  pub fn turn(&mut self, p: &mut Pane, to: Place, back: Option<Visit>) {
    let stay = self.cols_stay(p, &to);
    p.back_to = back;
    if stay {
      self.cols_leave(p, &to);
    }
    (p.look, p.guessed) = self.look_for(&to);
    if stay {
      p.look.view = View::Columns;
    }
    p.place = to;
    p.sift = None;
    p.reveal.clear();
    self.enter(p, None);
  }

  pub fn step(&mut self, w: usize, id: u64, forward: bool) {
    self.wins[w].into = None;
    self.with(w, id, |a, p| {
      let v = if forward { p.next.pop() } else { p.back.pop() };
      let Some(v) = v else { return };
      let now = p.visit();
      if forward { p.back.push(now) } else { p.next.push(now) }
      a.turn(p, v.place.clone(), Some(v));
    });
    self.cols_fill();
  }

  pub fn keep_look(&mut self, w: usize) {
    let p = self.wins[w].book.pane_mut();
    p.guessed = false;
    let (folder, look) = (p.place.key().to_path_buf(), p.look.clone());
    self.state.set_look(&folder, &look);
    self.changed();
  }

  pub fn seen(&self, w: usize) -> Seen {
    let p = self.wins[w].book.pane();
    let can_paste = self.live && (clip::has_files() || clip::has_text() || clip::has_picture());
    let pdf = p.picked.len() == 1 && p.paths().first().and_then(|p| p.extension()).is_some_and(|e| e.eq_ignore_ascii_case("pdf"));
    Seen { picked: p.picked.len(), folders: p.sizes().0, can_paste, place: p.place.clone(), pdf, luna: luna::here(self.live) }
  }

  fn views(&self, w: usize) -> Vec<Line> {
    use list::{By, COLUMNS};
    let place = &self.wins[w].book.pane().place;
    let l = &self.wins[w].book.pane().look;
    let id = self.wins[w].book.pane().id;
    let on = |line: Line, on: bool| Line { on: Some(on), ..line };
    let keyed = |c: Cmd, is: bool| on(Line { keys: action(c).keys.first().map(|k| k.words()).unwrap_or_default(), ..line(action(c).icon, action(c).name, Do::Run(c)) }, is);
    let mut out = vec![keyed(Cmd::Details, l.view == View::Details), keyed(Cmd::Grid, l.view == View::Grid), keyed(Cmd::Columns, l.view == View::Columns)];
    let more: &[By] = match place {
      Place::Folder(_) | Place::Archive { .. } => &[],
      Place::Search(_) => &[By::Where, By::Best],
      Place::Bin | Place::Tag { .. } => &[By::Where],
    };
    for (i, by) in COLUMNS.iter().chain(more).copied().enumerate() {
      let way = match (l.by == by, by, l.down) {
        (false, ..) | (_, By::Best, _) => "",
        (_, By::Date, true) => ", newest first",
        (_, By::Date, false) => ", oldest first",
        (_, By::Size, true) => ", largest first",
        (_, By::Size, false) => ", smallest first",
        (_, _, true) => ", Z to A",
        (_, _, false) => ", A to Z",
      };
      let name = format!("Sort by {}{way}", place.title(by).to_lowercase());
      out.push(Line { gap: i == 0, ..on(line('\u{E8CB}', &name, Do::Sort(id, by)), l.by == by) });
    }
    for (i, g) in [None, Some(By::Date), Some(By::Type), Some(By::Size), Some(By::Name)].into_iter().enumerate() {
      let name = g.map_or("No groups".into(), |g| format!("Group by {}", place.title(g).to_lowercase()));
      out.push(Line { gap: i == 0, ..on(line('\u{F168}', &name, Do::Group(g)), l.group == g) });
    }
    out.push(Line { gap: true, ..keyed(Cmd::Hidden, self.set.hidden) });
    out.push(keyed(Cmd::Extensions, self.set.extensions));
    out
  }

  fn sets(&self) -> Vec<Line> {
    let mut out = vec![];
    for (i, s) in self.state.sets.iter().enumerate() {
      out.push(line('\u{E8A9}', &format!("Open {}", s.name), Do::OpenSet(i)));
    }
    out.push(Line { gap: !out.is_empty(), keys: "Ctrl+S".into(), ..line('\u{E74E}', "Save these tabs", Do::Run(Cmd::SaveTabs)) });
    for (i, s) in self.state.sets.iter().enumerate() {
      out.push(Line { gap: i == 0, ..line('\u{E74D}', &format!("Forget {}", s.name), Do::DropSet(i)) });
    }
    out
  }

  pub fn act(&mut self, w: usize, d: Do, at: (f32, f32)) {
    if !matches!(d, Do::Run(_) | Do::Menu(menu::Do::Wait)) {
      self.wins[w].into = None;
    }
    let was = if let Some(Over::Menu { at, .. }) = &self.wins[w].over { Some(*at) } else { None };
    if was.is_some() && !matches!(d, Do::Menu(menu::Do::Wait)) {
      self.wins[w].over = None;
    }
    if matches!(d, Do::Run(_) | Do::Admin) && matches!(self.wins[w].over, Some(Over::Missed { .. })) {
      self.wins[w].over = None;
    }
    let active = self.wins[w].book.pane().id;
    match d {
      Do::Run(Cmd::Tags) => self.tag_menu(w, at),
      d @ (Do::TagIt(_) | Do::TagMenu(_) | Do::TagName(_) | Do::TagSave(_) | Do::TagClean(_)) => self.tag_act(w, d, at),
      Do::Run(c) => return self.run(w, c),
      Do::Peek(t) => self.wins[w].peek.tap(t),
      Do::Tab(i) => {
        self.leave_field(w);
        let b = &mut self.wins[w].book;
        b.on = i.min(b.tabs.len() - 1);
        self.changed();
      }
      Do::CloseTab(i) => self.close_tab(w, i),
      Do::TabMenu(i) => {
        let lines = vec![line('\u{E711}', "Close tab", Do::CloseTab(i)), line('\u{E8A9}', "Close the other tabs", Do::OnlyTab(i)), line('\u{E7A7}', "Open the closed tab again", Do::Run(Cmd::ReopenTab)), Line { gap: true, ..line('\u{E74E}', "Save these tabs", Do::Run(Cmd::SaveTabs)) }];
        self.wins[w].over = Some(Over::Menu { at, lines, pick: None });
      }
      Do::OnlyTab(i) => {
        for n in (0..self.wins[w].book.tabs.len()).rev().filter(|n| *n != i) {
          self.wins[w].book.close(n);
        }
        self.changed();
      }
      Do::Go(p) => self.go(w, active, self.place(p), None),
      Do::GoNew(p) => self.new_tab(w, p),
      Do::Reveal(p) => {
        if let Some(up) = p.parent() {
          self.go(w, active, self.place(up.into()), Some(paths::name(&p)));
        }
      }
      Do::Other(p) => {
        let window = self.wins[w].id;
        work::ask_shell(&self.post, window, move || hand::open_with(window, &p));
      }
      Do::ExtractAll => self.zip(w, true),
      Do::Pane(id) => self.wins[w].book.focus(id),
      Do::Row(id, _) | Do::Ground(id) => self.wins[w].book.focus(id),
      Do::RowMenu(id, item) => {
        let id = self.cols_step(w, id, Some(item));
        let b = &mut self.wins[w].book;
        b.focus(id);
        let p = b.pane_mut();
        if !p.picked.has(item) {
          p.only(item);
        }
        self.wins[w].into = Some(self.wins[w].book.pane().path(item)).filter(|_| self.seen(w).folders == 1);
        self.menu(w, at);
      }
      Do::GroundMenu(id) => {
        let id = self.cols_step(w, id, None);
        let b = &mut self.wins[w].book;
        b.focus(id);
        b.pane_mut().picked.clear();
        self.menu(w, at);
      }
      Do::Sort(id, by) => {
        self.wins[w].book.focus(id);
        self.wins[w].book.pane_mut().look.sort(by);
        self.keep_look(w);
        self.resort(w, id);
      }
      Do::Group(g) => {
        self.wins[w].book.pane_mut().look.group = g;
        self.keep_look(w);
        self.resort(w, active);
      }
      Do::View(v) => {
        self.wins[w].book.pane_mut().look.view = v;
        self.keep_look(w);
      }
      Do::Menu(m) => self.menu_act(w, m, was.unwrap_or(at)),
      Do::Held(d) => self.held_act(w, d),
      Do::Views => self.wins[w].over = Some(Over::Menu { at: was.unwrap_or(at), lines: self.views(w), pick: None }),
      Do::Sets => self.wins[w].over = Some(Over::Menu { at, lines: self.sets(), pick: None }),
      Do::OpenSet(i) => {
        if let Some(s) = self.state.sets.get(i) {
          self.wants.push(Want::Window(KeptWindow { tabs: s.tabs.clone(), ..Default::default() }));
        }
      }
      Do::DropSet(i) => {
        if i < self.state.sets.len() {
          self.state.sets.remove(i);
          self.changed();
        }
      }
      Do::SaveSet => {
        let name = self.wins[w].text(Field::Name).trim().to_string();
        if name.is_empty() {
          return self.wins[w].say("Give the tabs a name first", true, None);
        }
        let tabs = self.wins[w].book.kept().tabs;
        self.state.sets.retain(|s| s.name.to_lowercase() != name.to_lowercase());
        self.state.sets.push(store::Set { name: name.clone(), tabs });
        self.changed();
        self.wins[w].stop_typing();
        self.wins[w].say(format!("Saved as {name}. Open it again from the arrow beside the tabs"), false, None);
      }
      Do::SideMenu(p, pinned) => {
        let mut lines = vec![line('\u{E8E5}', "Open", Do::Go(p.clone())), line('\u{E8A7}', "Open in a new tab", Do::GoNew(p.clone()))];
        if bin::is(&p) {
          self.wins[w].over = Some(Over::Menu { at, lines, pick: None });
          return;
        }
        if luna::here(self.live).bar {
          lines.push(line(action(Cmd::Space).icon, action(Cmd::Space).name, Do::Menu(menu::Do::Space(p.clone()))));
        }
        lines.push(Line { gap: true, ..if pinned { line('\u{E77A}', "Unpin from the sidebar", Do::Unpin(p)) } else { line('\u{E718}', "Pin to the sidebar", Do::PinIt(p)) } });
        self.wins[w].over = Some(Over::Menu { at, lines, pick: None });
      }
      Do::Unfold(p) => {
        let k = store::key(&p);
        if !self.wins[w].open.remove(&k) {
          if self.live {
            work::kids(&self.post, p);
          }
          self.wins[w].open.insert(k);
        }
      }
      Do::PinIt(p) => self.pin(w, p),
      Do::Unpin(p) => {
        self.state.pins.retain(|x| !paths::same(x, &p));
        if self.known.iter().any(|k| paths::same(&k.path, &p)) && !self.state.off.iter().any(|x| paths::same(x, &p)) {
          self.state.off.push(p);
        }
        self.changed();
      }
      Do::Eject(root) => {
        self.peek_let_go_drive(&root);
        for x in 0..self.wins.len() {
          let on: Vec<u64> = self.wins[x].book.panes().filter(|p| super::drives::drive_of(p.place.folder()).as_deref() == Some(root.as_str())).map(|p| p.id).collect();
          let home = Place::Folder(paths::home());
          on.into_iter().for_each(|id| self.go(x, id, home.clone(), None));
        }
        let say = format!("{} is still in use. Close what uses it and try again", root.trim_end_matches('\\'));
        work::ask_shell(&self.post, self.wins[w].id, move || if super::drives::eject(&root) { Ok(()) } else { Err(say) });
      }
      Do::Suggest(i) => {
        if let Some(p) = self.wins[w].found.list.get(i).cloned() {
          self.go(w, active, self.place(p), None);
        }
      }
      Do::Found(i) => {
        if let Some(p) = self.wins[w].found.list.get(i).cloned() {
          self.go(w, active, self.place(p), None);
        }
      }
      Do::Every => {
        if let Some(Over::Clash { every, .. }) = &mut self.wins[w].over {
          *every = !*every;
        }
      }
      Do::Answer(c) => {
        if let Some(Over::Clash { every, tell, .. }) = self.wins[w].over.take() {
          let _ = tell.send(Some((c, every)));
        }
      }
      Do::EraseNow => {
        if let Some(Over::Erase(l)) = self.wins[w].over.take() {
          self.start(w, Job::Erase(l), false);
        }
      }
      Do::ClearNow => self.clear_now(w),
      Do::Sift(id, a) => self.sift(w, id, a, at),
      Do::Search(a) => self.search_act(w, a),
      Do::Names(a) => self.names_act(w, a),
      Do::StopWeighing(id) => self.stop_weighing(|x| x.id == id),
      Do::Shut => self.back(w),
      Do::Stop(id) => {
        if let Some(j) = self.jobs.iter().find(|j| j.id == id) {
          j.hooks.stop.store(true, Ordering::Relaxed);
        }
      }
      Do::Admin => {
        self.wins[w].note = None;
        if let Some(j) = self.again.take() {
          self.start(w, j, true);
        }
      }
      Do::ForGood => {
        self.wins[w].note = None;
        if let Some(Job::Bin(l)) = self.again.take() {
          self.wins[w].over = Some(Over::Erase(l));
        }
      }
      Do::LookAsAdmin(id) => {
        let window = self.wins[w].id;
        self.with(w, id, |a, p| a.enter(p, Some(window)));
      }
      Do::Grab(s) => self.wins[w].shift = Some(s),
      Do::Quiet => self.wins[w].note = None,
      Do::Minimize => self.wants.push(Want::Minimize(self.wins[w].id)),
      Do::Maximize => self.wants.push(Want::Maximize(self.wins[w].id)),
      Do::Close => self.wants.push(Want::Close(self.wins[w].id)),
    }
  }

  fn pin(&mut self, w: usize, p: PathBuf) {
    let at = self.state.pins.iter().position(|x| paths::same(x, &p)).unwrap_or(self.state.pins.len());
    self.pin_at(w, &[p], at);
  }

  pub fn pin_at(&mut self, w: usize, folders: &[PathBuf], mut at: usize) {
    for p in folders {
      self.state.off.retain(|x| !paths::same(x, p));
      if self.known.iter().any(|k| paths::same(&k.path, p)) {
        continue;
      }
      if let Some(i) = self.state.pins.iter().position(|x| paths::same(x, p)) {
        self.state.pins.remove(i);
        at -= (i < at) as usize;
      }
      at = at.min(self.state.pins.len());
      self.state.pins.insert(at, p.clone());
      at += 1;
    }
    self.changed();
    let one = folders.len() == 1;
    self.wins[w].say(format!("{} {} in the sidebar", folders_name(folders), if one { "is" } else { "are" }), false, None);
  }

  pub fn new_tab(&mut self, w: usize, p: PathBuf) {
    self.leave_field(w);
    let pane = self.pane(self.place(p));
    self.wins[w].book.add(Tab::new(vec![pane]));
    self.changed();
  }

  fn close_tab(&mut self, w: usize, i: usize) {
    self.leave_field(w);
    self.wins[w].book.close(i);
    if self.wins[w].book.tabs.is_empty() {
      let kept = self.wins[w].book.closed.pop();
      if let Some((_, t)) = kept {
        self.open_kept(w, &[t], 0);
      }
      self.wants.push(Want::Close(self.wins[w].id));
    }
    self.changed();
  }

  pub fn give_tab(&mut self, w: usize, id: u64, to: usize, at: usize) {
    let Some(i) = self.wins[w].book.tabs.iter().position(|t| t.id == id).filter(|_| w != to) else { return };
    self.leave_field(w);
    self.leave_field(to);
    if let Some(t) = self.wins[w].book.take(i) {
      self.wins[to].book.put(at, t);
    }
    if self.wins[w].book.tabs.is_empty() {
      let (old, new) = (self.wins[w].id, self.wins[to].id);
      self.jobs.iter_mut().filter(|j| j.window == old).for_each(|j| j.window = new);
    }
    self.changed();
  }

  fn target(&mut self, w: usize) -> PathBuf {
    let s = self.seen(w);
    let p = self.wins[w].book.pane();
    if s.picked == 1 && s.folders == 1 { p.paths().pop().unwrap_or_default() } else { p.place.folder().into() }
  }

  pub fn run(&mut self, w: usize, c: Cmd) {
    let into = self.wins[w].into.take();
    let id = self.wins[w].book.pane().id;
    let here = self.wins[w].book.pane().place.folder().to_path_buf();
    let window = self.wins[w].id;
    let seen = self.seen(w);
    if self.closed(w, c, &seen) || self.no_folder(w, c, seen.picked == 1 && seen.folders == 1, into.is_some()) {
      return;
    }
    let onto = c == Cmd::Paste && into.is_some() && matches!(seen.place, Place::Tag { .. });
    if !onto && !seen.place.allows(c, seen.picked) {
      return self.refused(w, c);
    }
    if !(action(c).fits)(&seen) && !matches!(c, Cmd::Terminal | Cmd::Pin | Cmd::Explorer | Cmd::NewFolder) {
      if c == Cmd::Paste && !seen.can_paste {
        self.wins[w].say("There is nothing to paste. Copy files, text or a picture first", false, None);
      } else if c == Cmd::Paste {
        self.paste(w, here);
      }
      return;
    }
    let live = !self.wins[w].book.pane().fresh;
    match c {
      Cmd::Open => self.open(w),
      Cmd::NewTabHere => {
        let p = self.target(w);
        self.new_tab(w, p);
      }
      Cmd::NewWindowHere => {
        let p = self.target(w);
        self.wants.push(Want::Window(one(p)));
      }
      Cmd::OtherSide => {
        let p = self.target(w);
        self.beside(w, p);
      }
      Cmd::OpenWith if seen.place.archive().is_some() => self.lend(w, Then::OpenWith),
      Cmd::Zip => self.zip(w, false),
      Cmd::Tags => {
        let b = self.wins[w].book.pane().body;
        self.tag_menu(w, (b.x + 24.0, b.y + 24.0));
        self.pick(w, 1);
      }
      Cmd::OpenWith => {
        if let Some(p) = self.wins[w].book.pane().paths().pop() {
          work::ask_shell(&self.post, window, move || hand::open_with(window, &p));
        }
      }
      Cmd::Cut | Cmd::Copy => self.copy(w, c == Cmd::Cut),
      Cmd::Paste => self.paste(w, into.unwrap_or(here)),
      Cmd::CopyPath => {
        let l = self.wins[w].book.pane().paths();
        let l = if l.is_empty() { vec![here] } else { l };
        let text = l.iter().map(|p| p.to_string_lossy()).collect::<Vec<_>>().join("\r\n");
        let done = clip::write_text(HWND(window as _), &text);
        self.wins[w].say(if done { if l.len() == 1 { "Path copied" } else { "Paths copied" } } else { "The clipboard is busy. Try again" }, !done, None);
      }
      Cmd::Rename if seen.picked > 1 => self.rename_many(w),
      Cmd::Rename => self.rename(w),
      Cmd::Find => self.find_files(w),
      Cmd::Filter => self.filter(w),
      Cmd::ShowIn => self.show_in(w),
      Cmd::Weigh => self.weigh(w),
      Cmd::Restore => self.restore(w),
      Cmd::Empty => self.ask_clear(w, true),
      Cmd::Bin | Cmd::Erase if seen.place == Place::Bin => self.ask_clear(w, false),
      Cmd::Bin => {
        let l = self.wins[w].book.pane().paths();
        self.start(w, Job::Bin(l), false);
      }
      Cmd::Erase => {
        let l = self.wins[w].book.pane().paths();
        self.wins[w].over = Some(Over::Erase(l));
      }
      Cmd::NewFolder => self.start(w, Job::NewFolder(here, "New folder".into()), false),
      Cmd::New => self.act(w, Do::Menu(menu::Do::New), (0.0, 0.0)),
      Cmd::More => self.act(w, Do::Menu(menu::Do::Windows), (0.0, 0.0)),
      Cmd::Observatory => self.act(w, Do::Menu(menu::Do::Topics), (0.0, 0.0)),
      Cmd::Views => self.act(w, Do::Views, (0.0, 0.0)),
      Cmd::Convert | Cmd::Stash | Cmd::Vault | Cmd::Claude => luna::give(&self.post, window, c, self.wins[w].book.pane().paths()),
      Cmd::Space => {
        let p = into.unwrap_or_else(|| self.target(w));
        luna::give(&self.post, window, c, vec![p]);
      }
      Cmd::Terminal => {
        let p = into.unwrap_or_else(|| self.target(w));
        work::ask_shell(&self.post, window, move || hand::terminal(window, &p));
      }
      Cmd::Explorer => {
        let p = into.unwrap_or_else(|| self.target(w));
        work::ask_shell(&self.post, window, move || if hand::explorer(&p.to_string_lossy()) { Ok(()) } else { Err("File Explorer did not open".into()) });
      }
      Cmd::Pin => {
        let p = self.target(w);
        self.pin(w, p);
      }
      Cmd::Properties => {
        let l = self.wins[w].book.pane().paths();
        for p in if l.is_empty() { vec![here] } else { l }.into_iter().take(MANY) {
          work::properties(window, p);
        }
      }
      Cmd::Undo => match self.history.undo.pop() {
        Some(r) => self.start(w, Job::Undo(r), false),
        None => self.wins[w].say("There is nothing to undo", false, None),
      },
      Cmd::Redo => match self.history.redo.pop() {
        Some(r) => self.start(w, Job::Redo(r), false),
        None => self.wins[w].say("There is nothing to do again", false, None),
      },
      Cmd::SelectAll if live => {
        let p = self.wins[w].book.pane_mut();
        let rows = p.sorted.rows.clone();
        rows.iter().for_each(|r| p.picked.set(*r, true));
        p.focus = p.focus.or(rows.first().copied());
      }
      Cmd::Invert if live => self.wins[w].book.pane_mut().invert(),
      Cmd::SelectAll | Cmd::Invert => {}
      Cmd::SelectNone => self.wins[w].book.pane_mut().picked.clear(),
      Cmd::Refresh => {
        self.with(w, id, |a, p| {
          if matches!(p.got, Got::Failed(_)) {
            p.got = Got::Loading(Instant::now());
          }
          a.load(p, None);
          p.cols.all_mut().for_each(|c| a.load(c, None));
        });
        self.search_again(w);
        if self.live {
          work::drives_again(&self.post);
        }
      }
      Cmd::Back | Cmd::Forward => {
        self.leave_field(w);
        self.step(w, id, c == Cmd::Forward);
      }
      Cmd::Up => {
        let p = self.wins[w].book.pane();
        if let Some(up) = p.place.up() {
          let name = p.place.name();
          self.go(w, id, up, Some(name));
        }
      }
      Cmd::NewTab => self.new_tab(w, paths::home()),
      Cmd::CloseTab => self.close_tab(w, self.wins[w].book.on),
      Cmd::ReopenTab => match self.wins[w].book.closed.pop() {
        Some((i, t)) => {
          self.open_kept(w, &[t], usize::MAX);
          let b = &mut self.wins[w].book;
          let last = b.tabs.len() - 1;
          b.on = last;
          b.move_tab(last, i.min(last));
          b.on = i.min(last);
        }
        None => self.wins[w].say("No tab was closed in this window", false, None),
      },
      Cmd::NextTab | Cmd::PrevTab => {
        let b = &self.wins[w].book;
        let n = b.tabs.len();
        let to = (b.on + if c == Cmd::NextTab { 1 } else { n - 1 }) % n;
        self.act(w, Do::Tab(to), (0.0, 0.0));
      }
      Cmd::NewWindow => self.wants.push(Want::Window(one(here))),
      Cmd::CloseWindow => self.wants.push(Want::Close(window)),
      Cmd::Split => {
        let t = self.wins[w].book.tab_mut();
        if t.panes.len() > 1 {
          t.panes.remove(1 - t.on.min(1));
          t.on = 0;
          self.changed();
        } else {
          self.beside(w, here);
        }
      }
      Cmd::SwapSide => {
        let t = self.wins[w].book.tab_mut();
        t.on = (t.on + 1) % t.panes.len();
      }
      Cmd::Address => {
        self.leave_field(w);
        let text = if matches!(seen.place, Place::Tag { .. }) { String::new() } else { here.to_string_lossy().into_owned() };
        self.wins[w].start_typing(Field::Address, &text, true);
      }
      Cmd::Jump => {
        self.leave_field(w);
        self.wins[w].over = Some(Over::Jump);
        self.wins[w].start_typing(Field::Jump, "", false);
        self.typed(w, Field::Jump);
        if self.live {
          crate::sys::files::keep_fresh(&crate::config::cache_dir().join("files.list"));
        }
      }
      Cmd::Details => self.act(w, Do::View(View::Details), (0.0, 0.0)),
      Cmd::Grid => self.act(w, Do::View(View::Grid), (0.0, 0.0)),
      Cmd::Columns => self.act(w, Do::View(View::Columns), (0.0, 0.0)),
      Cmd::Hidden | Cmd::Extensions => {
        let (key, to) = if c == Cmd::Hidden { ("hidden", !self.set.hidden) } else { ("extensions", !self.set.extensions) };
        if c == Cmd::Hidden { self.set.hidden = to } else { self.set.extensions = to }
        if self.live && store::set(&self.dir, key, to).is_err() {
          self.wins[w].say("The setting could not be saved. Is the disk full?", true, None);
        }
        if c == Cmd::Hidden {
          self.resort_all();
        }
      }
      Cmd::SaveTabs => {
        self.leave_field(w);
        self.wins[w].over = Some(Over::Name);
        self.wins[w].start_typing(Field::Name, "", false);
      }
      Cmd::Side => {
        self.state.side_shown = !self.state.side_shown;
        self.changed();
      }
      Cmd::Peek => self.peek_over(w),
      Cmd::PeekPane => self.peek_pane(w),
    }
  }

  fn resort_all(&mut self) {
    for w in 0..self.wins.len() {
      let ids: Vec<u64> = self.wins[w].book.every().map(|p| p.id).collect();
      ids.into_iter().for_each(|id| self.resort(w, id));
    }
  }

  fn beside(&mut self, w: usize, p: PathBuf) {
    if self.wins[w].book.tab().panes.len() > 1 {
      let t = self.wins[w].book.tab();
      let other = t.panes[1 - t.on.min(1)].id;
      return self.go(w, other, self.place(p), None);
    }
    let pane = self.pane(self.place(p));
    let t = self.wins[w].book.tab_mut();
    t.panes.push(pane);
    t.on = 1;
    self.changed();
  }

  pub fn open(&mut self, w: usize) {
    let p = self.wins[w].book.pane();
    if p.place == Place::Bin {
      return self.refused(w, Cmd::Open);
    }
    let (id, picked, inside) = (p.id, p.picked_items(), p.place.archive().is_some());
    if picked.len() > MANY {
      return self.wins[w].say(format!("Open {MANY} items or fewer at a time"), false, None);
    }
    let (dirs, files): (Vec<u32>, Vec<u32>) = picked.into_iter().partition(|i| p.list.all[*i as usize].folder() || !inside && archive::kind(&p.list.name(*i as usize)).is_some());
    let (dirs, files): (Vec<PathBuf>, Vec<PathBuf>) = (dirs.into_iter().map(|i| p.path(i)).collect(), files.into_iter().map(|i| p.path(i)).collect());
    if inside && !files.is_empty() {
      if !dirs.is_empty() {
        return self.wins[w].say("Open files and folders one kind at a time inside an archive", false, None);
      }
      return self.lend(w, Then::Open);
    }
    if let Some(here) = files.first().and_then(|f| f.parent()).map(Path::to_path_buf) {
      work::open(&self.post, self.wins[w].id, id, files, here);
    }
    if let [one] = dirs.as_slice() {
      return self.go(w, id, self.place(one.clone()), None);
    }
    dirs.into_iter().for_each(|d| self.new_tab(w, d));
  }

  fn copy(&mut self, w: usize, cut: bool) {
    if self.wins[w].book.pane().place.archive().is_some() {
      return self.lend(w, Then::Copy);
    }
    let list: Vec<String> = self.wins[w].book.pane().paths().iter().map(|p| p.to_string_lossy().into_owned()).collect();
    let done = clip::write_moving(HWND(self.wins[w].id as _), &list, cut);
    self.cut.clear();
    if done && cut {
      self.cut = list.iter().map(|p| p.to_lowercase()).collect();
    }
    self.cut_at = unsafe { GetClipboardSequenceNumber() };
    if !done {
      self.wins[w].say("The clipboard is busy. Try again", true, None);
    }
  }

  pub fn clipboard_changed(&mut self) -> bool {
    let ours = self.cut.is_empty() || unsafe { GetClipboardSequenceNumber() } == self.cut_at;
    if !ours {
      self.cut.clear();
    }
    !ours
  }

  fn paste(&mut self, w: usize, to: PathBuf) {
    if !clip::has_files() {
      return self.paste_new(w, to);
    }
    let Some((files, cut)) = clip::read_moving(HWND(self.wins[w].id as _)) else {
      return self.wins[w].say("The clipboard is busy. Try again", true, None);
    };
    let at = unsafe { GetClipboardSequenceNumber() };
    let list = files.into_iter().map(PathBuf::from).collect();
    self.start(w, Job::Put(if cut { Kind::Move } else { Kind::Copy }, list, to), false);
    if let Some(j) = self.jobs.last_mut() {
      j.cut = cut.then_some(at);
    }
  }

  pub fn put(&mut self, w: usize, kind: Option<Kind>, from: Vec<PathBuf>, to: PathBuf) -> Option<u64> {
    if from.is_empty() || kind == Some(Kind::Move) && from.iter().all(|f| f.parent().is_some_and(|u| paths::same(u, &to))) {
      return None;
    }
    if bin::is(&to) {
      self.start(w, Job::Bin(from), false);
      return self.jobs.last().map(|j| j.id);
    }
    match kind {
      Some(k) => self.start(w, Job::Put(k, from, to), false),
      None => {
        let id = self.begin(w, None, false);
        work::shortcuts(&self.post, id, from, to);
      }
    }
    self.jobs.last().map(|j| j.id)
  }

  fn begin(&mut self, w: usize, job: Option<Job>, admin: bool) -> u64 {
    let id = self.id();
    let post = self.post.clone();
    let hooks = Hooks { window: self.wins[w].id, admin, stop: Default::default(), tell: std::sync::Arc::new(move |p| post.send(Msg::Progress(id, p))) };
    let pane = self.wins[w].book.pane().id;
    self.jobs.push(Running { id, window: self.wins[w].id, pane, job, hooks, at: Progress::default(), since: Instant::now(), rename: false, cut: None });
    id
  }

  pub fn start(&mut self, w: usize, job: Job, admin: bool) {
    if matches!(&job, Job::Put(_, l, _) | Job::Bin(l) | Job::Erase(l) if l.is_empty()) || matches!(&job, Job::Names(l) | Job::Restore(l) | Job::Clear(l) if l.is_empty()) {
      return;
    }
    self.wins[w].note = None;
    let moving: Vec<PathBuf> = match &job {
      Job::Put(Kind::Move, l, _) | Job::Bin(l) | Job::Erase(l) => l.clone(),
      Job::Rename(p, _) => vec![p.clone()],
      Job::Names(l) => l.iter().map(|p| p.0.clone()).collect(),
      Job::Undo(r) | Job::Redo(r) => r.touches(),
      _ => vec![],
    };
    if !moving.is_empty() {
      self.let_go(&moving);
    }
    self.peek_let_go_for(&job);
    let new = matches!(&job, Job::NewFolder(..)) || matches!(&job, Job::NewFile(.., what) if *what != fresh::What::Clip);
    let id = self.begin(w, Some(job.clone()), admin);
    if let Some(j) = self.jobs.last_mut() {
      j.rename = new;
      if self.live {
        work::job(&self.post, id, job, j.hooks.clone());
      }
    }
  }

  pub fn let_go(&mut self, moving: &[PathBuf]) {
    let gone: HashSet<String> = moving.iter().map(|m| store::key(m)).collect();
    self.wins.iter_mut().for_each(|w| w.book.every_mut(|p| {
      p.git.let_go(moving);
      if !matches!(p.place, Place::Search(_) | Place::Bin) && p.place.folder().ancestors().any(|a| gone.contains(&store::key(a))) {
        if let Some(x) = p.watch.take() {
          x.close();
        }
        p.stale = Some(Instant::now() + Duration::from_secs(3600));
      }
    }));
  }

  pub fn hold_again(&mut self) {
    if self.jobs.is_empty() {
      let soon = Instant::now() + SIDE;
      self.wins.iter_mut().for_each(|w| w.book.every_mut(|p| p.stale = p.stale.map(|s| s.min(soon))));
    }
  }

  pub fn pull_crumb(&mut self, w: usize, path: &Path) -> Option<Vec<PathBuf>> {
    let place = &self.wins[w].book.pane().place;
    let inner = place.archive().and_then(|f| path.strip_prefix(f).ok()).filter(|p| !p.as_os_str().is_empty());
    if let Some(inner) = inner.map(|p| p.to_string_lossy().into_owned()) {
      self.lend_these(w, Then::Drag, vec![inner]);
      return Some(vec![]);
    }
    if !matches!(place, Place::Folder(_) | Place::Archive { .. }) || path.parent().is_none() {
      return None;
    }
    let files = vec![path.to_path_buf()];
    self.let_go(&files);
    Some(files)
  }

  pub fn done(&mut self, id: u64, r: Report) {
    let Some(i) = self.jobs.iter().position(|j| j.id == id) else { return };
    let j = self.jobs.remove(i);
    let w = self.win(j.window).or(if self.wins.is_empty() { None } else { Some(0) });
    if let Some(job) = &j.job {
      self.history.done(job, &r);
    }
    self.lent_done(w, &j, &r);
    self.tags_follow(&j, &r);
    if j.cut.is_some_and(|n| n == unsafe { GetClipboardSequenceNumber() }) && r.misses.is_empty() && !r.stopped {
      clip::empty(HWND(j.window as _));
      self.cut.clear();
    }
    search::made(&r.made);
    let mut folders: Vec<PathBuf> = r.record.iter().flat_map(Record::folders).chain(r.made.iter().filter_map(|m| m.parent().map(Path::to_path_buf))).collect();
    if let Some(Job::Undo(x) | Job::Redo(x)) = &j.job {
      folders.extend(x.folders());
    }
    if let Some(Job::Erase(l)) = &j.job {
      folders.extend(l.iter().filter_map(|p| p.parent().map(Path::to_path_buf)));
    }
    folders.push(bin::MARKER.into());
    for x in 0..self.wins.len() {
      let ids: Vec<u64> = self.wins[x].book.every().filter(|p| p.watch.is_none() || p.stale.is_some() || folders.iter().any(|f| p.place.is(f))).map(|p| p.id).collect();
      for p in ids {
        let names: Vec<String> = r.made.iter().take(LISTED).filter(|m| p == j.pane && m.parent().is_some_and(|u| self.wins[x].book.panes().any(|q| q.id == p && (q.place.is(u) || matches!(q.place, Place::Tag { .. }))))).map(|m| paths::name(m)).collect();
        self.with(x, p, |a, p| {
          if !names.is_empty() {
            p.naming = j.rename;
            p.reveal = names;
          }
          a.load(p, None);
        });
      }
    }
    if let Some(w) = w {
      self.report(w, &j, &r);
    }
  }

  fn report(&mut self, w: usize, j: &Running, r: &Report) {
    let mut bad: Vec<_> = r.misses.iter().filter(|m| seen_as_bad(m.why)).collect();
    if self.in_use(w, j, r) {
      bad.retain(|m| m.why != Why::InUse);
      if bad.is_empty() {
        return;
      }
    }
    if let Some(first) = bad.first() {
      let verb = j.job.as_ref().map_or("made", Job::failed);
      let words = if bad.len() == 1 { format!("{} could not be {verb}. {}", paths::name(&first.path), first.why.words()) } else { format!("{} could not be {verb}. {}: {}", items(bad.len()), paths::name(&first.path), first.why.words()) };
      let act = if r.again.is_some() {
        self.again = r.again.clone();
        Some(("Try as administrator", Do::Admin))
      } else if matches!(j.job, Some(Job::Bin(_))) && first.why == Why::NoBin {
        self.again = Some(Job::Bin(bad.iter().filter(|m| m.why == Why::NoBin).map(|m| m.path.clone()).collect()));
        Some(("Delete for good", Do::ForGood))
      } else if first.why == Why::InUse && self.held.is_some() {
        Some(("Show what uses it", Do::Held(holders::Do::Show)))
      } else {
        None
      };
      if bad.len() > 1 && self.wins[w].over.is_none() && matches!(j.job, Some(Job::Names(_) | Job::Restore(_) | Job::Clear(_) | Job::Undo(Record::Names(_)))) {
        let list = bad.iter().take(LISTED).map(|m| (paths::name(&m.path), m.why.words())).collect();
        self.wins[w].over = Some(Over::Missed { title: format!("{} could not be {verb}", items(bad.len())), list, admin: r.again.is_some(), undo: r.record.is_some() && !matches!(j.job, Some(Job::Undo(_))) });
        return;
      }
      return self.wins[w].say(words, true, act);
    }
    if !r.stopped && self.archive_said(w, j, r) {
      return;
    }
    let undo = Some(("Undo", Do::Run(Cmd::Undo)));
    match (&j.job, &r.record) {
      (_, _) if r.stopped => self.wins[w].say("Stopped", false, r.record.as_ref().and(undo)),
      (Some(Job::Bin(l)), Some(_)) => self.wins[w].say(format!("{} moved to the Recycle Bin", if l.len() == 1 { paths::name(&l[0]) } else { items(l.len()) }), false, undo),
      (Some(Job::Names(_)), Some(Record::Names(g))) => self.wins[w].say(format!("{} renamed", items(names::count(g))), false, undo),
      (Some(Job::Restore(_)), Some(Record::Back(l, _))) => self.wins[w].say(format!("{} restored", if let [(p, _)] = l.as_slice() { paths::name(p) } else { items(l.len()) }), false, undo),
      (Some(Job::Clear(l)), _) => self.wins[w].say(format!("{} deleted for good", items(l.len())), false, None),
      (Some(Job::Undo(x @ Record::Back(..))), _) => self.wins[w].say(format!("Undone: {}", x.words()), false, None),
      (Some(Job::Undo(x)), _) => self.wins[w].say(format!("Undone: {}", x.words()), false, Some(("Do it again", Do::Run(Cmd::Redo)))),
      (Some(Job::Redo(x)), _) => self.wins[w].say(format!("Done again: {}", x.words()), false, undo),
      (Some(Job::NewFile(.., fresh::What::Clip)), _) if !r.made.is_empty() => self.pasted(w, &r.made[0]),
      (Some(Job::Erase(l)), _) => self.wins[w].say(format!("{} deleted for good", items(l.len())), false, None),
      _ => {}
    }
  }

  fn rename(&mut self, w: usize) {
    let p = self.wins[w].book.pane();
    let Some(item) = p.picked_items().pop() else { return };
    self.rename_item(w, p.id, item);
  }

  fn rename_item(&mut self, w: usize, id: u64, item: u32) {
    let extensions = self.set.extensions;
    let p = self.wins[w].book.pane();
    if p.id != id || item as usize >= p.list.len() {
      return;
    }
    let (name, folder) = (p.list.name(item as usize), p.list.all[item as usize].folder());
    let (stem, end) = paths::split(&name, folder);
    let (text, hidden) = if extensions { (name.as_str(), "") } else { (stem, end) };
    self.wins[w].start_typing(Field::Rename, text, false);
    let e = self.wins[w].edit(Field::Rename);
    (e.anchor, e.caret) = (0, stem.len());
    self.wins[w].rename = Some((id, item, hidden.into()));
  }

  pub fn finish_rename(&mut self, w: usize) -> bool {
    let Some((id, item, end)) = self.wins[w].rename.clone() else { return true };
    let name = format!("{}{end}", self.wins[w].text(Field::Rename).trim());
    let Some(p) = self.wins[w].book.panes().find(|p| p.id == id && (item as usize) < p.list.len()) else {
      self.wins[w].stop_typing();
      return true;
    };
    let old = p.list.name(item as usize);
    let path = p.path(item);
    if name == old {
      self.wins[w].stop_typing();
      return true;
    }
    if let Some(why) = paths::bad_name(&name) {
      self.wins[w].say(why, true, None);
      return false;
    }
    self.wins[w].stop_typing();
    self.start(w, Job::Rename(path, name), false);
    true
  }

  pub fn leave_field(&mut self, w: usize) {
    if self.wins[w].rename.is_some() && !self.finish_rename(w) {
      self.wins[w].note = None;
    }
    self.wins[w].stop_typing();
  }

  pub fn typed(&mut self, w: usize, f: Field) {
    let window = self.wins[w].id;
    let text = self.wins[w].text(f).to_string();
    match f {
      Field::Search => self.search_typed(w),
      Field::Filter => self.filter_typed(w),
      Field::Find | Field::Swap | Field::Before | Field::After | Field::Start => self.names_typed(w),
      Field::Address => {
        self.wins[w].found.pick = None;
        let here = self.wins[w].book.pane().place.here();
        if self.live {
          work::suggest(&self.post, window, text, here);
        }
      }
      Field::Jump if text.trim().chars().count() < 2 => {
        let low = text.trim().to_lowercase();
        let known = self.known.iter().chain(&self.clouds).map(|k| &k.path);
        let mut list: Vec<PathBuf> = vec![];
        for p in self.state.pins.iter().chain(&self.state.recent).chain(known) {
          if paths::name(p).to_lowercase().starts_with(&low) && !list.iter().any(|l| paths::same(l, p)) {
            list.push(p.clone());
          }
        }
        self.wins[w].found = Found { pick: (!list.is_empty()).then_some(0), text, list };
      }
      Field::Jump if self.live => work::find(&self.post, window, text),
      _ => {}
    }
  }

  pub fn pick(&mut self, w: usize, by: i32) {
    let win = &mut self.wins[w];
    let (n, pick) = match &mut win.over {
      Some(Over::Menu { lines, pick, .. }) => (lines.len(), pick),
      _ => (win.found.list.len(), &mut win.found.pick),
    };
    if n > 0 {
      *pick = Some(match *pick {
        Some(p) => (p as i32 + by).rem_euclid(n as i32) as usize,
        None if by > 0 => 0,
        None => n - 1,
      });
    }
  }

  pub fn enter_key(&mut self, w: usize) {
    let id = self.wins[w].book.pane().id;
    let win = &self.wins[w];
    match (&win.over, win.typing) {
      (Some(Over::Menu { lines, pick, at }), _) => {
        if let Some(l) = pick.and_then(|p| lines.get(p)) {
          let (act, at) = (l.act.clone(), *at);
          self.act(w, act, at);
        }
      }
      (Some(Over::Erase(_)), _) => self.act(w, Do::EraseNow, (0.0, 0.0)),
      (Some(Over::Held(_)), _) => self.act(w, Do::Held(holders::Do::Again), (0.0, 0.0)),
      (Some(Over::Clash { .. }), _) => {}
      (Some(Over::Peek), _) => {
        self.back(w);
        self.open(w);
      }
      (Some(Over::Clear { .. }), _) => self.clear_now(w),
      (Some(Over::Names(_)), _) => self.names_act(w, names::Ask::Go),
      (Some(Over::Missed { .. }), _) => self.back(w),
      (_, Some(Field::Search | Field::Filter)) => self.into_list(w),
      (_, Some(Field::Rename)) => _ = self.finish_rename(w),
      (_, Some(Field::Name)) => self.act(w, Do::SaveSet, (0.0, 0.0)),
      (Some(Over::Tag(id)), _) => self.act(w, Do::TagSave(*id), (0.0, 0.0)),
      (_, Some(Field::Jump | Field::Address)) if win.found.pick.is_some() => {
        let p = win.found.pick.unwrap_or(0);
        self.act(w, Do::Found(p), (0.0, 0.0));
      }
      (_, Some(Field::Address)) => {
        let text = win.text(Field::Address).to_string();
        self.typed_address(w, id, &text);
      }
      _ => {}
    }
  }

  fn typed_address(&mut self, w: usize, id: u64, text: &str) {
    if bin::is(Path::new(text.trim())) {
      return self.go(w, id, Place::Bin, None);
    }
    let here = self.wins[w].book.pane().place.here();
    work::typed(&self.post, self.wins[w].id, id, text.into(), here);
  }

  fn typed_came(&mut self, w: usize, id: u64, here: PathBuf, what: Typed) {
    let window = self.wins[w].id;
    match what {
      Typed::Nothing => self.wins[w].stop_typing(),
      Typed::Folder(p) => self.go(w, id, self.place(p), None),
      Typed::File(p) if archive::kind(&paths::name(&p)).is_some() => self.go(w, id, self.place(p), None),
      Typed::File(p) => {
        self.wins[w].stop_typing();
        work::open(&self.post, window, id, vec![p], here);
      }
      Typed::Shell(s) => {
        self.wins[w].stop_typing();
        work::ask_shell(&self.post, window, move || if hand::explorer(&s) || hand::open(window, Path::new(&s), &here).is_ok() { Ok(()) } else { Err(format!("Windows does not know {s}")) });
      }
      Typed::Command(c) => {
        self.wins[w].stop_typing();
        work::ask_shell(&self.post, window, move || hand::run(window, &c, &here));
      }
    }
  }

  pub fn complete(&mut self, w: usize) {
    let win = &mut self.wins[w];
    if let Some(p) = win.found.list.get(win.found.pick.unwrap_or(0)).cloned() {
      win.edit(Field::Address).set(&format!("{}\\", p.to_string_lossy().trim_end_matches('\\')));
      self.typed(w, Field::Address);
    }
  }

  pub fn back(&mut self, w: usize) {
    self.wins[w].into = None;
    match self.wins[w].over.take() {
      Some(Over::Clash { tell, .. }) => _ = tell.send(None),
      Some(_) => {}
      None if self.escape_field(w) => return,
      None if self.wins[w].typing.is_some() => {}
      None if self.wins[w].note.is_some() => return self.wins[w].note = None,
      None if self.wins[w].book.pane().picked.len() > 0 => return self.wins[w].book.pane_mut().picked.clear(),
      None => return self.step_out(w),
    }
    self.wins[w].stop_typing();
  }

  pub fn letters(&mut self, w: usize, c: char) {
    let win = &mut self.wins[w];
    if let Some(Over::Menu { lines, at, .. }) = &win.over {
      let hit = lines.iter().find(|l| l.keys.chars().count() == 1 && l.keys.chars().next().is_some_and(|k| k.eq_ignore_ascii_case(&c)));
      if let Some((act, at)) = hit.map(|l| (l.act.clone(), *at)) {
        self.act(w, act, at);
      }
      return;
    }
    if win.over.is_some() || win.book.pane().fresh {
      return;
    }
    let old = win.letters.1.is_none_or(|t| t.elapsed() > Duration::from_millis(1000));
    if old {
      win.letters.0.clear();
    }
    if c == ' ' && win.letters.0.is_empty() {
      return;
    }
    win.letters.0.push(c);
    win.letters.1 = Some(Instant::now());
    let text = win.letters.0.clone();
    let p = win.book.pane_mut();
    if let Some(i) = p.find(&text) {
      p.only(i);
      p.show_focus();
    }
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

  pub fn find(&mut self, pane: u64) -> Option<&mut Pane> {
    self.wins.iter_mut().find_map(|w| w.book.by_id(pane))
  }

  pub fn listed(&mut self, pane: u64, gen: u64, list: super::list::Shared, sorted: std::sync::Arc<super::list::Sorted>, whole: bool) {
    let Some(w) = self.wins.iter().position(|w| w.book.every().any(|p| p.id == pane && p.gen == gen)) else { return };
    let Some(p) = self.wins[w].book.by_id(pane) else { return };
    let first = std::mem::take(&mut p.fresh);
    if first {
      p.picked.clear();
      (p.scroll, p.shown) = (0.0, 0.0);
      p.guessed_grid(&list);
    }
    let renamed = self.wins[w].rename.as_ref().filter(|r| r.0 == pane).map(|r| r.1);
    let p = self.wins[w].book.by_id(pane).unwrap();
    let old = renamed.filter(|i| (*i as usize) < p.list.len()).map(|i| p.list.mark(i as usize).into_owned());
    p.take(list, sorted);
    if whole {
      p.got = Got::Ready;
      if std::mem::take(&mut p.reading) {
        p.took = p.began.elapsed();
      }
      if p.place.real() {
        p.git.soon();
      }
    }
    if first {
      if let Some(v) = p.back_to.take() {
        p.back_scroll = Some(v.scroll);
        if let Some(i) = v.name.and_then(|n| p.list.find(&n)) {
          p.only(i as u32);
        }
      }
      if let Some(i) = p.sorted.rows.first().copied().filter(|_| std::mem::take(&mut p.cols.first)) {
        p.only(i);
        p.show_focus();
      }
    }
    let there = p.list.find_all(&p.reveal);
    let shown: HashSet<u32> = if there.is_empty() { HashSet::new() } else { p.sorted.rows.iter().copied().collect() };
    let found: Vec<u32> = there.iter().copied().filter(|i| shown.contains(i)).collect();
    let covered = whole && !there.is_empty() && found.is_empty() && p.sorted.sieve.is_some();
    let mut naming = None;
    if let Some(i) = found.first().copied() {
      p.only(i);
      found.iter().for_each(|i| p.picked.set(*i, true));
      p.show_focus();
      p.reveal.clear();
      naming = std::mem::take(&mut p.naming).then_some(i);
    } else if whole {
      p.reveal.clear();
      p.naming = false;
    }
    let unsifted = !super::sieve::settled(p);
    let item = old.and_then(|n| p.list.find_mark(&n));
    if let Some(r) = self.wins[w].rename.as_mut().filter(|r| r.0 == pane) {
      match item {
        Some(i) => r.1 = i as u32,
        None => self.wins[w].stop_typing(),
      }
    }
    if let Some(i) = naming {
      self.rename_item(w, pane, i);
    }
    if covered {
      self.wins[w].say("It is there, but the filter hides it", false, Some(("Clear the filter", Do::Sift(pane, super::sieve::Ask::Shut))));
    }
    if unsifted {
      self.sift_again(pane);
    }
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

  fn ask_next(&mut self) -> bool {
    let mut any = false;
    for (job, clash, tell) in std::mem::take(&mut self.asks) {
      let w = self.jobs.iter().find(|j| j.id == job).map(|j| j.window).and_then(|id| self.win(id));
      let Some(w) = w else {
        let _ = tell.send(None);
        continue;
      };
      if matches!(self.wins[w].over, Some(Over::Clash { .. } | Over::Names(_) | Over::Clear { .. })) {
        self.asks.push((job, clash, tell));
        continue;
      }
      self.leave_field(w);
      self.wins[w].over = Some(Over::Clash { clash, every: false, tell });
      self.wants.push(Want::Front(self.wins[w].id));
      any = true;
    }
    any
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
