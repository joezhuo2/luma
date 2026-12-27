use super::act::{action, offered, Cmd, Do as Act, Seen, ACTIONS, BIN_MENU, MENU, OFF_AT_FIRST};
use super::app::{line, App, Line, Over};
use super::fresh::{Kind, What};
use super::ops::Job;
use super::paths;
use super::place::Place;
use super::shellmenu;
use super::{luna, work};
use crate::canvas::Image;
use crate::sys::clip;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::rc::Rc;

#[derive(Clone, Debug, PartialEq)]
pub enum Do {
  New,
  Text,
  Make(usize),
  Topics,
  Topic(String, String),
  Space(PathBuf),
  Windows,
  Into(u32),
  Back,
  Pick(u32),
  Wait,
}

#[derive(Clone)]
pub struct Picture(pub Rc<Image>);

impl PartialEq for Picture {
  fn eq(&self, o: &Picture) -> bool {
    Rc::ptr_eq(&self.0, &o.0)
  }
}

impl std::fmt::Debug for Picture {
  fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
    write!(f, "{}x{}", self.0.w, self.0.h)
  }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub enum Face {
  #[default]
  Glyph,
  Picture(Picture),
  Type(String),
}

pub struct Sub {
  pub window: isize,
  pub at: (f32, f32),
  pub what: Open,
}

pub enum Open {
  New,
  Topics(PathBuf),
  Windows(shellmenu::Open),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Plan {
  list: Vec<(Cmd, bool, Option<char>)>,
}

fn at_first() -> impl Iterator<Item = Cmd> {
  MENU.iter().flat_map(|g| g.iter().copied())
}

fn group(groups: &[&[Cmd]], c: Cmd) -> usize {
  groups.iter().position(|g| g.contains(&c)).unwrap_or(0)
}

fn letter(v: &Value) -> Option<char> {
  let mut c = v.as_str()?.chars();
  c.next().filter(|x| x.is_ascii_alphabetic() && c.next().is_none()).map(|x| x.to_ascii_uppercase())
}

impl Default for Plan {
  fn default() -> Plan {
    Plan { list: at_first().map(|c| (c, !OFF_AT_FIRST.contains(&c), action(c).letter)).collect() }
  }
}

impl Plan {
  pub fn load(dir: &Path) -> Plan {
    let v: Value = std::fs::read(dir.join(super::store::SETTINGS)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    Plan::read(&v["menu"])
  }

  fn read(v: &Value) -> Plan {
    let ids = |k: &str| v[k].as_array().into_iter().flatten().filter_map(Value::as_str).filter_map(|s| ACTIONS.iter().find(|a| a.id == s)).map(|a| a.cmd).filter(|c| at_first().any(|m| m == *c)).collect::<Vec<_>>();
    let (order, off) = (ids("order"), ids("off"));
    let mut list: Vec<(Cmd, bool, Option<char>)> = vec![];
    for c in order {
      if !list.iter().any(|l| l.0 == c) {
        let own = if v["letters"].is_object() { letter(&v["letters"][action(c).id]) } else { action(c).letter };
        list.push((c, !off.contains(&c), own));
      }
    }
    let mut before = None;
    for new in Plan::default().list {
      if !list.iter().any(|l| l.0 == new.0) {
        let at = before.and_then(|b| list.iter().position(|l| l.0 == b)).map_or(0, |i| i + 1);
        list.insert(at, new);
      }
      before = Some(new.0);
    }
    let mut used = vec![];
    for l in &mut list {
      if l.2.is_some_and(|c| used.contains(&c)) {
        l.2 = None;
      }
      used.extend(l.2);
    }
    Plan { list }
  }

  pub fn lines(&self, s: &Seen) -> Vec<Line> {
    if s.place == Place::Bin {
      let list: Vec<_> = BIN_MENU.iter().flat_map(|g| *g).map(|c| (*c, true, action(*c).letter)).collect();
      return Plan::shown(&list, BIN_MENU, s);
    }
    Plan::shown(&self.list, MENU, s)
  }

  fn shown(list: &[(Cmd, bool, Option<char>)], groups: &[&[Cmd]], s: &Seen) -> Vec<Line> {
    let mut out: Vec<Line> = vec![];
    let mut last = None;
    for (c, _, letter) in list.iter().filter(|l| l.1 && offered(l.0, s)) {
      let a = action(*c);
      let act = match c {
        Cmd::New => Act::Menu(Do::New),
        Cmd::More => Act::Menu(Do::Windows),
        Cmd::Observatory => Act::Menu(Do::Topics),
        Cmd::Views => Act::Views,
        c => Act::Run(*c),
      };
      let more = !matches!(act, Act::Run(_));
      let gap = last.is_some_and(|g| g != group(groups, *c));
      last = Some(group(groups, *c));
      out.push(Line { keys: letter.map(String::from).unwrap_or_default(), danger: a.danger, gap, more, ..line(a.icon, a.name, act) });
    }
    out
  }
}

pub fn waiting(n: usize) -> Vec<Line> {
  (0..n).map(|_| Line { wait: true, ..line(' ', "Loading", Act::Menu(Do::Wait)) }).collect()
}

fn new_lines(kinds: Option<&Vec<Kind>>) -> Vec<Line> {
  let mut out = vec![Line { keys: "F".into(), ..line('\u{E8F4}', "Folder", Act::Run(Cmd::NewFolder)) }, Line { keys: "T".into(), ..line('\u{E8A5}', "Text file", Act::Menu(Do::Text)) }];
  match kinds {
    Some(l) => out.extend(l.iter().enumerate().map(|(i, k)| Line { gap: i == 0, face: Face::Type(k.ext.clone()), ..line('\u{E7C3}', &k.name, Act::Menu(Do::Make(i))) })),
    None => out.extend(waiting(3).into_iter().enumerate().map(|(i, l)| Line { gap: i == 0, ..l })),
  }
  out
}

impl App {
  pub fn menu(&mut self, w: usize, at: (f32, f32)) {
    let s = self.seen(w);
    let mut lines = self.plan.lines(&s);
    if let Some(l) = lines.iter_mut().find(|l| l.act == Act::Run(Cmd::Zip)) {
      l.name = self.zip_name(w).into();
    }
    if let (Some(l), false) = (lines.iter_mut().find(|l| l.act == Act::Run(Cmd::Paste)), clip::has_files()) {
      l.name = format!("Paste as a {} file", if clip::has_text() { "text" } else { "picture" });
    }
    if lines.is_empty() {
      lines = vec![line('\u{E712}', "Nothing chosen for this menu fits here", Act::Menu(Do::Wait))];
      lines[0].dim = true;
    }
    self.wins[w].over = Some(Over::Menu { at, lines, pick: None });
  }

