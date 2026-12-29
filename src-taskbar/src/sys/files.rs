use crate::canvas::{pcw, wide};
use super::find::Found;
use super::journal::{self, Buffer, Journal, Place};
use memchr::memmem::Finder;
use memchr::{memchr, memrchr};
use std::collections::HashMap;
use std::fs::File;
use std::io::{BufWriter, Write};
use std::os::windows::fs::{FileExt, MetadataExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Condvar, Mutex};
use std::time::Duration;
use windows::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives, FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_REPARSE_POINT};
use windows::Win32::System::Threading::{GetCurrentThread, SetThreadPriority, THREAD_MODE_BACKGROUND_BEGIN};

const MARK: u32 = 0x4c75_6d32;
const TAIL: usize = 16;
const NONE: u32 = u32::MAX >> 1;
const QUIET: u32 = 1 << 31;
const LONGEST: u64 = 1024;
const PIECE: u64 = 4 << 20;
const THREADS: usize = 4;
const KEPT: usize = 4000;
const FIXED: u32 = 3;
const OLD: Duration = Duration::from_secs(3600);
const WHOLE: Duration = Duration::from_secs(7 * 86400);
const QUIET_FOLDERS: [&str; 11] = ["windows", "program files", "program files (x86)", "programdata", "appdata", "node_modules", "site-packages", "venv", "target", "$recycle.bin", "__pycache__"];

static LISTING: AtomicBool = AtomicBool::new(false);
pub static FIRST: AtomicBool = AtomicBool::new(false);

struct Out {
  file: BufWriter<File>,
  at: u32,
  folders: Vec<[u32; 3]>,
  ids: Vec<u64>,
  failed: bool,
}

impl Out {
  fn new(to: &Path, roots: &[String]) -> std::io::Result<Out> {
    let mut out = Out { file: BufWriter::with_capacity(1 << 20, File::create(to)?), at: 0, folders: vec![], ids: vec![], failed: false };
    out.block(NONE, 0, 0, top(roots).as_bytes());
    Ok(out)
  }

  fn block(&mut self, parent: u32, name: u32, id: u64, lines: &[u8]) -> Option<u32> {
    let start = self.at;
    self.at = u32::try_from(lines.len()).ok().and_then(|n| start.checked_add(n))?;
    self.folders.push([start, parent, name]);
    self.ids.push(id);
    self.failed |= self.file.write_all(lines).is_err();
    Some(start)
  }

  fn finish(mut self, places: &[Place], walked: u64) -> std::io::Result<()> {
    for n in self.folders.iter().flatten() {
      self.file.write_all(&n.to_le_bytes())?;
    }
    for n in &self.ids {
      self.file.write_all(&n.to_le_bytes())?;
    }
    for p in places {
      self.file.write_all(&p.journal.to_le_bytes())?;
      self.file.write_all(&p.next.to_le_bytes())?;
    }
    self.file.write_all(&walked.to_le_bytes())?;
    for n in [self.at, self.folders.len() as u32, places.len() as u32, MARK] {
      self.file.write_all(&n.to_le_bytes())?;
    }
    self.file.flush()?;
    if self.failed { Err(std::io::ErrorKind::WriteZero.into()) } else { Ok(()) }
  }
}

struct Todo {
  path: PathBuf,
  parent: u32,
  name: u32,
  id: u64,
}

struct Inside {
  name: String,
  at: u32,
  quiet: bool,
  id: u64,
}

pub fn drives() -> Vec<String> {
  let all = unsafe { GetLogicalDrives() };
  (0..26).filter(|i| all & (1 << i) != 0).map(|i| format!("{}:", (b'A' + i as u8) as char)).filter(|d| unsafe { GetDriveTypeW(pcw(&wide(&format!("{d}\\")))) } == FIXED).collect()
}

fn top(roots: &[String]) -> String {
  roots.iter().map(|r| format!("/{r}\n")).collect()
}

