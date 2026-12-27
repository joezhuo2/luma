use super::caches::{could_be, low, Kind, Places};
use super::clean::{is_itself, is_link, why_not, TEMP_AGE};
use crate::canvas::{pcw, wide};
use std::collections::{BinaryHeap, HashMap};
use std::fs::Metadata;
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Condvar, Mutex};
use std::time::{Duration, Instant};
use windows::Win32::Storage::FileSystem::*;
use windows::Win32::System::Threading::{GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_LOWEST};

const THREADS: usize = 4;
const TELL_EVERY: Duration = Duration::from_millis(400);
const LEAST_FOLDER: u64 = 100 << 20;
const LEAST_CACHE: u64 = 20 << 20;
const LEAST_INSIDE: u64 = 1 << 20;
const ROWS: usize = 8;
const MOST_CACHES: usize = 300;
const AWAY: u32 = FILE_ATTRIBUTE_OFFLINE.0 | FILE_ATTRIBUTE_RECALL_ON_OPEN.0 | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS.0;
pub const SIZES: &str = "space-sizes.json";
pub const OLD_AFTER: i64 = 14 * 86400;

#[derive(Clone, Debug, PartialEq)]
pub struct Folder {
  pub path: String,
  pub size: u64,
  pub git: bool,
  pub stays: Option<&'static str>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Cache {
  pub path: String,
  pub size: u64,
  pub touched: i64,
  pub kind: Kind,
  pub stays: bool,
}

impl Cache {
  pub fn old(&self, now: i64) -> bool {
    self.kind == Kind::Temp || now - self.touched >= OLD_AFTER
  }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Found {
  pub at: i64,
  pub folders: Vec<Folder>,
  pub caches: Vec<Cache>,
}

#[derive(Default)]
struct Node {
  path: PathBuf,
  parent: Option<usize>,
  open: u32,
  size: u64,
  stale: u64,
  touched: i64,
  kind: Option<Kind>,
  inside: bool,
  git: bool,
  caches: Vec<usize>,
}

struct Big {
  path: PathBuf,
  size: u64,
  git: bool,
}

#[derive(Default)]
struct State {
  nodes: Vec<Node>,
  free: Vec<usize>,
  todo: Vec<usize>,
  busy: usize,
  bytes: u64,
  folders: u64,
  big: Vec<Big>,
  caches: Vec<Cache>,
  told: Option<Instant>,
}

struct Scan<'a> {
  places: &'a Places,
  stop: &'a AtomicBool,
  tell: &'a (dyn Fn(u64, u64) + Sync),
  least: (u64, u64),
  now: i64,
  state: Mutex<State>,
  more: Condvar,
}

impl State {
  fn add(&mut self, n: Node) {
    let i = self.free.pop().unwrap_or_else(|| {
      self.nodes.push(Node::default());
      self.nodes.len() - 1
    });
    self.nodes[i] = n;
    self.todo.push(i);
  }

  fn close(&mut self, mut i: usize, fresh: i64, least: (u64, u64)) {
    loop {
      self.nodes[i].open -= 1;
      if self.nodes[i].open > 0 {
        return;
      }
      let n = std::mem::take(&mut self.nodes[i]);
      self.free.push(i);
      for c in n.caches {
        self.caches[c].touched = self.caches[c].touched.max(n.touched);
      }
      let mut mine = None;
      if let Some(kind) = n.kind {
        let size = if kind == Kind::Temp { n.stale } else { n.size };
        if size >= least.1 {
          self.caches.push(Cache { path: n.path.to_string_lossy().into_owned(), size, touched: n.touched, kind, stays: false });
          mine = kind.of_a_project().then_some(self.caches.len() - 1);
        }
      } else if !n.inside && (n.size >= least.0 || n.parent.is_none()) {
        self.big.push(Big { path: n.path, size: n.size, git: n.git });
      }
      let Some(p) = n.parent else { return };
      let above = &mut self.nodes[p];
      above.size += n.size;
      above.touched = above.touched.max(n.touched);
      above.stale += if n.touched < fresh { n.size } else { 0 };
      above.caches.extend(mine);
      i = p;
    }
  }
}

