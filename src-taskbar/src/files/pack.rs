use super::engine::Why;
use super::names::{self, clean, Tree};
use super::paths;
use crate::canvas::{pcw, wide};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::ffi::{c_char, c_int, c_void, CStr};
use std::io::{Read, Seek, SeekFrom, Write};
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant, SystemTime};
use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32};

pub const MOST_ITEMS: usize = 500_000;
const TELL: Duration = Duration::from_millis(60);
const TRAP: (u64, u64) = (4 << 30, 500);
const SPARE: u64 = 256 << 20;
const MOST_MISSES: usize = 500;
const TO_UNIX: i64 = 11_644_473_600;
const TICKS: i64 = 10_000_000;

const OK: c_int = 0;
const END: c_int = 1;
const WARN: c_int = -20;
const FOLDER: u32 = 0o040000;
const FILE: u32 = 0o100000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Bad {
  Locked,
  Damaged,
  Foreign,
  TooMany,
  Trap,
  Unsafe,
  Full,
  Changed,
  Windows(u32),
}

impl Bad {
  fn of(e: &std::io::Error) -> Bad {
    match e.raw_os_error().unwrap_or(0) as u32 {
      112 | 39 => Bad::Full,
      c => Bad::Windows(c),
    }
  }

  pub fn why(self) -> Why {
    match self {
      Bad::Locked => Why::Locked,
      Bad::Damaged => Why::Damaged,
      Bad::Foreign => Why::Foreign,
      Bad::TooMany => Why::TooMany,
      Bad::Trap => Why::Trap,
      Bad::Unsafe => Why::Unsafe,
      Bad::Full => Why::Full,
      Bad::Changed => Why::InUse,
      Bad::Windows(c) => Why::from(0x8007_0000 | c & 0xffff),
    }
  }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub enum Ask {
  List(PathBuf),
  Take { file: PathBuf, to: PathBuf, picks: Vec<String>, mark: Option<String>, read_only: bool },
  Make { file: PathBuf, from: Vec<PathBuf> },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Say {
  Item(u32, bool, u64, i64, String),
  Locked,
  At(u64, u64, u64, u64),
  Miss(String, Bad),
  End(Option<Bad>),
}

type Handle = *mut c_void;

macro_rules! library {
  ($($name:ident: fn($($arg:ty),*) $(-> $ret:ty)?;)*) => {
    #[allow(non_snake_case)]
    struct Lib { $($name: unsafe extern "C" fn($($arg),*) $(-> $ret)?,)* }

    impl Lib {
      fn load() -> Option<Lib> {
        unsafe {
          let m = LoadLibraryExW(windows::core::w!("archiveint.dll"), None, LOAD_LIBRARY_SEARCH_SYSTEM32).ok()?;
          Some(Lib { $($name: std::mem::transmute::<unsafe extern "system" fn() -> isize, unsafe extern "C" fn($($arg),*) $(-> $ret)?>(GetProcAddress(m, windows::core::PCSTR(concat!("archive_", stringify!($name), "\0").as_ptr()))?),)* })
        }
      }
    }
  };
}

library! {
  read_new: fn() -> Handle;
  read_support_format_zip: fn(Handle) -> c_int;
  read_support_format_7zip: fn(Handle) -> c_int;
  read_support_format_rar: fn(Handle) -> c_int;
  read_support_format_rar5: fn(Handle) -> c_int;
  read_set_options: fn(Handle, *const c_char) -> c_int;
  read_open_filename_w: fn(Handle, *const u16, usize) -> c_int;
  read_next_header2: fn(Handle, Handle) -> c_int;
  read_data_block: fn(Handle, *mut *const u8, *mut usize, *mut i64) -> c_int;
  read_free: fn(Handle) -> c_int;
  error_string: fn(Handle) -> *const c_char;
  entry_new2: fn(Handle) -> Handle;
  entry_free: fn(Handle);
  entry_clear: fn(Handle) -> Handle;
  entry_pathname_w: fn(Handle) -> *const u16;
  entry_size: fn(Handle) -> i64;
  entry_size_is_set: fn(Handle) -> c_int;
  entry_mtime: fn(Handle) -> i64;
  entry_mtime_is_set: fn(Handle) -> c_int;
  entry_filetype: fn(Handle) -> u16;
  entry_hardlink_w: fn(Handle) -> *const u16;
  entry_is_encrypted: fn(Handle) -> c_int;
  write_new: fn() -> Handle;
  write_set_format_zip: fn(Handle) -> c_int;
  write_set_options: fn(Handle, *const c_char) -> c_int;
  write_open_filename_w: fn(Handle, *const u16) -> c_int;
  write_header: fn(Handle, Handle) -> c_int;
  write_data: fn(Handle, *const u8, usize) -> isize;
  write_close: fn(Handle) -> c_int;
  write_free: fn(Handle) -> c_int;
  entry_copy_pathname_w: fn(Handle, *const u16);
  entry_set_size: fn(Handle, i64);
  entry_set_mtime: fn(Handle, i64, i32);
  entry_set_filetype: fn(Handle, u32);
  entry_set_perm: fn(Handle, u16);
}

struct Entry {
  name: String,
  dir: bool,
  plain: bool,
  locked: bool,
  size: Option<u64>,
  when: i64,
}

struct Reader<'l> {
  lib: &'l Lib,
  a: Handle,
  e: Handle,
}

impl Drop for Reader<'_> {
  fn drop(&mut self) {
    unsafe {
      (self.lib.entry_free)(self.e);
      (self.lib.read_free)(self.a);
    }
  }
}

