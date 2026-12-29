use super::child::{self, Limits};
use super::engine::{self, Hooks, Progress, Step, Why};
use super::list::{Entry, Fail, Listing};
use super::ops::{Job, Miss, Record, Report};
use super::pack::{self, Ask, Bad, Say, MOST_ITEMS};
use super::{paths, safe};
use std::ffi::OsStr;
use std::hash::{BuildHasher, Hasher};
use std::io::BufRead;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use windows::Win32::Storage::FileSystem::{SetFileAttributesW, FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_HIDDEN, FILE_ATTRIBUTE_NORMAL};

const KINDS: [&str; 3] = ["zip", "7z", "rar"];
const MEMORY: usize = 2 << 30;
const LEND_MOST: u64 = 2 << 30;
const STAGED: &str = ".luna-unpack-";
const PACKED: &str = ".luna-pack-";
const LEFT: &str = "left-";
const OPENED: &str = "open-";
pub const OLD: Duration = Duration::from_secs(3600);
const EDITED: Duration = Duration::from_secs(30 * 86_400);
const KEPT: usize = 3;

static INDEXES: Mutex<Vec<(PathBuf, u64, u64, Arc<Index>)>> = Mutex::new(vec![]);
static LENT: AtomicBool = AtomicBool::new(false);

pub fn kind(name: &str) -> Option<&'static str> {
  let end = name.rsplit_once('.').filter(|n| !n.0.is_empty())?.1;
  KINDS.into_iter().find(|k| k.eq_ignore_ascii_case(end))
}

pub fn opens(ext: &str) -> bool {
  KINDS.contains(&ext)
}

fn candidates(path: &Path) -> Vec<&Path> {
  let mut all: Vec<&Path> = path.ancestors().filter(|a| a.file_name().and_then(OsStr::to_str).is_some_and(|n| kind(n).is_some())).collect();
  all.reverse();
  all
}

pub fn first_in(path: &Path) -> Option<PathBuf> {
  candidates(path).first().map(|p| p.to_path_buf())
}

pub fn really_in(path: &Path) -> Option<PathBuf> {
  candidates(path).into_iter().find(|p| paths::whole(p).is_file()).map(Path::to_path_buf)
}

struct Item {
  parent: u32,
  at: u32,
  len: u16,
  dir: bool,
  size: u64,
  when: i64,
}

#[derive(Default)]
pub struct Index {
  names: String,
  all: Vec<Item>,
  pub locked: bool,
}

impl Index {
  fn name(&self, i: usize) -> &str {
    let x = &self.all[i];
    &self.names[x.at as usize..x.at as usize + x.len as usize]
  }

  fn find(&self, inside: &Path) -> Option<u32> {
    let mut at = safe::TOP;
    for c in inside.components() {
      let want = c.as_os_str().to_string_lossy().to_lowercase();
      at = (0..self.all.len()).find(|i| self.all[*i].parent == at && self.name(*i).to_lowercase() == want)? as u32;
    }
    Some(at)
  }

  pub fn list(&self, inside: &Path) -> Option<Listing> {
    let at = self.find(inside)?;
    if at != safe::TOP && !self.all[at as usize].dir {
      return None;
    }
    let mut l = Listing::default();
    for (i, x) in self.all.iter().enumerate().filter(|x| x.1.parent == at) {
      let looks = if x.dir { FILE_ATTRIBUTE_DIRECTORY.0 } else { FILE_ATTRIBUTE_NORMAL.0 };
      l.push(&self.name(i).encode_utf16().collect::<Vec<_>>(), Entry::plain(looks, if x.dir { 0 } else { x.size }, x.when));
    }
    Some(l)
  }

  fn weigh(&self, picks: &[String]) -> u64 {
    let mut inside = vec![picks.is_empty(); self.all.len()];
    for i in picks.iter().filter_map(|p| self.find(Path::new(p))).filter(|i| *i != safe::TOP) {
      inside[i as usize] = true;
    }
    let mut sum = 0u64;
    for i in 0..self.all.len() {
      let up = self.all[i].parent;
      inside[i] |= up != safe::TOP && inside[up as usize];
      sum = sum.saturating_add(if inside[i] { self.all[i].size } else { 0 });
    }
    sum
  }
}