fn seconds(filetime: u64) -> i64 {
  (filetime / 10_000_000) as i64 - 11_644_473_600
}

fn touched(m: &Metadata, now: i64) -> i64 {
  [m.last_write_time(), m.creation_time()].map(seconds).into_iter().filter(|t| *t <= now + 86400).max().unwrap_or(0)
}

fn taken(path: &Path, m: &Metadata) -> u64 {
  let looks = m.file_attributes();
  if looks & AWAY != 0 {
    return 0;
  }
  if looks & (FILE_ATTRIBUTE_SPARSE_FILE.0 | FILE_ATTRIBUTE_COMPRESSED.0) != 0 {
    let mut high = 0u32;
    let low = unsafe { GetCompressedFileSizeW(pcw(&wide(&path.to_string_lossy())), Some(&mut high)) };
    if low != u32::MAX {
      return (high as u64) << 32 | low as u64;
    }
  }
  m.len()
}

fn kept_by_onedrive(path: &Path, looks: u32) -> bool {
  let mut d = WIN32_FIND_DATAW::default();
  looks & AWAY == 0 && unsafe { FindFirstFileW(pcw(&wide(&path.to_string_lossy())), &mut d) }.is_ok_and(|h| {
    let _ = unsafe { FindClose(h) };
    d.dwReserved0 & 0xffff_0fff == 0x9000_001a
  })
}

fn walk(s: &Scan) {
  let _ = unsafe { SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_LOWEST) };
  loop {
    let (i, path, inside) = {
      let Ok(mut q) = s.state.lock() else { return };
      loop {
        if s.stop.load(Ordering::Relaxed) || q.todo.is_empty() && q.busy == 0 {
          s.more.notify_all();
          return;
        }
        if let Some(i) = q.todo.pop() {
          q.busy += 1;
          break (i, q.nodes[i].path.clone(), q.nodes[i].inside);
        }
        q = match s.more.wait(q) {
          Ok(q) => q,
          Err(_) => return,
        };
      }
    };
    let fresh = s.now - TEMP_AGE.as_secs() as i64;
    let mut here = Node::default();
    let mut below = vec![];
    let mut tagged = false;
    for e in std::fs::read_dir(&path).into_iter().flatten().flatten() {
      let Ok(m) = e.metadata() else { continue };
      let (looks, at) = (m.file_attributes(), touched(&m, s.now));
      let name = e.file_name();
      here.git |= name.eq_ignore_ascii_case(".git");
      if looks & FILE_ATTRIBUTE_DIRECTORY.0 != 0 {
        if !is_link(looks) || kept_by_onedrive(&e.path(), looks) {
          below.push((e.path(), at));
        }
        continue;
      }
      tagged |= name.eq_ignore_ascii_case("CACHEDIR.TAG");
      let size = taken(&e.path(), &m);
      here.size += size;
      here.touched = here.touched.max(at);
      here.stale += if at < fresh { size } else { 0 };
    }
    let name = path.file_name().map(|n| n.to_string_lossy()).unwrap_or_default();
    if !inside && (tagged || could_be(&name) || s.places.caches.iter().any(|c| c.1 == low(&path))) {
      here.kind = s.places.kind_of(&path);
    }
    let Ok(mut q) = s.state.lock() else { return };
    q.bytes += here.size;
    q.folders += 1;
    let within = inside || here.kind.is_some();
    let n = &mut q.nodes[i];
    n.open = 1 + below.len() as u32;
    (n.size, n.stale, n.touched) = (here.size, here.stale, n.touched.max(here.touched));
    (n.kind, n.git) = (here.kind, here.git);
    for (path, touched) in below {
      q.add(Node { path, touched, parent: Some(i), inside: within, ..Default::default() });
    }
    q.close(i, fresh, s.least);
    q.busy -= 1;
    let news = q.told.is_none_or(|t| t.elapsed() >= TELL_EVERY).then(|| {
      q.told = Some(Instant::now());
      (q.bytes, q.folders)
    });
    drop(q);
    s.more.notify_all();
    if let Some((bytes, folders)) = news {
      (s.tell)(bytes, folders);
    }
  }
}

