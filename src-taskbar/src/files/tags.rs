use super::act::{Cmd, Do, Field};
use super::app::{line, App, Line, Over, Running};
use super::list::{self, Entry, Listing};
use super::ops::{Job, Kind, Record, Report};
use super::place::Place;
use super::store::key;
use super::work::{self, Msg, Post};
use super::{drives, paths, sieve, sizes};
use crate::theme::{contrast, hex, Color, BLACK, WHITE};
use serde_json::{json, Value};
use std::cell::Cell;
use std::collections::HashMap;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Instant;

const FILE: &str = "files-tags.json";
const FIRST: [&str; 6] = ["Red", "Orange", "Yellow", "Green", "Purple", "Silver"];
const INKS: [u32; 6] = [0xf0736b, 0xf2994a, 0xe8c547, 0x5fbf77, 0xb08cf0, 0xa8a8b3];
const LONGEST: usize = 40;

#[derive(Debug, PartialEq)]
pub struct Tags {
  names: [String; FIRST.len()],
  items: HashMap<String, (PathBuf, u8)>,
  unsaved: bool,
  counts: Cell<Option<[usize; FIRST.len()]>>,
}

impl Default for Tags {
  fn default() -> Tags {
    Tags { names: FIRST.map(String::from), items: HashMap::new(), unsaved: false, counts: Cell::new(None) }
  }
}

fn in_bin(p: &Path) -> bool {
  p.components().nth(2).is_some_and(|c| c.as_os_str().eq_ignore_ascii_case("$Recycle.Bin"))
}

pub fn ink(id: u32) -> (Color, Color) {
  let c = hex(INKS[id as usize % INKS.len()]);
  (c, if contrast(c, BLACK) > contrast(c, WHITE) { hex(0x0d0d10) } else { WHITE })
}

impl Tags {
  fn parse(b: &[u8]) -> Option<Tags> {
    let v: Value = serde_json::from_slice(b).ok().filter(Value::is_object)?;
    let mut t = Tags::default();
    for (own, n) in t.names.iter_mut().zip(v["names"].as_array().into_iter().flatten()) {
      if let Some(n) = n.as_str().map(str::trim).filter(|n| !n.is_empty()) {
        *own = n.chars().take(LONGEST).collect();
      }
    }
    for i in v["items"].as_array().into_iter().flatten() {
      let on = i["tags"].as_array().into_iter().flatten().filter_map(Value::as_u64).filter(|n| *n < FIRST.len() as u64).fold(0, |s, n| s | 1 << n);
      if let Some(p) = i["path"].as_str().filter(|_| on != 0) {
        t.items.insert(key(Path::new(p)), (p.into(), on));
      }
    }
    Some(t)
  }

  pub fn load(dir: &Path) -> Tags {
    let at = dir.join(FILE);
    let Ok(b) = std::fs::read(&at) else { return Tags::default() };
    Tags::parse(&b).unwrap_or_else(|| {
      let _ = std::fs::rename(&at, dir.join("files-tags.broken.json"));
      Tags::default()
    })
  }

  pub fn save(&mut self, dir: &Path) -> std::io::Result<()> {
    if !std::mem::take(&mut self.unsaved) {
      return Ok(());
    }
    let mut items: Vec<&(PathBuf, u8)> = self.items.values().collect();
    items.sort();
    let items: Vec<Value> = items.into_iter().map(|(p, on)| json!({ "path": p.to_string_lossy(), "tags": (0..FIRST.len()).filter(|i| on & 1 << i != 0).collect::<Vec<_>>() })).collect();
    let done = crate::config::write_whole(&dir.join(FILE), &serde_json::to_vec_pretty(&json!({ "names": self.names, "items": items }))?);
    self.unsaved = done.is_err();
    done
  }

  pub fn ids(&self) -> std::ops::Range<u32> {
    0..FIRST.len() as u32
  }

  pub fn name(&self, id: u32) -> &str {
    self.names.get(id as usize).map_or("Tag", String::as_str)
  }

  pub fn of(&self, p: &Path) -> Vec<u32> {
    if self.items.is_empty() {
      return vec![];
    }
    let on = self.items.get(&key(p)).map_or(0, |i| i.1);
    self.ids().filter(|i| on & 1 << i != 0).collect()
  }