fn secs() -> u64 {
  std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

fn take(name: &str, looks: u32, id: u64, lines: &mut String, inside: &mut Vec<Inside>) {
  if name.contains('\n') {
    return;
  }
  if looks & FILE_ATTRIBUTE_DIRECTORY.0 != 0 {
    lines.push('/');
    if looks & FILE_ATTRIBUTE_REPARSE_POINT.0 == 0 {
      let quiet = name.starts_with('.') || QUIET_FOLDERS.iter().any(|q| name.eq_ignore_ascii_case(q));
      inside.push(Inside { name: name.into(), at: lines.len() as u32, quiet, id });
    }
  }
  lines.push_str(name);
  lines.push('\n');
}

fn read(folder: &File, buf: &mut Buffer) -> Option<(String, Vec<Inside>)> {
  let (mut lines, mut inside) = (String::new(), vec![]);
  journal::children(folder, buf, |name, looks, id| take(&String::from_utf16_lossy(name), looks, id, &mut lines, &mut inside)).then_some((lines, inside))
}

fn read_plain(folder: &Path) -> (String, Vec<Inside>) {
  let (mut lines, mut inside) = (String::new(), vec![]);
  for e in std::fs::read_dir(folder).into_iter().flatten().flatten() {
    take(&e.file_name().to_string_lossy(), e.metadata().map(|m| m.file_attributes()).unwrap_or(0), 0, &mut lines, &mut inside);
  }
  (lines, inside)
}

fn walk(queue: &Mutex<(Vec<Todo>, usize)>, more: &Condvar, out: &Mutex<Out>) {
  let mut buf = journal::buffer();
  loop {
    let now = {
      let Ok(mut q) = queue.lock() else { return };
      loop {
        if let Some(t) = q.0.pop() {
          q.1 += 1;
          break t;
        }
        if q.1 == 0 {
          more.notify_all();
          return;
        }
        q = match more.wait(q) {
          Ok(q) => q,
          Err(_) => return,
        };
      }
    };
    let (lines, inside) = journal::open(&now.path).map_or_else(Default::default, |f| read(&f, &mut buf).unwrap_or_else(|| read_plain(&now.path)));
    let placed = out.lock().ok().and_then(|mut o| {
      let id = o.folders.len() as u32;
      o.block(now.parent, now.name, now.id, lines.as_bytes()).filter(|_| !o.failed).map(|s| (id, s))
    });
    let Ok(mut q) = queue.lock() else { return };
    if let Some((id, start)) = placed {
      let quiet = now.parent & QUIET;
      q.0.extend(inside.into_iter().map(|i| Todo { path: now.path.join(&i.name), parent: id | quiet | if i.quiet { QUIET } else { 0 }, name: start + i.at, id: i.id }));
    }
    q.1 -= 1;
    let (left, busy) = (q.0.len(), q.1);
    drop(q);
    if left > 1 || busy == 0 {
      more.notify_all();
    } else {
      more.notify_one();
    }
  }
}

fn walk_all(out: Out, todo: Vec<Todo>) -> std::io::Result<Out> {
  let (queue, more, out) = (Mutex::new((todo, 0)), Condvar::new(), Mutex::new(out));
  std::thread::scope(|s| {
    for _ in 0..THREADS {
      s.spawn(|| {
        let _ = unsafe { SetThreadPriority(GetCurrentThread(), THREAD_MODE_BACKGROUND_BEGIN) };
        walk(&queue, &more, &out);
      });
    }
  });
  out.into_inner().map_err(|_| std::io::ErrorKind::Other.into())
}

pub fn list(roots: &[String], to: &Path) -> std::io::Result<()> {
  let new = to.with_extension(format!("{}.new", std::process::id()));
  let made = patch(roots, to, &new).map_or_else(|| list_whole(roots, &new), Ok);
  if made.is_err() {
    let _ = std::fs::remove_file(&new);
  }
  made?;
  std::fs::rename(&new, to)
}

fn list_whole(roots: &[String], new: &Path) -> std::io::Result<()> {
  let places: Option<Vec<Place>> = roots.iter().map(|r| Journal::of(r)?.now()).collect();
  let out = Out::new(new, roots)?;
  let mut at = 1;
  let mut todo = vec![];
  for r in roots {
    let path = PathBuf::from(format!("{r}\\"));
    let id = journal::open(&path).map_or(0, |f| journal::id_of(&f));
    todo.push(Todo { path, parent: 0, name: at, id });
    at += r.len() as u32 + 2;
  }
  walk_all(out, todo)?.finish(&places.unwrap_or_default(), secs())
}

struct Spot {
  parent: u32,
  name: u32,
  used: bool,
}

fn patch(roots: &[String], old: &Path, new: &Path) -> Option<()> {
  let old = List::open(old)?;
  let (ids, places, walked) = old.notes()?;
  let first = old.folders.get(1).map_or(old.len, |f| f[0] as u64);
  let mut text = Text { file: &old.file, buf: vec![], at: 0 };
  if places.len() != roots.len() || secs().checked_sub(walked)? > WHOLE.as_secs() || text.get(0, first)? != top(roots).as_bytes() {
    return None;
  }
  let (mut near, mut changed, mut now, mut names) = (vec![], vec![], vec![], vec![]);
  let mut at = 1;
  for (r, p) in roots.iter().zip(places) {
    let (c, p) = Journal::of(r)?.changed(p)?;
    near.push(journal::open(&PathBuf::from(format!("{r}\\")))?);
    changed.push(c);
    now.push(p);
    names.push(at);
    at += r.len() as u32 + 2;
  }
  if changed.iter().map(|c| c.len()).sum::<usize>() > old.folders.len() / 4 + 20_000 {
    return None;
  }
  let mut out = Out::new(new, roots).ok()?;
  let mut buf = journal::buffer();
  let mut moved: Vec<u32> = vec![NONE; old.folders.len()];
  let mut roots_of = vec![0u8; old.folders.len()];
  let mut fresh = vec![false; old.folders.len()];
  let mut spots: HashMap<(u8, u64), Spot> = HashMap::new();
  moved[0] = 0;
  for i in 1..old.folders.len() {
    let [start, parent, name] = old.folders[i];
    let up = (parent & !QUIET) as usize;
    if up >= i {
      return None;
    }
    let r = if up == 0 { names.iter().position(|n| *n == name)? as u8 } else { roots_of[up] };
    roots_of[i] = r;
    let (parent, name) = match spots.get_mut(&(r, ids[i])) {
      Some(s) if s.used => continue,
      Some(s) => {
        s.used = true;
        (s.parent, s.name)
      }
      None if moved[up] == NONE || fresh[up] => continue,
      None => {
        let above = if up == 0 { [0, 0, 0] } else { out.folders[moved[up] as usize] };
        let own = parent & QUIET & !(old.folders[up][1] & if up == 0 { 0 } else { QUIET });
        (moved[up] | above[1] & QUIET | own, name - old.folders[up][0] + above[0])
      }
    };
    let id = out.folders.len() as u32;
    moved[i] = id;
    if changed[r as usize].contains(&ids[i]) {
      fresh[i] = true;
      let (lines, inside) = journal::open_id(&near[r as usize], ids[i]).and_then(|f| read(&f, &mut buf)).unwrap_or_default();
      let start = out.block(parent, name, ids[i], lines.as_bytes())?;
      let quiet = parent & QUIET;
      spots.extend(inside.into_iter().map(|c| ((r, c.id), Spot { parent: id | quiet | if c.quiet { QUIET } else { 0 }, name: start + c.at, used: false })));
    } else {
      let end = old.folders.get(i + 1).map_or(old.len, |f| f[0] as u64);
      out.block(parent, name, ids[i], text.get(start as u64, end)?)?;
    }
  }
  let todo = spots.into_iter().filter(|(_, s)| !s.used).filter_map(|((r, id), s)| Some(Todo { path: journal::path_of(&journal::open_id(&near[r as usize], id)?)?, parent: s.parent, name: s.name, id })).collect();
  walk_all(out, todo).ok()?.finish(&now, walked).ok()
}

struct Text<'a> {
  file: &'a File,
  buf: Vec<u8>,
  at: u64,
}

