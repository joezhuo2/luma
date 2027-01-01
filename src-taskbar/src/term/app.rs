use super::screen::{Link, Pane, To};
use super::shells::{self, Shell};
use super::suggest::{self, Item};
use super::tree::{beside, Divider, Node, Zone};
use super::work::{Msg, Post};
use crate::config::{self, Tone};
use crate::edit::Edit;
use crate::geom::Rect;
use crate::sys::clip;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Sender};
use windows::Win32::Foundation::HWND;

pub const FILE: &str = "terminal.json";
pub const SIZES: (f32, f32) = (9.0, 32.0);
pub const MOST_TABS: usize = 40;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
  pub shell: Shell,
  pub size: f32,
  pub suggest: bool,
  pub highlight: bool,
  pub copy_on_select: bool,
  pub tone: Tone,
  pub style: crate::theme::Style,
  pub place: Option<[i32; 4]>,
  pub max: bool,
}

impl Default for Settings {
  fn default() -> Self {
    Settings { shell: Shell::PowerShell, size: 14.0, suggest: true, highlight: true, copy_on_select: false, tone: Tone::System, style: Default::default(), place: None, max: false }
  }
}

impl Settings {
  pub fn load(dir: &Path) -> Settings {
    let mut s: Settings = std::fs::read(dir.join(FILE)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    s.size = if s.size.is_finite() { s.size.clamp(SIZES.0, SIZES.1) } else { 14.0 };
    s
  }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Do {
  New(Option<Shell>),
  Window(Option<Shell>),
  Admin,
  Tab(u64),
  CloseTab(u64),
  CloseOthers(u64),
  TabMenu(u64),
  Shells,
  Sets,
  PaneMenu(u64),
  Pane(u64),
  Bar(u64),
  Divider(u64),
  Split(bool),
  ClosePane(u64),
  Again(u64),
  Copy,
  CopyOutput,
  Paste,
  All,
  Clear,
  Find,
  FindNext(bool),
  FindShut,
  Zoom(i8),
  Flip(Flag),
  Tone(Tone),
  Default(Shell),
  StopWsl,
  Suggested(usize),
  Minimize,
  Maximize,
  Close,
  Shut,
  Sure,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Flag {
  Suggest,
  Highlight,
  CopyOnSelect,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Entry {
  pub icon: char,
  pub name: String,
  pub keys: &'static str,
  pub act: Do,
  pub gap: bool,
  pub dim: bool,
  pub danger: bool,
  pub on: Option<bool>,
}

fn entry(icon: char, name: &str, keys: &'static str, act: Do) -> Entry {
  Entry { icon, name: name.into(), keys, act, gap: false, dim: false, danger: false, on: None }
}

impl Entry {
  fn gap(self) -> Entry {
    Entry { gap: true, ..self }
  }

  fn when(self, on: bool) -> Entry {
    Entry { dim: !on, ..self }
  }

  fn on(self, on: bool) -> Entry {
    Entry { on: Some(on), ..self }
  }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Sure {
  Tab(u64),
  Others(u64),
  Pane(u64),
  Window,
  Paste(u64, String),
}

pub enum Over {
  Menu { at: (f32, f32), lines: Vec<Entry>, pick: Option<usize> },
  Ask { what: Sure, title: String, more: String, yes: &'static str },
}

pub struct Tab {
  pub id: u64,
  pub root: Node,
  pub on: u64,
}

pub struct Finder {
  pub edit: Edit,
  pub typing: bool,
  pub hit: Option<(i64, usize)>,
  pub none: bool,
}

pub struct Win {
  pub id: isize,
  pub tabs: Vec<Tab>,
  pub on: usize,
  pub front: bool,
  pub max: bool,
  pub over: Option<Over>,
  pub find: Option<Finder>,
  pub places: Vec<(u64, Rect)>,
  pub dividers: Vec<Divider>,
  pub drop: Option<(u64, Zone)>,
  pub carried: Option<(u64, f32)>,
  pub link: Option<(u64, Link)>,
  pub note: Option<(String, std::time::Instant)>,
  pub title: Vec<u16>,
  pub files: Option<u64>,
  pub cell: Option<(f32, f32, super::paint::Cell)>,
}

pub enum Want {
  Window(Option<Shell>, PathBuf, Option<String>),
  Close(isize),
  Minimize(isize),
  Maximize(isize),
  Flash(isize),
  Look,
}

struct Asking {
  pane: u64,
  typed: String,
  recent: Vec<String>,
  dir: PathBuf,
  unix: bool,
  force: bool,
}

pub struct App {
  pub wins: Vec<Win>,
  pub panes: Vec<Pane>,
  pub set: Settings,
  pub shells: Vec<Shell>,
  pub admin: bool,
  pub wants: Vec<Want>,
  pub cells: (usize, usize),
  post: Post,
  ask: Sender<Asking>,
  dir: PathBuf,
  next: u64,
}

impl Win {
  pub fn new(id: isize) -> Win {
    Win { id, tabs: vec![], on: 0, front: true, max: false, over: None, find: None, places: vec![], dividers: vec![], drop: None, carried: None, link: None, note: None, title: vec![], files: None, cell: None }
  }

  pub fn tab(&self) -> Option<&Tab> {
    self.tabs.get(self.on)
  }

  pub fn pane(&self) -> u64 {
    self.tab().map_or(0, |t| t.on)
  }

  pub fn say(&mut self, what: &str) {
    self.note = Some((what.into(), std::time::Instant::now()));
  }
}

impl App {
  pub fn new(post: Post, admin: bool) -> App {
    suggest::warm();
    let (ask, asked) = channel::<Asking>();
    let told = post.clone();
    crate::sys::worker("suggest", move || {
      while let Ok(mut a) = asked.recv() {
        while let Ok(newer) = asked.try_recv() {
          a = newer;
        }
        let items = suggest::complete(&a.typed, &a.recent, Some(&a.dir), if a.unix { '/' } else { '\\' }, a.force);
        told.send(Msg::Found(a.pane, a.typed, items));
      }
    });
    let dir = config::dir();
    let set = Settings::load(&dir);
    App { wins: vec![], panes: vec![], set, shells: shells::found(admin), admin, wants: vec![], cells: (100, 30), post, ask, dir, next: 0 }
  }

  pub fn restyle(&mut self) {
    self.set.style = Settings::load(&self.dir).style;
  }

  pub fn save(&self) {
    if !self.admin {
      let _ = serde_json::to_vec_pretty(&self.set).map(|b| config::write_whole(&self.dir.join(FILE), &b));
    }
  }

  fn number(&mut self) -> u64 {
    self.next += 1;
    self.next
  }

  pub fn win(&self, id: isize) -> Option<usize> {
    self.wins.iter().position(|w| w.id == id)
  }

  pub fn pane(&self, id: u64) -> Option<&Pane> {
    self.panes.iter().find(|p| p.id == id)
  }

  pub fn pane_mut(&mut self, id: u64) -> Option<&mut Pane> {
    self.panes.iter_mut().find(|p| p.id == id)
  }

  pub fn holder(&self, pane: u64) -> Option<(usize, usize)> {
    self.wins.iter().enumerate().find_map(|(w, x)| x.tabs.iter().position(|t| t.root.panes().contains(&pane)).map(|t| (w, t)))
  }

  fn usual(&self) -> Shell {
    if self.shells.contains(&self.set.shell) { self.set.shell } else { self.shells.first().copied().unwrap_or(Shell::Cmd) }
  }

  fn here(&self, w: usize) -> PathBuf {
    self.pane(self.wins[w].pane()).map_or_else(crate::files::paths::home, Pane::dir)
  }

  fn start(&mut self, w: usize, shell: Shell, dir: &Path) -> Option<u64> {
    let id = self.number();
    match Pane::open(id, shell, self.admin, dir, self.cells, &self.post) {
      Ok(p) => {
        self.panes.push(p);
        Some(id)
      }
      Err(e) => {
        self.wins[w].say(&e);
        None
      }
    }
  }

  pub fn new_tab(&mut self, w: usize, shell: Option<Shell>, dir: Option<PathBuf>, first: Option<String>) {
    if self.wins[w].tabs.len() >= MOST_TABS {
      return self.wins[w].say("Close a tab first, this window is full");
    }
    let shell = shell.unwrap_or_else(|| self.usual());
    let dir = dir.unwrap_or_else(|| self.here(w));
    let Some(pane) = self.start(w, shell, &dir) else { return };
    if let Some(p) = self.pane_mut(pane) {
      p.first = first;
    }
    let id = self.number();
    let win = &mut self.wins[w];
    win.tabs.push(Tab { id, root: Node::Pane(pane), on: pane });
    win.on = win.tabs.len() - 1;
    win.find = None;
  }

  fn go(&mut self, w: usize, tab: usize) {
    let win = &mut self.wins[w];
    if tab < win.tabs.len() && tab != win.on {
      (win.on, win.find, win.link) = (tab, None, None);
    }
  }

  pub fn step(&mut self, w: usize, back: bool) {
    let n = self.wins[w].tabs.len().max(1);
    self.go(w, (self.wins[w].on + if back { n - 1 } else { 1 }) % n);
  }

  pub fn nth(&mut self, w: usize, i: usize) {
    let n = self.wins[w].tabs.len();
    self.go(w, if i >= 8 { n - 1 } else { i.min(n - 1) });
  }

  pub fn focus(&mut self, w: usize, pane: u64) {
    let win = &mut self.wins[w];
    let on = win.on;
    if let Some(t) = win.tabs.get_mut(on).filter(|t| t.on != pane) {
      (t.on, win.find) = (pane, None);
    }
  }

  pub fn toward(&mut self, w: usize, z: Zone) -> bool {
    match beside(&self.wins[w].places, self.wins[w].pane(), z) {
      Some(p) => {
        self.focus(w, p);
        true
      }
      None => false,
    }
  }

  fn split(&mut self, w: usize, zone: Zone) {
    let (on, dir) = (self.wins[w].pane(), self.here(w));
    let shell = self.pane(on).map_or(self.usual(), |p| p.shell);
    if self.wins[w].places.iter().any(|p| p.0 == on && if matches!(zone, Zone::Left | Zone::Right) { p.1.w < 240.0 } else { p.1.h < 120.0 }) {
      return self.wins[w].say("There is no room to split this one");
    }
    let Some(new) = self.start(w, shell, &dir) else { return };
    let id = self.number();
    let tab = self.wins[w].on;
    if let Some(t) = self.wins[w].tabs.get_mut(tab) {
      t.root.put(on, id, Node::Pane(new), zone);
      t.on = new;
    }
  }

  pub fn merge(&mut self, w: usize, tab: u64, into: u64, zone: Zone) {
    let win = &mut self.wins[w];
    let Some(from) = win.tabs.iter().position(|t| t.id == tab && !t.root.panes().contains(&into)) else { return };
    let moved = win.tabs.remove(from);
    self.next += 1;
    let id = self.next;
    if let Some(i) = win.tabs.iter().position(|t| t.root.panes().contains(&into)) {
      win.tabs[i].root.put(into, id, moved.root, zone);
      win.tabs[i].on = moved.on;
      win.on = i;
    }
    win.find = None;
  }

  fn drop_tab(&mut self, w: usize, tab: u64) {
    let win = &mut self.wins[w];
    let Some(i) = win.tabs.iter().position(|t| t.id == tab) else { return };
    let gone = win.tabs.remove(i).root.panes();
    if win.on > i || win.on >= win.tabs.len() {
      win.on = win.on.saturating_sub(1);
    }
    (win.find, win.link) = (None, None);
    let empty = win.tabs.is_empty();
    let id = win.id;
    self.panes.retain(|p| !gone.contains(&p.id));
    if empty {
      self.wants.push(Want::Close(id));
    }
  }

  pub fn drop_pane(&mut self, pane: u64) {
    let Some((w, t)) = self.holder(pane) else { return };
    let tab = &mut self.wins[w].tabs[t];
    match std::mem::replace(&mut tab.root, Node::Pane(0)).without(pane) {
      Some(rest) => {
        if tab.on == pane {
          tab.on = rest.panes()[0];
        }
        tab.root = rest;
        self.panes.retain(|p| p.id != pane);
        self.wins[w].find = None;
      }
      None => {
        tab.root = Node::Pane(pane);
        let id = tab.id;
        self.drop_tab(w, id);
      }
    }
  }

  fn asks(&mut self, w: usize, what: Sure, panes: Vec<u64>) -> bool {
    let busy: Vec<String> = panes.iter().filter_map(|p| self.pane(*p)).filter(|p| p.busy()).map(Pane::name).collect();
    let more = match busy.as_slice() {
      [] => return false,
      [one] => format!("{one} is still running and will be stopped."),
      n => format!("{} commands are still running and will be stopped.", n.len()),
    };
    self.wins[w].over = Some(Over::Ask { what, title: "Close it anyway?".into(), more, yes: "Close" });
    true
  }

  pub fn close_window(&mut self, w: usize) {
    let all = self.wins[w].tabs.iter().flat_map(|t| t.root.panes()).collect();
    if !self.asks(w, Sure::Window, all) {
      self.wants.push(Want::Close(self.wins[w].id));
    }
  }

  pub fn gone(&mut self, w: usize) {
    let win = self.wins.remove(w);
    let gone: Vec<u64> = win.tabs.iter().flat_map(|t| t.root.panes()).collect();
    self.panes.retain(|p| !gone.contains(&p.id));
  }

  pub fn paste(&mut self, w: usize, text: &str) {
    let on = self.wins[w].pane();
    let Some(p) = self.pane_mut(on).filter(|p| p.left.is_none()) else { return };
    if p.paste_asks(text) {
      let n = text.trim_end().lines().count();
      self.wins[w].over = Some(Over::Ask { what: Sure::Paste(on, text.into()), title: format!("Paste {n} lines?"), more: "This shell runs each line as soon as it is pasted.".into(), yes: "Paste" });
    } else {
      p.paste(text);
    }
  }

  pub fn copy(&mut self, w: usize) -> bool {
    let (on, id) = (self.wins[w].pane(), self.wins[w].id);
    let Some(text) = self.pane(on).and_then(Pane::selected) else { return false };
    if !clip::write_text(HWND(id as _), &text) {
      self.wins[w].say("The clipboard is busy. Try again");
    }
    true
  }

  pub fn look_for(&mut self, w: usize, back: bool, fresh: bool) {
    let on = self.wins[w].pane();
    let Some(f) = &self.wins[w].find else { return };
    let (what, from) = (f.edit.text.clone(), f.hit.filter(|_| !fresh));
    let hit = self.pane_mut(on).and_then(|p| p.find(&what, from, back));
    if let Some(f) = &mut self.wins[w].find {
      (f.hit, f.none) = (hit, hit.is_none() && !what.is_empty());
    }
  }

  pub fn suggest(&mut self, pane: u64, force: bool) {
    let on = self.set.suggest || force;
    let ask = self.ask.clone();
    let Some(p) = self.pane_mut(pane) else { return };
    let typed = p.typed().filter(|_| on);
    if typed == p.asked && !force {
      return;
    }
    p.asked = typed.clone();
    match typed {
      Some(typed) if force || !typed.trim().is_empty() => _ = ask.send(Asking { pane, typed, recent: p.recent(), dir: p.dir(), unix: p.shell.unix(), force }),
      _ => p.pick = None,
    }
  }

  pub fn on(&mut self, m: Msg) -> Option<u64> {
    match m {
      Msg::Out(id) => {
        self.pane_mut(id)?.heard();
        let (w, t) = self.holder(id)?;
        if self.wins[w].tabs[t].on == id && self.wins[w].on == t {
          self.suggest(id, false);
        }
        Some(id)
      }
      Msg::Left(id, code) => {
        let p = self.pane_mut(id)?;
        (p.left, p.pick) = (Some(code), None);
        if code == 0 {
          self.drop_pane(id);
        }
        Some(id)
      }
      Msg::Bell(id) => {
        let (w, _) = self.holder(id)?;
        if !self.wins[w].front {
          self.wants.push(Want::Flash(self.wins[w].id));
        }
        None
      }
      Msg::Copy(id, text) => {
        let (w, _) = self.holder(id)?;
        if self.wins[w].front && self.wins[w].pane() == id {
          clip::write_text(HWND(self.wins[w].id as _), &text);
        }
        None
      }
      Msg::Found(id, typed, items) => {
        self.pane_mut(id)?.found(typed, items);
        Some(id)
      }
      Msg::Shells(s) => {
        self.shells = s;
        None
      }
    }
  }

  fn menu(&mut self, w: usize, at: (f32, f32), lines: Vec<Entry>) {
    self.wins[w].over = Some(Over::Menu { at, lines, pick: None });
  }

  fn shell_menu(&self) -> Vec<Entry> {
    let mut m: Vec<Entry> = self.shells.iter().map(|s| entry(s.glyph(), s.name(), if *s == self.usual() { "Ctrl+Shift+T" } else { "" }, Do::New(Some(*s)))).collect();
    m.push(entry('\u{E78B}', "New window", "Ctrl+Shift+N", Do::Window(None)).gap());
    if !self.admin {
      m.push(entry('\u{E7EF}', "New window as administrator", "", Do::Admin));
    }
    m
  }

  fn pane_menu(&self, id: u64) -> Vec<Entry> {
    let Some(p) = self.pane(id) else { return vec![] };
    let mut m = vec![
      entry('\u{E8C8}', "Copy", "Ctrl+C", Do::Copy).when(p.selected().is_some()),
      entry('\u{E77F}', "Paste", "Ctrl+V", Do::Paste).when(p.left.is_none()),
      entry('\u{E8B3}', "Select all", "Ctrl+Shift+A", Do::All),
      entry('\u{E8A4}', "Copy the last output", "", Do::CopyOutput).when(p.last_output().is_some()),
      entry('\u{E721}', "Find", "Ctrl+Shift+F", Do::Find),
      entry('\u{E75C}', "Clear", "", Do::Clear).when(p.left.is_none()),
      entry('\u{E90D}', "Split right", "Alt+Shift+Plus", Do::Split(false)).gap(),
      entry('\u{E90E}', "Split down", "Alt+Shift+Minus", Do::Split(true)),
      entry('\u{E72C}', "Restart the shell", "", Do::Again(id)).gap(),
    ];
    if p.shell == Shell::Wsl {
      m.push(entry('\u{E7E8}', "Stop WSL", "", Do::StopWsl));
    }
    m.push(Entry { danger: true, ..entry('\u{E711}', "Close", "Ctrl+Shift+W", Do::ClosePane(id)) });
    m
  }

  fn sets_menu(&self) -> Vec<Entry> {
    let s = &self.set;
    let mut m = vec![
      entry(' ', "Suggestions while typing", "", Do::Flip(Flag::Suggest)).on(s.suggest),
      entry(' ', "Highlighting", "", Do::Flip(Flag::Highlight)).on(s.highlight),
      entry(' ', "Copy when selecting", "", Do::Flip(Flag::CopyOnSelect)).on(s.copy_on_select),
      entry('\u{E8A3}', "Larger text", "Ctrl+Plus", Do::Zoom(1)).gap(),
      entry('\u{E71F}', "Smaller text", "Ctrl+Minus", Do::Zoom(-1)),
      entry('\u{E8E9}', "Normal text", "Ctrl+0", Do::Zoom(0)),
    ];
    let first = |i: usize, e: Entry| if i == 0 { e.gap() } else { e };
    m.extend([(Tone::System, "Same colours as Windows"), (Tone::Dark, "Dark"), (Tone::Light, "Light")].into_iter().enumerate().map(|(i, (t, n))| first(i, entry(' ', n, "", Do::Tone(t)).on(s.tone == t))));
    m.extend(self.shells.iter().enumerate().map(|(i, x)| first(i, entry(' ', &format!("Start with {}", x.name()), "", Do::Default(*x)).on(*x == self.usual()))));
    m
  }

  pub fn pick(&mut self, w: usize, by: i32) {
    if let Some(Over::Menu { lines, pick, .. }) = &mut self.wins[w].over {
      let n = lines.len() as i32;
      let mut at = pick.map_or(if by > 0 { -1 } else { n }, |p| p as i32);
      for _ in 0..n {
        at = (at + by).rem_euclid(n);
        if !lines[at as usize].dim {
          *pick = Some(at as usize);
          return;
        }
      }
    }
  }

  pub fn enter(&mut self, w: usize) -> Option<Do> {
    match &self.wins[w].over {
      Some(Over::Menu { lines, pick, .. }) => pick.and_then(|p| lines.get(p)).map(|l| l.act),
      Some(Over::Ask { .. }) => Some(Do::Sure),
      None => None,
    }
  }

  pub fn open(&mut self, w: usize, link: &Link) {
    let done = match &link.what {
      To::Web(u) => crate::sys::apps::open(u, "", None),
      To::File(p) => {
        let folder = if p.is_dir() { p.clone() } else { p.parent().map(Path::to_path_buf).unwrap_or_default() };
        crate::files::show(&folder.to_string_lossy()) || crate::sys::apps::open(&folder.to_string_lossy(), "", None)
      }
    };
    if !done {
      self.wins[w].say("That link could not be opened");
    }
  }

  fn again(&mut self, w: usize, id: u64) {
    let Some((shell, dir, cells)) = self.pane(id).map(|p| (p.shell, p.dir(), p.cells)) else { return };
    match Pane::open(id, shell, self.admin, &dir, cells, &self.post) {
      Ok(new) => {
        if let Some(p) = self.pane_mut(id) {
          *p = new;
        }
      }
      Err(e) => self.wins[w].say(&e),
    }
  }

  fn sure(&mut self, w: usize, what: Sure) {
    match what {
      Sure::Tab(t) => self.drop_tab(w, t),
      Sure::Pane(p) => self.drop_pane(p),
      Sure::Window => self.wants.push(Want::Close(self.wins[w].id)),
      Sure::Paste(p, text) => {
        if let Some(p) = self.pane_mut(p) {
          p.paste(&text);
        }
      }
      Sure::Others(t) => {
        let others: Vec<u64> = self.wins[w].tabs.iter().map(|x| x.id).filter(|x| *x != t).collect();
        others.into_iter().for_each(|x| self.drop_tab(w, x));
      }
    }
  }

  pub fn act(&mut self, w: usize, d: Do, at: (f32, f32)) {
    let over = self.wins[w].over.take();
    let on = self.wins[w].pane();
    match d {
      Do::New(s) => self.new_tab(w, s, None, None),
      Do::Window(s) => self.wants.push(Want::Window(s, self.here(w), None)),
      Do::Admin => {
        if !super::open_admin(&self.here(w)) {
          self.wins[w].say("The administrator window was not opened");
        }
      }
      Do::Tab(t) => {
        if let Some(i) = self.wins[w].tabs.iter().position(|x| x.id == t) {
          self.go(w, i);
        }
      }
      Do::CloseTab(t) => {
        let panes = self.wins[w].tabs.iter().find(|x| x.id == t).map(|x| x.root.panes()).unwrap_or_default();
        if !self.asks(w, Sure::Tab(t), panes) {
          self.drop_tab(w, t);
        }
      }
      Do::CloseOthers(t) => {
        let panes = self.wins[w].tabs.iter().filter(|x| x.id != t).flat_map(|x| x.root.panes()).collect();
        if !self.asks(w, Sure::Others(t), panes) {
          self.sure(w, Sure::Others(t));
        }
      }
      Do::TabMenu(t) => {
        let many = self.wins[w].tabs.len() > 1;
        self.act(w, Do::Tab(t), at);
        let m = vec![entry('\u{E8C8}', "Duplicate", "", Do::New(self.pane(self.wins[w].pane()).map(|p| p.shell))), entry('\u{E72C}', "Restart the shell", "", Do::Again(self.wins[w].pane())), entry('\u{E8BB}', "Close the others", "", Do::CloseOthers(t)).gap().when(many), Entry { danger: true, ..entry('\u{E711}', "Close", "", Do::CloseTab(t)) }];
        self.menu(w, at, m);
      }
      Do::Shells => self.menu(w, at, self.shell_menu()),
      Do::Sets => self.menu(w, at, self.sets_menu()),
      Do::PaneMenu(p) => {
        self.focus(w, p);
        self.menu(w, at, self.pane_menu(p));
      }
      Do::Pane(p) => self.focus(w, p),
      Do::Bar(_) | Do::Divider(_) | Do::Shut => {}
      Do::Split(down) => self.split(w, if down { Zone::Down } else { Zone::Right }),
      Do::ClosePane(p) => {
        if !self.asks(w, Sure::Pane(p), vec![p]) {
          self.drop_pane(p);
        }
      }
      Do::Again(p) => self.again(w, p),
      Do::Copy => _ = self.copy(w),
      Do::CopyOutput => {
        if let Some(t) = self.pane(on).and_then(Pane::last_output) {
          if !clip::write_text(HWND(self.wins[w].id as _), &t) {
            self.wins[w].say("The clipboard is busy. Try again");
          }
        }
      }
      Do::Paste => {
        if let Some((clip::Got::Text(t), _)) = clip::read(HWND(self.wins[w].id as _)) {
          self.paste(w, &t);
        }
      }
      Do::All => {
        if let Some(p) = self.pane_mut(on) {
          p.select_all();
        }
      }
      Do::Clear => {
        if let Some(p) = self.pane_mut(on) {
          if p.shell.unix() || p.shell == Shell::PowerShell { p.clear() } else if !p.busy() { p.press("\x1bcls\r") }
        }
      }
      Do::Find => {
        let text = self.pane(on).and_then(Pane::selected).filter(|t| !t.contains('\n')).unwrap_or_default();
        let old = self.wins[w].find.take().map(|f| f.edit.text).unwrap_or_default();
        let mut edit = Edit { limit: 200, ..Edit::with(if text.is_empty() { &old } else { &text }) };
        edit.all();
        self.wins[w].find = Some(Finder { edit, typing: true, hit: None, none: false });
        self.look_for(w, true, true);
      }
      Do::FindNext(back) => self.look_for(w, back, false),
      Do::FindShut => self.wins[w].find = None,
      Do::Zoom(by) => {
        self.set.size = if by == 0 { 14.0 } else { (self.set.size + by as f32).clamp(SIZES.0, SIZES.1) };
        self.save();
      }
      Do::Flip(f) => {
        let s = &mut self.set;
        let v = match f {
          Flag::Suggest => &mut s.suggest,
          Flag::Highlight => &mut s.highlight,
          Flag::CopyOnSelect => &mut s.copy_on_select,
        };
        *v = !*v;
        self.save();
        self.panes.iter_mut().for_each(|p| (p.pick, p.asked) = (None, None));
      }
      Do::Tone(t) => {
        self.set.tone = t;
        self.save();
        self.wants.push(Want::Look);
      }
      Do::Default(s) => {
        self.set.shell = s;
        self.save();
      }
      Do::StopWsl => {
        let post = self.post.clone();
        crate::sys::worker("wsl", move || {
          use std::os::windows::process::CommandExt;
          let _ = std::process::Command::new(crate::files::hand::windows_file("System32\\wsl.exe")).arg("--shutdown").creation_flags(0x0800_0000).status();
          post.send(Msg::Shells(shells::found(false)));
        });
      }
      Do::Suggested(i) => {
        if let Some(p) = self.pane_mut(on) {
          p.accept(i);
        }
      }
      Do::Minimize => self.wants.push(Want::Minimize(self.wins[w].id)),
      Do::Maximize => self.wants.push(Want::Maximize(self.wins[w].id)),
      Do::Close => self.close_window(w),
      Do::Sure => {
        if let Some(Over::Ask { what, .. }) = over {
          self.sure(w, what);
        }
      }
    }
  }

  pub fn items(&self, pane: u64) -> Option<(&[Item], Option<usize>)> {
    self.pane(pane)?.pick.as_ref().map(|p| (p.items.as_slice(), p.on))
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn app() -> (App, std::sync::mpsc::Receiver<Msg>) {
    let (post, rx) = Post::quiet();
    let mut a = App::new(post, true);
    a.set = Settings { shell: Shell::Cmd, ..Settings::default() };
    a.wins.push(Win::new(1));
    a.new_tab(0, None, Some("C:\\".into()), None);
    (a, rx)
  }

  #[test]
  fn tabs_split_merge_and_close() {
    let (mut a, _rx) = app();
    let one = a.wins[0].pane();
    a.act(0, Do::Split(false), (0.0, 0.0));
    let two = a.wins[0].pane();
    assert_eq!(a.wins[0].tabs[0].root.panes(), [one, two]);
    a.act(0, Do::New(None), (0.0, 0.0));
    let (tab, three) = (a.wins[0].tabs[1].id, a.wins[0].pane());
    a.merge(0, tab, one, Zone::Down);
    assert_eq!((a.wins[0].tabs.len(), a.wins[0].tabs[0].root.panes()), (1, vec![one, three, two]));
    assert_eq!(a.wins[0].pane(), three);
    a.drop_pane(three);
    assert_eq!((a.wins[0].pane(), a.panes.len()), (one, 2));
    a.on(Msg::Left(one, 0));
    a.on(Msg::Left(two, 1));
    assert_eq!((a.panes.len(), a.pane(two).unwrap().left), (1, Some(1)));
    a.act(0, Do::ClosePane(two), (0.0, 0.0));
    assert!(a.wins[0].tabs.is_empty() && matches!(a.wants.last(), Some(Want::Close(1))));
  }

  #[test]
  fn a_restarted_shell_does_not_end_with_the_old_one() {
    let (mut a, rx) = app();
    let one = a.wins[0].pane();
    a.act(0, Do::Again(one), (0.0, 0.0));
    let until = std::time::Instant::now() + std::time::Duration::from_secs(4);
    while std::time::Instant::now() < until {
      if let Ok(m) = rx.recv_timeout(std::time::Duration::from_millis(100)) {
        a.on(m);
      }
    }
    assert_eq!(a.pane(one).map(|p| p.left), Some(None));
  }

  #[test]
  fn many_lines_are_asked_about_before_they_run() {
    let (mut a, _rx) = app();
    a.paste(0, "dir\r\ndel x\r\n");
    assert!(matches!(&a.wins[0].over, Some(Over::Ask { what: Sure::Paste(..), .. })));
    a.act(0, Do::Shut, (0.0, 0.0));
    a.paste(0, "dir\n");
    assert!(a.wins[0].over.is_none());
  }

  #[test]
  fn menus_skip_what_cannot_be_used() {
    let (mut a, _rx) = app();
    let p = a.wins[0].pane();
    a.act(0, Do::PaneMenu(p), (0.0, 0.0));
    a.pick(0, 1);
    assert_eq!(a.enter(0), Some(Do::Paste));
    a.pick(0, -1);
    assert_eq!(a.enter(0), Some(Do::ClosePane(p)));
  }

  #[test]
  fn damaged_settings_fall_back() {
    let d = tempfile::tempdir().unwrap();
    std::fs::write(d.path().join(FILE), r#"{"size":900}"#).unwrap();
    assert_eq!(Settings::load(d.path()).size, SIZES.1);
    std::fs::write(d.path().join(FILE), "{").unwrap();
    assert_eq!(Settings::load(d.path()), Settings::default());
  }
}
