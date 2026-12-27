use super::engine::{self, Hooks, Step, Why};
use super::fresh::{self, What};
use super::{bin, names, paths};
use crate::canvas::{pcw, wide};
use std::collections::HashMap;
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVE_FILE_FLAGS};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
  Copy,
  Move,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Job {
  Put(Kind, Vec<PathBuf>, PathBuf),
  Bin(Vec<PathBuf>),
  Erase(Vec<PathBuf>),
  Rename(PathBuf, String),
  NewFolder(PathBuf, String),
  NewFile(PathBuf, String, What),
  Names(Vec<Pair>),
  Restore(Vec<Pair>),
  Clear(Vec<Pair>),
  Pack(Vec<PathBuf>, PathBuf),
  Unpack(PathBuf, Vec<String>, PathBuf),
  Lend(PathBuf, Vec<String>, bool),
  Undo(Record),
  Redo(Record),
}

pub type Pair = (PathBuf, PathBuf);

#[derive(Clone, Debug, PartialEq)]
pub enum Record {
  Put { kind: Kind, pairs: Vec<Pair>, swapped: Vec<Pair>, emptied: Vec<PathBuf> },
  Bin(Vec<Pair>),
  Rename(PathBuf, PathBuf),
  New(PathBuf),
  File(PathBuf, Option<PathBuf>),
  Names(names::Groups),
  Back(Vec<Pair>, Vec<Pair>),
  Made(std::boxed::Box<Job>, PathBuf),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Choice {
  Replace,
  Skip,
  Both,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Side {
  pub path: PathBuf,
  pub size: u64,
  pub when: i64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Clash {
  pub new: Side,
  pub old: Side,
  pub merge: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Miss {
  pub path: PathBuf,
  pub why: Why,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Report {
  pub record: Option<Record>,
  pub misses: Vec<Miss>,
  pub made: Vec<PathBuf>,
  pub stopped: bool,
  pub again: Option<Job>,
}

pub type Ask<'a> = &'a mut dyn FnMut(&Clash) -> Option<(Choice, bool)>;

fn count(n: usize) -> String {
  if n == 1 { "1 item".into() } else { format!("{n} items") }
}

impl Record {
  pub fn words(&self) -> String {
    match self {
      Record::Put { kind: Kind::Copy, pairs, .. } => format!("copy {}", count(pairs.len())),
      Record::Put { kind: Kind::Move, pairs, .. } => format!("move {}", count(pairs.len())),
      Record::Bin(l) => format!("delete {}", count(l.len())),
      Record::Rename(..) => "rename".into(),
      Record::New(_) => "new folder".into(),
      Record::File(..) => "new file".into(),
      Record::Names(g) => format!("rename {}", count(names::count(g))),
      Record::Back(l, _) => format!("restore {}", count(l.len())),
      Record::Made(j, _) => if matches!(**j, Job::Pack(..)) { "compress" } else { "extract" }.into(),
    }
  }

  pub fn touches(&self) -> Vec<PathBuf> {
    match self {
      Record::Put { pairs, .. } => pairs.iter().flat_map(|(a, b)| [a.clone(), b.clone()]).collect(),
      Record::Bin(l) => l.iter().map(|p| p.0.clone()).collect(),
      Record::Rename(a, b) => vec![a.clone(), b.clone()],
      Record::New(a) | Record::File(a, _) | Record::Made(_, a) => vec![a.clone()],
      Record::Names(g) => g.iter().flatten().flat_map(|(a, b)| [a.clone(), b.clone()]).collect(),
      Record::Back(l, _) => l.iter().map(|p| p.0.clone()).collect(),
    }
  }

  pub fn folders(&self) -> Vec<PathBuf> {
    let up = |p: &PathBuf| p.parent().map(Path::to_path_buf);
    match self {
      Record::Put { pairs, .. } => pairs.iter().flat_map(|(a, b)| [up(a), up(b)]).flatten().collect(),
      Record::Bin(l) | Record::Back(l, _) => l.iter().filter_map(|p| up(&p.0)).collect(),
      Record::Names(g) => {
        let mut l: Vec<PathBuf> = g.iter().filter_map(|g| up(&g[0].0)).collect();
        l.dedup();
        l
      }
      Record::Rename(a, _) | Record::New(a) | Record::File(a, _) | Record::Made(_, a) => up(a).into_iter().collect(),
    }
  }
}

impl Job {
  pub fn doing(&self) -> String {
    match self {
      Job::Put(Kind::Copy, l, to) => format!("Copying {} to {}", count(l.len()), paths::name(to)),
      Job::Put(Kind::Move, l, to) => format!("Moving {} to {}", count(l.len()), paths::name(to)),
      Job::Bin(l) => format!("Moving {} to the Recycle Bin", count(l.len())),
      Job::Erase(l) => format!("Deleting {}", count(l.len())),
      Job::Rename(..) => "Renaming".into(),
      Job::NewFolder(..) => "Making a folder".into(),
      Job::NewFile(..) => "Making a file".into(),
      Job::Names(l) => format!("Renaming {}", count(l.len())),
      Job::Restore(l) => format!("Restoring {}", count(l.len())),
      Job::Clear(l) => format!("Deleting {} for good", count(l.len())),
      Job::Pack(l, _) => format!("Compressing {}", count(l.len())),
      Job::Unpack(f, ..) => format!("Extracting {}", paths::name(f)),
      Job::Lend(f, l, _) => format!("Getting {} out of {}", count(l.len()), paths::name(f)),
      Job::Undo(r) => format!("Undoing {}", r.words()),
      Job::Redo(r) => format!("Doing {} again", r.words()),
    }
  }

  pub fn failed(&self) -> &'static str {
    match self {
      Job::Put(Kind::Copy, ..) => "copied",
      Job::Put(Kind::Move, ..) => "moved",
      Job::Bin(_) | Job::Erase(_) | Job::Clear(_) => "deleted",
      Job::Rename(..) | Job::Names(_) => "renamed",
      Job::Restore(_) => "restored",
      Job::NewFolder(..) | Job::NewFile(..) => "made",
      Job::Pack(..) => "compressed",
      Job::Unpack(..) => "extracted",
      Job::Lend(_, _, true) => "opened",
      Job::Lend(..) => "copied",
      Job::Undo(_) => "undone",
      Job::Redo(_) => "done again",
    }
  }
}

pub(super) fn there(path: &Path) -> Option<std::fs::Metadata> {
  paths::whole(path).symlink_metadata().ok()
}

pub(super) fn plain_folder(m: &std::fs::Metadata) -> bool {
  m.is_dir() && !m.file_type().is_symlink()
}

pub(super) fn side(path: &Path, m: &std::fs::Metadata) -> Side {
  Side { path: path.into(), size: m.len(), when: m.last_write_time() as i64 }
}

enum Todo {
  Put(PathBuf, PathBuf, String, bool),
  Empty(PathBuf),
}

struct Planner<'a> {
  kind: Kind,
  ask: Ask<'a>,
  always: [Option<Choice>; 2],
  todo: Vec<Todo>,
  misses: Vec<Miss>,
}

impl Planner<'_> {
  fn add(&mut self, from: &Path, dir: &Path, name: &str) -> bool {
    let to = dir.join(name);
    let Some(source) = there(from) else {
      self.misses.push(Miss { path: from.into(), why: Why::Gone });
      return true;
    };
    if plain_folder(&source) && paths::into_itself(from, dir) {
      self.misses.push(Miss { path: from.into(), why: Why::Inside });
      return true;
    }
    let taken = |n: &str| there(&dir.join(n)).is_some();
    let Some(old) = there(&to) else {
      self.todo.push(Todo::Put(from.into(), dir.into(), name.into(), false));
      return true;
    };
    if self.is_same(from, &to) {
      if self.kind == Kind::Copy {
        self.todo.push(Todo::Put(from.into(), dir.into(), paths::free_name(name, source.is_dir(), true, taken), false));
      }
      return true;
    }
    let merge = plain_folder(&source) && plain_folder(&old);
    if !merge && plain_folder(&old) && paths::holds(&to, from) {
      self.misses.push(Miss { path: from.into(), why: Why::Inside });
      return true;
    }
    let choice = match self.always[merge as usize] {
      Some(c) => c,
      None => {
        let Some((c, all)) = (self.ask)(&Clash { new: side(from, &source), old: side(&to, &old), merge }) else { return false };
        if all {
          self.always[merge as usize] = Some(c);
        }
        c
      }
    };
    match choice {
      Choice::Skip => {}
      Choice::Both => self.todo.push(Todo::Put(from.into(), dir.into(), paths::free_name(name, source.is_dir(), false, taken), false)),
      Choice::Replace if merge => {
        let Ok(inside) = std::fs::read_dir(paths::whole(from)) else {
          self.misses.push(Miss { path: from.into(), why: Why::Denied });
          return true;
        };
        for e in inside.flatten() {
          if !self.add(&from.join(e.file_name()), &to, &e.file_name().to_string_lossy()) {
            return false;
          }
        }
        if self.kind == Kind::Move {
          self.todo.push(Todo::Empty(from.into()));
        }
      }
      Choice::Replace => self.todo.push(Todo::Put(from.into(), dir.into(), name.into(), true)),
    }
    true
  }

  fn is_same(&self, a: &Path, b: &Path) -> bool {
    let up = |p: &Path| p.parent().and_then(paths::real);
    paths::same(a, b) || a.file_name().zip(b.file_name()).is_some_and(|(x, y)| x.to_string_lossy().to_lowercase() == y.to_string_lossy().to_lowercase()) && up(a).is_some() && up(a) == up(b)
  }
}

fn put(kind: Kind, list: &[(PathBuf, PathBuf, String)], ask: Ask, hooks: &Hooks) -> Report {
  let mut p = Planner { kind, ask, always: [None; 2], todo: vec![], misses: vec![] };
  for (from, dir, name) in list {
    if from.file_name().is_none() {
      p.misses.push(Miss { path: from.clone(), why: Why::Inside });
    } else if !p.add(from, dir, name) {
      return Report { stopped: true, ..Default::default() };
    }
  }
  let mut r = Report { misses: p.misses, ..Default::default() };
  let old: Vec<PathBuf> = p.todo.iter().filter_map(|t| if let Todo::Put(_, dir, name, true) = t { Some(dir.join(name)) } else { None }).collect();
  let mut swapped: Vec<Pair> = vec![];
  let mut held: HashMap<PathBuf, Why> = HashMap::new();
  if !old.is_empty() {
    for (path, done) in old.iter().zip(to_bin(&old, hooks)) {
      match done {
        Ok(bin) => swapped.push((path.clone(), bin)),
        Err(why) => _ = held.insert(path.clone(), why),
      }
    }
  }
  let (mut steps, mut from) = (vec![], vec![]);
  for t in &p.todo {
    if let Todo::Put(f, dir, name, _) = t {
      if let Some(why) = held.get(&dir.join(name)) {
        r.misses.push(Miss { path: f.clone(), why: *why });
        continue;
      }
      from.push(f.clone());
      steps.push(if kind == Kind::Copy { Step::Copy(f.clone(), dir.clone(), name.clone()) } else { Step::Move(f.clone(), dir.clone(), name.clone()) });
    }
  }
  let ran = if steps.is_empty() { engine::Ran { done: vec![], inner: vec![] } } else { engine::run(&steps, hooks) };
  let mut pairs = vec![];
  for (n, (f, done)) in from.iter().zip(&ran.done).enumerate() {
    let (Step::Copy(_, dir, name) | Step::Move(_, dir, name)) = &steps[n] else { continue };
    let to = match done {
      Ok(p) if !p.as_os_str().is_empty() => paths::plain(p),
      _ => dir.join(name),
    };
    let half: Vec<_> = ran.inner.iter().filter(|i| i.0 == n && !paths::same(&i.1, f)).collect();
    let why = done.as_ref().err().map(|c| Why::from(*c)).or_else(|| half.first().map(|h| Why::from(h.2)));
    let left = kind == Kind::Move && there(f).is_some();
    let arrived = there(&to).is_some();
    if arrived && (done.is_ok() || !half.is_empty()) {
      pairs.push((f.clone(), to.clone()));
      r.made.push(to.clone());
    }
    match why {
      Some(w) => {
        r.stopped |= w == Why::Stopped;
        r.misses.push(Miss { path: half.first().map_or(f.clone(), |h| h.1.clone()), why: w });
      }
      None if left => r.misses.push(Miss { path: f.clone(), why: Why::InUse }),
      None => {}
    }
    if !arrived {
      if let Some(i) = swapped.iter().position(|s| paths::same(&s.0, &dir.join(name))) {
        if from_bin(&swapped[i].0, &swapped[i].1).is_ok() {
          swapped.remove(i);
        }
      }
    }
  }
  let mut emptied = vec![];
  for t in &p.todo {
    if let Todo::Empty(d) = t {
      if std::fs::remove_dir(paths::whole(d)).is_ok() {
        emptied.push(d.clone());
      }
    }
  }
  if !pairs.is_empty() || !swapped.is_empty() || !emptied.is_empty() {
    r.record = Some(Record::Put { kind, pairs, swapped, emptied });
  }
  r
}

pub(super) fn to_bin(list: &[PathBuf], hooks: &Hooks) -> Vec<Result<PathBuf, Why>> {
  let mut each: HashMap<String, u64> = HashMap::new();
  let sizes: Vec<(String, u64)> = list.iter().map(|p| (super::drives::drive_of(p).unwrap_or_default(), there(p).map_or(0, |m| if plain_folder(&m) { crate::sys::clean::weigh(p, &hooks.stop) } else { m.len() }))).collect();
  sizes.iter().for_each(|(d, s)| *each.entry(d.clone()).or_default() += s);
  let fits: HashMap<String, bool> = each.iter().map(|(d, s)| (d.clone(), d.len() == 3 && crate::sys::clean::room(Path::new(d), *s).is_ok())).collect();
  let able: Vec<usize> = (0..list.len()).filter(|i| fits[&sizes[*i].0]).collect();
  let steps: Vec<Step> = able.iter().map(|i| Step::Bin(list[*i].clone())).collect();
  let mut out: Vec<Result<PathBuf, Why>> = vec![Err(Why::NoBin); list.len()];
  if steps.is_empty() {
    return out;
  }
  let ran = engine::run(&steps, hooks);
  for (n, (i, done)) in able.iter().zip(ran.done).enumerate() {
    out[*i] = match done {
      Ok(p) => Ok(p),
      Err(c) => {
        let why = ran.inner.iter().find(|x| x.0 == n).map_or(Why::from(c), |x| Why::from(x.2));
        Err(if why == Why::Stopped && !hooks.stop.load(std::sync::atomic::Ordering::Relaxed) { Why::NoBin } else { why })
      }
    };
  }
  out
}

pub(super) fn move_free(from: &Path, to: &Path) -> Result<(), Why> {
  let (a, b) = (wide(&paths::whole(from).to_string_lossy()), wide(&paths::whole(to).to_string_lossy()));
  unsafe { MoveFileExW(pcw(&a), pcw(&b), MOVE_FILE_FLAGS(0)) }.map_err(|e| Why::from(e.code().0 as u32))
}

pub(super) fn from_bin(path: &Path, bin: &Path) -> Result<(), Why> {
  if there(path).is_some() {
    return Err(Why::Taken);
  }
  if let Some(up) = path.parent() {
    std::fs::create_dir_all(paths::whole(up)).map_err(|_| Why::Denied)?;
  }
  move_free(bin, path)?;
  if let Some(rest) = bin.file_name().and_then(|n| n.to_str()).and_then(|n| n.strip_prefix("$R")) {
    let _ = std::fs::remove_file(bin.with_file_name(format!("$I{rest}")));
  }
  Ok(())
}

fn delete(list: &[PathBuf], hooks: &Hooks) -> Report {
  let mut r = Report::default();
  let mut pairs = vec![];
  for (p, done) in list.iter().zip(to_bin(list, hooks)) {
    match done {
      Ok(b) => pairs.push((p.clone(), b)),
      Err(why) => {
        r.stopped |= why == Why::Stopped;
        r.misses.push(Miss { path: p.clone(), why });
      }
    }
  }
  r.record = (!pairs.is_empty()).then_some(Record::Bin(pairs));
  r
}

fn rename(from: &Path, name: &str, hooks: &Hooks) -> Report {
  let miss = |why| Report { misses: vec![Miss { path: from.into(), why }], ..Default::default() };
  let to = from.with_file_name(name);
  let own = paths::same(from, &to);
  if from.file_name().is_some_and(|n| n == name) {
    return Report::default();
  }
  if there(&to).is_some() && !own {
    return miss(Why::Taken);
  }
  if own && !hooks.admin {
    return match move_free(from, &to) {
      Ok(()) => Report { record: Some(Record::Rename(from.into(), to.clone())), made: vec![to], ..Default::default() },
      Err(why) => miss(why),
    };
  }
  match engine::run(&[Step::Rename(from.into(), name.into())], hooks).done.remove(0) {
    Ok(p) => {
      let to = if p.as_os_str().is_empty() { to } else { paths::plain(&p) };
      Report { record: Some(Record::Rename(from.into(), to.clone())), made: vec![to], ..Default::default() }
    }
    Err(c) => miss(Why::from(c)),
  }
}

fn new_folder(dir: &Path, name: &str, hooks: &Hooks) -> Report {
  let name = paths::free_name(name, true, false, |n| there(&dir.join(n)).is_some());
  match engine::run(&[Step::New(dir.into(), name.clone())], hooks).done.remove(0) {
    Ok(p) => {
      let to = if p.as_os_str().is_empty() { dir.join(name) } else { paths::plain(&p) };
      Report { record: Some(Record::New(to.clone())), made: vec![to], ..Default::default() }
    }
    Err(c) => Report { misses: vec![Miss { path: dir.join(name), why: Why::from(c) }], ..Default::default() },
  }
}

fn undo(r: &Record, hooks: &Hooks) -> Report {
  let mut out = Report::default();
  let mut misses: Vec<Miss> = vec![];
  let mut miss = |path: &Path, why| misses.push(Miss { path: path.into(), why });
  match r {
    Record::Put { kind, pairs, swapped, emptied } => {
      if *kind == Kind::Copy {
        let here: Vec<PathBuf> = pairs.iter().map(|p| p.1.clone()).filter(|p| there(p).is_some()).collect();
        if !here.is_empty() {
          for (p, done) in here.iter().zip(to_bin(&here, hooks)) {
            if let Err(why) = done {
              miss(p, why);
            }
          }
        }
      } else {
        emptied.iter().rev().for_each(|d| _ = std::fs::create_dir_all(paths::whole(d)));
        let mut steps = vec![];
        for (from, to) in pairs {
          let (Some(dir), Some(name)) = (from.parent(), from.file_name()) else { continue };
          if there(from).is_some() {
            miss(to, Why::Taken);
          } else {
            let _ = std::fs::create_dir_all(paths::whole(dir));
            steps.push(Step::Move(to.clone(), dir.into(), name.to_string_lossy().into_owned()));
          }
        }
        if !steps.is_empty() {
          for (s, done) in steps.iter().zip(engine::run(&steps, hooks).done) {
            if let (Step::Move(p, ..), Err(c)) = (s, done) {
              miss(p, Why::from(c));
            }
          }
        }
        out.made = pairs.iter().map(|p| p.0.clone()).collect();
      }
      for (path, bin) in swapped {
        if let Err(why) = from_bin(path, bin) {
          miss(path, why);
        }
      }
    }
    Record::Bin(l) => {
      for (path, bin) in l {
        match from_bin(path, bin) {
          Ok(()) => out.made.push(path.clone()),
          Err(why) => miss(path, why),
        }
      }
    }
    Record::Rename(a, b) => {
      let done = rename(b, &a.file_name().unwrap_or_default().to_string_lossy(), hooks);
      (misses, out.made) = (done.misses, done.made);
    }
    Record::New(p) | Record::Made(_, p) if there(p).is_some() => misses = delete(std::slice::from_ref(p), hooks).misses,
    Record::New(_) | Record::Made(..) => {}
    Record::File(p, _) => {
      let r = if there(p).is_some() { delete(std::slice::from_ref(p), hooks) } else { Report::default() };
      let kept = if let Some(Record::Bin(l)) = r.record { l.into_iter().next().map(|x| x.1) } else { None };
      (misses, out.record) = (r.misses, Some(Record::File(p.clone(), kept)));
    }
    Record::Names(g) => return names::play(&names::turned(g), hooks),
    Record::Back(l, swapped) => {
      let list: Vec<PathBuf> = l.iter().map(|p| p.0.clone()).collect();
      misses = delete(&list, hooks).misses;
      for (path, bin) in swapped {
        if let Err(why) = from_bin(path, bin) {
          misses.push(Miss { path: path.clone(), why });
        }
      }
    }
  }
  Report { misses, ..out }
}

fn redo(r: &Record, ask: Ask, hooks: &Hooks) -> Report {
  match r {
    Record::Put { kind, pairs, .. } => {
      let list: Vec<_> = pairs.iter().filter_map(|(a, b)| Some((a.clone(), b.parent()?.to_path_buf(), b.file_name()?.to_string_lossy().into_owned()))).collect();
      put(*kind, &list, ask, hooks)
    }
    Record::Bin(l) => delete(&l.iter().map(|p| p.0.clone()).collect::<Vec<_>>(), hooks),
    Record::Rename(a, b) => rename(a, &b.file_name().unwrap_or_default().to_string_lossy(), hooks),
    Record::Made(j, _) => run(j, ask, hooks),
    Record::New(p) => new_folder(p.parent().unwrap_or(p), &paths::name(p), hooks),
    Record::Names(g) => names::play(g, hooks),
    Record::Back(..) => Report::default(),
    Record::File(p, kept) => match kept.as_ref().map_or(Err(Why::Gone), |b| from_bin(p, b)) {
      Ok(()) => Report { record: Some(Record::File(p.clone(), None)), made: vec![p.clone()], ..Default::default() },
      Err(why) => Report { misses: vec![Miss { path: p.clone(), why }], ..Default::default() },
    },
  }
}

pub fn left(job: &Job, at: &[PathBuf]) -> Option<Job> {
  let of = |l: &[PathBuf]| l.iter().filter(|p| at.iter().any(|d| paths::holds(p, d))).cloned().collect::<Vec<_>>();
  match job {
    Job::Put(k, l, to) => Some(Job::Put(*k, of(l), to.clone())),
    Job::Bin(l) => Some(Job::Bin(of(l))),
    Job::Erase(l) => Some(Job::Erase(of(l))),
    Job::Rename(..) | Job::NewFolder(..) | Job::NewFile(..) => Some(job.clone()),
    Job::Names(_) | Job::Restore(_) | Job::Clear(_) | Job::Pack(..) | Job::Unpack(..) | Job::Lend(..) | Job::Undo(_) | Job::Redo(_) => None,
  }
}

pub fn run(job: &Job, ask: Ask, hooks: &Hooks) -> Report {
  let mut r = match job {
    Job::Put(kind, from, to) => {
      let list: Vec<_> = from.iter().map(|f| (f.clone(), to.clone(), paths::name(f))).collect();
      put(*kind, &list, ask, hooks)
    }
    Job::Bin(l) => delete(l, hooks),
    Job::Erase(l) => {
      let ran = engine::run(&l.iter().map(|p| Step::Erase(p.clone())).collect::<Vec<_>>(), hooks);
      let misses = l.iter().zip(&ran.done).filter_map(|(p, d)| Some(Miss { path: p.clone(), why: Why::from(*d.as_ref().err()?) })).chain(ran.inner.iter().map(|i| Miss { path: i.1.clone(), why: Why::from(i.2) })).collect();
      Report { misses, ..Default::default() }
    }
    Job::Rename(p, name) => rename(p, name, hooks),
    Job::NewFolder(dir, name) => new_folder(dir, name, hooks),
    Job::NewFile(dir, name, what) => fresh::make(dir, name, what, hooks),
    Job::Names(l) => names::rename(l, hooks),
    Job::Restore(l) => bin::restore(l, ask, hooks),
    Job::Clear(l) => bin::erase(l, hooks),
    Job::Pack(l, to) => super::archive::pack(job, l, to, hooks),
    Job::Unpack(file, picks, to) => super::archive::unpack(job, file, picks, to, hooks),
    Job::Lend(file, picks, open) => super::archive::lend(file, picks, *open, hooks),
    Job::Undo(r) => undo(r, hooks),
    Job::Redo(r) => redo(r, ask, hooks),
  };
  let mut seen = std::collections::HashSet::new();
  r.misses.retain(|m| seen.insert(m.path.clone()));
  r.stopped |= hooks.stop.load(std::sync::atomic::Ordering::Relaxed);
  let denied: Vec<PathBuf> = r.misses.iter().filter(|m| m.why == Why::Denied).map(|m| m.path.clone()).collect();
  if !denied.is_empty() && !hooks.admin {
    r.again = match job {
      Job::Names(l) => {
        let left: std::collections::HashSet<&PathBuf> = r.misses.iter().filter(|m| matches!(m.why, Why::Denied | Why::Swap)).map(|m| &m.path).collect();
        Some(Job::Names(l.iter().filter(|p| left.contains(&p.0)).cloned().collect()))
      }
      Job::Restore(l) => Some(Job::Restore(l.iter().filter(|p| denied.contains(&&p.0)).cloned().collect())),
      Job::Pack(_, to) | Job::Unpack(_, _, to) if r.record.is_none() && denied.iter().any(|d| paths::same(d, to)) => Some(job.clone()),
      _ => left(job, &denied),
    };
  }
  r
}

#[derive(Default)]
pub struct History {
  pub undo: Vec<Record>,
  pub redo: Vec<Record>,
}

const REMEMBERED: usize = 100;

impl History {
  pub fn done(&mut self, job: &Job, report: &Report) {
    match job {
      Job::Undo(Record::Back(..)) => {}
      Job::Undo(Record::Names(all)) => {
        let undone = if let Some(Record::Names(g)) = &report.record { names::turned(g) } else { vec![] };
        let done: std::collections::HashSet<&PathBuf> = undone.iter().map(|g| &g[0].0).collect();
        let left: names::Groups = all.iter().filter(|g| !done.contains(&g[0].0)).cloned().collect();
        self.undo.extend((!left.is_empty()).then_some(Record::Names(left)));
        self.redo.extend((!undone.is_empty()).then_some(Record::Names(undone)));
      }
      Job::Undo(r) => self.redo.push(report.record.as_ref().filter(|x| matches!(x, Record::File(..))).unwrap_or(r).clone()),
      Job::Redo(_) => self.undo.extend(report.record.clone()),
      _ => {
        if let Some(r) = &report.record {
          self.undo.push(r.clone());
          self.redo.clear();
        }
      }
    }
    let extra = self.undo.len().saturating_sub(REMEMBERED);
    self.undo.drain(..extra);
  }
}

#[cfg(test)]
pub mod tests {
  use super::*;
  use crate::sys::clean::tests::junction;

  pub fn empty_bin_of(dir: &Path) {
    let mine = format!("{}\\", dir.display()).to_lowercase();
    assert!(mine.contains("\\luna-ops"));
    let bins = std::fs::read_dir(format!("{}\\$Recycle.Bin", &mine[..2])).into_iter().flatten().flatten();
    for note in bins.filter_map(|b| std::fs::read_dir(b.path()).ok()).flatten().flatten().map(|e| e.path()) {
      let Some(rest) = note.file_name().and_then(|n| n.to_str()).and_then(|n| n.strip_prefix("$I")) else { continue };
      let from = std::fs::read(&note).unwrap_or_default().get(28..).map(|b| b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect::<Vec<_>>());
      if from.is_some_and(|f| String::from_utf16_lossy(&f).to_lowercase().starts_with(&mine)) {
        let held = note.with_file_name(format!("$R{rest}"));
        let _ = std::fs::remove_file(&held).or_else(|_| std::fs::remove_dir_all(&held));
        let _ = std::fs::remove_file(&note);
      }
    }
  }

  struct Box {
    _dir: tempfile::TempDir,
    r: PathBuf,
  }

  impl Drop for Box {
    fn drop(&mut self) {
      empty_bin_of(&self.r);
    }
  }

  impl Box {
    fn new(files: &[(&str, &str)]) -> Box {
      crate::sys::com_ui();
      let dir = tempfile::Builder::new().prefix("luna-ops").tempdir().unwrap();
      let r = paths::plain(&std::fs::canonicalize(dir.path()).unwrap());
      for (f, text) in files {
        let p = r.join(f);
        if f.ends_with('/') {
          std::fs::create_dir_all(p).unwrap();
        } else {
          std::fs::create_dir_all(p.parent().unwrap()).unwrap();
          std::fs::write(p, text).unwrap();
        }
      }
      Box { _dir: dir, r }
    }

    fn at(&self, p: &str) -> PathBuf {
      self.r.join(p.replace('/', "\\"))
    }

    fn all(&self) -> Vec<String> {
      fn look(d: &Path, top: usize, out: &mut Vec<String>) {
        for e in std::fs::read_dir(d).unwrap().flatten() {
          let m = e.path().symlink_metadata().unwrap();
          let name = e.path().to_string_lossy()[top + 1..].replace('\\', "/");
          if plain_folder(&m) {
            out.push(format!("{name}/"));
            look(&e.path(), top, out);
          } else if m.is_dir() || m.file_type().is_symlink() {
            out.push(format!("{name}@"));
          } else {
            out.push(format!("{name}={}", std::fs::read_to_string(e.path()).unwrap_or_default()));
          }
        }
      }
      let mut out = vec![];
      look(&self.r, self.r.to_string_lossy().len(), &mut out);
      out.sort();
      out
    }

    fn bin_works(&self) -> bool {
      crate::sys::clean::room(&self.r, 1 << 20).is_ok()
    }
  }

  fn never(_: &Clash) -> Option<(Choice, bool)> {
    panic!("nothing should be asked")
  }

  fn go(job: Job) -> Report {
    run(&job, &mut never, &Hooks::quiet())
  }

  fn go_with(job: Job, c: Choice, all: bool) -> (Report, usize) {
    let mut n = 0;
    let r = run(&job, &mut |_| { n += 1; Some((c, all)) }, &Hooks::quiet());
    (r, n)
  }

  fn put_job(kind: Kind, b: &Box, from: &[&str], to: &str) -> Job {
    Job::Put(kind, from.iter().map(|f| b.at(f)).collect(), paths::tidy(&b.at(to)))
  }

  fn forget(r: &Record) {
    let list = match r {
      Record::Put { swapped, .. } => swapped,
      Record::Bin(l) => l,
      _ => return,
    };
    for (_, bin) in list {
      assert!(bin.to_string_lossy().contains("$R"));
      let _ = if bin.is_dir() { std::fs::remove_dir_all(bin) } else { std::fs::remove_file(bin) };
      let _ = std::fs::remove_file(bin.with_file_name(bin.file_name().unwrap().to_string_lossy().replacen("$R", "$I", 1)));
    }
  }

  #[test]
  fn copies_and_moves_and_undoes_both() {
    let b = Box::new(&[("a.txt", "A"), ("in/deep/b.txt", "B"), ("to/", "")]);
    let before = b.all();
    let r = go(put_job(Kind::Move, &b, &["a.txt", "in"], "to"));
    assert_eq!((r.misses.len(), r.made.clone()), (0, vec![b.at("to/a.txt"), b.at("to/in")]), "{r:?}");
    assert_eq!(b.all(), ["to/", "to/a.txt=A", "to/in/", "to/in/deep/", "to/in/deep/b.txt=B"]);
    let back = go(Job::Undo(r.record.unwrap()));
    assert_eq!((back.misses, b.all()), (vec![], before.clone()));
    let r = go(put_job(Kind::Copy, &b, &["a.txt", "in"], "to"));
    assert_eq!(b.all(), ["a.txt=A", "in/", "in/deep/", "in/deep/b.txt=B", "to/", "to/a.txt=A", "to/in/", "to/in/deep/", "to/in/deep/b.txt=B"]);
    if b.bin_works() {
      let record = r.record.unwrap();
      assert_eq!((go(Job::Undo(record.clone())).misses, b.all()), (vec![], before));
      assert_eq!((go(Job::Redo(record)).misses, b.all().len()), (vec![], 9));
    }
  }

  #[test]
  fn copying_beside_itself_makes_a_copy_and_moving_does_nothing() {
    let b = Box::new(&[("a.txt", "A"), ("d/x", "X")]);
    assert_eq!(go(put_job(Kind::Move, &b, &["a.txt", "d"], ".")), Report::default());
    let same = Job::Put(Kind::Copy, vec![b.at("A.TXT"), b.at("d")], b.r.clone());
    assert_eq!(go(same).misses, []);
    assert_eq!(b.all(), ["A - Copy.TXT=A", "a.txt=A", "d - Copy/", "d - Copy/x=X", "d/", "d/x=X"]);
  }

  #[test]
  fn a_clash_is_asked_and_the_answer_is_followed() {
    let b = Box::new(&[("a.txt", "new"), ("b.txt", "new"), ("to/a.txt", "old"), ("to/b.txt", "old")]);
    let before = b.all();
    let r = run(&put_job(Kind::Move, &b, &["a.txt", "b.txt"], "to"), &mut |_| None, &Hooks::quiet());
    assert_eq!((r.stopped, r.record, b.all()), (true, None, before.clone()));
    let (r, asked) = go_with(put_job(Kind::Move, &b, &["a.txt", "b.txt"], "to"), Choice::Skip, true);
    assert_eq!((asked, r, b.all()), (1, Report::default(), before.clone()));
    let (r, asked) = go_with(put_job(Kind::Copy, &b, &["a.txt", "b.txt"], "to"), Choice::Both, false);
    assert_eq!((asked, r.misses.len()), (2, 0));
    assert_eq!(b.all(), ["a.txt=new", "b.txt=new", "to/", "to/a (2).txt=new", "to/a.txt=old", "to/b (2).txt=new", "to/b.txt=old"]);
  }

  #[test]
  fn replacing_keeps_the_old_one_in_the_bin_until_undo() {
    let b = Box::new(&[("a.txt", "new"), ("to/a.txt", "old")]);
    if !b.bin_works() {
      return;
    }
    let before = b.all();
    let (r, _) = go_with(put_job(Kind::Move, &b, &["a.txt"], "to"), Choice::Replace, false);
    assert_eq!((r.misses, b.all()), (vec![], vec!["to/".to_string(), "to/a.txt=new".into()]));
    assert_eq!((go(Job::Undo(r.record.unwrap())).misses, b.all()), (vec![], before));
  }

  #[test]
  fn folders_merge_and_only_the_files_that_clash_are_replaced() {
    let b = Box::new(&[("m/one.txt", "new"), ("m/two.txt", "2"), ("m/sub/three.txt", "3"), ("to/m/one.txt", "old"), ("to/m/sub/four.txt", "4")]);
    if !b.bin_works() {
      return;
    }
    let before = b.all();
    let mut asked = vec![];
    let r = run(&put_job(Kind::Move, &b, &["m"], "to"), &mut |c| { asked.push((c.merge, paths::name(&c.old.path))); Some((Choice::Replace, false)) }, &Hooks::quiet());
    asked.sort();
    assert_eq!(asked, [(false, "one.txt".into()), (true, "m".into()), (true, "sub".into())]);
    assert_eq!(b.all(), ["to/", "to/m/", "to/m/one.txt=new", "to/m/sub/", "to/m/sub/four.txt=4", "to/m/sub/three.txt=3", "to/m/two.txt=2"]);
    assert_eq!((go(Job::Undo(r.record.unwrap())).misses, b.all()), (vec![], before));
  }

  #[test]
  fn a_failed_move_puts_the_replaced_file_back() {
    let b = Box::new(&[("a.txt", "new"), ("to/a.txt", "old")]);
    if !b.bin_works() {
      return;
    }
    let held = crate::files::ops::tests::hold(&b.at("a.txt"));
    let (r, _) = go_with(put_job(Kind::Move, &b, &["a.txt"], "to"), Choice::Replace, false);
    drop(held);
    assert_eq!(r.misses.iter().map(|m| m.why).collect::<Vec<_>>(), [Why::InUse], "{r:?}");
    assert_eq!(b.all(), ["a.txt=new", "to/", "to/a.txt=old"]);
  }

  pub fn hold(p: &Path) -> std::fs::File {
    use std::os::windows::fs::OpenOptionsExt;
    std::fs::File::options().read(true).share_mode(0).open(p).unwrap()
  }

  #[test]
  fn a_folder_never_goes_into_itself() {
    let b = Box::new(&[("box/in/x", "X"), ("b/b", "file")]);
    let before = b.all();
    for kind in [Kind::Copy, Kind::Move] {
      let r = go(put_job(kind, &b, &["box"], "box/in"));
      assert_eq!((r.misses[0].why, b.all()), (Why::Inside, before.clone()));
    }
    let r = go(Job::Put(Kind::Move, vec![b.at("b/b")], b.r.clone()));
    assert_eq!((r.misses[0].why, b.all()), (Why::Inside, before));
    assert_eq!(go(Job::Put(Kind::Copy, vec!["C:\\".into()], b.r.clone())).misses.len(), 1);
  }

  #[test]
  fn deleting_can_be_undone_and_never_overwrites() {
    let b = Box::new(&[("a.txt", "A"), ("d/x", "X"), ("stay", "")]);
    if !b.bin_works() {
      return;
    }
    let before = b.all();
    let r = go(Job::Bin(vec![b.at("a.txt"), b.at("d")]));
    assert_eq!((&r.misses, b.all()), (&vec![], vec!["stay=".to_string()]));
    let record = r.record.unwrap();
    assert_eq!((go(Job::Undo(record.clone())).misses, b.all()), (vec![], before));
    let r = go(Job::Redo(record)).record.unwrap();
    std::fs::write(b.at("a.txt"), "someone else's").unwrap();
    let back = go(Job::Undo(r.clone()));
    assert_eq!(back.misses, [Miss { path: b.at("a.txt"), why: Why::Taken }]);
    assert_eq!(b.all(), ["a.txt=someone else's", "d/", "d/x=X", "stay="]);
    forget(&r);
  }

  #[test]
  fn deleting_or_copying_a_link_leaves_what_it_points_at() {
    let b = Box::new(&[("precious/letter", "keep"), ("junk/x", "X"), ("to/", "")]);
    junction(&b.at("junk/door"), &b.at("precious"));
    junction(&b.at("door"), &b.at("precious"));
    let r = go(put_job(Kind::Move, &b, &["junk"], "to"));
    assert_eq!(r.misses, []);
    assert_eq!(b.all().iter().filter(|n| n.contains("letter")).count(), 1, "{:?}", b.all());
    let r = go(Job::Erase(vec![b.at("to/junk"), b.at("door")]));
    assert_eq!((r.misses, b.all()), (vec![], vec!["precious/".to_string(), "precious/letter=keep".into(), "to/".into()]));
  }

  #[test]
  fn a_file_in_use_is_named_and_the_rest_goes_on() {
    let b = Box::new(&[("a", "A"), ("b", "B"), ("d/held", "H"), ("d/free", "F"), ("to/", "")]);
    let held = [hold(&b.at("a")), hold(&b.at("d/held"))];
    let r = go(put_job(Kind::Copy, &b, &["a", "b", "d"], "to"));
    drop(held);
    let mut names: Vec<_> = r.misses.iter().map(|m| (paths::name(&m.path), m.why)).collect();
    names.sort_by(|x, y| x.0.cmp(&y.0));
    assert_eq!(names, [("a".to_string(), Why::InUse), ("held".into(), Why::InUse)], "{r:?}");
    assert!(b.at("to/b").exists() && b.at("to/d/free").exists() && r.again.is_none());
  }

  #[test]
  fn renaming_asks_nothing_and_never_replaces() {
    let b = Box::new(&[("a.txt", "A"), ("b.txt", "B"), ("d/", "")]);
    let r = go(Job::Rename(b.at("a.txt"), "B.TXT".into()));
    assert_eq!((r.misses[0].why, r.record), (Why::Taken, None));
    let r = go(Job::Rename(b.at("a.txt"), "A.txt".into()));
    assert_eq!((r.misses.len(), b.all()), (0, vec!["A.txt=A".to_string(), "b.txt=B".into(), "d/".into()]));
    let r = go(Job::Rename(b.at("d"), "new name".into()));
    assert_eq!(b.all()[2], "new name/");
    assert_eq!((go(Job::Undo(r.record.unwrap())).misses, b.all()[2].as_str()), (vec![], "d/"));
    let r = go(Job::NewFolder(b.r.clone(), "d".into()));
    assert_eq!(r.made, [b.at("d (2)")]);
    assert_eq!(go(Job::Rename(b.at("b.txt"), "b.md".into())).made, [b.at("b.md")]);
    assert_eq!((go(Job::Rename(b.at("b.md"), "b".into())).made, b.at("b").exists()), (vec![b.at("b")], true));
  }

  #[test]
  fn long_paths_are_copied_or_named_but_never_lost() {
    let b = Box::new(&[("a.txt", "A")]);
    let mut deep = b.r.clone();
    (0..5).for_each(|_| deep.push("n".repeat(60)));
    std::fs::create_dir_all(paths::whole(&deep)).unwrap();
    let r = go(Job::Put(Kind::Move, vec![b.at("a.txt")], deep.clone()));
    let there = paths::whole(&deep.join("a.txt")).exists();
    assert!(there != b.at("a.txt").exists());
    assert_eq!(there, r.misses.is_empty());
    std::fs::remove_dir_all(paths::whole(&b.r)).unwrap();
  }

  #[test]
  fn undoing_a_new_thing_clears_what_could_be_done_again() {
    let mut h = History::default();
    let r = Record::New("C:\\x".into());
    let with = |r: &Record| Report { record: Some(r.clone()), ..Default::default() };
    h.done(&Job::Bin(vec![]), &with(&r));
    let last = h.undo.pop().unwrap();
    h.done(&Job::Undo(last), &Report::default());
    assert_eq!((h.undo.len(), h.redo.len()), (0, 1));
    h.done(&Job::Bin(vec![]), &with(&r));
    assert_eq!((h.undo.len(), h.redo.len()), (1, 0));
  }
}
