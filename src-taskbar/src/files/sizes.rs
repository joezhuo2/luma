use super::app::App;
use super::list::{self, Listing};
use super::work::{Msg, Post};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant, SystemTime};
use windows::Win32::System::Threading::{GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_LOWEST};

const FILE: &str = "files-sizes.json";
const MOST: usize = 5000;
const THREADS: usize = 4;
const TELL: Duration = Duration::from_millis(300);

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Kept {
  pub size: u64,
  pub at: i64,
  pub part: bool,
}

type Row = (String, u64, i64, bool);

#[derive(Default)]
pub struct Sizes {
  dir: PathBuf,
  loaded: bool,
  scanned: Option<SystemTime>,
  map: HashMap<String, HashMap<String, Kept>>,
}

pub type Shared = Arc<Mutex<Sizes>>;

fn split(path: &Path) -> (String, String) {
  let low = path.to_string_lossy().to_lowercase();
  match path.parent().filter(|u| !u.as_os_str().is_empty()) {
    Some(up) => {
      let up = up.to_string_lossy().to_lowercase();
      let name = low[up.len().min(low.len())..].trim_start_matches('\\').to_string();
      (up, name)
    }
    None => (String::new(), low),
  }
}

fn rows(at: &Path) -> Vec<Row> {
  std::fs::read(at).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

impl Sizes {
  pub fn new(dir: &Path) -> Shared {
    Arc::new(Mutex::new(Sizes { dir: dir.into(), ..Default::default() }))
  }

  pub fn get(&self, path: &Path) -> Option<Kept> {
    let (up, name) = split(path);
    self.map.get(&up)?.get(&name).copied()
  }

  pub fn put(&mut self, path: &Path, k: Kept) {
    let (up, name) = split(path);
    self.map.entry(up).or_default().insert(name, k);
  }

  fn ready(&mut self) {
    if !std::mem::replace(&mut self.loaded, true) {
      for (p, size, at, part) in rows(&self.dir.join(FILE)) {
        self.put(Path::new(&p), Kept { size, at, part });
      }
    }
    let scan = crate::config::cache_dir().join(crate::sys::space::SIZES);
    let when = std::fs::metadata(&scan).and_then(|m| m.modified()).ok();
    if when.is_some() && when != self.scanned {
      self.scanned = when;
      for (p, size, at, part) in rows(&scan) {
        let path = Path::new(&p);
        if self.get(path).is_none_or(|k| k.at < at) {
          self.put(path, Kept { size, at, part });
        }
      }
    }
  }

  fn bytes(&self) -> Vec<u8> {
    let mut all: Vec<Row> = self.map.iter().flat_map(|(up, l)| l.iter().map(move |(n, k)| (if up.is_empty() { n.clone() } else { Path::new(up).join(n).to_string_lossy().into_owned() }, k.size, k.at, k.part))).collect();
    all.sort_by_key(|r| -r.2);
    all.truncate(MOST);
    serde_json::to_vec(&all).unwrap_or_default()
  }

  fn forget(&mut self) {
    *self = Sizes { dir: std::mem::take(&mut self.dir), ..Default::default() };
  }
}

fn save(s: &Shared) {
  let Ok((bytes, at)) = s.lock().map(|s| (s.bytes(), s.dir.join(FILE))) else { return };
  if !bytes.is_empty() {
    let _ = crate::config::write_whole(&at, &bytes);
  }
}

pub fn fill(s: &Shared, folder: &Path, l: &mut Listing) -> bool {
  let Ok(mut s) = s.lock() else { return false };
  s.ready();
  if l.is_held() || s.map.is_empty() {
    return false;
  }
  let mut changed = false;
  let spread = l.from(0).is_some();
  let own = s.map.get(&folder.to_string_lossy().to_lowercase());
  if !spread && own.is_none() {
    return false;
  }
  for i in 0..l.len() {
    if !l.all[i].folder() || l.all[i].link() {
      continue;
    }
    let known = if spread { l.first_path(i).and_then(|p| s.get(&p)) } else { own.and_then(|o| o.get(&l.name(i).to_lowercase())).copied() };
    if let Some(k) = known {
      let e = &mut l.all[i];
      changed |= !e.weighed || e.size != k.size;
      (e.weighed, e.size) = (true, k.size);
    }
  }
  changed
}

pub struct Weighing {
  pub id: u64,
  pub window: isize,
  pub all: usize,
  pub left: HashSet<String>,
  pub bytes: u64,
  pub stop: Arc<AtomicBool>,
  pub since: Instant,
}

struct Root {
  path: PathBuf,
  size: u64,
  open: usize,
  part: bool,
}

struct Board {
  roots: Vec<Root>,
  todo: Vec<(usize, PathBuf)>,
  busy: usize,
  bytes: u64,
  done: Vec<(PathBuf, Kept)>,
  told: Instant,
}

fn weigh_all(list: Vec<PathBuf>, stop: &AtomicBool, tell: &(dyn Fn(Vec<(PathBuf, Kept)>, u64) + Sync)) {
  let todo = list.iter().cloned().enumerate().rev().collect();
  let roots = list.into_iter().map(|path| Root { path, size: 0, open: 1, part: false }).collect();
  let board = Mutex::new(Board { roots, todo, busy: 0, bytes: 0, done: vec![], told: Instant::now() });
  let more = Condvar::new();
  let walk = || loop {
    let (n, dir) = {
      let Ok(mut b) = board.lock() else { return };
      loop {
        if stop.load(Ordering::Relaxed) || b.todo.is_empty() && b.busy == 0 {
          more.notify_all();
          return;
        }
        if let Some(t) = b.todo.pop() {
          b.busy += 1;
          break t;
        }
        b = match more.wait(b) {
          Ok(b) => b,
          Err(_) => return,
        };
      }
    };
    let got = list::read(&dir, stop, |_| ());
    let (mut size, mut below, part) = (0, vec![], got.is_err());
    if let Ok(l) = got {
      for (i, e) in l.all.iter().enumerate() {
        if !e.folder() {
          size += e.size;
        } else if !e.link() {
          below.push((n, dir.join(l.os(i))));
        }
      }
    }
    let Ok(mut b) = board.lock() else { return };
    b.busy -= 1;
    if stop.load(Ordering::Relaxed) {
      more.notify_all();
      return;
    }
    b.bytes += size;
    let r = &mut b.roots[n];
    r.size += size;
    r.part |= part;
    r.open = r.open - 1 + below.len();
    if r.open == 0 {
      let k = (r.path.clone(), Kept { size: r.size, at: crate::when::now(), part: r.part });
      b.done.push(k);
    }
    b.todo.append(&mut below);
    let news = (b.told.elapsed() >= TELL).then(|| {
      b.told = Instant::now();
      (std::mem::take(&mut b.done), b.bytes)
    });
    drop(b);
    more.notify_all();
    if let Some((done, bytes)) = news {
      tell(done, bytes);
    }
  };
  std::thread::scope(|s| {
    for _ in 0..THREADS {
      s.spawn(|| {
        let _ = unsafe { SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_LOWEST) };
        walk();
      });
    }
  });
  if let Ok(b) = board.into_inner() {
    tell(b.done, b.bytes);
  }
}