fn talk(ask: &Ask, stop: &AtomicBool, on: &mut dyn FnMut(Say)) -> Result<(), Bad> {
  let mut end = None;
  let mut hear = |s| match s {
    Say::End(e) => end = Some(e),
    s => on(s),
  };
  if cfg!(test) {
    pack::serve(ask, stop, &mut hear);
  } else {
    let me = std::env::current_exe().map_err(|_| Bad::Windows(2))?;
    let mut line = serde_json::to_vec(ask).map_err(|_| Bad::Windows(123))?;
    line.push(b'\n');
    let limits = Limits { memory: MEMORY, alone: true, time: None };
    child::run(std::process::Command::new(me).arg("--pack"), &line, limits, stop, |out| {
      let mut out = std::io::BufReader::with_capacity(1 << 16, out);
      let mut line = String::new();
      while out.read_line(&mut line).is_ok_and(|n| n > 0) {
        let Ok(s) = serde_json::from_str(&line) else { break };
        hear(s);
        line.clear();
      }
    });
  }
  match end {
    Some(None) => Ok(()),
    Some(Some(b)) => Err(b),
    None => Err(Bad::Damaged),
  }
}

fn stamp(file: &Path) -> Result<(u64, u64), Fail> {
  use std::os::windows::fs::MetadataExt;
  let m = paths::whole(file).metadata().map_err(|e| Fail::from(e.raw_os_error().unwrap_or(0) as u32))?;
  Ok((m.len(), m.last_write_time()))
}

pub fn index(file: &Path, stop: &AtomicBool) -> Result<Arc<Index>, Fail> {
  let (size, when) = stamp(file)?;
  if let Some(i) = INDEXES.lock().ok().and_then(|l| l.iter().find(|x| (x.1, x.2) == (size, when) && paths::same(&x.0, file)).map(|x| x.3.clone())) {
    return Ok(i);
  }
  let mut x = Index::default();
  let done = talk(&Ask::List(file.into()), stop, &mut |s| match s {
    Say::Item(parent, dir, size, when, name) if x.all.len() < MOST_ITEMS && (parent == safe::TOP || (parent as usize) < x.all.len()) => {
      let at = x.names.len() as u32;
      x.names.push_str(&name);
      x.all.push(Item { parent, at, len: name.len() as u16, dir, size, when });
    }
    Say::Locked => x.locked = true,
    _ => {}
  });
  done.map_err(|b| match b {
    Bad::Locked => Fail::Locked,
    Bad::Foreign => Fail::Foreign,
    Bad::TooMany => Fail::TooMany,
    Bad::Windows(c) => Fail::from(c),
    _ => Fail::Damaged,
  })?;
  x.names.shrink_to_fit();
  x.all.shrink_to_fit();
  let x = Arc::new(x);
  if let Ok(mut l) = INDEXES.lock() {
    l.retain(|o| !paths::same(&o.0, file));
    l.insert(0, (file.into(), size, when, x.clone()));
    l.truncate(KEPT);
  }
  Ok(x)
}

pub fn read(at: &Path, file: &Path, stop: &AtomicBool) -> Result<Listing, Fail> {
  let inside = at.strip_prefix(file).unwrap_or(Path::new(""));
  index(file, stop)?.list(inside).ok_or(Fail::Gone)
}

pub fn forget_but(used: impl Fn(&Path) -> bool) {
  if let Ok(mut l) = INDEXES.try_lock() {
    if !l.is_empty() {
      l.retain(|x| used(&x.0));
    }
  }
}

pub fn lent_dir() -> PathBuf {
  if cfg!(test) {
    return std::env::temp_dir().join(format!("luna-lent-{}", std::process::id()));
  }
  crate::config::cache_dir().join("unpacked")
}

pub fn is_lent(f: &Path) -> bool {
  anything_lent() && paths::holds(&lent_dir(), f)
}

pub fn is_locked(file: &Path) -> bool {
  INDEXES.try_lock().is_ok_and(|l| l.iter().any(|x| x.3.locked && paths::same(&x.0, file)))
}

fn unique() -> String {
  format!("{:016x}", std::collections::hash_map::RandomState::new().build_hasher().finish())
}