impl Text<'_> {
  fn get(&mut self, from: u64, to: u64) -> Option<&[u8]> {
    if from < self.at || to > self.at + self.buf.len() as u64 {
      self.buf.resize((to.checked_sub(from)?).max(1 << 20) as usize, 0);
      let mut got = 0;
      while got < self.buf.len() {
        match self.file.seek_read(&mut self.buf[got..], from + got as u64) {
          Ok(0) => break,
          Ok(n) => got += n,
          Err(_) => return None,
        }
      }
      self.buf.truncate(got);
      self.at = from;
    }
    self.buf.get((from - self.at) as usize..(to - self.at) as usize)
  }
}

fn sweep(to: &Path) {
  let Some(dir) = to.parent() else { return };
  for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
    let name = e.file_name().to_string_lossy().into_owned();
    if name.starts_with("files.") && name.ends_with(".new") && age(&e.path()).is_some_and(|a| a > OLD) {
      let _ = std::fs::remove_file(e.path());
    }
  }
}

fn readable(at: &Path) -> bool {
  File::open(at).is_ok_and(|f| f.metadata().is_ok_and(|m| m.len() >= TAIL as u64 && read_at(&f, m.len() - 4, 4).is_some_and(|b| b == MARK.to_le_bytes())))
}

fn read_at(file: &File, at: u64, n: usize) -> Option<Vec<u8>> {
  let mut b = vec![0u8; n];
  let mut got = 0;
  while got < n {
    match file.seek_read(&mut b[got..], at + got as u64) {
      Ok(0) | Err(_) => return None,
      Ok(k) => got += k,
    }
  }
  Some(b)
}