  pub fn show_sub(&mut self, w: usize, at: (f32, f32), what: Open, lines: Vec<Line>) {
    self.wins[w].over = Some(Over::Menu { at, lines, pick: None });
    self.sub = Some(Sub { window: self.wins[w].id, at, what });
  }

  pub fn redraw_sub(&mut self, lines: Vec<Line>, keep: bool) {
    let Some(w) = self.sub.as_ref().and_then(|s| self.win(s.window)) else { return };
    if let Some(Over::Menu { lines: old, pick, .. }) = &mut self.wins[w].over {
      *pick = pick.filter(|p| keep && *p < lines.len());
      *old = lines;
    }
  }

  pub fn drop_sub(&mut self) {
    let there = self.sub.as_ref().and_then(|s| self.win(s.window)).is_some_and(|w| matches!(self.wins[w].over, Some(Over::Menu { .. })));
    if !there {
      self.sub = None;
    }
  }

  pub fn menu_act(&mut self, w: usize, d: Do, at: (f32, f32)) {
    let window = self.wins[w].id;
    let here = self.wins[w].book.pane().place.folder().to_path_buf();
    match d {
      Do::New => {
        self.show_sub(w, at, Open::New, new_lines(self.kinds.as_ref()));
        if self.live {
          work::kinds(&self.post);
        }
      }
      Do::Text => self.start(w, Job::NewFile(here, "New text file.txt".into(), What::Empty), false),
      Do::Make(i) => {
        if let Some(k) = self.kinds.as_ref().and_then(|l| l.get(i)).cloned() {
          self.start(w, Job::NewFile(here, k.file(), k.what), false);
        }
      }
      Do::Topics => {
        let Some(p) = self.wins[w].book.pane().paths().pop() else { return };
        self.show_sub(w, at, Open::Topics(p), waiting(4));
        if self.live {
          luna::topics(&self.post, window);
        }
      }
      Do::Topic(id, name) => {
        if let Some(Sub { what: Open::Topics(p), .. }) = self.sub.take() {
          luna::file_under(&self.post, window, p, id, name);
        }
      }
      Do::Space(p) => luna::space(&self.post, window, p),
      Do::Windows => self.windows_menu(w, at),
      Do::Into(_) | Do::Back | Do::Pick(_) => self.windows_step(w, d),
      Do::Wait => {}
    }
  }