pub fn mark_of(file: &Path) -> Option<String> {
  let mut name = paths::whole(file).into_os_string();
  name.push(":Zone.Identifier");
  let b = std::fs::read(name).ok()?;
  let text = String::from_utf8_lossy(&b[..b.len().min(4096)]).into_owned();
  let zone = text.lines().find_map(|l| l.trim().strip_prefix("ZoneId=")?.trim().parse::<u32>().ok())?;
  (zone >= 3).then(|| format!("[ZoneTransfer]\r\nZoneId={zone}\r\nReferrerUrl={}\r\n", file.display()))
}

struct Staged {
  at: PathBuf,
  note: PathBuf,
}

impl Staged {
  fn new(base: &Path, name: &str) -> Result<Staged, Why> {
    let own = lent_dir();
    let _ = std::fs::create_dir_all(&own);
    let id = unique();
    let (at, note) = (base.join(format!("{name}{id}")), own.join(format!("{LEFT}{id}")));
    let _ = std::fs::write(&note, at.to_string_lossy().as_bytes());
    let s = Staged { at, note };
    if name == STAGED {
      std::fs::create_dir(paths::whole(&s.at)).map_err(|e| Why::from(0x8007_0000 | e.raw_os_error().unwrap_or(5) as u32))?;
      s.hide(true);
    }
    Ok(s)
  }

  fn hide(&self, on: bool) {
    let name = crate::canvas::wide(&paths::whole(&self.at).to_string_lossy());
    let _ = unsafe { SetFileAttributesW(crate::canvas::pcw(&name), if on { FILE_ATTRIBUTE_HIDDEN } else { FILE_ATTRIBUTE_NORMAL }) };
  }
}

impl Drop for Staged {
  fn drop(&mut self) {
    clear(&self.at);
    let _ = std::fs::remove_file(&self.note);
  }
}

fn clear(at: &Path) {
  let own = at.file_name().and_then(OsStr::to_str).is_some_and(|n| n.starts_with(STAGED) || n.starts_with(PACKED));
  let at = paths::whole(at);
  if let Some(m) = at.symlink_metadata().ok().filter(|_| own) {
    let _ = if m.is_dir() { std::fs::remove_dir_all(&at) } else { std::fs::remove_file(&at) };
  }
}

fn put(from: &Path, to: &Path, name: &str, folder: bool, hooks: &Hooks) -> Result<PathBuf, Why> {
  let mut last = Why::Taken;
  for turn in 0..20 {
    let free = paths::free_name(name, folder, false, |n| paths::whole(&to.join(n)).symlink_metadata().is_ok());
    let at = to.join(&free);
    let done = if hooks.admin { engine::run(&[Step::Move(from.into(), to.into(), free)], hooks).done.remove(0).map(|_| ()).map_err(Why::from) } else { super::ops::move_free(from, &at) };
    match done {
      Ok(()) => return Ok(at),
      Err(why @ (Why::Taken | Why::Denied | Why::InUse)) if !hooks.admin && !hooks.stop.load(Ordering::Relaxed) => {
        last = why;
        if why != Why::Taken {
          std::thread::sleep(Duration::from_millis(20 * turn));
        }
      }
      Err(why) => return Err(why),
    }
  }
  Err(last)
}

fn miss(path: &Path, why: Why) -> Report {
  Report { misses: vec![Miss { path: path.into(), why }], ..Default::default() }
}

fn heard<'a>(at: PathBuf, hooks: &'a Hooks, misses: &'a mut Vec<Miss>) -> impl FnMut(Say) + 'a {
  move |s| match s {
    Say::At(done, all, item, items) => (hooks.tell)(Progress { part: if all == 0 { 0.0 } else { (done as f64 / all as f64) as f32 }, size: (done, all), items: (item, items) }),
    Say::Miss(name, why) => misses.push(Miss { path: at.join(name.trim_start_matches(['/', '\\'])), why: why.why() }),
    _ => {}
  }
}

