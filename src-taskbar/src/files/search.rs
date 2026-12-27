use super::act::Field;
use super::app::App;
use super::list::{self, Entry, Fail, Listing};
use super::model::Got;
use super::paths;
use super::place::Place;
use super::work::Msg;
use crate::sys::files::{self, Query};
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub const MOST: usize = 5000;
const MADE: usize = 2000;
const FIRST_PART: Duration = Duration::from_millis(80);
const NEXT_PART: Duration = Duration::from_millis(350);
const LOOK_AGAIN: Duration = Duration::from_millis(200);
const NEW_ENOUGH: Duration = Duration::from_secs(60);

static MADE_HERE: Mutex<VecDeque<PathBuf>> = Mutex::new(VecDeque::new());

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Search {
  pub from: PathBuf,
  pub text: String,
  pub all: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
  Scope(bool),
  Shut,
}

struct Row {
  score: i32,
  name: Vec<u16>,
  folder: Arc<Path>,
  e: Entry,
}

struct Heap<'a> {
  rows: Vec<Row>,
  seen: HashSet<String>,
  folders: HashMap<PathBuf, Arc<Path>>,
  last: Instant,
  told: usize,
  part: &'a mut dyn FnMut(&Listing),
}

impl Heap<'_> {
  fn full(&self) -> bool {
    self.rows.len() >= MOST
  }

  fn add(&mut self, score: i32, folder: &Path, name: Vec<u16>, e: Entry) {
    use std::os::windows::ffi::OsStringExt;
    let path = folder.join(std::ffi::OsString::from_wide(&name));
    if self.full() || !self.seen.insert(path.to_string_lossy().to_lowercase()) {
      return;
    }
    let folder = self.folders.entry(folder.into()).or_insert_with(|| folder.into()).clone();
    self.rows.push(Row { score, name, folder, e });
  }

  fn tell(&mut self) {
    let wait = if self.told == 0 { FIRST_PART } else { NEXT_PART };
    if self.rows.len() > self.told && self.last.elapsed() >= wait {
      self.told = self.rows.len();
      let l = self.list(false);
      (self.part)(&l);
      self.last = Instant::now();
    }
  }

  fn list(&mut self, more: bool) -> Listing {
    self.rows.sort_by_key(|r| -r.score);
    let mut l = Listing::default();
    l.more = more;
    self.rows.iter().for_each(|r| l.push_from(&r.name, r.e, r.folder.clone()));
    l
  }
}

fn units(s: &std::ffi::OsStr) -> Vec<u16> {
  std::os::windows::ffi::OsStrExt::encode_wide(s).collect()
}

pub fn list_file() -> PathBuf {
  if cfg!(test) { std::env::temp_dir().join("luna-no-list") } else { crate::config::cache_dir().join("files.list") }
}

pub fn made(l: &[PathBuf]) {
  if let Ok(mut m) = MADE_HERE.lock() {
    m.extend(l.iter().take(MADE).cloned());
    let extra = m.len().saturating_sub(MADE);
    m.drain(..extra);
  }
}

impl Search {
  pub fn name(&self) -> String {
    if self.all { format!("\u{201c}{}\u{201d} everywhere", self.text) } else { format!("\u{201c}{}\u{201d} in {}", self.text, Place::of(self.from.clone()).name()) }
  }

  pub fn read(&self, stop: &AtomicBool, part: &mut dyn FnMut(&Listing)) -> Result<Listing, Fail> {
    self.read_with(&list_file(), stop, part)
  }

  fn read_with(&self, at: &Path, stop: &AtomicBool, part: &mut dyn FnMut(&Listing)) -> Result<Listing, Fail> {
    let Some(q) = Query::new(&self.text) else { return Ok(Listing::default()) };
    let mut h = Heap { rows: vec![], seen: HashSet::new(), folders: HashMap::new(), last: Instant::now(), told: 0, part };
    match list::read(&self.from, stop, |_| ()) {
      Ok(l) => self.fits(&q, &self.from, &l, &mut h),
      Err(why) if !self.all && why != Fail::NoAccess => return Err(why),
      Err(_) => {}
    }
    let new: Vec<PathBuf> = MADE_HERE.lock().map(|m| m.iter().rev().filter(|p| self.all || paths::holds(&self.from, p)).cloned().collect()).unwrap_or_default();
    for p in new {
      let (Some(up), Some(name)) = (p.parent(), p.file_name()) else { continue };
      if let Some((score, m)) = q.fits(&name.to_string_lossy(), &up.to_string_lossy()).zip(paths::whole(&p).symlink_metadata().ok()) {
        h.add(score, up, units(name), Entry::of(&m));
      }
    }
    let under = (!self.all).then_some(self.from.as_path());
    let mut more = false;
    loop {
      let done = files::within(at, &q, under, stop, &mut |score, path, _| {
        let path = Path::new(&path);
        let (Some(up), Some(name)) = (path.parent(), path.file_name()) else { return true };
        more = h.full();
        if more {
          return false;
        }
        if let Ok(m) = paths::whole(path).symlink_metadata() {
          h.add(score, up, units(name), Entry::of(&m));
          h.tell();
        }
        true
      });
      if done || stop.load(Ordering::Relaxed) {
        break;
      }
      if !self.all {
        more = self.walk(&q, stop, &mut h);
        break;
      }
      if !files::listing() {
        files::keep_fresh(at);
        if !files::listing() && files::age(at).is_none() {
          return Err(Fail::NoList);
        }
      }
      std::thread::sleep(LOOK_AGAIN);
    }
    Ok(h.list(more))
  }