pub fn age(at: &Path) -> Option<Duration> {
  std::fs::metadata(at).and_then(|m| m.modified()).ok().map(|t| t.elapsed().unwrap_or_default())
}

pub fn listing() -> bool {
  LISTING.load(Ordering::Acquire)
}

pub fn keep_fresh(to: &Path) {
  renew(to, OLD, || ());
}

pub fn renew(to: &Path, old: Duration, then: impl FnOnce() + Send + 'static) {
  let age = age(to).filter(|_| readable(to));
  if age.is_some_and(|a| a < old) || LISTING.swap(true, Ordering::AcqRel) {
    return;
  }
  FIRST.store(age.is_none(), Ordering::Relaxed);
  let to = to.to_path_buf();
  super::worker("files", move || {
    sweep(&to);
    if let Err(e) = list(&drives(), &to) {
      eprintln!("listing files: {e}");
    }
    FIRST.store(false, Ordering::Relaxed);
    LISTING.store(false, Ordering::Release);
    then();
  });
}

fn word(b: &[u8]) -> u32 {
  u32::from_le_bytes([b[0], b[1], b[2], b[3]])
}

struct List {
  file: File,
  len: u64,
  places: usize,
  folders: Vec<[u32; 3]>,
  paths: HashMap<u32, String>,
}

impl List {
  fn open(at: &Path) -> Option<List> {
    let file = File::open(at).ok()?;
    let size = file.metadata().ok()?.len();
    let tail = read_at(&file, size.checked_sub(TAIL as u64)?, TAIL)?;
    let (len, n, places) = (word(&tail) as u64, word(&tail[4..]) as u64, word(&tail[8..]) as u64);
    if word(&tail[12..]) != MARK || len + n * 20 + places * 16 + 8 + TAIL as u64 != size {
      return None;
    }
    let folders = read_at(&file, len, n as usize * 12)?.chunks_exact(12).map(|c| [word(c), word(&c[4..]), word(&c[8..])]).collect();
    Some(List { file, len, places: places as usize, folders, paths: HashMap::new() })
  }

  fn notes(&self) -> Option<(Vec<u64>, Vec<Place>, u64)> {
    let n = self.folders.len();
    let all: Vec<u64> = read_at(&self.file, self.len + n as u64 * 12, n * 8 + self.places * 16 + 8)?.chunks_exact(8).map(|c| u64::from_le_bytes(c.try_into().unwrap_or_default())).collect();
    let places = all[n..n + self.places * 2].chunks_exact(2).map(|p| Place { journal: p[0], next: p[1] as i64 }).collect();
    Some((all[..n].to_vec(), places, all[n + self.places * 2]))
  }