fn weigh(post: &Post, id: u64, list: Vec<PathBuf>, sizes: Shared, stop: Arc<AtomicBool>) {
  let post = post.clone();
  crate::sys::worker("sizes", move || {
    if let Ok(mut s) = sizes.lock() {
      s.ready();
    }
    let line = Mutex::new(post.clone());
    weigh_all(list, &stop, &|done, bytes| {
      if let Ok(mut s) = sizes.lock() {
        done.iter().for_each(|(p, k)| s.put(p, *k));
      }
      if let Ok(p) = line.lock() {
        p.send(Msg::Weighed(id, done.into_iter().map(|d| d.0).collect(), bytes));
      }
    });
    save(&sizes);
    post.send(Msg::WeighedAll(id));
  });
}

fn key(p: &Path) -> String {
  p.to_string_lossy().to_lowercase()
}

impl App {
  pub fn weigh(&mut self, w: usize) {
    let p = self.wins[w].book.pane();
    let some = p.picked.len() > 0;
    let items = if some { p.picked_items() } else { p.sorted.rows.clone() };
    let folders: Vec<u32> = items.into_iter().filter(|i| p.list.all[*i as usize].folder()).collect();
    let real: Vec<PathBuf> = folders.iter().filter(|i| !p.list.all[**i as usize].link()).map(|i| p.path(*i)).filter(|p| !self.is_weighing(p)).collect();
    if real.is_empty() {
      let say = if self.weighing.iter().any(|x| x.window == self.wins[w].id) && !folders.is_empty() { "These folders are being measured already" } else if folders.is_empty() { "There is no folder here to measure" } else { "A link has no size of its own. Open it and measure the folders inside" };
      return self.wins[w].say(say, false, None);
    }
    let id = self.id();
    let x = Weighing { id, window: self.wins[w].id, all: real.len(), left: real.iter().map(|p| key(p)).collect(), bytes: 0, stop: Default::default(), since: Instant::now() };
    if self.live {
      weigh(&self.post, id, real, self.sizes.clone(), x.stop.clone());
    }
    self.weighing.push(x);
  }

  pub fn is_weighing(&self, p: &Path) -> bool {
    !self.weighing.is_empty() && {
      let k = key(p);
      self.weighing.iter().any(|w| w.left.contains(&k))
    }
  }

  pub fn stop_weighing(&mut self, fits: impl Fn(&Weighing) -> bool) {
    self.weighing.retain(|w| {
      let go = fits(w);
      if go {
        w.stop.store(true, Ordering::Relaxed);
      }
      !go
    });
  }