  fn fits(&self, q: &Query, dir: &Path, l: &Listing, h: &mut Heap) {
    let up = dir.to_string_lossy();
    for i in 0..l.len() {
      if let Some(score) = q.fits(&l.name(i), &up) {
        h.add(score, dir, l.raw(i).to_vec(), l.all[i]);
      }
    }
  }

  fn walk(&self, q: &Query, stop: &AtomicBool, h: &mut Heap) -> bool {
    let mut todo = VecDeque::from([self.from.clone()]);
    while let Some(d) = todo.pop_front().filter(|_| !stop.load(Ordering::Relaxed)) {
      if h.full() {
        return true;
      }
      let Ok(l) = list::read(&d, stop, |_| ()) else { continue };
      if d != self.from {
        self.fits(q, &d, &l, h);
      }
      todo.extend((0..l.len()).filter(|i| l.all[*i].folder() && !l.all[*i].link() && !l.all[*i].online_only()).map(|i| d.join(l.os(i))));
      h.tell();
    }
    h.full()
  }
}

impl App {
  pub fn find_files(&mut self, w: usize) {
    self.leave_field(w);
    let text = match &self.wins[w].book.pane().place {
      Place::Bin | Place::Archive { .. } | Place::Tag { .. } => return self.filter(w),
      Place::Search(s) => s.text.clone(),
      Place::Folder(_) => String::new(),
    };
    self.wins[w].start_typing(Field::Search, &text, true);
    self.keep_list_fresh(None);
  }

  fn keep_list_fresh(&self, old: Option<Duration>) {
    if self.live && !cfg!(test) {
      let post = self.post.clone();
      files::renew(&list_file(), old.unwrap_or(Duration::from_secs(3600)), move || post.send(Msg::NewList));
    }
  }

  pub fn search_again(&mut self, w: usize) {
    if matches!(self.wins[w].book.pane().place, Place::Search(_)) {
      self.keep_list_fresh(Some(NEW_ENOUGH));
    }
  }

  pub fn new_list(&mut self) {
    for p in self.wins.iter_mut().flat_map(|w| w.book.panes_mut()).filter(|p| matches!(p.place, Place::Search(_))) {
      p.stale = Some(Instant::now());
    }
  }

  pub fn search_typed(&mut self, w: usize) {
    let text = self.wins[w].text(Field::Search).trim().to_string();
    let all = self.wins[w].everywhere;
    let p = self.wins[w].book.pane();
    let (id, ready) = (p.id, text.chars().count() >= 2);
    let to = |from: &Path| Place::Search(Search { from: from.into(), text: text.clone(), all });
    match p.place.clone() {
      Place::Search(_) if !ready => self.leave_search(w),
      Place::Search(s) => self.with(w, id, |a, p| {
        let to = to(&s.from);
        if p.place != to {
          (p.place, p.got, p.scroll) = (to, Got::Loading(Instant::now()), 0.0);
          a.load(p, None);
        }
      }),
      Place::Folder(f) if ready => self.with(w, id, |a, p| {
        a.push_back(p);
        a.turn(p, to(&f), None);
      }),
      _ => {}
    }
  }

  pub fn leave_search(&mut self, w: usize) {
    let p = self.wins[w].book.pane();
    let Place::Search(s) = &p.place else { return };
    let (id, from) = (p.id, Place::Folder(s.from.clone()));
    if p.back.last().is_some_and(|v| v.place == from) {
      return self.step(w, id, false);
    }
    self.with(w, id, |a, p| a.turn(p, from, None));
  }

