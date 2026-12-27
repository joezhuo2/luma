use crate::act::{Act, Field, Panel, Tab};
use crate::app::{App, Mood, Moment, Msg};
use crate::sys::installed::{self, Program};
use crate::sys::leftovers::{self, Gone, Group, Item, Look, Thing};
use crate::sys::remove::{restore_all, take, Journal, Record, Trouble};
use crate::sys::roots::Roots;
use crate::sys::system::Facts;
use crate::sys::uninstaller::{self, Answer, Ended, Step, Talk};
use crate::sys::{elevated, worker};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::Arc;
use std::time::{Duration, Instant};

const KEPT: usize = 20;
const LONG_AGO: i64 = 30 * 86400;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Sort {
  #[default]
  Size,
  Date,
  Used,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Page {
  #[default]
  List,
  Ask,
  Run,
  Left,
  Done,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Do {
  Sort(Sort),
  Pick(String),
  PickAll,
  Clear,
  One(String),
  Ask,
  Back,
  Go,
  Answer(Answer),
  Stop,
  Orphans,
  Tick(usize),
  TickAll,
  Remove,
  Yes,
  Spare,
  Undo,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Fate {
  Waiting,
  Closing,
  StillOpen,
  Running,
  Gone,
  Broken,
  Skipped,
  Failed(String),
}

impl Fate {
  pub fn over(&self) -> bool {
    !matches!(self, Fate::Waiting | Fate::Closing | Fate::StillOpen | Fate::Running)
  }
}

#[derive(Default)]
pub struct Left {
  pub orphans: bool,
  pub gone: Vec<Gone>,
  pub items: Option<Vec<Item>>,
  pub ticked: HashSet<usize>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Done {
  pub count: usize,
  pub size: u64,
  pub failed: Vec<(String, String)>,
  pub undo: bool,
  pub undone: bool,
}

pub enum Told {
  List(u64, Vec<Program>, Option<Option<String>>),
  Used(u64, Vec<Program>, Option<Last>),
  Sizes(u64, Vec<(String, u64)>),
  Fate(usize, Fate),
  Ran,
  Left(u64, Option<Vec<Item>>),
  Removed(Done, Option<Last>),
  Undone(usize, Vec<String>),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Last {
  pub path: PathBuf,
  pub name: String,
  pub at: i64,
}

#[derive(Default)]
pub struct Uninstall {
  pub list: Option<Vec<Program>>,
  pub measuring: bool,
  pub sort: Sort,
  pub picked: Vec<String>,
  pub problem: Option<String>,
  pub page: Page,
  pub queue: Vec<(Program, Fate)>,
  pub left: Left,
  pub asking: Option<Group>,
  pub busy: bool,
  pub done: Option<Done>,
  pub last: Option<Last>,
  want: Option<(String, String)>,
  answers: Option<Sender<Answer>>,
  halt: Arc<AtomicBool>,
  stop: Arc<AtomicBool>,
  run: u64,
  looking: bool,
}

impl Uninstall {
  pub fn hide(&mut self) {
    self.stop.store(true, Ordering::Relaxed);
    (self.measuring, self.looking, self.want) = (false, false, None);
    if self.page == Page::Ask {
      self.page = Page::List;
    }
    self.asking = None;
  }

  fn reset(&mut self) {
    (self.page, self.asking, self.left, self.done, self.problem, self.looking) = (Page::List, None, Left::default(), None, None, false);
    self.queue.clear();
  }

  fn fresh(&mut self) -> (u64, Arc<AtomicBool>) {
    self.stop.store(true, Ordering::Relaxed);
    self.stop = Arc::default();
    self.run += 1;
    (self.run, self.stop.clone())
  }

  pub fn running(&self) -> bool {
    self.queue.iter().any(|q| !q.1.over())
  }

  pub fn chosen(&self) -> Vec<&Program> {
    let list = self.list.iter().flatten().filter(|p| p.shown());
    let mut out: Vec<&Program> = list.filter(|p| self.picked.contains(&p.id)).collect();
    out.sort_by_key(|p| self.picked.iter().position(|i| *i == p.id));
    out
  }

  pub fn ticked(&self, saved: bool) -> Vec<&Item> {
    let items = self.left.items.iter().flatten().enumerate();
    items.filter(|(i, x)| self.left.ticked.contains(i) && (x.group == Group::Saved) == saved).map(|(_, x)| x).collect()
  }

  pub fn shown(&self, find: &str) -> Vec<&Program> {
    let find = find.trim().to_lowercase();
    let mut out: Vec<&Program> = self.list.iter().flatten().filter(|p| p.shown() && (find.is_empty() || p.name.to_lowercase().contains(&find) || p.maker.to_lowercase().contains(&find))).collect();
    out.sort_by_cached_key(|p| {
      let by = match self.sort {
        Sort::Size => -(p.size as i64),
        Sort::Date => -p.at,
        Sort::Used => if p.used == 0 { i64::MIN } else { p.used },
      };
      (by, p.name.to_lowercase())
    });
    out
  }
}

pub fn backups(cache: &Path) -> PathBuf {
  cache.join("removed")
}

fn records(dir: &Path) -> Vec<(PathBuf, Record)> {
  let files = std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "json"));
  let mut out: Vec<(PathBuf, Record)> = files.filter_map(|p| Some((p.clone(), serde_json::from_slice(&std::fs::read(&p).ok()?).ok()?))).collect();
  out.sort_by_key(|r| std::cmp::Reverse(r.1.at));
  out
}

pub fn last(dir: &Path, now: i64) -> Option<Last> {
  let all = records(dir);
  for (p, _) in all.iter().skip(KEPT) {
    let _ = std::fs::remove_file(p);
  }
  all.into_iter().find(|(_, r)| now - r.at < LONG_AGO && (!r.undo.is_empty() || r.admin.is_some())).map(|(path, r)| Last { path, name: r.name, at: r.at })
}

fn order(t: &Thing) -> u8 {
  match t {
    Thing::Service { .. } => 0,
    Thing::Task { .. } => 1,
    Thing::Rule { .. } => 2,
    Thing::Value { .. } => 3,
    Thing::Key { .. } => 4,
    Thing::Shortcut { .. } => 5,
    Thing::Folder { .. } => 6,
  }
}

type AsAdmin<'a> = &'a dyn Fn(&str, &[String], Vec<Thing>, &Path) -> Result<Record, String>;

pub fn clear(mut items: Vec<Item>, name: &str, look: &Look, dir: &Path, as_admin: AsAdmin) -> (Done, PathBuf) {
  items.sort_by_key(|i| order(&i.thing));
  let mut j = Journal::new(dir.join(format!("{}.json", elevated::new_id())), name);
  let mut done = Done::default();
  let (mut admin, mut mine): (Vec<Item>, Vec<Item>) = items.into_iter().partition(|i| look.admin(&i.thing));
  let place = |i: &Item| i.thing.place();
  let run = |i: Item, j: &mut Journal, done: &mut Done, denied: &mut Vec<Item>, again: bool| match take(&i.thing, look, j) {
    Ok(()) => done.count += 1,
    Err(Trouble::Denied) if again => denied.push(i),
    Err(Trouble::Denied) => done.failed.push((place(&i), "Windows did not allow it".into())),
    Err(Trouble::Said(s)) => done.failed.push((place(&i), s)),
  };
  let tasks: Vec<Item> = mine.extract_if(.., |i| matches!(i.thing, Thing::Task { .. })).collect();
  for i in tasks {
    run(i, &mut j, &mut done, &mut admin, true);
  }
  if !admin.is_empty() {
    admin.sort_by_key(|i| order(&i.thing));
    match as_admin(name, look.leaving, admin.iter().map(|i| i.thing.clone()).collect(), dir) {
      Ok(r) => {
        done.count += r.done;
        done.size += r.size;
        done.failed.extend(r.failed.into_iter().filter_map(|(i, s)| Some((place(admin.get(i)?), s))));
        j.record.admin = r.admin.filter(|_| !r.undo.is_empty());
      }
      Err(e) => done.failed.extend(admin.iter().map(|i| (place(i), e.clone()))),
    }
  }
  for i in mine {
    run(i, &mut j, &mut done, &mut vec![], false);
  }
  done.size += j.record.size;
  j.record.done = done.count;
  done.undo = !j.record.undo.is_empty() || j.record.admin.is_some();
  if done.undo {
    let _ = j.save();
  } else {
    let _ = std::fs::remove_file(&j.path);
  }
  (done, j.path)
}

fn bring_back(path: &Path) -> (usize, Vec<String>) {
  let Some(mut r) = std::fs::read(path).ok().and_then(|b| serde_json::from_slice::<Record>(&b).ok()) else { return (0, vec!["The backup could not be read".into()]) };
  let (mut done, mut bad) = restore_all(&mut r.undo, &Roots::here());
  if let Some(id) = r.admin.clone() {
    match elevated::undo(&id) {
      Ok(x) => {
        done += x.done;
        bad.extend(x.failed.into_iter().map(|f| f.1));
        r.admin = r.admin.filter(|_| !x.undo.is_empty());
      }
      Err(e) => bad.push(e),
    }
  }
  if r.admin.is_none() && r.undo.is_empty() {
    let _ = std::fs::remove_file(path);
  } else {
    let _ = crate::config::write_whole(path, &serde_json::to_vec(&r).unwrap_or_default());
  }
  (done, bad)
}

impl App {
  pub fn apps_seen(&self) -> bool {
    self.is_open(Panel::Home) && self.tab == Tab::Apps
  }

  pub fn uninstall_app(&mut self, id: String) {
    let name = self.name_of(&id);
    let screen = self.open.as_ref().map(|o| o.screen).unwrap_or_else(|| self.front_screen());
    if !self.uninstall.running() && !self.uninstall.busy {
      self.uninstall.reset();
    }
    self.uninstall.want = Some((id, name));
    self.tab = Tab::Apps;
    if self.is_open(Panel::Home) { self.enter_apps() } else { self.show(Panel::Home, screen, "pill", None) }
  }

  pub fn enter_apps(&mut self) {
    let u = &mut self.uninstall;
    match u.page {
      Page::Left if u.left.items.is_none() => self.look_for_leftovers(),
      Page::List | Page::Ask => self.load_programs(),
      _ => {}
    }
  }

  fn load_programs(&mut self) {
    let u = &mut self.uninstall;
    u.measuring = true;
    let want = u.want.clone();
    let (run, stop) = u.fresh();
    let (post, dir, now) = (self.work.post.clone(), backups(&self.cache), self.now);
    worker("installed", move || {
      let roots = Roots::here();
      let mut list = installed::all(&roots);
      if stop.load(Ordering::Relaxed) {
        return;
      }
      post.send(Msg::Uninstall(Told::List(run, list.clone(), want.map(|w| installed::find(&w.0, &list)))));
      let links = installed::links(&roots, &stop);
      installed::put_used(&mut list, &links);
      post.send(Msg::Uninstall(Told::Used(run, list.clone(), last(&dir, now))));
      let mut sizes = vec![];
      let mut told = Instant::now();
      for p in list.iter().filter(|p| p.shown() && p.size == 0) {
        sizes.push((p.id.clone(), installed::measure(p, &roots, &stop)));
        if stop.load(Ordering::Relaxed) {
          return;
        }
        if told.elapsed() > Duration::from_millis(700) {
          told = Instant::now();
          post.send(Msg::Uninstall(Told::Sizes(run, std::mem::take(&mut sizes))));
        }
      }
      sizes.push(Default::default());
      post.send(Msg::Uninstall(Told::Sizes(run, sizes)));
    });
  }

  fn look_for_leftovers(&mut self) {
    let u = &mut self.uninstall;
    if u.looking {
      return;
    }
    u.looking = true;
    let (run, stop) = u.fresh();
    let (gone, orphans, post) = (u.left.gone.clone(), u.left.orphans, self.work.post.clone());
    worker("leftovers", move || {
      let roots = Roots::here();
      let facts = Facts::read(&roots, &stop);
      let programs = installed::all(&roots);
      let found = if orphans { leftovers::orphans(&programs, &roots, &facts, &stop) } else { leftovers::find(&gone, &programs, &roots, &facts, &stop) };
      if !stop.load(Ordering::Relaxed) {
        post.send(Msg::Uninstall(Told::Left(run, found)));
      }
    });
  }

  pub fn uninstall_act(&mut self, d: Do) {
    let find = self.text(Field::Apps).to_string();
    let u = &mut self.uninstall;
    match d {
      Do::Sort(s) => u.sort = s,
      Do::Pick(id) => match u.picked.iter().position(|p| *p == id) {
        Some(i) => {
          u.picked.remove(i);
        }
        None => u.picked.push(id),
      },
      Do::PickAll => {
        let ids: Vec<String> = u.shown(&find).iter().map(|p| p.id.clone()).collect();
        let all = ids.iter().all(|i| u.picked.contains(i));
        u.picked.retain(|p| !ids.contains(p));
        if !all {
          u.picked.extend(ids);
        }
      }
      Do::Clear => u.picked.clear(),
      Do::One(id) if !u.running() => (u.picked, u.page) = (vec![id], Page::Ask),
      Do::Ask if !u.chosen().is_empty() && !u.running() => u.page = Page::Ask,
      Do::Back => self.back_to_list(),
      Do::Go if u.page == Page::Ask && !u.running() => self.uninstall_picked(),
      Do::Answer(a) => {
        if let Some(t) = &u.answers {
          let _ = t.send(a);
        }
      }
      Do::Stop => {
        u.halt.store(true, Ordering::Relaxed);
        u.queue.iter_mut().filter(|q| q.1 == Fate::Waiting).for_each(|q| q.1 = Fate::Skipped);
      }
      Do::Orphans if !u.running() && !u.busy => {
        (u.page, u.left, u.asking) = (Page::Left, Left { orphans: true, ..Default::default() }, None);
        u.looking = false;
        self.look_for_leftovers();
      }
      Do::Tick(i) if !u.busy => {
        u.asking = None;
        if !u.left.ticked.remove(&i) {
          u.left.ticked.insert(i);
        }
      }
      Do::TickAll if !u.busy => {
        u.asking = None;
        let n = u.left.items.as_ref().map_or(0, Vec::len);
        u.left.ticked = if u.left.ticked.len() == n { Default::default() } else { (0..n).collect() };
      }
      Do::Remove if !u.busy => u.asking = if !u.ticked(false).is_empty() { Some(Group::Sure) } else { (!u.ticked(true).is_empty()).then_some(Group::Saved) },
      Do::Spare if u.asking == Some(Group::Saved) => {
        let saved: Vec<usize> = u.left.items.iter().flatten().enumerate().filter(|(_, x)| x.group == Group::Saved).map(|(i, _)| i).collect();
        u.left.ticked.retain(|i| !saved.contains(i));
        u.asking = None;
        if !u.left.ticked.is_empty() {
          self.remove_ticked();
        }
      }
      Do::Spare => u.asking = None,
      Do::Yes if u.asking == Some(Group::Sure) && !u.ticked(true).is_empty() => u.asking = Some(Group::Saved),
      Do::Yes if u.asking.is_some() && !u.busy => self.remove_ticked(),
      Do::Undo if !u.busy => {
        let Some(l) = u.last.clone() else { return };
        u.busy = true;
        let post = self.work.post.clone();
        worker("undo", move || {
          let (n, bad) = bring_back(&l.path);
          post.send(Msg::Uninstall(Told::Undone(n, bad)));
        });
      }
      _ => {}
    }
  }

  fn back_to_list(&mut self) {
    let u = &mut self.uninstall;
    if u.running() || u.busy {
      return;
    }
    u.reset();
    self.load_programs();
  }

  fn uninstall_picked(&mut self) {
    let u = &mut self.uninstall;
    let picked: Vec<Program> = u.chosen().into_iter().cloned().collect();
    if picked.is_empty() {
      return;
    }
    u.queue = picked.iter().map(|p| (p.clone(), Fate::Waiting)).collect();
    (u.page, u.halt, u.problem) = (Page::Run, Arc::default(), None);
    u.picked.clear();
    u.stop.store(true, Ordering::Relaxed);
    let (tx, answers) = std::sync::mpsc::channel();
    u.answers = Some(tx);
    let (stop, post) = (u.halt.clone(), self.work.post.clone());
    worker("uninstall", move || {
      let roots = Roots::here();
      for (i, p) in picked.iter().enumerate() {
        let say = |f: Fate| post.send(Msg::Uninstall(Told::Fate(i, f)));
        if stop.load(Ordering::Relaxed) {
          say(Fate::Skipped);
          continue;
        }
        if p.broken {
          say(Fate::Broken);
          continue;
        }
        let list = installed::all(&roots);
        let step = |s| say(match s {
          Step::Closing => Fate::Closing,
          Step::StillOpen => Fate::StillOpen,
          Step::Running => Fate::Running,
        });
        say(match uninstaller::run(p, &list, &roots, &Talk { tell: &step, answers: &answers, stop: &stop, show: true }) {
          Ended::Gone => Fate::Gone,
          Ended::Skipped => Fate::Skipped,
          Ended::Failed(e) => Fate::Failed(e),
        });
      }
      post.send(Msg::Uninstall(Told::Ran));
    });
  }

  fn remove_ticked(&mut self) {
    let u = &mut self.uninstall;
    let items: Vec<Item> = u.ticked(false).into_iter().chain(u.ticked(true)).cloned().collect();
    (u.asking, u.busy) = (None, true);
    let leaving: Vec<String> = u.left.gone.iter().map(|g| g.id.clone()).collect();
    let name = if u.left.orphans { "apps that are gone".into() } else { u.left.gone.iter().map(|g| g.name.clone()).collect::<Vec<_>>().join(", ") };
    let (post, dir) = (self.work.post.clone(), backups(&self.cache));
    worker("remove", move || {
      let roots = Roots::here();
      let programs = installed::all(&roots);
      let look = Look { roots: &roots, programs: &programs, leaving: &leaving };
      let (done, path) = clear(items, &name, &look, &dir, &elevated::remove);
      let last = done.undo.then(|| Last { path, name, at: crate::when::now() });
      post.send(Msg::Uninstall(Told::Removed(done, last)));
    });
  }

  fn uninstall_moment(&mut self, icon: char, text: &str, detail: &str, mood: Mood) {
    let act = Act::Many(vec![Act::Tab(Tab::Apps), Act::Open(Panel::Home)]);
    let detail = if self.cfg.private { "" } else { detail };
    self.moment(Moment { key: "uninstall".into(), icon, picture: None, text: text.into(), detail: detail.into(), act: act.clone(), button: Some(("Show".into(), act)), mood, until: Instant::now() + Duration::from_secs(12) });
  }

  pub fn on_uninstall(&mut self, t: Told) -> bool {
    let seen = self.apps_seen();
    let u = &mut self.uninstall;
    match t {
      Told::List(run, ..) | Told::Used(run, ..) | Told::Sizes(run, ..) | Told::Left(run, ..) if run != u.run || u.stop.load(Ordering::Relaxed) => return false,
      Told::List(_, mut list, found) => {
        for p in &mut list {
          if let Some(o) = u.list.iter().flatten().find(|o| o.id == p.id) {
            (p.used, p.size) = (o.used, if p.size == 0 { o.size } else { p.size });
          }
        }
        u.picked.retain(|i| list.iter().any(|p| p.id == *i));
        let about = found.as_ref().and_then(|f| f.as_ref()).and_then(|id| list.iter().find(|p| p.id == *id)).cloned();
        u.list = Some(list);
        if let Some((_, name)) = found.is_some().then(|| u.want.take()).flatten() {
          match about {
            Some(p) if p.shown() => (u.picked, u.page, u.problem) = (vec![p.id], Page::Ask, None),
            Some(p) => u.problem = Some(format!("Luna does not uninstall {}. {}.", p.name, p.stays.unwrap_or("Another app installed it"))),
            None => {
              u.problem = Some(format!("Windows lists no uninstaller for {name}. It may be part of Windows, or an app without an installer."));
            }
          }
          self.set_text(Field::Apps, "");
        }
      }
      Told::Used(_, list, last) => {
        for p in u.list.iter_mut().flatten() {
          p.used = list.iter().find(|n| n.id == p.id).map_or(p.used, |n| n.used);
        }
        u.last = last;
      }
      Told::Sizes(_, sizes) => {
        for p in u.list.iter_mut().flatten() {
          p.size = sizes.iter().find(|s| s.0 == p.id).map_or(p.size, |s| s.1);
        }
        u.measuring = !sizes.last().is_some_and(|s| s.0.is_empty());
      }
      Told::Fate(i, f) => {
        let open = f == Fate::StillOpen;
        let Some(q) = u.queue.get_mut(i) else { return false };
        q.1 = f;
        let name = q.0.name.clone();
        if open && !seen {
          self.uninstall_moment('\u{E7BA}', "An app is still open", &name, Mood::Warn);
        }
      }
      Told::Ran => {
        u.answers = None;
        let gone: Vec<Gone> = u.queue.iter().filter(|q| matches!(q.1, Fate::Gone | Fate::Broken)).map(|q| Gone::from(&q.0)).collect();
        let (n, all) = (u.queue.iter().filter(|q| q.1 == Fate::Gone).count(), u.queue.len());
        if !gone.is_empty() {
          (u.left, u.page, u.looking) = (Left { gone, ..Default::default() }, Page::Left, false);
          if seen {
            self.look_for_leftovers();
          }
        }
        if !seen {
          let text = if n == all { "Uninstalled".to_string() } else { format!("Uninstalled {n} of {all}") };
          let (icon, mood) = if n > 0 { ('\u{E73E}', Mood::Good) } else { ('\u{E783}', Mood::Bad) };
          self.uninstall_moment(icon, &text, "See what was left behind", mood);
        }
        self.reload_apps();
      }
      Told::Left(_, found) => {
        u.looking = false;
        let items = found.unwrap_or_default();
        u.left.ticked = if u.left.orphans { HashSet::new() } else { items.iter().enumerate().filter(|(_, x)| x.group == Group::Sure).map(|(i, _)| i).collect() };
        u.left.items = Some(items);
      }
      Told::Removed(done, last) => {
        let text = if done.count == 1 { "Removed 1 thing".into() } else { format!("Removed {} things", done.count) };
        let bad = done.count == 0;
        (u.busy, u.page, u.done) = (false, Page::Done, Some(done));
        u.last = last.or(u.last.take());
        if !seen {
          self.uninstall_moment(if bad { '\u{E783}' } else { '\u{E73E}' }, if bad { "Nothing was removed" } else { &text }, "", if bad { Mood::Bad } else { Mood::Good });
        }
      }
      Told::Undone(n, bad) => {
        (u.busy, u.last) = (false, None);
        if let Some(d) = &mut u.done {
          (d.undo, d.undone, d.count) = (false, true, n);
          d.failed = bad.iter().map(|b| (b.clone(), String::new())).collect();
        }
        let text = if n == 1 { "Brought back 1 thing".into() } else { format!("Brought back {n} things") };
        self.say(if bad.is_empty() { '\u{E73E}' } else { '\u{E783}' }, &text, bad.first().map(String::as_str).unwrap_or(""), if bad.is_empty() { Mood::Good } else { Mood::Warn });
      }
    }
    true
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::app::{Open, Work};
  use crate::sys::removal_tests::World;
  use crate::sys::roots::Hive;

  fn program(id: &str, name: &str, size: u64) -> Program {
    Program { id: id.into(), key: id.into(), name: name.into(), maker: "Acme".into(), hive: Some(Hive::User), size, ..Default::default() }
  }

  fn app(dir: &Path) -> App {
    let mut a = App::new(Work::quiet(), dir.join("c"), dir.join("d"));
    a.tab = Tab::Apps;
    a.open = Some(Open { panel: Panel::Home, screen: 0, from: "pill".into(), at: None });
    a.uninstall.list = Some(vec![program("a", "Alpha", 10), program("b", "Beta", 30), Program { stays: Some("Other apps need this to run"), ..program("c", "Runtime", 90) }]);
    a.uninstall.run = 5;
    a
  }

  fn item(path: &str, group: Group) -> Item {
    Item { thing: Thing::Folder { path: path.into() }, app: "Alpha".into(), why: "x".into(), size: 5, group, admin: false }
  }

  fn left(a: &mut App, orphans: bool) {
    (a.uninstall.page, a.uninstall.left.orphans) = (Page::Left, orphans);
    a.on_uninstall(Told::Left(5, Some(vec![item(r"C:\sure", Group::Sure), item(r"C:\guess", Group::Guess), item(r"C:\saved", Group::Saved)])));
  }

  #[test]
  fn the_list_sorts_searches_and_picks_only_what_may_go() {
    let dir = tempfile::tempdir().unwrap();
    let mut a = app(dir.path());
    let names = |a: &App, find: &str| a.uninstall.shown(find).iter().map(|p| p.name.clone()).collect::<Vec<_>>();
    assert_eq!(names(&a, ""), ["Beta", "Alpha"]);
    assert_eq!(names(&a, " ALP"), ["Alpha"]);
    assert_eq!(names(&a, "acme").len(), 2);
    let list = a.uninstall.list.as_mut().unwrap();
    (list[0].used, list[0].at, list[1].at) = (50, 9, 2);
    a.act(Act::Uninstall(Do::Sort(Sort::Date)));
    assert_eq!(names(&a, ""), ["Alpha", "Beta"]);
    a.act(Act::Uninstall(Do::Sort(Sort::Used)));
    assert_eq!(names(&a, ""), ["Beta", "Alpha"]);
    for id in ["b", "a", "c", "c", "c"] {
      a.act(Act::Uninstall(Do::Pick(id.into())));
    }
    assert_eq!(a.uninstall.chosen().iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), ["b", "a"]);
    a.act(Act::Uninstall(Do::Go));
    assert!(a.uninstall.queue.is_empty(), "nothing starts without the question");
    a.act(Act::Uninstall(Do::Ask));
    assert_eq!(a.uninstall.page, Page::Ask);
    a.act(Act::Tab(Tab::Now));
    assert!(a.uninstall.page == Page::List && a.uninstall.stop.load(Ordering::Relaxed));
    assert!(!a.on_uninstall(Told::Sizes(5, vec![("a".into(), 9)])), "a scan that was cancelled says nothing");
  }

  #[test]
  fn select_all_covers_what_is_shown_and_a_second_press_clears_it() {
    let dir = tempfile::tempdir().unwrap();
    let mut a = app(dir.path());
    a.act(Act::Uninstall(Do::PickAll));
    assert_eq!(a.uninstall.chosen().len(), 2);
    a.act(Act::Uninstall(Do::PickAll));
    assert!(a.uninstall.picked.is_empty());
    left(&mut a, true);
    a.act(Act::Uninstall(Do::TickAll));
    assert_eq!(a.uninstall.left.ticked.len(), 3);
    a.act(Act::Uninstall(Do::Remove));
    a.act(Act::Uninstall(Do::Yes));
    assert_eq!(a.uninstall.asking, Some(Group::Saved), "saved data is still asked about");
    a.act(Act::Uninstall(Do::TickAll));
    assert!(a.uninstall.left.ticked.is_empty() && a.uninstall.asking.is_none());
  }

  #[test]
  fn guesses_start_unticked_and_saved_data_is_asked_about_twice() {
    let dir = tempfile::tempdir().unwrap();
    let mut a = app(dir.path());
    left(&mut a, true);
    assert!(a.uninstall.left.ticked.is_empty());
    a.act(Act::Uninstall(Do::Remove));
    assert_eq!(a.uninstall.asking, None);
    left(&mut a, false);
    assert_eq!(a.uninstall.left.ticked, HashSet::from([0]));
    a.act(Act::Uninstall(Do::Yes));
    assert!(!a.uninstall.busy, "yes needs a question first");
    a.act(Act::Uninstall(Do::Tick(2)));
    a.act(Act::Uninstall(Do::Remove));
    assert_eq!(a.uninstall.asking, Some(Group::Sure));
    a.act(Act::Uninstall(Do::Yes));
    assert!(a.uninstall.asking == Some(Group::Saved) && !a.uninstall.busy);
    a.act(Act::Uninstall(Do::Tick(1)));
    assert_eq!(a.uninstall.asking, None, "a changed list is asked about again");
    a.uninstall.left.ticked = HashSet::from([2]);
    a.act(Act::Uninstall(Do::Remove));
    assert_eq!(a.uninstall.asking, Some(Group::Saved));
    a.act(Act::Uninstall(Do::Spare));
    assert!(a.uninstall.left.ticked.is_empty() && !a.uninstall.busy);
    a.act(Act::Uninstall(Do::Tick(1)));
    a.act(Act::Uninstall(Do::Remove));
    a.act(Act::Tab(Tab::Now));
    assert_eq!(a.uninstall.asking, None);
  }

  #[test]
  fn a_run_survives_a_closed_panel_and_looks_for_leftovers_when_seen() {
    let dir = tempfile::tempdir().unwrap();
    let mut a = app(dir.path());
    a.uninstall.queue = vec![(program("a", "Alpha", 1), Fate::Running), (program("b", "Beta", 1), Fate::Waiting)];
    a.uninstall.page = Page::Run;
    a.act(Act::Tab(Tab::Now));
    assert_eq!(a.uninstall.page, Page::Run);
    a.act(Act::Uninstall(Do::One("b".into())));
    assert_eq!(a.uninstall.page, Page::Run);
    a.on_uninstall(Told::Fate(0, Fate::StillOpen));
    assert!(a.moments.iter().any(|m| m.key == "uninstall" && m.detail == "Alpha"));
    a.on_uninstall(Told::Fate(0, Fate::Gone));
    a.act(Act::Uninstall(Do::Stop));
    assert_eq!(a.uninstall.queue[1].1, Fate::Skipped);
    a.on_uninstall(Told::Ran);
    assert!(a.uninstall.page == Page::Left && !a.uninstall.looking && a.uninstall.left.gone.len() == 1);
    assert!(a.moments.iter().any(|m| m.key == "uninstall" && m.text == "Uninstalled 1 of 2"));
    a.act(Act::Tab(Tab::Apps));
    assert!(a.uninstall.looking);
    a.act(Act::Tab(Tab::Now));
    assert!(!a.uninstall.looking && a.uninstall.stop.load(Ordering::Relaxed));
  }

  #[test]
  fn start_asks_about_the_app_it_was_told_or_says_why_not() {
    let dir = tempfile::tempdir().unwrap();
    let mut a = app(dir.path());
    let list = a.uninstall.list.clone().unwrap();
    for (found, page, problem) in [(Some("a"), Page::Ask, false), (Some("c"), Page::List, true), (None, Page::List, true)] {
      (a.uninstall.page, a.uninstall.problem, a.uninstall.want) = (Page::List, None, Some(("x".into(), "Thing".into())));
      a.on_uninstall(Told::List(5, list.clone(), Some(found.map(str::to_string))));
      assert_eq!((a.uninstall.page, a.uninstall.problem.is_some()), (page, problem));
    }
  }

  #[test]
  fn uninstall_in_start_opens_the_list_and_drops_an_old_page() {
    let dir = tempfile::tempdir().unwrap();
    let mut a = app(dir.path());
    left(&mut a, false);
    (a.tab, a.open) = (Tab::Now, Some(Open { panel: Panel::Start, screen: 3, from: "start".into(), at: None }));
    a.act(Act::AppUninstall("Some.App!x".into()));
    let u = &a.uninstall;
    assert!(a.apps_seen() && u.page == Page::List && u.left.items.is_none() && u.want.as_ref().is_some_and(|w| w.0 == "Some.App!x"));
    assert_eq!(a.open.as_ref().unwrap().screen, 3);
    a.uninstall.stop.store(true, Ordering::Relaxed);
  }

  #[test]
  fn clearing_splits_off_what_needs_an_administrator_and_undo_has_both() {
    let w = World::new();
    w.file(r"%L\Foo\a.log", "12345");
    let look = Look { roots: &w.roots, programs: &[], leaving: &[] };
    let task = Item { thing: Thing::Service { name: "Gone".into() }, admin: true, ..item("", Group::Sure) };
    let items = vec![item(&w.at(r"%L\Foo"), Group::Sure), item(&w.at("Windows"), Group::Guess), task];
    let dir = w.root.join("backups");
    let asked = std::cell::RefCell::new(vec![]);
    let admin = |_: &str, _: &[String], things: Vec<Thing>, _: &Path| {
      asked.borrow_mut().extend(things);
      Ok(Record { done: 1, size: 7, admin: Some("00112233445566aa".into()), undo: vec![crate::sys::remove::Undo::Task { path: "x".into(), xml: String::new() }], ..Default::default() })
    };
    let (d, path) = clear(items.clone(), "Foo", &look, &dir, &admin);
    assert_eq!((d.count, d.size, d.undo, d.failed.len()), (2, 12, true, 1));
    assert_eq!(asked.borrow().as_slice(), [Thing::Service { name: "Gone".into() }]);
    let l = last(&dir, crate::when::now()).unwrap();
    assert_eq!((l.path, l.name.as_str()), (path, "Foo"));
    let no = |_: &str, _: &[String], _: Vec<Thing>, _: &Path| Err("You did not allow it".to_string());
    let (d, path) = clear(items[2..].to_vec(), "Foo", &look, &dir, &no);
    assert!(d.count == 0 && !d.undo && d.failed[0].1 == "You did not allow it" && !path.exists());
    assert_eq!(last(&dir, crate::when::now() + LONG_AGO), None);
  }
}