pub fn unpack(job: &Job, file: &Path, picks: &[String], to: &Path, hooks: &Hooks) -> Report {
  let staged = match Staged::new(if hooks.admin { lent_dir() } else { to.into() }.as_path(), STAGED) {
    Ok(s) => s,
    Err(why) => return miss(to, why),
  };
  let mut misses = vec![];
  let ask = Ask::Take { file: file.into(), to: staged.at.clone(), picks: picks.to_vec(), mark: mark_of(file), read_only: false };
  let done = talk(&ask, &hooks.stop, &mut heard(file.into(), hooks, &mut misses));
  if hooks.stop.load(Ordering::Relaxed) {
    return Report { stopped: true, ..Default::default() };
  }
  if let Err(b) = done {
    return miss(file, b.why());
  }
  let (stem, name) = (paths::name(file), paths::name(file));
  let stem = paths::split(&stem, false).0.trim_end_matches(['.', ' ']);
  let top: Vec<_> = std::fs::read_dir(paths::whole(&staged.at)).into_iter().flatten().flatten().take(2).collect();
  let put = match top.as_slice() {
    [one] if picks.is_empty() && one.file_type().is_ok_and(|t| t.is_dir()) => put(&staged.at.join(one.file_name()), to, &one.file_name().to_string_lossy(), true, hooks),
    _ => {
      staged.hide(false);
      put(&staged.at, to, if stem.is_empty() { &name } else { stem }, true, hooks)
    }
  };
  match put {
    Ok(at) => Report { record: Some(Record::Made(Box::new(job.clone()), at.clone())), made: vec![at], misses, ..Default::default() },
    Err(why) => miss(file, why),
  }
}

pub fn name_for(from: &[PathBuf], to: &Path) -> String {
  let base = match from {
    [one] => {
      let name = paths::name(one);
      if one.extension().is_some() && !name.starts_with('.') { paths::split(&name, false).0.to_string() } else { name }
    }
    _ => paths::name(to),
  };
  let base = base.trim_end_matches(['.', ' ', ':']);
  format!("{}.zip", if base.is_empty() { "Files" } else { base })
}

pub fn pack(job: &Job, from: &[PathBuf], to: &Path, hooks: &Hooks) -> Report {
  let base = if hooks.admin { lent_dir() } else { to.into() };
  let staged = match Staged::new(&base, PACKED) {
    Ok(s) => s,
    Err(why) => return miss(to, why),
  };
  let mut misses = vec![];
  let up = from.first().and_then(|f| f.parent()).unwrap_or(to);
  let done = talk(&Ask::Make { file: staged.at.clone(), from: from.to_vec() }, &hooks.stop, &mut heard(up.into(), hooks, &mut misses));
  if hooks.stop.load(Ordering::Relaxed) {
    return Report { stopped: true, ..Default::default() };
  }
  if let Err(b) = done {
    return if misses.is_empty() { miss(to, b.why()) } else { Report { misses, ..Default::default() } };
  }
  let folder = matches!(from, [one] if paths::whole(one).is_dir());
  let name = if folder { format!("{}.zip", paths::name(&from[0]).trim_end_matches(':')) } else { name_for(from, to) };
  match put(&staged.at, to, &name, false, hooks) {
    Ok(at) => Report { record: Some(Record::Made(Box::new(job.clone()), at.clone())), made: vec![at], misses, ..Default::default() },
    Err(why) => miss(to, why),
  }
}

pub fn lend(file: &Path, picks: &[String], open: bool, hooks: &Hooks) -> Report {
  let weight = match index(file, &hooks.stop) {
    Ok(i) => i.weigh(picks),
    Err(_) => 0,
  };
  if weight > LEND_MOST {
    return miss(file, Why::TooMuch);
  }
  LENT.store(true, Ordering::Relaxed);
  let dir = lent_dir().join(format!("{}{}", if open { OPENED } else { "copy-" }, unique()));
  if let Err(e) = std::fs::create_dir_all(&dir) {
    return miss(&dir, Why::from(0x8007_0000 | e.raw_os_error().unwrap_or(5) as u32));
  }
  let mut misses = vec![];
  let ask = Ask::Take { file: file.into(), to: dir.clone(), picks: picks.to_vec(), mark: mark_of(file), read_only: open };
  let done = talk(&ask, &hooks.stop, &mut heard(file.into(), hooks, &mut misses));
  let made: Vec<PathBuf> = picks.iter().filter_map(|p| Path::new(p).file_name()).map(|n| dir.join(n)).filter(|p| p.exists()).collect();
  let stopped = hooks.stop.load(Ordering::Relaxed);
  if stopped || done.is_err() || made.is_empty() {
    let _ = std::fs::remove_dir_all(&dir);
    return if stopped { Report { stopped, ..Default::default() } } else { miss(file, done.err().map_or(Why::Damaged, Bad::why)) };
  }
  Report { made, misses, ..Default::default() }
}

