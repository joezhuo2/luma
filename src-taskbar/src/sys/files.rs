use crate::canvas::{pcw, wide};
use super::find::Found;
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

const MARK: u32 = 0x4c75_6d31;
const TAIL: usize = 12;
const NONE: u32 = u32::MAX >> 1;
const QUIET: u32 = 1 << 31;
const LONGEST: u64 = 1024;
const PIECE: u64 = 4 << 20;
const THREADS: usize = 4;
const KEPT: usize = 4000;
const FIXED: u32 = 3;
const OLD: Duration = Duration::from_secs(3600);
const QUIET_FOLDERS: [&str; 11] = ["windows", "program files", "program files (x86)", "programdata", "appdata", "node_modules", "site-packages", "venv", "target", "$recycle.bin", "__pycache__"];

static LISTING: AtomicBool = AtomicBool::new(false);
pub static FIRST: AtomicBool = AtomicBool::new(false);

struct Out {
  file: BufWriter<File>,
  at: u32,
  folders: Vec<[u32; 3]>,
  failed: bool,
}

impl Out {
  fn block(&mut self, parent: u32, name: u32, lines: &str) -> Option<u32> {
    let start = self.at;
    self.at = u32::try_from(lines.len()).ok().and_then(|n| start.checked_add(n))?;
    self.folders.push([start, parent, name]);
    self.failed |= self.file.write_all(lines.as_bytes()).is_err();
    Some(start)
  }
}

struct Todo {
  path: PathBuf,
  parent: u32,
  name: u32,
}

pub fn drives() -> Vec<String> {
  let all = unsafe { GetLogicalDrives() };
  (0..26).filter(|i| all & (1 << i) != 0).map(|i| format!("{}:", (b'A' + i as u8) as char)).filter(|d| unsafe { GetDriveTypeW(pcw(&wide(&format!("{d}\\")))) } == FIXED).collect()
}

fn walk(queue: &Mutex<(Vec<Todo>, usize)>, more: &Condvar, out: &Mutex<Out>) {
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
    let mut lines = String::new();
    let mut inside = vec![];
    for e in std::fs::read_dir(&now.path).into_iter().flatten().flatten() {
      let name = e.file_name();
      let name = name.to_string_lossy();
      let looks = e.metadata().map(|m| m.file_attributes()).unwrap_or(0);
      if name.contains('\n') {
        continue;
      }
      if looks & FILE_ATTRIBUTE_DIRECTORY.0 != 0 {
        lines.push('/');
        if looks & FILE_ATTRIBUTE_REPARSE_POINT.0 == 0 {
          let quiet = name.starts_with('.') || QUIET_FOLDERS.iter().any(|q| name.eq_ignore_ascii_case(q));
          inside.push((e.path(), lines.len() as u32, quiet));
        }
      }
      lines.push_str(&name);
      lines.push('\n');
    }
    let placed = out.lock().ok().and_then(|mut o| {
      let id = o.folders.len() as u32;
      o.block(now.parent, now.name, &lines).filter(|_| !o.failed).map(|s| (id, s))
    });
    let Ok(mut q) = queue.lock() else { return };
    if let Some((id, start)) = placed {
      let quiet = now.parent & QUIET;
      q.0.extend(inside.into_iter().map(|(path, at, q)| Todo { path, parent: id | quiet | if q { QUIET } else { 0 }, name: start + at }));
    }
    q.1 -= 1;
    drop(q);
    more.notify_all();
  }
}

pub fn list(roots: &[String], to: &Path) -> std::io::Result<()> {
  let new = to.with_extension(format!("{}.new", std::process::id()));
  let mut out = Out { file: BufWriter::with_capacity(1 << 20, File::create(&new)?), at: 0, folders: vec![], failed: false };
  let top: String = roots.iter().map(|r| format!("/{r}\n")).collect();
  out.block(NONE, 0, &top);
  let mut at = 1;
  let mut todo = vec![];
  for r in roots {
    todo.push(Todo { path: PathBuf::from(format!("{r}\\")), parent: 0, name: at });
    at += r.len() as u32 + 2;
  }
  let (queue, more, out) = (Mutex::new((todo, 0)), Condvar::new(), Mutex::new(out));
  std::thread::scope(|s| {
    for _ in 0..THREADS {
      s.spawn(|| {
        let _ = unsafe { SetThreadPriority(GetCurrentThread(), THREAD_MODE_BACKGROUND_BEGIN) };
        walk(&queue, &more, &out);
      });
    }
  });
  let mut out = out.into_inner().map_err(|_| std::io::ErrorKind::Other)?;
  for n in out.folders.iter().flatten() {
    out.file.write_all(&n.to_le_bytes())?;
  }
  for n in [out.at, out.folders.len() as u32, MARK] {
    out.file.write_all(&n.to_le_bytes())?;
  }
  out.file.flush()?;
  drop(out.file);
  if out.failed {
    let _ = std::fs::remove_file(&new);
    return Err(std::io::ErrorKind::WriteZero.into());
  }
  std::fs::rename(&new, to)
}