fn largest(big: Vec<Big>, rows: usize) -> Vec<Big> {
  let mut below: HashMap<PathBuf, Vec<usize>> = HashMap::new();
  let all: std::collections::HashSet<&Path> = big.iter().map(|b| b.path.as_path()).collect();
  let mut heap = BinaryHeap::new();
  let mut tops = vec![];
  for (i, b) in big.iter().enumerate() {
    match b.path.parent().filter(|p| all.contains(p)) {
      Some(p) => below.entry(p.to_path_buf()).or_default().push(i),
      None => {
        heap.push((b.size, i));
        tops.push(i);
      }
    }
  }
  let total: u64 = tops.iter().map(|i| big[*i].size).sum();
  let mut out = vec![];
  while let Some((size, i)) = heap.pop() {
    let b = &big[i];
    let inner = below.get(&b.path).map(Vec::as_slice).unwrap_or_default();
    let (sum, most) = inner.iter().map(|k| big[*k].size).fold((0, 0), |(s, m), v| (s + v, m.max(v)));
    let whole = b.git || b.path.file_name().is_some_and(|n| n.eq_ignore_ascii_case("$recycle.bin"));
    let top = tops.contains(&i);
    let large = size > total / 5 || out.len() + heap.len() + 1 < rows;
    if top || !whole && (most * 2 > size || sum * 2 > size && large) {
      heap.extend(inner.iter().map(|k| (big[*k].size, *k)));
    } else {
      out.push(i);
      if out.len() == rows {
        break;
      }
    }
  }
  let mut big: Vec<Option<Big>> = big.into_iter().map(Some).collect();
  out.into_iter().filter_map(|i| big[i].take()).collect()
}

pub fn drives() -> Vec<PathBuf> {
  super::files::drives().into_iter().map(|d| PathBuf::from(format!("{d}\\"))).filter(|d| is_itself(d)).collect()
}

pub fn scan(roots: &[PathBuf], places: &Places, stop: &AtomicBool, tell: &(dyn Fn(u64, u64) + Sync)) -> Option<Found> {
  let used: u64 = super::stats::disks().iter().map(|d| d.used).sum();
  look(roots, places, stop, tell, (LEAST_FOLDER.max(used / 10_000), LEAST_CACHE), Some(&crate::config::cache_dir().join(SIZES)))
}

pub fn inside(root: PathBuf, places: &Places, stop: &AtomicBool, tell: &(dyn Fn(u64, u64) + Sync)) -> Option<Found> {
  std::fs::read_dir(&root).ok()?;
  look(&[root], places, stop, tell, (LEAST_INSIDE, LEAST_INSIDE), None)
}

fn look(roots: &[PathBuf], places: &Places, stop: &AtomicBool, tell: &(dyn Fn(u64, u64) + Sync), least: (u64, u64), keep: Option<&Path>) -> Option<Found> {
  let now = crate::when::now();
  let mut state = State::default();
  for r in roots {
    state.add(Node { path: r.clone(), ..Default::default() });
  }
  let s = Scan { places, stop, tell, least, now, state: Mutex::new(state), more: Condvar::new() };
  std::thread::scope(|t| {
    for _ in 0..THREADS {
      t.spawn(|| walk(&s));
    }
  });
  if stop.load(Ordering::Relaxed) {
    return None;
  }
  let mut state = s.state.into_inner().ok()?;
  if let Some(at) = keep {
    let rows: Vec<_> = state.big.iter().map(|b| (b.path.to_string_lossy(), b.size, now, false)).collect();
    let _ = serde_json::to_vec(&rows).map(|b| crate::config::write_whole(at, &b));
  }
  let folders = largest(state.big, ROWS).into_iter().map(|b| Folder { stays: why_not(&b.path, None, places), path: b.path.to_string_lossy().into_owned(), size: b.size, git: b.git }).collect();
  state.caches.sort_by_key(|c| (!c.old(now), std::cmp::Reverse(c.size)));
  state.caches.truncate(MOST_CACHES);
  for c in &mut state.caches {
    c.stays = why_not(Path::new(&c.path), Some(c.kind), places).is_some();
  }
  Some(Found { at: crate::when::now(), folders, caches: state.caches })
}