  fn line(&self, at: u32) -> String {
    let mut b = [0u8; LONGEST as usize];
    let n = self.file.seek_read(&mut b, at as u64).unwrap_or(0);
    let n = memchr(b'\n', &b[..n]).unwrap_or(n);
    String::from_utf8_lossy(&b[..n]).into_owned()
  }

  fn folder_at(&self, at: u32) -> u32 {
    self.folders.partition_point(|f| f[0] <= at).saturating_sub(1) as u32
  }

  fn path(&mut self, folder: u32) -> String {
    if let Some(p) = self.paths.get(&folder) {
      return p.clone();
    }
    let Some(&[_, parent, name]) = self.folders.get(folder as usize) else { return String::new() };
    let parent = parent & !QUIET;
    if parent >= folder {
      return String::new();
    }
    let above = self.path(parent);
    let name = self.line(name);
    let p = if above.is_empty() { name } else { format!("{above}\\{name}") };
    self.paths.insert(folder, p.clone());
    p
  }

  fn below(&self, top: &Path) -> Option<Vec<bool>> {
    let low = top.to_string_lossy().trim_end_matches('\\').to_lowercase();
    let child = |of: u32, fits: &dyn Fn(&str) -> bool| {
      (of + 1..self.folders.len() as u32).find(|i| {
        let f = self.folders[*i as usize];
        f[1] & !QUIET == of && fits(&self.line(f[2]).to_lowercase())
      })
    };
    let mut at = child(0, &|n| low.strip_prefix(n).is_some_and(|r| r.is_empty() || r.starts_with('\\')))?;
    let root = self.line(self.folders[at as usize][2]).to_lowercase();
    for part in low[root.len()..].split('\\').filter(|p| !p.is_empty()) {
      at = child(at, &|n| n == part)?;
    }
    let mut inside = vec![false; self.folders.len()];
    inside[at as usize] = true;
    for i in at as usize + 1..self.folders.len() {
      inside[i] = inside.get((self.folders[i][1] & !QUIET) as usize).copied().unwrap_or(false);
    }
    Some(inside)
  }

  fn hits(&self, q: &Query, folders: bool, inside: Option<&[bool]>, stop: &AtomicBool) -> Vec<(i32, u32, bool)> {
    let each = self.len.div_ceil(THREADS as u64).max(1);
    let mut hits: Vec<(i32, u32, bool)> = std::thread::scope(|s| {
      let jobs: Vec<_> = (0..THREADS as u64).map(|i| s.spawn(move || self.scan(i * each, ((i + 1) * each).min(self.len), q, folders, inside, stop))).collect();
      jobs.into_iter().filter_map(|j| j.join().ok()).flatten().collect()
    });
    hits.sort_unstable_by_key(|h| (-h.0, h.1));
    hits.dedup_by_key(|h| h.1);
    hits
  }

  fn scan(&self, from: u64, to: u64, q: &Query, folders: bool, inside: Option<&[bool]>, stop: &AtomicBool) -> Vec<(i32, u32, bool)> {
    let mut out = vec![];
    let find = Finder::new(q.needle());
    let mut b = vec![0u8; (PIECE + LONGEST * 2) as usize];
    let mut at = from;
    while at < to && !stop.load(Ordering::Relaxed) {
      let end = (at + PIECE).min(to);
      let start = at.saturating_sub(LONGEST);
      let want = ((end + LONGEST).min(self.len) - start) as usize;
      let mut got = 0;
      while got < want {
        match self.file.seek_read(&mut b[got..want], start + got as u64) {
          Ok(0) | Err(_) => break,
          Ok(k) => got += k,
        }
      }
      let b = &mut b[..got];
      b.make_ascii_lowercase();
      let mut p = (at - start) as usize;
      let stop = (end - start) as usize;
      while let Some(i) = b.get(p..).and_then(|rest| find.find(rest)).map(|i| p + i).filter(|i| *i < stop) {
        let left = memrchr(b'\n', &b[..i]).map_or(0, |x| x + 1);
        let right = memchr(b'\n', &b[i..]).map_or(b.len(), |x| i + x);
        let name = &b[left..right];
        if folders && name.first() != Some(&b'/') {
          p = right;
          continue;
        }
        let spot = start as u32 + left as u32;
        let up = self.folder_at(spot) as usize;
        if inside.is_none_or(|l| l[up]) {
          let quiet = self.folders.get(up).is_some_and(|f| f[1] & QUIET != 0);
          let (score, all) = rank(name, &q.words, &q.whole);
          out.push((score - if quiet { 300 } else { 0 }, spot, all));
        }
        p = right;
      }
      if out.len() > KEPT * 8 {
        best(&mut out);
      }
      at = end;
    }
    best(&mut out);
    out
  }
}