  pub fn paths(&self, id: u32) -> Vec<PathBuf> {
    self.items.values().filter(|i| i.1 & 1 << id != 0 && !in_bin(&i.0)).map(|i| i.0.clone()).collect()
  }

  pub fn count(&self, id: u32) -> usize {
    let all = self.counts.get().unwrap_or_else(|| {
      let mut all = [0; FIRST.len()];
      for (_, on) in self.items.values().filter(|i| !in_bin(&i.0)) {
        all.iter_mut().enumerate().for_each(|(i, n)| *n += (on >> i & 1) as usize);
      }
      self.counts.set(Some(all));
      all
    });
    all.get(id as usize).copied().unwrap_or(0)
  }

  fn touched(&mut self) {
    self.unsaved = true;
    self.counts.set(None);
  }

  fn set(&mut self, p: &Path, id: u32, on: bool) {
    let k = key(p);
    let i = self.items.entry(k.clone()).or_insert_with(|| (p.into(), 0));
    i.1 = if on { i.1 | 1 << id } else { i.1 & !(1 << id) };
    if i.1 == 0 {
      self.items.remove(&k);
    }
    self.touched();
  }

  fn moved(&mut self, from: &Path, to: Option<&Path>, but: &[&Path]) {
    if self.items.is_empty() {
      return;
    }
    let (whole, start) = (key(from), format!("{}\\", key(from).trim_end_matches('\\')));
    let keys: Vec<String> = self.items.keys().filter(|k| **k == whole || k.starts_with(&start)).filter(|k| !but.iter().any(|b| paths::holds(b, Path::new(k)))).cloned().collect();
    for k in keys {
      let Some((p, on)) = self.items.remove(&k) else { continue };
      self.touched();
      if let Some(to) = to {
        let rest = p.components().skip(from.components().count()).collect::<PathBuf>();
        let now = if rest.as_os_str().is_empty() { to.to_path_buf() } else { to.join(rest) };
        self.items.insert(key(&now), (now, on));
      }
    }
  }

  fn follow(&mut self, job: &Job, r: &Report) {
    let but: Vec<&Path> = r.misses.iter().map(|m| m.path.as_path()).collect();
    let mut go = |from: &Path, to: &Path| self.moved(from, Some(to), &but);
    match (job, &r.record) {
      (Job::Undo(x), undone) => match undone.as_ref().filter(|u| matches!(u, Record::Put { .. } | Record::Bin(_))).unwrap_or(x) {
        Record::Put { kind, pairs, swapped, .. } => {
          if *kind == Kind::Move {
            pairs.iter().for_each(|(a, b)| go(b, a));
          }
          swapped.iter().for_each(|(a, b)| go(b, a));
        }
        Record::Bin(l) => l.iter().for_each(|(a, b)| go(b, a)),
        Record::Rename(a, b) => go(b, a),
        Record::Names(_) => {
          if let Some(Record::Names(g)) = &r.record {
            g.iter().flatten().for_each(|(a, b)| go(a, b));
          }
        }
        Record::File(a, _) => {
          if let Some(Record::File(_, Some(b))) = &r.record {
            go(a, b);
          }
        }
        Record::Back(_, swapped) => swapped.iter().for_each(|(a, b)| go(b, a)),
        Record::New(_) | Record::Made(..) => {}
      },
      (Job::Redo(Record::File(a, Some(b))), Some(_)) => go(b, a),
      (_, Some(x)) => match x {
        Record::Put { kind, pairs, swapped, .. } => {
          swapped.iter().for_each(|(a, b)| go(a, b));
          if *kind == Kind::Move {
            pairs.iter().for_each(|(a, b)| go(a, b));
          }
        }
        Record::Bin(l) => l.iter().for_each(|(a, b)| go(a, b)),
        Record::Rename(a, b) => go(a, b),
        Record::Names(g) => g.iter().flatten().for_each(|(a, b)| go(a, b)),
        Record::Back(l, swapped) => {
          swapped.iter().for_each(|(a, b)| go(a, b));
          l.iter().for_each(|(a, b)| go(b, a));
        }
        Record::New(_) | Record::File(..) | Record::Made(..) => {}
      },
      (Job::Erase(l), _) if !r.stopped => l.iter().for_each(|p| self.moved(p, None, &but)),
      (Job::Clear(l), _) if !r.stopped => l.iter().filter(|p| !but.contains(&p.0.as_path())).for_each(|p| self.moved(&p.1, None, &but)),
      _ => {}
    }
  }
}