fn edited(at: &Path) -> bool {
  std::fs::read_dir(at).into_iter().flatten().flatten().any(|e| match e.metadata() {
    Ok(m) if m.is_dir() => edited(&e.path()),
    Ok(m) => !m.permissions().readonly(),
    Err(_) => false,
  })
}

pub fn sweep(older: Duration, first: bool) {
  for e in std::fs::read_dir(lent_dir()).into_iter().flatten().flatten() {
    let (name, at) = (e.file_name().to_string_lossy().into_owned(), e.path());
    let Ok(m) = e.metadata() else { continue };
    if m.is_file() && name.starts_with(LEFT) {
      if first {
        if let Ok(t) = std::fs::read_to_string(&at) {
          clear(Path::new(&t));
        }
        let _ = std::fs::remove_file(&at);
      }
      continue;
    }
    let age = m.created().ok().and_then(|t| t.elapsed().ok()).unwrap_or_default();
    let keep = if name.starts_with(OPENED) && age >= older && edited(&at) { EDITED } else { older };
    if m.is_dir() && age >= keep {
      let _ = std::fs::remove_dir_all(&at);
    } else if first {
      clear(&at);
    }
  }
}

pub fn anything_lent() -> bool {
  LENT.load(Ordering::Relaxed)
}

#[cfg(test)]
pub mod tests {
  use super::*;
  use std::process::Command;

  fn crc(b: &[u8]) -> u32 {
    static TABLE: std::sync::OnceLock<[u32; 256]> = std::sync::OnceLock::new();
    let table = TABLE.get_or_init(|| std::array::from_fn(|i| (0..8).fold(i as u32, |c, _| if c & 1 == 1 { c >> 1 ^ 0xedb8_8320 } else { c >> 1 })));
    !b.iter().fold(!0u32, |c, x| table[(c as u8 ^ x) as usize] ^ c >> 8)
  }