  pub fn weighed(&mut self, id: u64, done: Vec<PathBuf>, bytes: u64) -> bool {
    let Some(x) = self.weighing.iter_mut().find(|x| x.id == id) else { return false };
    x.bytes = bytes;
    done.iter().for_each(|p| _ = x.left.remove(&key(p)));
    self.sizes_changed(&done);
    true
  }

  pub fn weighed_all(&mut self, id: u64) -> bool {
    let n = self.weighing.len();
    self.weighing.retain(|x| x.id != id);
    n != self.weighing.len()
  }

  fn sizes_changed(&mut self, done: &[PathBuf]) {
    let ups: HashSet<&Path> = done.iter().filter_map(|p| p.parent()).collect();
    for p in self.wins.iter_mut().flat_map(|w| w.book.panes_mut()) {
      p.resize |= !done.is_empty() && (!p.place.is_folder() || ups.iter().any(|u| p.place.is(u)));
    }
  }

  pub fn resize_due(&mut self) {
    for w in 0..self.wins.len() {
      let ids: Vec<u64> = self.wins[w].book.panes_mut().filter(|p| p.resize && !p.reading).map(|p| { p.resize = false; p.id }).collect();
      ids.into_iter().for_each(|id| self.resort(w, id));
    }
  }

  pub fn size_words(&self, p: &Path) -> Option<String> {
    let k = self.sizes.lock().ok()?.get(p)?;
    Some(words(&k, crate::when::now()))
  }

  pub fn forget_sizes(&mut self) {
    if self.weighing.is_empty() {
      if let Ok(mut s) = self.sizes.lock() {
        s.forget();
      }
    }
  }
}

pub fn words(k: &Kept, now: i64) -> String {
  let size = crate::ui::bytes(k.size);
  let ago = match now - k.at {
    ..60 => "just now".into(),
    s => format!("{} ago", crate::ui::span(s)),
  };
  if k.part { format!("at least {size}, measured {ago}. Some folders inside could not be read") } else { format!("{size}, measured {ago}") }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn folders_are_measured_without_following_links_and_kept_with_a_limit() {
    let dir = tempfile::tempdir().unwrap();
    let r = super::super::paths::plain(&std::fs::canonicalize(dir.path()).unwrap());
    for (f, n) in [("a/one", 1000), ("a/in/two", 500), ("b/three", 7), ("out/big", 90_000)] {
      let p = r.join(f);
      std::fs::create_dir_all(p.parent().unwrap()).unwrap();
      std::fs::write(p, vec![b'x'; n]).unwrap();
    }
    crate::sys::clean::tests::junction(&r.join("a\\door"), &r.join("out"));
    let got = Mutex::new(vec![]);
    let list = vec![r.join("a"), r.join("b"), r.join("gone")];
    weigh_all(list.clone(), &AtomicBool::new(false), &|d, _| got.lock().unwrap().extend(d));
    let mut got: Vec<_> = got.into_inner().unwrap().into_iter().map(|(p, k)| (super::super::paths::name(&p), k.size, k.part)).collect();
    got.sort();
    assert_eq!(got, [("a".to_string(), 1500, false), ("b".into(), 7, false), ("gone".into(), 0, true)]);
    let n = Mutex::new(0);
    weigh_all(list, &AtomicBool::new(true), &|d, _| *n.lock().unwrap() += d.len());
    assert_eq!(*n.lock().unwrap(), 0);

    let s = Sizes::new(&r);
    {
      let mut s = s.lock().unwrap();
      s.loaded = true;
      s.put(&r.join("A"), Kept { size: 1500, at: 9_000_000_000, part: false });
      s.put(Path::new("C:\\"), Kept { size: 1, at: 9_000_000_000, part: false });
      (0..MOST).for_each(|i| s.put(Path::new(&format!("C:\\many\\{i}")), Kept { size: 5, at: i as i64, part: false }));
    }
    save(&s);
    let again = Sizes::new(&r);
    let mut l = list::read(&r, &AtomicBool::new(false), |_| ()).unwrap();
    assert!(fill(&again, &r, &mut l) && !fill(&again, &r, &mut l));
    assert_eq!((l.all[l.find("a").unwrap()].known_size(), l.all[l.find("b").unwrap()].known_size()), (Some(1500), None));
    let mut a = again.lock().unwrap();
    assert_eq!((a.get(Path::new("c:\\")).unwrap().size, a.map["c:\\many"].len()), (1, MOST - 2));
    a.forget();
    assert!(a.map.is_empty() && !a.loaded);
  }

  #[test]
  fn a_size_says_from_when_it_is() {
    let k = Kept { size: 2048, at: 1000, part: false };
    assert_eq!(words(&k, 1010), "2.0 KB, measured just now");
    assert_eq!(words(&k, 1000 + 3 * 86400), "2.0 KB, measured 3d ago");
    assert!(words(&Kept { part: true, ..k }, 1010).starts_with("at least"));
  }
}