fn weigh(p: &Path) -> Option<Entry> {
  let m = paths::whole(p).symlink_metadata().ok()?;
  Some(Entry::plain(m.file_attributes(), if m.is_dir() { 0 } else { m.len() }, m.last_write_time() as i64))
}

fn read(all: &[PathBuf], stop: &AtomicBool, l: &mut Listing) {
  for p in all.iter().take_while(|_| !stop.load(Ordering::Relaxed)) {
    match (weigh(p), p.file_name()) {
      (Some(e), Some(n)) => {
        l.push_from(&n.encode_wide().collect::<Vec<_>>(), e, p.parent().unwrap_or(p).into());
      }
      _ => l.gone += 1,
    }
  }
}

fn list(post: &Post, pane: u64, gen: u64, all: Vec<PathBuf>, how: work::How, stop: Arc<AtomicBool>) {
  let post = post.clone();
  crate::sys::worker("tag", move || {
    let send = |l: &Listing, whole| {
      let (now, mut l) = (list::now(), l.clone());
      sizes::fill(&how.sizes, how.place.folder(), &mut l);
      let sorted = sieve::through(&how.sieve, &l, list::order(&l, &how.order, now), now);
      post.send(Msg::Listed { pane, gen, list: Arc::new(l), sorted, whole });
    };
    let far: Vec<String> = if all.iter().all(|p| p.starts_with("C:\\")) { vec![] } else { drives::list(false).into_iter().filter(|d| d.kind == drives::Kind::Net).map(|d| d.root).collect() };
    let (later, first): (Vec<PathBuf>, Vec<PathBuf>) = all.into_iter().partition(|p| drives::drive_of(p).is_none_or(|d| d.starts_with("\\\\") || far.contains(&d)));
    let mut l = Listing::default();
    read(&first, &stop, &mut l);
    if !later.is_empty() {
      send(&l, false);
      read(&later, &stop, &mut l);
    }
    if !stop.load(Ordering::Relaxed) {
      send(&l, true);
    }
  });
}

impl App {
  pub fn load_tag(&self, id: u32, pane: u64, gen: u64, how: work::How, stop: Arc<AtomicBool>) {
    list(&self.post, pane, gen, self.tags.paths(id), how, stop);
  }

  pub fn tags_changed(&mut self) {
    self.changed();
    for p in self.wins.iter_mut().flat_map(|w| w.book.panes_mut()).filter(|p| matches!(p.place, Place::Tag { .. })) {
      p.stale = Some(Instant::now());
    }
  }

  pub fn fronted(&mut self, w: usize) {
    for p in self.wins[w].book.tab_mut().panes.iter_mut().filter(|p| matches!(p.place, Place::Tag { .. })) {
      p.stale = Some(Instant::now());
    }
  }

  pub fn save_tags(&mut self) {
    if self.live && self.tags.save(&self.dir).is_err() {
      if let Some(w) = self.wins.first_mut() {
        w.say("The tags could not be saved. Is the disk full?", true, None);
      }
    }
  }

  pub fn tag_menu(&mut self, w: usize, at: (f32, f32)) {
    let list = self.wins[w].book.pane().paths();
    if list.is_empty() {
      return self.wins[w].say("Select some files first, then tag them", false, None);
    }
    let on: Vec<Vec<u32>> = list.iter().map(|p| self.tags.of(p)).collect();
    let lines = self.tags.ids().map(|i| Line { keys: (i + 1).to_string(), on: Some(on.iter().all(|o| o.contains(&i))), tag: Some(i), ..line('\u{E8EC}', self.tags.name(i), Do::TagIt(i)) }).collect();
    self.wins[w].over = Some(Over::Menu { at, lines, pick: None });
  }