  pub struct Made<'n> {
    pub name: &'n [u8],
    pub data: &'n [u8],
    pub mode: u32,
    pub flags: u16,
    pub size: Option<u32>,
  }

  pub fn plain<'n>(name: &'n str, data: &'n str) -> Made<'n> {
    Made { name: name.as_bytes(), data: data.as_bytes(), mode: 0o100644, flags: 0x800, size: None }
  }

  pub fn zip(list: &[Made]) -> Vec<u8> {
    let (mut out, mut dir) = (vec![], vec![]);
    for m in list {
      let at = out.len() as u32;
      let mut head = vec![];
      head.extend([20u16, m.flags, 0, 0x6000, 0x5a21].iter().flat_map(|v| v.to_le_bytes()));
      head.extend([crc(m.data), m.data.len() as u32, m.size.unwrap_or(m.data.len() as u32)].iter().flat_map(|v| v.to_le_bytes()));
      head.extend([m.name.len() as u16, 0].iter().flat_map(|v| v.to_le_bytes()));
      out.extend(b"PK\x03\x04".iter().chain(&head).chain(m.name).chain(m.data));
      dir.extend(b"PK\x01\x02".iter().chain(&[20, 3]).chain(&head));
      dir.extend([0u16, 0, 0].iter().flat_map(|v| v.to_le_bytes()));
      dir.extend([m.mode << 16, at].iter().flat_map(|v| v.to_le_bytes()));
      dir.extend(m.name);
    }
    let at = out.len() as u32;
    let n = list.len() as u16;
    out.extend(&dir);
    out.extend(b"PK\x05\x06\0\0\0\0".iter().copied().chain([n, n].iter().flat_map(|v| v.to_le_bytes())).chain([dir.len() as u32, at].iter().flat_map(|v| v.to_le_bytes())).chain([0, 0]));
    out
  }

  fn rar(name: &str, data: &[u8]) -> Vec<u8> {
    let vint = |mut v: usize| {
      let mut o = vec![];
      while v > 127 {
        o.push(v as u8 | 128);
        v >>= 7;
      }
      o.push(v as u8);
      o
    };
    let block = |body: Vec<u8>, data: &[u8]| {
      let head = [vint(body.len()), body].concat();
      [&crc(&head).to_le_bytes()[..], &head, data].concat()
    };
    let main = block(vec![1, 0, 0], b"");
    let file = [vec![2, 2], vint(data.len()), vec![4], vint(data.len()), vec![32], crc(data).to_le_bytes().to_vec(), vec![0, 0], vint(name.len()), name.as_bytes().to_vec()].concat();
    [b"Rar!\x1a\x07\x01\0".to_vec(), main, block(file, data), block(vec![5, 0, 0], b"")].concat()
  }

  struct Box2 {
    r: PathBuf,
    _dir: tempfile::TempDir,
  }

  fn room(files: &[(&str, Vec<u8>)]) -> Box2 {
    let dir = tempfile::Builder::new().prefix("luna-ops-zip").tempdir().unwrap();
    let r = paths::real(dir.path()).unwrap();
    std::fs::create_dir(r.join("to")).unwrap();
    for (n, b) in files {
      std::fs::write(r.join(n), b).unwrap();
    }
    Box2 { r, _dir: dir }
  }

  fn out(b: &Box2, file: &str) -> Report {
    let (file, to) = (b.r.join(file), b.r.join("to"));
    unpack(&Job::Unpack(file.clone(), vec![], to.clone()), &file, &[], &to, &Hooks::quiet())
  }

  fn tree(at: &Path) -> Vec<String> {
    let mut all = vec![];
    let mut todo = vec![at.to_path_buf()];
    while let Some(p) = todo.pop() {
      for e in std::fs::read_dir(&p).into_iter().flatten().flatten() {
        all.push(e.path().strip_prefix(at).unwrap().to_string_lossy().replace('\\', "/"));
        if e.path().is_dir() {
          todo.push(e.path());
        }
      }
    }
    all.sort();
    all
  }

  fn tar(b: &Box2, args: &[&str]) {
    assert!(Command::new(super::super::hand::windows_file("System32\\tar.exe")).current_dir(&b.r).args(args).status().unwrap().success());
  }

  #[test]
  fn nothing_leaves_the_folder_whatever_the_names_say() {
    let link = Made { mode: 0o120777, ..plain("link", "..\\..") };
    let list = ["../up.txt", "a/../../up2.txt", "/rooted.txt", "C:\\drive.txt", "\\\\server\\share\\x.txt", "ok.txt:hidden", "con.txt", "sub/aux", "dot. ", "good/a.txt", "GOOD/A.TXT", "tab\there.txt"];
    let mut all: Vec<Made> = list.iter().map(|n| plain(n, n)).collect();
    all.push(link);
    all.push(plain("link/through.txt", "x"));
    let b = room(&[("bad.zip", zip(&all))]);
    let r = out(&b, "bad.zip");
    assert_eq!(tree(&b.r), ["bad.zip", "to", "to/bad", "to/bad/_con.txt", "to/bad/dot._", "to/bad/good", "to/bad/good/A (2).TXT", "to/bad/good/a.txt", "to/bad/link", "to/bad/link/through.txt", "to/bad/sub", "to/bad/sub/_aux", "to/bad/tab_here.txt"]);
    assert_eq!((r.misses.len(), r.misses.iter().all(|m| m.why == Why::Unsafe)), (7, true));
    assert_eq!(std::fs::read_to_string(b.r.join("to/bad/good/A (2).TXT")).unwrap(), "GOOD/A.TXT");
    assert!(!b.r.join("to/bad/link").symlink_metadata().unwrap().file_type().is_symlink());
  }

  #[test]
  fn traps_and_lies_leave_nothing_behind() {
    let big = |n| Made { size: Some(3_000_000_000), ..plain(n, "x") };
    let long = Made { size: Some(2), ..plain("a.txt", "longer than it says") };
    let b = room(&[("trap.zip", zip(&[big("a"), big("b")])), ("lie.zip", zip(&[long])), ("cut.zip", zip(&[plain("a.txt", "abc"), plain("b.txt", "def")])[..60].to_vec()), ("not.zip", b"this is only text, not an archive at all".to_vec()), ("none.zip", vec![])]);
    let why = |n: &str| out(&b, n).misses.first().map(|m| m.why);
    assert_eq!(why("trap.zip"), Some(Why::Trap));
    for n in ["lie.zip", "cut.zip", "not.zip", "none.zip"] {
      assert!(matches!(why(n), Some(Why::Damaged | Why::Foreign)), "{n}: {:?}", why(n));
    }
    assert!(tree(&b.r.join("to")).is_empty());
    assert!(pack::a_trap(5 << 30, 1 << 20) && !pack::a_trap(5 << 30, 1 << 30) && !pack::a_trap(3 << 30, 10));
  }

  #[test]
  fn seven_zip_and_rar_open_like_a_zip() {
    let b = room(&[("one.txt", b"one".to_vec()), ("r.rar", rar("in/two.txt", b"two"))]);
    std::fs::create_dir(b.r.join("d")).unwrap();
    std::fs::write(b.r.join("d/three.txt"), "three").unwrap();
    tar(&b, &["--format=7zip", "-cf", "s.7z", "one.txt", "d"]);
    let go = AtomicBool::new(false);
    let names = |file: &str, inside: &str| {
      let l = read(&b.r.join(file).join(inside), &b.r.join(file), &go).unwrap();
      let mut n: Vec<_> = (0..l.len()).map(|i| (l.name(i), l.all[i].folder(), l.all[i].size)).collect();
      n.sort();
      n
    };
    assert_eq!(names("s.7z", ""), [("d".into(), true, 0), ("one.txt".into(), false, 3)]);
    assert_eq!(names("s.7z", "D"), [("three.txt".into(), false, 5)]);
    assert_eq!(names("r.rar", "in"), [("two.txt".into(), false, 3)]);
    assert_eq!(read(&b.r.join("r.rar\\no"), &b.r.join("r.rar"), &go).unwrap_err(), Fail::Gone);
    out(&b, "r.rar");
    out(&b, "s.7z");
    assert_eq!(tree(&b.r.join("to")), ["in", "in/two.txt", "s", "s/d", "s/d/three.txt", "s/one.txt"]);
    assert_eq!(std::fs::read_to_string(b.r.join("to/s/d/three.txt")).unwrap(), "three");
  }

  #[test]
  fn a_password_is_noticed_and_said() {
    let b = room(&[("one.txt", b"one".to_vec())]);
    tar(&b, &["--format=zip", "--options=zip:encryption=aes256", "--passphrase=secret", "-cf", "p.zip", "one.txt"]);
    assert!(index(&b.r.join("p.zip"), &AtomicBool::new(false)).unwrap().locked);
    let r = out(&b, "p.zip");
    assert_eq!((r.misses[0].why, r.record), (Why::Locked, None));
    assert!(tree(&b.r.join("to")).is_empty());
  }

  #[test]
  fn old_names_in_other_encodings_read_right() {
    let raw = |name: &'static [u8]| Made { name, flags: 0, ..plain("", "x") };
    let b = room(&[("j.zip", zip(&[raw(b"\x83\x65\x83\x58\x83\x67.txt")])), ("u.zip", zip(&[raw("été.txt".as_bytes()), plain("Ünï.txt", "y")]))]);
    let go = AtomicBool::new(false);
    let names = |f: &str| {
      let l = read(&b.r.join(f), &b.r.join(f), &go).unwrap();
      (0..l.len()).map(|i| l.name(i)).collect::<Vec<_>>()
    };
    assert_eq!((names("j.zip"), names("u.zip")), (vec!["テスト.txt".to_string()], vec!["été.txt".to_string(), "Ünï.txt".into()]));
  }

  #[test]
  fn the_mark_of_the_web_goes_along() {
    let b = room(&[("w.zip", zip(&[plain("run.exe", "MZ"), plain("d/x.js", "1")]))]);
    std::fs::write(b.r.join("w.zip:Zone.Identifier"), "[ZoneTransfer]\r\nZoneId=3\r\n").unwrap();
    out(&b, "w.zip");
    let zone = |p: &Path| std::fs::read_to_string(format!("{}:Zone.Identifier", p.display())).unwrap_or_default();
    assert!(zone(&b.r.join("to\\w\\run.exe")).contains("ZoneId=3") && zone(&b.r.join("to\\w\\d\\x.js")).contains("ZoneId=3"));
    let l = lend(&b.r.join("w.zip"), &["run.exe".into()], true, &Hooks::quiet());
    assert!(zone(&l.made[0]).contains("ZoneId=3") && l.made[0].metadata().unwrap().permissions().readonly() && is_lent(&l.made[0]));
    let l = lend(&b.r.join("w.zip"), &["d".into()], false, &Hooks::quiet());
    assert_eq!(tree(&l.made[0]), ["x.js"]);
    sweep(Duration::ZERO, false);
    assert!(!l.made[0].exists());
  }

  #[test]
  fn stop_leaves_nothing_and_a_second_copy_gets_its_own_name() {
    let text = "x".repeat(3 << 20);
    let all: Vec<String> = (0..40).map(|i| format!("{i}.txt")).collect();
    let b = room(&[("a.zip", zip(&all.iter().map(|n| plain(n, &text)).collect::<Vec<_>>()))]);
    let stop = std::sync::Arc::new(AtomicBool::new(false));
    let end = stop.clone();
    let hooks = Hooks { stop, tell: Arc::new(move |_| end.store(true, Ordering::Relaxed)), ..Hooks::quiet() };
    let (file, to) = (b.r.join("a.zip"), b.r.join("to"));
    let r = unpack(&Job::Unpack(file.clone(), vec![], to.clone()), &file, &[], &to, &hooks);
    assert!(r.stopped && r.record.is_none() && tree(&to).is_empty());
    out(&b, "a.zip");
    std::fs::write(b.r.join("to/a/0.txt"), "mine").unwrap();
    let second = out(&b, "a.zip");
    assert_eq!(paths::name(&second.made[0]), "a (2)");
    assert_eq!(std::fs::read_to_string(b.r.join("to/a/0.txt")).unwrap(), "mine");
  }

  #[test]
  fn a_zip_made_here_comes_back_the_same_and_replaces_nothing() {
    let b = room(&[("naïve 日本.txt", b"hello".to_vec()), ("naïve 日本.zip", b"mine".to_vec()), ("empty.zip", zip(&[]))]);
    std::fs::create_dir_all(b.r.join("d/none")).unwrap();
    std::fs::write(b.r.join("d/a.bin"), vec![7u8; 100_000]).unwrap();
    crate::sys::clean::tests::junction(&b.r.join("d\\loop"), &b.r);
    let go = |l: &[&str]| {
      let from: Vec<PathBuf> = l.iter().map(|n| b.r.join(n)).collect();
      pack(&Job::Pack(from.clone(), b.r.clone()), &from, &b.r, &Hooks::quiet())
    };
    let one = go(&["naïve 日本.txt"]);
    assert_eq!((paths::name(&one.made[0]), std::fs::read(b.r.join("naïve 日本.zip")).unwrap()), ("naïve 日本 (2).zip".into(), b"mine".to_vec()));
    let two = go(&["d"]);
    assert_eq!((paths::name(&two.made[0]).as_str(), two.misses.len(), two.misses[0].why), ("d.zip", 1, Why::Unsafe));
    out(&b, "d.zip");
    out(&b, "empty.zip");
    let r = unpack(&Job::Unpack(one.made[0].clone(), vec![], b.r.clone()), &one.made[0], &[], &b.r.join("to"), &Hooks::quiet());
    assert_eq!(std::fs::read_to_string(r.made[0].join("naïve 日本.txt")).unwrap(), "hello");
    assert_eq!(tree(&b.r.join("to")), ["d", "d/a.bin", "d/none", "empty", "naïve 日本 (2)", "naïve 日本 (2)/naïve 日本.txt"]);
    assert_eq!(std::fs::read(b.r.join("to/d/a.bin")).unwrap(), vec![7u8; 100_000]);
    assert!(!tree(&b.r).iter().any(|n| n.contains(".luna-")));
  }
}