fn reason(lib: &Lib, a: Handle) -> Bad {
  let raw = unsafe { (lib.error_string)(a) };
  let text = if raw.is_null() { String::new() } else { unsafe { CStr::from_ptr(raw) }.to_string_lossy().to_lowercase() };
  if ["ncrypt", "passphrase", "password"].iter().any(|w| text.contains(w)) {
    Bad::Locked
  } else if ["unsupported", "not supported", "unrecognized archive"].iter().any(|w| text.contains(w)) {
    Bad::Foreign
  } else {
    Bad::Damaged
  }
}

impl Reader<'_> {
  fn open<'l>(lib: &'l Lib, file: &Path, page: &CStr) -> Result<Reader<'l>, Bad> {
    std::fs::File::open(paths::whole(file)).map_err(|e| Bad::of(&e))?;
    unsafe {
      let a = (lib.read_new)();
      let r = Reader { lib, a, e: (lib.entry_new2)(a) };
      for f in [lib.read_support_format_zip, lib.read_support_format_7zip, lib.read_support_format_rar, lib.read_support_format_rar5] {
        f(a);
      }
      (lib.read_set_options)(a, page.as_ptr());
      let name = wide(&paths::whole(file).to_string_lossy());
      if (lib.read_open_filename_w)(a, name.as_ptr(), 1 << 18) != OK { Err(reason(lib, a)) } else { Ok(r) }
    }
  }

  fn next(&mut self) -> Result<Option<Entry>, Bad> {
    let l = self.lib;
    unsafe {
      match (l.read_next_header2)(self.a, self.e) {
        END => return Ok(None),
        OK | WARN => {}
        _ => return Err(reason(l, self.a)),
      }
      let raw = (l.entry_pathname_w)(self.e);
      let name = if raw.is_null() { String::new() } else { windows::core::PCWSTR(raw).to_string().unwrap_or_default() };
      let kind = (l.entry_filetype)(self.e) as u32;
      let when = if (l.entry_mtime_is_set)(self.e) != 0 { (l.entry_mtime)(self.e).clamp(-TO_UNIX, 200_000_000_000) } else { -TO_UNIX };
      Ok(Some(Entry {
        name,
        dir: kind == FOLDER,
        plain: matches!(kind, FOLDER | FILE) && (l.entry_hardlink_w)(self.e).is_null(),
        locked: (l.entry_is_encrypted)(self.e) != 0,
        size: ((l.entry_size_is_set)(self.e) != 0).then(|| (l.entry_size)(self.e).max(0) as u64),
        when: (when + TO_UNIX) * TICKS,
      }))
    }
  }

  fn block(&mut self) -> Result<Option<(&[u8], u64)>, Bad> {
    let (mut at, mut len, mut from) = (std::ptr::null(), 0usize, 0i64);
    unsafe {
      match (self.lib.read_data_block)(self.a, &mut at, &mut len, &mut from) {
        END => Ok(None),
        OK if len == 0 => Ok(Some((&[], from.max(0) as u64))),
        OK => Ok(Some((std::slice::from_raw_parts(at, len), from.max(0) as u64))),
        _ => Err(reason(self.lib, self.a)),
      }
    }
  }
}