  pub fn tag(&mut self, files: &[PathBuf], id: u32, on: Option<bool>) {
    let on = on.unwrap_or_else(|| !files.iter().all(|p| self.tags.of(p).contains(&id)));
    files.iter().for_each(|p| self.tags.set(p, id, on));
    self.tags_changed();
  }

  pub fn tag_act(&mut self, w: usize, d: Do, at: (f32, f32)) {
    match d {
      Do::TagIt(id) => {
        let list = self.wins[w].book.pane().paths();
        self.tag(&list, id, None);
      }
      Do::TagMenu(id) => {
        let to = Place::tag(id, "").folder().to_path_buf();
        let lines = vec![line('\u{E8E5}', "Open", Do::Go(to.clone())), line('\u{E8A7}', "Open in a new tab", Do::GoNew(to)), Line { gap: true, ..line('\u{E8AC}', "Rename this tag", Do::TagName(id)) }, line('\u{E74D}', "Forget missing items", Do::TagClean(id))];
        self.wins[w].over = Some(Over::Menu { at, lines, pick: None });
      }
      Do::TagName(id) => {
        self.leave_field(w);
        self.wins[w].over = Some(Over::Tag(id));
        let name = self.tags.name(id).to_string();
        self.wins[w].start_typing(Field::Tag, &name, true);
      }
      Do::TagSave(id) => {
        let name: String = self.wins[w].text(Field::Tag).trim().chars().take(LONGEST).collect();
        if name.is_empty() {
          return self.wins[w].say("Give the tag a name first", true, None);
        }
        if self.tags.ids().any(|i| i != id && self.tags.name(i).to_lowercase() == name.to_lowercase()) {
          return self.wins[w].say("Another tag has this name", true, None);
        }
        self.wins[w].stop_typing();
        for p in self.wins.iter_mut().flat_map(|w| w.book.panes_mut()) {
          if matches!(p.place, Place::Tag { id: i, .. } if i == id) {
            p.place = Place::tag(id, &name);
          }
        }
        self.tags.names[id as usize] = name;
        self.tags.unsaved = true;
        self.changed();
      }
      Do::TagClean(id) => {
        let (post, window, all) = (self.post.clone(), self.wins[w].id, self.tags.items.values().filter(|i| i.1 & 1 << id != 0).map(|i| i.0.clone()).collect::<Vec<_>>());
        crate::sys::worker("tag", move || {
          let there = |p: &Path| paths::root(p).is_none_or(|r| !r.exists()) || !matches!(p.symlink_metadata(), Err(e) if e.kind() == std::io::ErrorKind::NotFound);
          post.send(Msg::Untag(window, id, all.into_iter().filter(|p| !there(p)).collect()));
        });
      }
      _ => {}
    }
  }

  pub fn untag(&mut self, window: isize, id: u32, gone: Vec<PathBuf>) {
    gone.iter().for_each(|p| self.tags.set(p, id, false));
    self.tags_changed();
    if let Some(w) = self.win(window) {
      let seen = gone.iter().filter(|p| !in_bin(p)).count();
      let words = if seen == 0 { "Nothing is missing. Items on drives that are not connected stay".into() } else { format!("{} forgotten. Items on drives that are not connected stay", super::app::items(seen)) };
      self.wins[w].say(words, false, None);
    }
  }

  pub fn tags_follow(&mut self, j: &Running, r: &Report) {
    if let Some(job) = &j.job {
      self.tags.follow(job, r);
      if self.tags.unsaved {
        self.tags_changed();
      }
    }
  }