fn best(list: &mut Vec<(i32, u32, bool)>) {
  list.sort_unstable_by_key(|h| (-h.0, h.1));
  list.truncate(KEPT);
}

fn rank(line: &[u8], words: &[String], whole: &str) -> (i32, bool) {
  let name = line.strip_prefix(b"/").unwrap_or(line);
  let whole = whole.as_bytes();
  let long = name.len().min(100) as i32;
  let all = words.iter().all(|w| memchr::memmem::find(name, w.as_bytes()).is_some());
  let stem = memrchr(b'.', name).map_or(name, |i| &name[..i]);
  let starts = || words.iter().all(|w| memchr::memmem::find_iter(name, w.as_bytes()).any(|i| i == 0 || !name[i - 1].is_ascii_alphanumeric()));
  let score = if !all {
    200 - long
  } else if name == whole {
    1000
  } else if stem == whole {
    950
  } else if name.starts_with(whole) {
    800 - long
  } else if starts() {
    600 - long
  } else {
    400 - long
  };
  (score, all)
}

fn split(find: &str) -> (String, Vec<String>) {
  let whole = find.trim().replace(['\\', '/'], " ").to_ascii_lowercase();
  let words = whole.split_whitespace().take(8).map(Into::into).collect();
  (whole, words)
}

pub struct Query {
  whole: String,
  words: Vec<String>,
}

impl Query {
  pub fn new(find: &str) -> Option<Query> {
    let (whole, words) = split(find);
    (whole.chars().count() >= 2).then_some(Query { whole, words })
  }

  fn needle(&self) -> &[u8] {
    self.words.iter().max_by_key(|w| w.len()).map(|w| w.as_bytes()).unwrap_or_default()
  }

  pub fn fits(&self, name: &str, folder: &str) -> Option<i32> {
    let low = name.to_ascii_lowercase();
    memchr::memmem::find(low.as_bytes(), self.needle())?;
    let (score, all) = rank(low.as_bytes(), &self.words, &self.whole);
    (all || self.in_path(&format!("{folder}\\{name}"))).then_some(score)
  }

  fn in_path(&self, path: &str) -> bool {
    let low = path.to_ascii_lowercase();
    self.words.iter().all(|w| low.contains(w.as_str()))
  }
}

pub fn score(name: &str, find: &str) -> i32 {
  let (whole, words) = split(find);
  rank(name.to_ascii_lowercase().as_bytes(), &words, &whole).0
}

pub fn search(at: &Path, find: &str, most: usize) -> Vec<Found> {
  look(at, find, most, false)
}

pub fn folders(at: &Path, find: &str, most: usize) -> Vec<Found> {
  look(at, find, most, true)
}

fn look(at: &Path, find: &str, most: usize, folders: bool) -> Vec<Found> {
  let mut out = vec![];
  if let Some(q) = Query::new(find) {
    through(at, &q, folders, None, &AtomicBool::new(false), &mut |score, path, name| {
      if std::fs::symlink_metadata(&path).is_ok() {
        out.push(Found { name, path, inside: false, score });
      }
      out.len() < most
    });
  }
  out
}