struct Plan {
  tree: Tree,
  ids: Vec<Option<u32>>,
  about: HashMap<u32, (u64, i64)>,
  locked: bool,
  size: u64,
  left_out: Vec<String>,
}

fn plan(lib: &Lib, file: &Path) -> Result<Plan, Bad> {
  let (mut list, mut names) = (vec![], vec![]);
  let mut r = Reader::open(lib, file, c"zip:hdrcharset=CP437")?;
  while let Some(mut e) = r.next()? {
    if list.len() >= MOST_ITEMS {
      return Err(Bad::TooMany);
    }
    names.push(std::mem::take(&mut e.name));
    list.push(e);
  }
  drop(r);
  if names.iter().any(|n| !n.is_ascii()) {
    let mut other = Reader::open(lib, file, c"zip:hdrcharset=CP1251")?;
    let mut unsure = vec![];
    for (i, name) in names.iter().enumerate() {
      match other.next()? {
        Some(e) if e.name != *name => unsure.push(i),
        Some(_) => {}
        None => return Err(Bad::Damaged),
      }
    }
    names::decode(&mut names, &unsure);
  }
  let mut p = Plan { tree: Tree::default(), ids: Vec::with_capacity(list.len()), about: HashMap::new(), locked: false, size: 0, left_out: vec![] };
  for (name, e) in names.into_iter().zip(&list) {
    let dir = e.dir || name.ends_with(['/', '\\']);
    let Some(parts) = clean(&name).filter(|_| e.plain) else {
      if !name.trim_matches(['.', '/', '\\']).is_empty() {
        p.left_out.push(name.chars().map(|c| if c.is_control() { ' ' } else { c }).take(200).collect());
      }
      p.ids.push(None);
      continue;
    };
    let id = p.tree.add(&parts, dir);
    if p.tree.all.len() > MOST_ITEMS {
      return Err(Bad::TooMany);
    }
    p.locked |= e.locked;
    p.size = p.size.saturating_add(e.size.unwrap_or(0));
    p.about.insert(id, (e.size.unwrap_or(0), e.when));
    p.ids.push(Some(id));
  }
  Ok(p)
}

fn free(at: &Path) -> (u64, u64) {
  let (mut free, mut all) = (0, 0);
  let _ = unsafe { GetDiskFreeSpaceExW(pcw(&wide(&at.to_string_lossy())), Some(&mut free), Some(&mut all), None) };
  (free, all)
}

pub fn a_trap(grown: u64, packed: u64) -> bool {
  grown > TRAP.0 && grown / packed.max(1) > TRAP.1
}

struct Meter<'t> {
  tell: &'t mut dyn FnMut(Say),
  last: Instant,
  done: u64,
  all: u64,
  items: (u64, u64),
}

impl Meter<'_> {
  fn go(&mut self, by: u64) {
    self.done += by;
    if self.last.elapsed() >= TELL {
      self.last = Instant::now();
      (self.tell)(Say::At(self.done, self.all, self.items.0, self.items.1));
    }
  }
}

struct Take<'p> {
  to: &'p Path,
  mark: Option<&'p str>,
  read_only: bool,
  room: u64,
  packed: u64,
}