  pub fn on_kinds(&mut self, l: Vec<Kind>) {
    self.kinds = Some(l);
    if matches!(self.sub, Some(Sub { what: Open::New, .. })) {
      self.redraw_sub(new_lines(self.kinds.as_ref()), true);
    }
  }

  pub fn on_topics(&mut self, window: isize, got: Result<Vec<(String, String)>, String>) {
    if !matches!(&self.sub, Some(Sub { what: Open::Topics(_), window: x, .. }) if *x == window) {
      return;
    }
    let l = match got {
      Ok(l) if l.is_empty() => Err("There are no topics yet. Add one in the Observatory first".to_string()),
      other => other,
    };
    match l {
      Ok(l) => {
        let lines = l.into_iter().map(|(id, name)| line('\u{E8F1}', &name, Act::Menu(Do::Topic(id, name.clone())))).collect();
        self.redraw_sub(lines, false);
      }
      Err(why) => {
        self.sub = None;
        if let Some(w) = self.win(window) {
          self.wins[w].over = None;
          self.wins[w].say(why, true, None);
        }
      }
    }
  }

  pub fn paste_new(&mut self, w: usize, to: PathBuf) {
    if clip::has_text() || clip::has_picture() {
      return self.start(w, Job::NewFile(to, String::new(), What::Clip), false);
    }
    self.wins[w].say("There is nothing to paste. Copy files, text or a picture first", false, None);
  }

  pub fn pasted(&mut self, w: usize, made: &Path) {
    self.wins[w].say(format!("Pasted as {}", paths::name(made)), false, Some(("Undo", Act::Run(Cmd::Undo))));
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;

  fn seen(picked: usize) -> Seen {
    Seen { picked, folders: 0, can_paste: false, place: Place::Folder("C:\\".into()), pdf: false, luna: Default::default() }
  }

  fn shown(p: &Plan, s: &Seen) -> Vec<(String, String, bool)> {
    p.lines(s).into_iter().map(|l| (l.name, l.keys, l.gap)).collect()
  }

  #[test]
  fn the_menu_of_the_settings_page_is_this_menu() {
    let page: Value = serde_json::from_str(include_str!("../../../src/modules/files/menu.json")).unwrap();
    let mine = Value::Array(MENU.iter().map(|g| g.iter().map(|c| json!({ "id": action(*c).id, "name": action(*c).name, "letter": action(*c).letter.map(String::from).unwrap_or_default(), "off": OFF_AT_FIRST.contains(c) })).collect()).collect());
    assert_eq!(page, mine, "src/modules/files/menu.json should be:\n{}", serde_json::to_string_pretty(&mine).unwrap());
  }

  #[test]
  fn order_letters_and_hidden_ones_follow_the_settings() {
    let p = Plan::read(&json!({ "order": ["delete", "copy", "delete", "nonsense", "undo"], "off": ["cut", "open"], "letters": { "delete": "q", "copy": "Q", "open": "oo" } }));
    let l = shown(&p, &seen(1));
    let at = |n: &str| l.iter().position(|x| x.0 == n);
    assert!(at("Delete") < at("Copy") && at("Undo").is_none(), "{l:?}");
    assert_eq!((l[at("Delete").unwrap()].1.as_str(), l[at("Copy").unwrap()].1.as_str()), ("Q", ""));
    assert_eq!(l[at("Rename").unwrap()].1, "R");
    assert!(at("Cut").is_some() && at("Open").is_some());
    let all: Vec<&str> = at_first().map(|c| action(c).id).collect();
    let p = Plan::read(&json!({ "order": all, "off": ["cut", "open"], "letters": {} }));
    let l = shown(&p, &seen(1));
    assert!(l.iter().all(|x| x.0 != "Cut" && x.0 != "Open" && x.1.is_empty()) && !l[0].2);
  }

  #[test]
  fn damage_and_a_reset_give_the_menu_of_the_start() {
    for v in [Value::Null, json!(5), json!({ "order": 3, "off": {}, "letters": [] }), json!({ "order": ["x"] })] {
      assert_eq!(Plan::read(&v), Plan::default(), "{v}");
    }
    let l = Plan::default().lines(&seen(2));
    assert!(l.iter().all(|x| x.name != "Delete for good" && x.name != "Show in its folder" && x.name != "Restore"));
    assert_eq!(l.last().map(|x| (x.name.as_str(), x.keys.as_str(), x.more)), Some(("More from Windows", "M", true)));
  }
}