pub fn within(at: &Path, q: &Query, under: Option<&Path>, stop: &AtomicBool, each: &mut dyn FnMut(i32, String, String) -> bool) -> bool {
  through(at, q, false, under, stop, each)
}

fn through(at: &Path, q: &Query, folders: bool, under: Option<&Path>, stop: &AtomicBool, each: &mut dyn FnMut(i32, String, String) -> bool) -> bool {
  let Some(mut list) = List::open(at) else { return false };
  let inside = match under {
    Some(top) => match list.below(top) {
      Some(l) => Some(l),
      None => return false,
    },
    None => None,
  };
  for (score, spot, all) in list.hits(q, folders, inside.as_deref(), stop) {
    if stop.load(Ordering::Relaxed) {
      break;
    }
    let folder = list.path(list.folder_at(spot));
    let name = list.line(spot);
    let name = name.strip_prefix('/').unwrap_or(&name);
    let path = if folder.is_empty() { format!("{name}\\") } else { format!("{folder}\\{name}") };
    if (all || q.in_path(&path)) && !each(score, path, name.into()) {
      break;
    }
  }
  true
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn every_file_and_folder_is_found_by_name_and_by_folder() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("root");
    for f in ["a/Report 2026.docx", "a/deep/er/report.txt", "node_modules/x/report.txt", "b/My report notes.md", "b/gone report.md", "Ünder/straße.txt"] {
      let p = root.join(f);
      std::fs::create_dir_all(p.parent().unwrap()).unwrap();
      std::fs::write(p, "x").unwrap();
    }
    let at = dir.path().join("files.list");
    list(&[root.to_string_lossy().into_owned()], &at).unwrap();
    std::fs::remove_file(root.join("b/gone report.md")).unwrap();
    let names = |find: &str| search(&at, find, 20).into_iter().map(|f| f.path[root.to_string_lossy().len() + 1..].to_string()).collect::<Vec<_>>();
    assert_eq!(names("report"), ["a\\deep\\er\\report.txt", "a\\Report 2026.docx", "node_modules\\x\\report.txt", "b\\My report notes.md"]);
    assert_eq!(names("REPORT deep"), ["a\\deep\\er\\report.txt"]);
    assert_eq!(names("er\\report"), names("er report"));
    assert_eq!(names("straße"), ["Ünder\\straße.txt"]);
    assert!(names("deep").contains(&"a\\deep".to_string()));
    assert_eq!(folders(&at, "deep", 20).len(), 1);
    assert!(names("zzqq").is_empty() && names("").is_empty());
    let under = |find: &str, top: &str| {
      let mut out = vec![];
      let done = within(&at, &Query::new(find).unwrap(), Some(&root.join(top)), &AtomicBool::new(false), &mut |_, p, _| {
        out.push(p[root.to_string_lossy().len() + 1..].to_string());
        true
      });
      done.then_some(out)
    };
    assert_eq!(under("report", "A").unwrap(), ["a\\deep\\er\\report.txt", "a\\Report 2026.docx"]);
    assert_eq!(under("report", "a\\deep").unwrap().len(), 1);
    assert_eq!(under("report", "").unwrap().len(), 5);
    assert_eq!(under("report", "nowhere"), None);
  }

  #[test]
  fn a_name_fits_the_way_the_list_finds_it() {
    let q = |s: &str| Query::new(s).unwrap();
    assert!(q("report").fits("My Report.txt", "C:\\x").is_some());
    assert!(q("report work").fits("report.txt", "C:\\Work").is_some());
    assert!(q("report work").fits("report.txt", "C:\\play").is_none());
    assert!(Query::new(" a ").is_none());
  }

  fn paths(at: &Path) -> Vec<String> {
    let mut l = List::open(at).unwrap();
    let mut out = vec![];
    for i in 1..l.folders.len() {
      let end = l.folders.get(i + 1).map_or(l.len, |f| f[0] as u64);
      let text = String::from_utf8(read_at(&l.file, l.folders[i][0] as u64, (end - l.folders[i][0] as u64) as usize).unwrap()).unwrap();
      let (up, quiet) = (l.path(i as u32), l.folders[i][1] & QUIET != 0);
      out.extend(text.lines().map(|n| format!("{up}\\{n} {quiet}")));
    }
    out.sort();
    out
  }

  #[test]
  fn a_list_is_patched_to_what_a_whole_walk_finds() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("root");
    let put = |f: &str| {
      let p = root.join(f);
      std::fs::create_dir_all(p.parent().unwrap()).unwrap();
      std::fs::write(p, "x").unwrap();
    };
    ["a/one.txt", "a/deep/er/two.txt", "a/deep/three.txt", "b/four.txt", "b/in/five.txt", "c/six.txt", "still/x/y/z.txt", "node_modules/m/i.js", "gone/away/g.txt"].iter().for_each(|f| put(f));
    let roots = [root.to_string_lossy().into_owned()];
    if Journal::of(&roots[0]).and_then(|j| j.now()).is_none() {
      return;
    }
    let (at, new, whole) = (dir.path().join("files.list"), dir.path().join("new"), dir.path().join("whole"));
    list(&roots, &at).unwrap();
    let steps: [&dyn Fn(); 6] = [
      &|| put("a/new.txt"),
      &|| std::fs::rename(root.join("a/deep"), root.join("c/deeper")).unwrap(),
      &|| {
        std::fs::rename(root.join("c"), root.join("a/c")).unwrap();
        std::fs::remove_dir_all(root.join("gone")).unwrap();
        put("gone/back.txt");
      },
      &|| {
        std::fs::hard_link(root.join("b/four.txt"), root.join("still/x/link.txt")).unwrap();
        std::fs::rename(root.join("b"), root.join("bee")).unwrap();
        put("bee/in/more/seven.txt");
      },
      &|| std::fs::rename(root.join("node_modules/m"), root.join("a/m")).unwrap(),
      &|| std::fs::remove_file(root.join("still/x/link.txt")).unwrap(),
    ];
    for (i, step) in steps.iter().enumerate() {
      step();
      patch(&roots, &at, &new).unwrap();
      list_whole(&roots, &whole).unwrap();
      assert_eq!(paths(&new), paths(&whole), "step {i}");
      std::fs::rename(&new, &at).unwrap();
    }
    assert!(patch(&["C:".into()], &at, &new).is_none());
  }

  #[test]
  fn a_broken_list_finds_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let at = dir.path().join("files.list");
    for bad in [&b""[..], b"short", &[0xff; 64], &[0; 4096]] {
      std::fs::write(&at, bad).unwrap();
      assert!(search(&at, "anything", 5).is_empty());
    }
  }

  fn cpu() -> Duration {
    use windows::Win32::Foundation::FILETIME;
    use windows::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};
    let (mut a, mut b, mut k, mut u) = (FILETIME::default(), FILETIME::default(), FILETIME::default(), FILETIME::default());
    unsafe { GetProcessTimes(GetCurrentProcess(), &mut a, &mut b, &mut k, &mut u) }.unwrap();
    let t = |f: FILETIME| (f.dwHighDateTime as u64) << 32 | f.dwLowDateTime as u64;
    Duration::from_nanos((t(k) + t(u)) * 100)
  }

  #[test]
  #[ignore]
  fn time_this_computer() {
    let at = std::env::temp_dir().join("luna-build").join("files.list");
    let _ = std::fs::remove_file(&at);
    for how in ["whole", "patched"] {
      let (t, c) = (std::time::Instant::now(), cpu());
      list(&drives(), &at).unwrap();
      println!("{how} {:?} in {:?}, {:?} of CPU, {} MB", drives(), t.elapsed(), cpu() - c, std::fs::metadata(&at).unwrap().len() >> 20);
    }
    for find in ["in", "index", "hosts", "luna bar.rs", "readme", "taskbar settings", "zzqqxx"] {
      let t = std::time::Instant::now();
      let got = search(&at, find, 40);
      println!("{find}: {} in {:?}: {:?}", got.len(), t.elapsed(), got.iter().take(4).map(|f| &f.path).collect::<Vec<_>>());
    }
  }
}