fn write(r: &mut Reader, at: &Path, e: &Entry, t: &Take, m: &mut Meter, stop: &AtomicBool) -> Result<(), Bad> {
  let io = |e: std::io::Error| Bad::of(&e);
  let mut f = std::fs::File::options().write(true).create_new(true).open(at).map_err(io)?;
  let mut spot = 0u64;
  while let Some((b, from)) = r.block()? {
    if stop.load(Ordering::Relaxed) {
      return Err(Bad::Changed);
    }
    let end = from.checked_add(b.len() as u64).ok_or(Bad::Damaged)?;
    if from < spot || e.size.is_some_and(|s| end > s) {
      return Err(Bad::Damaged);
    }
    if m.done + (end - spot) > t.room {
      return Err(Bad::Full);
    }
    if a_trap(m.done + (end - spot), t.packed) {
      return Err(Bad::Trap);
    }
    if from > spot {
      f.seek(SeekFrom::Start(from)).map_err(io)?;
    }
    f.write_all(b).map_err(io)?;
    m.go(end - spot);
    spot = end;
  }
  if e.size.is_some_and(|s| s != spot) {
    return Err(Bad::Damaged);
  }
  if let Some(mark) = t.mark {
    let mut name = at.as_os_str().to_os_string();
    name.push(":Zone.Identifier");
    std::fs::write(name, mark).map_err(io)?;
  }
  if e.when > 0 {
    let _ = f.set_modified(SystemTime::UNIX_EPOCH + Duration::from_nanos(((e.when - TO_UNIX * TICKS).max(0) as u64).saturating_mul(100)));
  }
  drop(f);
  if t.read_only {
    if let Ok(m) = at.metadata() {
      let mut p = m.permissions();
      p.set_readonly(true);
      let _ = std::fs::set_permissions(at, p);
    }
  }
  Ok(())
}

fn picked(p: &Plan, picks: &[String]) -> HashMap<u32, PathBuf> {
  let want: HashSet<String> = picks.iter().map(|s| s.to_lowercase()).collect();
  let mut out: HashMap<u32, PathBuf> = HashMap::new();
  for (i, n) in p.tree.all.iter().enumerate() {
    let to = match out.get(&n.parent) {
      Some(up) => up.join(&n.name),
      None if picks.is_empty() && n.parent == names::TOP => PathBuf::from(&n.name),
      None if !picks.is_empty() && want.contains(&p.tree.path(i as u32).join("\\").to_lowercase()) => PathBuf::from(&n.name),
      None => continue,
    };
    out.insert(i as u32, to);
  }
  out
}

fn take(lib: &Lib, file: &Path, t: &Take, picks: &[String], stop: &AtomicBool, tell: &mut dyn FnMut(Say)) -> Result<(), Bad> {
  let p = plan(lib, file)?;
  let to = picked(&p, picks);
  if to.is_empty() && (!picks.is_empty() || !p.left_out.is_empty()) {
    return Err(if p.left_out.is_empty() { Bad::Windows(2) } else { Bad::Unsafe });
  }
  let all: u64 = to.keys().filter_map(|i| p.about.get(i)).fold(0u64, |s, a| s.saturating_add(a.0));
  if a_trap(all, t.packed) {
    return Err(Bad::Trap);
  }
  if all > t.room {
    return Err(Bad::Full);
  }
  if picks.is_empty() {
    p.left_out.iter().take(MOST_MISSES).for_each(|n| tell(Say::Miss(n.clone(), Bad::Unsafe)));
  }
  let root = paths::whole(t.to);
  let mut dirs: Vec<&PathBuf> = to.iter().filter(|(i, _)| p.tree.all[**i as usize].dir).map(|(_, d)| d).collect();
  dirs.sort();
  for d in dirs {
    std::fs::create_dir_all(root.join(d)).map_err(|e| Bad::of(&e))?;
  }
  let files = to.keys().filter(|i| !p.tree.all[**i as usize].dir).count() as u64;
  let mut m = Meter { tell, last: Instant::now(), done: 0, all, items: (0, files) };
  let mut r = Reader::open(lib, file, c"zip:hdrcharset=CP437")?;
  let (mut misses, mut last, mut i) = (0, Bad::Damaged, 0);
  while m.items.0 < files {
    if stop.load(Ordering::Relaxed) {
      return Ok(());
    }
    let Some(e) = r.next()? else { break };
    let id = p.ids.get(i).copied().ok_or(Bad::Damaged)?;
    i += 1;
    let Some((id, rel)) = id.and_then(|id| Some((id, to.get(&id)?))).filter(|(id, _)| !p.tree.all[*id as usize].dir) else { continue };
    let at = root.join(rel);
    m.items.0 += 1;
    if let Err(why) = write(&mut r, &at, &e, t, &mut m, stop) {
      let _ = std::fs::remove_file(&at);
      if stop.load(Ordering::Relaxed) {
        return Ok(());
      }
      if matches!(why, Bad::Full | Bad::Trap) {
        return Err(why);
      }
      misses += 1;
      last = why;
      if misses <= MOST_MISSES {
        (m.tell)(Say::Miss(p.tree.path(id).join("\\"), why));
      }
    }
    m.go(0);
  }
  if misses as u64 == files && files > 0 {
    return Err(if p.locked { Bad::Locked } else { last });
  }
  Ok(())
}