pub fn keep_fresh(to: &Path) {
  let age = std::fs::metadata(to).and_then(|m| m.modified()).ok().map(|t| t.elapsed().unwrap_or_default());
  if age.is_some_and(|a| a < OLD) || LISTING.swap(true, Ordering::AcqRel) {
    return;
  }
  FIRST.store(age.is_none(), Ordering::Relaxed);
  let to = to.to_path_buf();
  super::worker("files", move || {
    if let Err(e) = list(&drives(), &to) {
      eprintln!("listing files: {e}");
    }
    FIRST.store(false, Ordering::Relaxed);
    LISTING.store(false, Ordering::Release);
  });
}

struct List {
  file: File,
  len: u64,
  folders: Vec<[u32; 3]>,
  paths: HashMap<u32, String>,
}

impl List {
  fn open(at: &Path) -> Option<List> {
    let file = File::open(at).ok()?;
    let size = file.metadata().ok()?.len();
    let read = |at: u64, n: usize| {
      let mut b = vec![0u8; n];
      let mut got = 0;
      while got < n {
        match file.seek_read(&mut b[got..], at + got as u64) {
          Ok(0) | Err(_) => return None,
          Ok(k) => got += k,
        }
      }
      Some(b)
    };
    let word = |b: &[u8]| u32::from_le_bytes([b[0], b[1], b[2], b[3]]);
    let tail = read(size.checked_sub(TAIL as u64)?, TAIL)?;
    let (len, n) = (word(&tail) as u64, word(&tail[4..]) as u64);
    if word(&tail[8..]) != MARK || len + n * 12 + TAIL as u64 != size {
      return None;
    }
    let folders = read(len, n as usize * 12)?.chunks_exact(12).map(|c| [word(c), word(&c[4..]), word(&c[8..])]).collect();
    Some(List { file, len, folders, paths: HashMap::new() })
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

  fn scan(&self, from: u64, to: u64, words: &[String], whole: &str, folders: bool) -> Vec<(i32, u32, bool)> {
    let mut out = vec![];
    let needle = words.iter().max_by_key(|w| w.len()).map(|w| w.as_bytes()).unwrap_or_default();
    let find = Finder::new(needle);
    let mut b = vec![0u8; (PIECE + LONGEST * 2) as usize];
    let mut at = from;
    while at < to {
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
        let quiet = self.folders.get(self.folder_at(spot) as usize).is_some_and(|f| f[1] & QUIET != 0);
        let (score, all) = rank(name, words, whole);
        out.push((score - if quiet { 300 } else { 0 }, spot, all));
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
  let (whole, words) = split(find);
  if whole.chars().count() < 2 {
    return vec![];
  }
  let Some(mut list) = List::open(at) else { return vec![] };
  let each = list.len.div_ceil(THREADS as u64).max(1);
  let mut hits: Vec<(i32, u32, bool)> = std::thread::scope(|s| {
    let (list, words, whole) = (&list, &words, &whole);
    let jobs: Vec<_> = (0..THREADS as u64).map(|i| s.spawn(move || list.scan(i * each, ((i + 1) * each).min(list.len), words, whole, folders))).collect();
    jobs.into_iter().filter_map(|j| j.join().ok()).flatten().collect()
  });
  hits.sort_unstable_by_key(|h| (-h.0, h.1));
  hits.dedup_by_key(|h| h.1);
  let mut out = vec![];
  for (score, spot, all) in hits {
    if out.len() >= most {
      break;
    }
    let folder = list.path(list.folder_at(spot));
    let name = list.line(spot);
    let name = name.strip_prefix('/').unwrap_or(&name);
    let path = if folder.is_empty() { format!("{name}\\") } else { format!("{folder}\\{name}") };
    if !all {
      let low = path.to_ascii_lowercase();
      if !words.iter().all(|w| low.contains(w.as_str())) {
        continue;
      }
    }
    if std::fs::symlink_metadata(&path).is_ok() {
      out.push(Found { name: name.into(), path, inside: false, score });
    }
  }
  out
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

  #[test]
  #[ignore]
  fn time_this_computer() {
    let at = std::env::temp_dir().join("luna-build").join("files.list");
    let t = std::time::Instant::now();
    list(&drives(), &at).unwrap();
    println!("listed {:?} in {:?}, {} MB", drives(), t.elapsed(), std::fs::metadata(&at).unwrap().len() >> 20);
    for find in ["in", "index", "hosts", "luna bar.rs", "readme", "taskbar settings", "zzqqxx"] {
      let t = std::time::Instant::now();
      let got = search(&at, find, 40);
      println!("{find}: {} in {:?}: {:?}", got.len(), t.elapsed(), got.iter().take(4).map(|f| &f.path).collect::<Vec<_>>());
    }
  }
}