  pub fn search_act(&mut self, w: usize, a: Ask) {
    match a {
      Ask::Scope(all) => {
        self.wins[w].everywhere = all;
        if self.wins[w].typing != Some(Field::Search) {
          if let Place::Search(s) = &self.wins[w].book.pane().place {
            let text = s.text.clone();
            self.wins[w].edit(Field::Search).set(&text);
          }
        }
        self.search_typed(w);
      }
      Ask::Shut => {
        if self.wins[w].typing == Some(Field::Search) {
          self.wins[w].stop_typing();
        }
        self.leave_search(w);
      }
    }
  }

  pub fn show_in(&mut self, w: usize) {
    let p = self.wins[w].book.pane();
    let Some(at) = p.paths().pop() else { return };
    if let Some(up) = at.parent() {
      self.go(w, p.id, Place::Folder(up.into()), Some(paths::name(&at)));
    }
  }

  pub fn into_list(&mut self, w: usize) {
    self.wins[w].stop_typing();
    let p = self.wins[w].book.pane_mut();
    if p.picked.len() == 0 {
      if let Some(first) = p.sorted.rows.first().copied() {
        p.only(first);
      }
    }
    p.show_focus();
  }

  pub fn escape_field(&mut self, w: usize) -> bool {
    match self.wins[w].typing {
      Some(Field::Search) => self.search_act(w, Ask::Shut),
      Some(Field::Filter) => self.filter_off(w),
      _ => return false,
    }
    true
  }

  pub fn step_out(&mut self, w: usize) {
    if self.wins[w].book.pane().sift.is_some() {
      return self.filter_off(w);
    }
    self.leave_search(w);
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn names(s: &Search, at: &Path) -> Vec<String> {
    let l = s.read_with(at, &AtomicBool::new(false), &mut |_| ()).unwrap();
    (0..l.len()).map(|i| l.path(i).unwrap().strip_prefix(&s.from).map(|p| p.display().to_string()).unwrap_or_default()).collect()
  }

  #[test]
  fn finds_below_a_folder_with_and_without_the_list_and_skips_what_is_gone() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("root");
    for f in ["in/report.txt", "in/deep/my report.md", "in/other.txt", "out/report.txt", "in/gone report.txt"] {
      let p = root.join(f);
      std::fs::create_dir_all(p.parent().unwrap()).unwrap();
      std::fs::write(p, "123").unwrap();
    }
    crate::sys::clean::tests::junction(&root.join("in").join("door"), &root.join("out"));
    let at = dir.path().join("files.list");
    files::list(&[root.to_string_lossy().into_owned()], &at).unwrap();
    std::fs::remove_file(root.join("in/gone report.txt")).unwrap();
    std::fs::write(root.join("in/new report.txt"), "1").unwrap();
    let s = Search { from: root.join("in"), text: "Report".into(), all: false };
    let want = ["report.txt", "new report.txt", "deep\\my report.md"];
    let sorted = |mut l: Vec<String>| {
      l.sort();
      l
    };
    assert_eq!(names(&s, &at)[0], "report.txt");
    assert_eq!(sorted(names(&s, &at)), sorted(want.map(String::from).to_vec()));
    assert_eq!(sorted(names(&s, &dir.path().join("no list"))), sorted(want.map(String::from).to_vec()));
    let l = s.read_with(&at, &AtomicBool::new(false), &mut |_| ()).unwrap();
    assert_eq!((l.all[0].size, l.path(0).unwrap()), (3, root.join("in\\report.txt")));
    assert_eq!(Search { from: root.join("gone"), ..s.clone() }.read_with(&at, &AtomicBool::new(false), &mut |_| ()), Err(Fail::Gone));
    let late = root.join("in\\deep\\late report.txt");
    std::fs::write(&late, "").unwrap();
    assert!(!names(&s, &at).iter().any(|n| n.contains("late")));
    made(std::slice::from_ref(&late));
    assert!(names(&s, &at).iter().any(|n| n.contains("late")));
  }

  #[test]
  #[ignore]
  fn time_this_computer() {
    let at = PathBuf::from(std::env::var_os("LUNA_LIST").expect("LUNA_LIST names a copy of the list"));
    for (text, all) in [("report", true), ("report", false), ("in", true), ("zzqqxx", true), ("index.js", true)] {
      let s = Search { from: paths::home(), text: text.into(), all };
      let (t, mut first) = (Instant::now(), None);
      let l = s.read_with(&at, &AtomicBool::new(false), &mut |l| _ = first.get_or_insert((t.elapsed(), l.len()))).unwrap();
      println!("{text} {}: {} in {:?}, first {first:?}, more {}", if all { "everywhere" } else { "home" }, l.len(), t.elapsed(), l.more);
    }
  }
}