struct Writer<'l> {
  lib: &'l Lib,
  a: Handle,
  e: Handle,
}

impl Drop for Writer<'_> {
  fn drop(&mut self) {
    unsafe {
      (self.lib.entry_free)(self.e);
      (self.lib.write_free)(self.a);
    }
  }
}

fn walk(at: &Path, name: String, out: &mut Vec<(PathBuf, String, bool)>, misses: &mut Vec<(String, Bad)>, stop: &AtomicBool) {
  let mut todo = vec![(at.to_path_buf(), name)];
  while let Some((p, name)) = todo.pop().filter(|_| !stop.load(Ordering::Relaxed)) {
    let m = match p.symlink_metadata() {
      Ok(m) => m,
      Err(e) => {
        misses.push((name, Bad::of(&e)));
        continue;
      }
    };
    if m.file_type().is_symlink() {
      misses.push((name, Bad::Unsafe));
    } else if m.is_dir() {
      match std::fs::read_dir(&p) {
        Ok(l) => todo.extend(l.flatten().map(|e| (e.path(), format!("{name}/{}", e.file_name().to_string_lossy())))),
        Err(e) => misses.push((name.clone(), Bad::of(&e))),
      }
      out.push((p, format!("{name}/"), true));
    } else {
      out.push((p, name, false));
    }
  }
}

fn make(lib: &Lib, file: &Path, from: &[PathBuf], stop: &AtomicBool, tell: &mut dyn FnMut(Say)) -> Result<(), Bad> {
  let (mut list, mut misses) = (vec![], vec![]);
  for f in from {
    walk(&paths::whole(f), paths::name(f), &mut list, &mut misses, stop);
  }
  let all = list.iter().filter(|l| !l.2).filter_map(|l| l.0.metadata().ok()).map(|m| m.len()).sum();
  let mut m = Meter { tell, last: Instant::now(), done: 0, all, items: (0, list.len() as u64) };
  let a = unsafe { (lib.write_new)() };
  let w = Writer { lib, a, e: unsafe { (lib.entry_new2)(a) } };
  let ok = |code: c_int| if code == OK || code == WARN { Ok(()) } else { Err(reason_out(lib, a)) };
  let name = wide(&paths::whole(file).to_string_lossy());
  unsafe {
    ok((lib.write_set_format_zip)(a))?;
    ok((lib.write_set_options)(a, c"zip:hdrcharset=UTF-8".as_ptr()))?;
    ok((lib.write_open_filename_w)(a, name.as_ptr()))?;
  }
  let mut buf = vec![0u8; 1 << 20];
  let mut held = 0;
  for (path, name, dir) in list {
    if stop.load(Ordering::Relaxed) {
      return Ok(());
    }
    m.items.0 += 1;
    let opened = if dir { path.metadata().map(|x| (None, x)) } else { std::fs::File::options().read(true).share_mode(7).open(&path).and_then(|f| f.metadata().map(|x| (Some(f), x))) };
    let (f, about) = match opened {
      Ok(x) => x,
      Err(e) => {
        misses.push((name, Bad::of(&e)));
        continue;
      }
    };
    let size = if dir { 0 } else { about.len() };
    let when = about.last_write_time() as i64 / TICKS - TO_UNIX;
    unsafe {
      (lib.entry_clear)(w.e);
      (lib.entry_copy_pathname_w)(w.e, wide(&name).as_ptr());
      (lib.entry_set_filetype)(w.e, if dir { FOLDER } else { FILE });
      (lib.entry_set_perm)(w.e, if dir { 0o755 } else { 0o644 });
      (lib.entry_set_size)(w.e, size as i64);
      (lib.entry_set_mtime)(w.e, when, 0);
      ok((lib.write_header)(a, w.e))?;
    }
    held += 1;
    let Some(mut f) = f else { continue };
    let mut left = size;
    while left > 0 {
      if stop.load(Ordering::Relaxed) {
        return Ok(());
      }
      let most = left.min(buf.len() as u64) as usize;
      let n = match f.read(&mut buf[..most]) {
        Ok(0) => {
          (m.tell)(Say::Miss(name, Bad::Changed));
          return Err(Bad::Changed);
        }
        Ok(n) => n,
        Err(e) => {
          (m.tell)(Say::Miss(name, Bad::of(&e)));
          return Err(Bad::of(&e));
        }
      };
      let mut sent = 0;
      while sent < n {
        let k = unsafe { (lib.write_data)(a, buf[sent..n].as_ptr(), n - sent) };
        if k <= 0 {
          return Err(reason_out(lib, a));
        }
        sent += k as usize;
      }
      left -= n as u64;
      m.go(n as u64);
    }
  }
  misses.iter().take(MOST_MISSES).for_each(|(n, b)| (m.tell)(Say::Miss(n.clone(), *b)));
  if held == 0 {
    return Err(misses.first().map_or(Bad::Windows(2), |m| m.1));
  }
  ok(unsafe { (lib.write_close)(a) })
}