  pub fn no_folder(&mut self, w: usize, c: Cmd, one_folder: bool, into: bool) -> bool {
    let fine = match c {
      Cmd::Paste => into,
      Cmd::New | Cmd::NewFolder => false,
      Cmd::Terminal | Cmd::Explorer | Cmd::Pin => one_folder,
      _ => true,
    };
    let refuse = !fine && matches!(self.wins[w].book.pane().place, Place::Tag { .. });
    if refuse {
      self.wins[w].say("A tag only lists files. Open a folder first", false, None);
    }
    refuse
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::files::engine::Why;
  use crate::files::ops::Miss;

  fn tags(list: &[(&str, u32)]) -> Tags {
    let mut t = Tags::default();
    list.iter().for_each(|(p, id)| t.set(Path::new(p), *id, true));
    t
  }

  fn done(record: Record) -> Report {
    Report { record: Some(record), ..Default::default() }
  }

  #[test]
  fn tags_come_back_and_damage_costs_only_itself() {
    let dir = tempfile::tempdir().unwrap();
    let mut t = tags(&[("C:\\a.txt", 0), ("C:\\A.txt", 2), ("C:\\b", 5)]);
    t.names[0] = "Later".into();
    t.save(dir.path()).unwrap();
    assert_eq!(Tags::load(dir.path()), t);
    assert_eq!((t.of(Path::new("c:\\A.TXT")), t.count(5), t.name(0)), (vec![0, 2], 1, "Later"));
    std::fs::write(dir.path().join(FILE), r#"{"names":["",4,"Three"],"items":[{"path":"C:\\x","tags":[1,99,"a"]},7,{"path":"C:\\y","tags":[]}]}"#).unwrap();
    let t = Tags::load(dir.path());
    assert_eq!((t.name(0), t.name(1), t.name(2), t.items.len(), t.of(Path::new("C:\\x"))), ("Red", "Orange", "Three", 1, vec![1]));
    std::fs::write(dir.path().join(FILE), "nonsense").unwrap();
    assert_eq!(Tags::load(dir.path()), Tags::default());
    assert!(dir.path().join("files-tags.broken.json").exists());
  }

  #[test]
  fn tags_go_where_the_items_go_and_back() {
    let p = PathBuf::from;
    let mut t = tags(&[("C:\\d\\in\\a.txt", 0), ("C:\\d", 1), ("C:\\dd.txt", 2), ("C:\\to\\d", 3)]);
    let start = tags(&[("C:\\d\\in\\a.txt", 0), ("C:\\d", 1), ("C:\\dd.txt", 2), ("C:\\to\\d", 3)]);
    let put = Record::Put { kind: Kind::Move, pairs: vec![(p("C:\\d"), p("C:\\to\\d"))], swapped: vec![(p("C:\\to\\d"), p("C:\\$Recycle.Bin\\S\\$R1"))], emptied: vec![] };
    let job = Job::Put(Kind::Move, vec![p("C:\\d")], p("C:\\to"));
    t.follow(&job, &done(put.clone()));
    let at = |t: &Tags, s: &str| t.of(Path::new(s));
    assert_eq!((at(&t, "C:\\to\\d\\in\\a.txt"), at(&t, "C:\\to\\d"), at(&t, "C:\\dd.txt"), at(&t, "C:\\d"), t.count(3)), (vec![0], vec![1], vec![2], vec![], 0));
    t.follow(&Job::Undo(put), &Report::default());
    assert_eq!(t.items, start.items);
    let miss = Report { misses: vec![Miss { path: p("C:\\d\\in"), why: Why::InUse }], ..done(Record::Rename(p("C:\\d"), p("C:\\e"))) };
    t.follow(&Job::Rename(p("C:\\d"), "e".into()), &miss);
    assert_eq!((at(&t, "C:\\e"), at(&t, "C:\\d\\in\\a.txt")), (vec![1], vec![0]));
    t.follow(&Job::Erase(vec![p("C:\\e"), p("C:\\dd.txt")]), &Report { misses: vec![Miss { path: p("C:\\dd.txt"), why: Why::Denied }], ..Default::default() });
    assert_eq!((at(&t, "C:\\e"), at(&t, "C:\\dd.txt")), (vec![], vec![2]));
    t.follow(&Job::Put(Kind::Copy, vec![], p("C:\\x")), &done(Record::Put { kind: Kind::Copy, pairs: vec![(p("C:\\dd.txt"), p("C:\\x\\dd.txt"))], swapped: vec![], emptied: vec![] }));
    assert_eq!((at(&t, "C:\\dd.txt"), at(&t, "C:\\x\\dd.txt")), (vec![2], vec![]));
  }
}