#[cfg(test)]
mod tests {
  use super::super::caches::tests::{put, TAG};
  use super::super::clean::tests::{junction, long};
  use super::*;

  #[test]
  fn the_scan_names_useful_folders_and_every_cache_once() {
    let dir = tempfile::tempdir().unwrap();
    let r = long(&dir);
    let kb = |n: usize| "x".repeat(n * 1000);
    put(&r, "Users/Me/Videos/a.mp4", &kb(400));
    put(&r, "Users/Me/Games/Big/data/content/x.pak", &kb(300));
    put(&r, "Users/Me/code/app/target/CACHEDIR.TAG", TAG);
    put(&r, "Users/Me/code/app/target/debug/node_modules/x", &kb(90));
    put(&r, "Users/Me/code/app/.git/pack", &kb(80));
    put(&r, "outside/x", &kb(900));
    junction(&r.join("Users\\Me\\again"), &r.join("Users\\Me\\Videos"));
    let find = |stop: bool| look(&[r.join("Users")], &Places::default(), &AtomicBool::new(stop), &|_, _| {}, (50_000, 50_000), Some(&r.join("sizes.json")));
    let f = find(false).unwrap();
    let kept: Vec<(String, u64, i64, bool)> = serde_json::from_slice(&std::fs::read(r.join("sizes.json")).unwrap()).unwrap();
    assert!(kept.iter().any(|k| k.0.ends_with("Users\\Me") && k.1 / 1000 == 870), "{kept:?}");
    let names: Vec<_> = f.folders.iter().map(|x| (x.path[r.to_string_lossy().len() + 7..].to_string(), x.size / 1000, x.git)).collect();
    assert_eq!(names, [("Me\\Videos".into(), 400, false), ("Me\\Games\\Big\\data\\content".into(), 300, false), ("Me\\code\\app".to_string(), 170, true)]);
    assert_eq!(f.caches.iter().map(|c| (c.path.ends_with("app\\target"), c.kind, c.size / 1000, c.old(f.at), c.old(f.at + OLD_AFTER))).collect::<Vec<_>>(), [(true, Kind::Rust, 90, false, true)]);
    assert_eq!(find(true), None);
  }

  #[test]
  #[ignore]
  fn time_this_computer() {
    use windows::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
    use windows::Win32::System::Threading::GetCurrentProcess;
    let peak = || {
      let mut m = PROCESS_MEMORY_COUNTERS::default();
      unsafe { GetProcessMemoryInfo(GetCurrentProcess(), &mut m, size_of::<PROCESS_MEMORY_COUNTERS>() as u32) }.unwrap();
      m.PeakPagefileUsage >> 20
    };
    let (before, t) = (peak(), Instant::now());
    let last = Mutex::new((0, 0));
    let f = scan(&drives(), &Places::here(), &AtomicBool::new(false), &|b, n| *last.lock().unwrap() = (b, n)).unwrap();
    println!("{:?} in {:?}, {:?}, peak {before} then {} MB", drives(), t.elapsed(), last.lock().unwrap(), peak());
    for x in &f.folders {
      println!("{:>9}  {}  {:?}{}", crate::ui::bytes(x.size), x.path, x.stays, if x.git { "  git" } else { "" });
    }
    for x in &f.caches {
      println!("{:>9}  {:?} {}  {}  {:?}", crate::ui::bytes(x.size), x.kind, crate::when::ago(x.touched, f.at), x.path, why_not(Path::new(&x.path), Some(x.kind), &Places::here()));
    }
  }
}