fn reason_out(lib: &Lib, a: Handle) -> Bad {
  let raw = unsafe { (lib.error_string)(a) };
  let text = if raw.is_null() { String::new() } else { unsafe { CStr::from_ptr(raw) }.to_string_lossy().to_lowercase() };
  if text.contains("space") || text.contains("write error") { Bad::Full } else if text.contains("denied") || text.contains("open") { Bad::Windows(5) } else { Bad::Windows(31) }
}

pub fn serve(ask: &Ask, stop: &AtomicBool, tell: &mut dyn FnMut(Say)) {
  let Some(lib) = Lib::load() else { return tell(Say::End(Some(Bad::Foreign))) };
  let done = match ask {
    Ask::List(file) => plan(&lib, file).map(|p| {
      if p.locked {
        tell(Say::Locked);
      }
      p.left_out.iter().take(MOST_MISSES).for_each(|n| tell(Say::Miss(n.clone(), Bad::Unsafe)));
      for (i, n) in p.tree.all.iter().enumerate() {
        let (size, when) = p.about.get(&(i as u32)).copied().unwrap_or_default();
        tell(Say::Item(n.parent, n.dir, size, when, n.name.clone()));
      }
    }),
    Ask::Take { file, to, picks, mark, read_only } => {
      let (room, all) = free(to);
      let packed = file.metadata().map_or(0, |m| m.len());
      let t = Take { to, mark: mark.as_deref(), read_only: *read_only, room: room.saturating_sub(SPARE.min(all / 20)), packed };
      take(&lib, file, &t, picks, stop, tell)
    }
    Ask::Make { file, from } => make(&lib, file, from, stop, tell),
  };
  tell(Say::End(done.err()));
}

pub fn child() -> i32 {
  let mut line = String::new();
  if std::io::stdin().read_line(&mut line).is_err() {
    return 2;
  }
  let Ok(ask) = serde_json::from_str::<Ask>(&line) else { return 2 };
  let mut out = std::io::BufWriter::with_capacity(1 << 16, std::io::stdout().lock());
  serve(&ask, &AtomicBool::new(false), &mut |s| {
    let live = matches!(s, Say::At(..) | Say::End(_));
    let sent = serde_json::to_writer(&mut out, &s).is_ok() && out.write_all(b"\n").is_ok() && (!live || out.flush().is_ok());
    if !sent {
      std::process::exit(3);
    }
  });
  0
}
