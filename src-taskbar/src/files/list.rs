use super::paths;
use crate::when::Day;
use crate::canvas::{pcw, wide};
use serde::{Deserialize, Serialize};
use std::borrow::Cow;
use std::collections::HashMap;
use std::ffi::OsString;
use std::fs::OpenOptions;
use std::os::windows::ffi::OsStringExt;
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::io::AsRawHandle;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use windows::Win32::Foundation::{ERROR_NO_MORE_FILES, HANDLE, LPARAM, SYSTEMTIME};
use windows::Win32::Globalization::*;
use windows::Win32::Storage::FileSystem::*;
use windows::Win32::System::Time::{FileTimeToSystemTime, SystemTimeToTzSpecificLocalTime};
use windows::Win32::UI::Shell::{SHGetFileInfoW, SHFILEINFOW, SHGFI_TYPENAME, SHGFI_USEFILEATTRIBUTES};

const PIECE: usize = 256 << 10;
const FIRST_PART: usize = 4000;
const TICKS: i64 = 10_000_000;
const TO_UNIX: i64 = 11_644_473_600;
pub const KEPT_ELSEWHERE: u32 = 0x0040_0000 | 0x0004_0000 | 0x1000;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Entry {
  at: u32,
  len: u16,
  link: bool,
  pub weighed: bool,
  pub looks: u32,
  pub size: u64,
  pub when: i64,
}

impl Entry {
  pub fn plain(looks: u32, size: u64, when: i64) -> Entry {
    Entry { looks, size, when, ..Default::default() }
  }

  pub fn of(m: &std::fs::Metadata) -> Entry {
    use std::os::windows::fs::MetadataExt;
    Entry { looks: m.file_attributes(), link: m.file_type().is_symlink(), size: m.len(), when: m.last_write_time() as i64, ..Default::default() }
  }

  pub fn known_size(&self) -> Option<u64> {
    (!self.folder() || self.weighed).then_some(self.size)
  }

  pub fn folder(&self) -> bool {
    self.looks & FILE_ATTRIBUTE_DIRECTORY.0 != 0
  }

  pub fn link(&self) -> bool {
    self.link
  }

  pub fn hidden(&self) -> bool {
    self.looks & FILE_ATTRIBUTE_HIDDEN.0 != 0
  }

  pub fn online_only(&self) -> bool {
    self.looks & KEPT_ELSEWHERE != 0
  }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Listing {
  names: Vec<u16>,
  pub all: Vec<Entry>,
  from: Vec<Arc<Path>>,
  real: Vec<PathBuf>,
  pub more: bool,
  pub gone: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fail {
  NoAccess,
  Gone,
  NotReady,
  Offline,
  NoList,
  Locked,
  Damaged,
  Foreign,
  TooMany,
  Other(u32),
}

impl Fail {
  pub fn from(code: u32) -> Fail {
    match code {
      5 | 1314 => Fail::NoAccess,
      2 | 3 | 123 | 267 => Fail::Gone,
      21 | 1112 | 15 => Fail::NotReady,
      51 | 53 | 55 | 59 | 64 | 65 | 67 | 71 | 121 | 1203 | 1222 | 1231 | 1232 | 1326 => Fail::Offline,
      c => Fail::Other(c),
    }
  }

  pub fn words(self) -> (&'static str, &'static str) {
    match self {
      Fail::NoAccess => ("You don't have permission to open this folder", "Open it as administrator, or ask the owner for access"),
      Fail::Gone => ("This folder is gone", "It was moved, renamed or deleted. Go up or pick another folder"),
      Fail::NotReady => ("There is nothing in this drive", "Put in a disk or card, then try again"),
      Fail::Offline => ("This network place did not answer", "Check your connection, then try again"),
      Fail::NoList => ("The list of your files could not be made", "Is the disk full? Free some space, then try again"),
      Fail::Locked => ("This archive has a password", "Open it with an app that can ask for the password"),
      Fail::Damaged => ("This archive is damaged", "Get it again from where it came from, then try again"),
      Fail::Foreign => ("This archive can't be read here", "It uses a format Windows can't read. Try another app"),
      Fail::TooMany => ("This archive holds too many files", "Luna Files opens up to 500,000. Try another app"),
      Fail::Other(_) => ("This folder could not be opened", "Try again. If it keeps failing, check the drive for errors"),
    }
  }
}

impl Listing {
  pub fn len(&self) -> usize {
    self.all.len()
  }

  pub fn raw(&self, i: usize) -> &[u16] {
    let e = &self.all[i];
    &self.names[e.at as usize..e.at as usize + e.len as usize]
  }

  pub fn name(&self, i: usize) -> String {
    String::from_utf16_lossy(self.raw(i))
  }

  pub fn os(&self, i: usize) -> OsString {
    OsString::from_wide(self.raw(i))
  }

  pub fn ext(&self, i: usize) -> String {
    ext(self.raw(i), self.all[i].folder())
  }

  pub fn push(&mut self, name: &[u16], e: Entry) {
    self.all.push(Entry { at: self.names.len() as u32, len: name.len() as u16, ..e });
    self.names.extend_from_slice(name);
  }

  pub fn push_from(&mut self, name: &[u16], e: Entry, folder: Arc<Path>) {
    self.push(name, e);
    self.from.push(folder);
  }

  pub fn push_held(&mut self, name: &[u16], e: Entry, folder: Arc<Path>, real: PathBuf) {
    self.push_from(name, e, folder);
    self.real.push(real);
  }

  pub fn is_held(&self) -> bool {
    !self.real.is_empty()
  }

  pub fn from(&self, i: usize) -> Option<&Arc<Path>> {
    self.from.get(i)
  }

  pub fn first_path(&self, i: usize) -> Option<PathBuf> {
    Some(self.from.get(i)?.join(self.os(i)))
  }

  pub fn path(&self, i: usize) -> Option<PathBuf> {
    self.real.get(i).cloned().or_else(|| self.first_path(i))
  }

  pub fn mark(&self, i: usize) -> Cow<'_, [u16]> {
    use std::os::windows::ffi::OsStrExt;
    match self.path(i) {
      Some(p) => Cow::Owned(p.as_os_str().encode_wide().collect()),
      None => Cow::Borrowed(self.raw(i)),
    }
  }

  pub fn find_mark(&self, mark: &[u16]) -> Option<usize> {
    (0..self.len()).find(|i| *self.mark(*i) == *mark)
  }

  pub fn find_all(&self, names: &[String]) -> Vec<u32> {
    if names.len() < 8 {
      return names.iter().filter_map(|n| self.find(n)).map(|i| i as u32).collect();
    }
    let low: std::collections::HashSet<String> = names.iter().map(|n| n.to_lowercase()).collect();
    (0..self.len() as u32).filter(|i| low.contains(&self.name(*i as usize).to_lowercase())).collect()
  }

  pub fn find(&self, name: &str) -> Option<usize> {
    let want: Vec<u16> = name.encode_utf16().collect();
    let low = name.to_lowercase();
    (0..self.len()).find(|i| self.raw(*i) == want).or_else(|| (0..self.len()).find(|i| self.all[*i].len as usize == want.len() && self.name(*i).to_lowercase() == low))
  }

  fn add(&mut self, b: &[u8]) {
    let word = |i: usize| u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]]);
    let long = |i: usize| i64::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3], b[i + 4], b[i + 5], b[i + 6], b[i + 7]]);
    let mut at = 0;
    while at + 68 <= b.len() {
      let (next, looks, len, tag) = (word(at) as usize, word(at + 56), word(at + 60) as usize, word(at + 64));
      let Some(name) = b.get(at + 68..at + 68 + len) else { break };
      let start = self.names.len();
      self.names.extend(name.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])));
      let n = &self.names[start..];
      if n == [46] || n == [46, 46] || n.is_empty() {
        self.names.truncate(start);
      } else {
        let link = looks & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0 && tag & 0x2000_0000 != 0;
        self.all.push(Entry { at: start as u32, len: (len / 2) as u16, link, weighed: false, looks, size: long(at + 40).max(0) as u64, when: long(at + 24) });
      }
      if next == 0 {
        break;
      }
      at += next;
    }
  }

  pub fn to_bytes(&self) -> Vec<u8> {
    let mut out = (self.all.len() as u32).to_le_bytes().to_vec();
    for i in 0..self.len() {
      let e = &self.all[i];
      out.extend_from_slice(&e.looks.to_le_bytes());
      out.push(e.link as u8);
      out.extend_from_slice(&e.size.to_le_bytes());
      out.extend_from_slice(&e.when.to_le_bytes());
      out.extend_from_slice(&e.len.to_le_bytes());
      self.raw(i).iter().for_each(|u| out.extend_from_slice(&u.to_le_bytes()));
    }
    out
  }

  pub fn from_bytes(b: &[u8]) -> Option<Listing> {
    let mut at = 0usize;
    let mut take = |n: usize| -> Option<&[u8]> {
      let s = b.get(at..at.checked_add(n)?)?;
      at += n;
      Some(s)
    };
    let n = u32::from_le_bytes(take(4)?.try_into().ok()?);
    let mut l = Listing::default();
    for _ in 0..n {
      let looks = u32::from_le_bytes(take(4)?.try_into().ok()?);
      let link = take(1)?[0] == 1;
      let size = u64::from_le_bytes(take(8)?.try_into().ok()?);
      let when = i64::from_le_bytes(take(8)?.try_into().ok()?);
      let len = u16::from_le_bytes(take(2)?.try_into().ok()?);
      let name: Vec<u16> = take(len as usize * 2)?.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
      if name.contains(&92) || name.contains(&47) {
        return None;
      }
      l.push(&name, Entry { looks, link, size, when, ..Default::default() });
    }
    Some(l)
  }
}

pub fn ext(name: &[u16], folder: bool) -> String {
  match name.iter().rposition(|c| *c == 46) {
    Some(i) if i > 0 && !folder && name.len() - i <= 24 => String::from_utf16_lossy(&name[i + 1..]).to_lowercase(),
    _ => String::new(),
  }
}

pub fn read(path: &Path, stop: &AtomicBool, mut part: impl FnMut(&Listing)) -> Result<Listing, Fail> {
  let code = |e: std::io::Error| Fail::from(e.raw_os_error().unwrap_or(0) as u32);
  let dir = OpenOptions::new().access_mode(FILE_LIST_DIRECTORY.0 | 0x0010_0000).share_mode(7).custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0).open(paths::whole(path)).map_err(code)?;
  let mut l = Listing::default();
  let mut buf = vec![0u64; PIECE / 8];
  let (mut told, mut last) = (0, std::time::Instant::now());
  while !stop.load(Ordering::Relaxed) {
    let got = unsafe { GetFileInformationByHandleEx(HANDLE(dir.as_raw_handle()), FileFullDirectoryInfo, buf.as_mut_ptr() as _, PIECE as u32) };
    match got {
      Ok(()) => l.add(unsafe { std::slice::from_raw_parts(buf.as_ptr() as *const u8, PIECE) }),
      Err(e) if e.code() == ERROR_NO_MORE_FILES.to_hresult() => break,
      Err(e) if l.all.is_empty() && e.code().0 as u32 & 0xffff == 87 => return slowly(path),
      Err(_) if !l.all.is_empty() => break,
      Err(e) => return Err(Fail::from(e.code().0 as u32 & 0xffff)),
    }
    let enough = if told == 0 { 80 } else { 400 };
    if last.elapsed().as_millis() > enough && (l.len() - told >= FIRST_PART || last.elapsed().as_millis() > 250) && l.len() > told {
      (told, last) = (l.len(), std::time::Instant::now());
      part(&l);
    }
  }
  Ok(l)
}

fn slowly(path: &Path) -> Result<Listing, Fail> {
  use std::os::windows::ffi::OsStrExt;
  let mut l = Listing::default();
  for e in std::fs::read_dir(path).map_err(|e| Fail::from(e.raw_os_error().unwrap_or(0) as u32))?.flatten() {
    let Ok(m) = e.metadata() else { continue };
    let name: Vec<u16> = e.file_name().encode_wide().collect();
    l.push(&name, Entry::of(&m));
  }
  Ok(l)
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum By {
  #[default]
  Name,
  Date,
  Type,
  Size,
  Where,
  Best,
}

pub const COLUMNS: [By; 4] = [By::Name, By::Date, By::Type, By::Size];

impl By {
  pub fn title(self) -> &'static str {
    match self {
      By::Name => "Name",
      By::Date => "Date changed",
      By::Type => "Type",
      By::Size => "Size",
      By::Where => "Folder",
      By::Best => "Best match",
    }
  }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Order {
  pub by: By,
  pub down: bool,
  pub group: Option<By>,
  pub hidden: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Group {
  pub name: String,
  pub from: usize,
  pub len: usize,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Sorted {
  pub rows: Vec<u32>,
  pub groups: Vec<Group>,
  pub all: Option<Arc<Sorted>>,
  pub sieve: Option<Arc<super::sieve::Sieve>>,
}

impl Sorted {
  pub fn whole(&self) -> &Sorted {
    self.all.as_deref().unwrap_or(self)
  }
}

pub fn type_name(ext: &str, folder: bool) -> String {
  static KNOWN: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
  if folder {
    return "Folder".into();
  }
  let known = KNOWN.get_or_init(Default::default);
  if let Some(n) = known.lock().ok().and_then(|k| k.get(ext).cloned()) {
    return n;
  }
  let mut info = SHFILEINFOW::default();
  let sample = wide(&if ext.is_empty() { "file".into() } else { format!("x.{ext}") });
  let how = SHGFI_TYPENAME | SHGFI_USEFILEATTRIBUTES;
  let done = unsafe { SHGetFileInfoW(pcw(&sample), FILE_ATTRIBUTE_NORMAL, Some(&mut info), size_of::<SHFILEINFOW>() as u32, how) };
  let name = Some(crate::sys::text(&info.szTypeName)).filter(|n| done != 0 && !n.is_empty() && !n.contains('.')).unwrap_or_else(|| if ext.is_empty() { "File".into() } else { format!("{} file", ext.to_uppercase()) });
  if let Ok(mut k) = known.lock() {
    k.insert(ext.into(), name.clone());
  }
  name
}

fn natural(name: &[u16], spare: &mut [u16], room: &mut Vec<u8>) -> usize {
  let how = LCMAP_SORTKEY | SORT_DIGITSASNUMBERS.0 | SORT_STRINGSORT.0 | NORM_IGNORECASE.0;
  let n = unsafe { LCMapStringEx(windows::core::PCWSTR::null(), how, name, Some(spare), None, None, LPARAM(0)) }.max(0) as usize;
  if n == 0 {
    name.iter().for_each(|u| room.extend_from_slice(&u.to_be_bytes()));
    return name.len() * 2;
  }
  room.extend(spare.iter().flat_map(|u| u.to_le_bytes()).take(n));
  n
}

struct Keyed {
  head: u64,
  at: u32,
  len: u32,
  i: u32,
}

fn by_name(l: &Listing, rows: Vec<u32>) -> Vec<u32> {
  if rows.len() < 2 {
    return rows;
  }
  let threads = if rows.len() < 2000 { 1 } else { std::thread::available_parallelism().map_or(4, |n| n.get()).min(8) };
  let each = rows.len().div_ceil(threads);
  let less = |a: &(Keyed, &[u8]), b: &(Keyed, &[u8])| a.0.head.cmp(&b.0.head).then_with(|| a.1.cmp(b.1)).then(a.0.i.cmp(&b.0.i));
  let rooms: Vec<(Vec<u8>, Vec<Keyed>)> = std::thread::scope(|s| {
    let jobs: Vec<_> = rows
      .chunks(each)
      .map(|c| {
        s.spawn(move || {
          let mut room = Vec::with_capacity(c.len() * 48);
          let mut spare = vec![0u16; 4096];
          let mut keys = Vec::with_capacity(c.len());
          for i in c {
            let at = room.len();
            let len = natural(l.raw(*i as usize), &mut spare, &mut room);
            let mut head = [0u8; 8];
            let n = len.min(8);
            head[..n].copy_from_slice(&room[at..at + n]);
            keys.push(Keyed { head: u64::from_be_bytes(head), at: at as u32, len: len as u32, i: *i });
          }
          keys.sort_unstable_by(|a, b| a.head.cmp(&b.head).then_with(|| room[a.at as usize..(a.at + a.len) as usize].cmp(&room[b.at as usize..(b.at + b.len) as usize])).then(a.i.cmp(&b.i)));
          (room, keys)
        })
      })
      .collect();
    jobs.into_iter().filter_map(|j| j.join().ok()).collect()
  });
  let mut lists: Vec<_> = rooms.iter().map(|(room, keys)| keys.iter().map(|k| (Keyed { ..*k }, &room[k.at as usize..(k.at + k.len) as usize])).peekable()).collect();
  if lists.len() == 1 {
    return rooms[0].1.iter().map(|k| k.i).collect();
  }
  let mut out = Vec::with_capacity(rows.len());
  loop {
    let mut best: Option<usize> = None;
    for n in 0..lists.len() {
      let (head, tail) = lists.split_at_mut(n);
      let Some(x) = tail[0].peek() else { continue };
      if best.is_none_or(|b| head[b].peek().is_some_and(|y| less(x, y).is_lt())) {
        best = Some(n);
      }
    }
    match best.and_then(|b| lists[b].next()) {
      Some(k) => out.push(k.0.i),
      None => return out,
    }
  }
}

pub fn local(when: i64) -> Option<SYSTEMTIME> {
  let t = windows::Win32::Foundation::FILETIME { dwLowDateTime: when as u32, dwHighDateTime: (when >> 32) as u32 };
  let (mut utc, mut here) = (SYSTEMTIME::default(), SYSTEMTIME::default());
  unsafe {
    FileTimeToSystemTime(&t, &mut utc).ok()?;
    SystemTimeToTzSpecificLocalTime(None, &utc, &mut here).ok()?;
  }
  Some(here)
}

pub fn date(when: i64) -> String {
  let Some(t) = local(when).filter(|_| when > 0) else { return String::new() };
  let (mut d, mut c) = ([0u16; 80], [0u16; 80]);
  let none = windows::core::PCWSTR::null();
  unsafe {
    GetDateFormatEx(none, DATE_SHORTDATE, Some(&t), none, Some(&mut d), none);
    GetTimeFormatEx(none, TIME_NOSECONDS, Some(&t), none, Some(&mut c));
  }
  format!("{} {}", crate::sys::text(&d), crate::sys::text(&c))
}

pub(super) fn day_of(when: i64) -> Option<i64> {
  let t = local(when)?;
  Some(Day { y: t.wYear as i32, m: t.wMonth as u32, d: t.wDay as u32 }.number())
}

fn date_group(when: i64, today: i64) -> (i64, &'static str) {
  let Some(day) = day_of(when) else { return (7, "Older") };
  let days = today - day;
  let week = (today + 3).rem_euclid(7);
  match days {
    ..0 => (0, "Later than today"),
    0 => (1, "Today"),
    1 => (2, "Yesterday"),
    d if d <= week => (3, "Earlier this week"),
    d if d <= week + 7 => (4, "Last week"),
    d if d <= 31 => (5, "The past month"),
    d if d <= 365 => (6, "The past year"),
    _ => (7, "Older"),
  }
}

const SIZES: [(u64, &str); 6] = [(0, "Empty"), (16 << 10, "Tiny, up to 16 KB"), (1 << 20, "Small, up to 1 MB"), (128 << 20, "Medium, up to 128 MB"), (1 << 30, "Large, up to 1 GB"), (u64::MAX, "Huge, over 1 GB")];

pub fn order(l: &Listing, o: &Order, now: i64) -> Sorted {
  let mut rows: Vec<u32> = (0..l.len() as u32).filter(|i| o.hidden || !l.all[*i as usize].hidden()).collect();
  if o.by != By::Best {
    rows = by_name(l, rows);
  }
  let e = |i: &u32| &l.all[*i as usize];
  let mut kinds: HashMap<String, u32> = HashMap::new();
  let mut kind = vec![];
  if o.by == By::Type || o.group == Some(By::Type) {
    let mut names: Vec<(String, String)> = vec![];
    let mut spot: HashMap<String, usize> = HashMap::new();
    let own: Vec<usize> = (0..l.len())
      .map(|i| {
        let ext = if l.all[i].folder() { "/".into() } else { l.ext(i) };
        *spot.entry(ext.clone()).or_insert_with(|| {
          names.push((type_name(&ext, ext == "/"), ext));
          names.len() - 1
        })
      })
      .collect();
    let mut ranked: Vec<usize> = (0..names.len()).collect();
    ranked.sort_by_key(|n| (names[*n].0.to_lowercase(), names[*n].1.clone()));
    let mut place = vec![0u32; names.len()];
    let mut last = 0;
    for (at, n) in ranked.iter().enumerate() {
      if at > 0 && names[*n].0 != names[ranked[at - 1]].0 {
        last = at as u32;
      }
      place[*n] = last;
      kinds.insert(names[*n].0.clone(), last);
    }
    kind = own.into_iter().map(|n| place[n]).collect();
  }
  match o.by {
    By::Name if o.down => rows.reverse(),
    By::Name => {}
    By::Date => rows.sort_by_key(|i| if o.down { -e(i).when } else { e(i).when }),
    By::Size => {
      let unknown = rows.iter().filter(|i| e(i).known_size().is_none()).count();
      let size = |i: &u32| e(i).known_size().map(|s| s as i64);
      rows.sort_by_key(|i| if o.down { -size(i).unwrap_or(-1) } else { size(i).unwrap_or(-1) });
      if !o.down {
        rows.rotate_left(unknown);
      }
    }
    By::Where => {
      let up: Vec<String> = (0..l.len()).map(|i| l.from(i).map(|p| p.to_string_lossy().to_lowercase()).unwrap_or_default()).collect();
      rows.sort_by(|a, b| {
        let by = up[*a as usize].cmp(&up[*b as usize]);
        if o.down { by.reverse() } else { by }
      });
    }
    By::Best => {}
    By::Type => rows.sort_by_key(|i| if o.down { -(kind[*i as usize] as i64) } else { kind[*i as usize] as i64 }),
  }
  if o.by != By::Best {
    rows.sort_by_key(|i| !e(i).folder());
  }
  let mut groups = vec![];
  if let Some(g) = o.group {
    let today = day_of(now).unwrap_or(0);
    let named: HashMap<u32, &String> = kinds.iter().map(|(n, k)| (*k, n)).collect();
    let key = |i: &u32| -> i64 {
      let x = e(i);
      match g {
        By::Date => date_group(x.when, today).0,
        By::Size => if x.known_size().is_none() { -1 } else { SIZES.iter().position(|s| x.size <= s.0).unwrap_or(5) as i64 },
        By::Type => kind[*i as usize] as i64,
        By::Name | By::Where | By::Best => letter(l.raw(*i as usize)) as i64,
      }
    };
    let keys: Vec<i64> = rows.iter().map(&key).collect();
    let mut at: Vec<usize> = (0..rows.len()).collect();
    let back = o.down && o.by == g;
    at.sort_by_key(|n| if back && g != By::Date { -keys[*n] } else if g == By::Date && !o.down && o.by == g { -keys[*n] } else { keys[*n] });
    let mut start = 0;
    while start < at.len() {
      let k = keys[at[start]];
      let len = at[start..].iter().take_while(|n| keys[**n] == k).count();
      let name = match g {
        By::Date => date_group(e(&rows[at[start]]).when, today).1.to_string(),
        By::Size => if k < 0 { "Folders".into() } else { SIZES[k as usize].1.to_string() },
        By::Type => named.get(&(k as u32)).map(|n| n.to_string()).unwrap_or_default(),
        By::Name | By::Where | By::Best => char::from_u32(k as u32).map(|c| if c == '#' { "Numbers and symbols".into() } else { c.to_string() }).unwrap_or_default(),
      };
      groups.push(Group { name, from: start, len });
      start += len;
    }
    rows = at.into_iter().map(|n| rows[n]).collect();
  }
  Sorted { rows, groups, ..Default::default() }
}

fn letter(name: &[u16]) -> u32 {
  let c = char::decode_utf16(name.iter().copied()).next().and_then(Result::ok).unwrap_or('#');
  if c.is_alphabetic() { c.to_uppercase().next().unwrap_or(c) as u32 } else { '#' as u32 }
}

pub fn now() -> i64 {
  (crate::when::now() + TO_UNIX) * TICKS
}

pub fn mostly_pictures(l: &Listing) -> bool {
  const PICTURES: [&str; 14] = ["jpg", "jpeg", "png", "gif", "webp", "heic", "avif", "bmp", "tif", "tiff", "mp4", "mov", "mkv", "raw"];
  let files = l.all.iter().filter(|e| !e.folder() && !e.hidden()).count();
  let pictures = (0..l.len().min(2000)).filter(|i| !l.all[*i].hidden() && PICTURES.contains(&l.ext(*i).as_str())).count();
  files >= 3 && pictures * 10 >= files.min(2000) * 7
}

pub type Shared = Arc<Listing>;

#[cfg(test)]
pub mod tests {
  use super::*;

  pub fn made(names: &[(&str, bool, u64, i64)]) -> Listing {
    let mut l = Listing::default();
    for (n, folder, size, days) in names {
      let looks = if *folder { FILE_ATTRIBUTE_DIRECTORY.0 } else if n.starts_with('.') { FILE_ATTRIBUTE_HIDDEN.0 } else { 0 };
      l.push(&n.encode_utf16().collect::<Vec<_>>(), Entry { looks, size: *size, when: now() - days * 86_400 * TICKS, ..Default::default() });
    }
    l
  }

  fn names(l: &Listing, s: &Sorted) -> Vec<String> {
    s.rows.iter().map(|i| l.name(*i as usize)).collect()
  }

  #[test]
  fn reads_what_the_folder_holds() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir(dir.path().join("sub")).unwrap();
    std::fs::write(dir.path().join("ü file.txt"), "12345").unwrap();
    crate::sys::clean::tests::junction(&dir.path().join("door"), &dir.path().join("sub"));
    let l = read(dir.path(), &AtomicBool::new(false), |_| {}).unwrap();
    let at = |n: &str| l.all[l.find(n).unwrap()];
    assert_eq!((l.len(), at("ü file.txt").size, at("SUB").folder(), at("door").link(), at("sub").link()), (3, 5, true, true, false));
    assert!(((at("sub").when - now()) / TICKS).abs() < 60);
    assert_eq!(read(&dir.path().join("gone"), &AtomicBool::new(false), |_| {}), Err(Fail::Gone));
    assert_eq!(read(&dir.path().join("ü file.txt"), &AtomicBool::new(false), |_| {}), Err(Fail::Gone));
    assert_eq!(Listing::from_bytes(&l.to_bytes()).unwrap().all.len(), 3);
    let empty = tempfile::tempdir().unwrap();
    assert_eq!(read(empty.path(), &AtomicBool::new(false), |_| {}).unwrap().len(), 0);
  }

  #[test]
  fn a_long_path_opens() {
    let dir = tempfile::tempdir().unwrap();
    let mut deep = std::fs::canonicalize(dir.path()).unwrap();
    for _ in 0..6 {
      deep.push("a".repeat(60));
    }
    std::fs::create_dir_all(&deep).unwrap();
    std::fs::write(deep.join("x"), "").unwrap();
    assert_eq!(read(&paths::plain(&deep), &AtomicBool::new(false), |_| {}).unwrap().len(), 1);
  }

  #[test]
  fn a_list_from_elsewhere_can_not_name_other_folders() {
    let mut l = made(&[("ok", false, 1, 0)]);
    assert!(Listing::from_bytes(&l.to_bytes()).is_some());
    l.push(&"..\\up".encode_utf16().collect::<Vec<_>>(), Entry::default());
    assert!(Listing::from_bytes(&l.to_bytes()).is_none());
    assert!(Listing::from_bytes(&[9, 0, 0, 0, 1]).is_none());
  }

  #[test]
  fn numbers_sort_like_numbers_and_folders_come_first() {
    let l = made(&[("file10.txt", false, 5, 1), ("File2.txt", false, 9, 3), ("zeta", true, 0, 0), (".hidden", false, 1, 0), ("alpha", true, 0, 9)]);
    let o = Order::default();
    assert_eq!(names(&l, &order(&l, &o, now())), ["alpha", "zeta", "File2.txt", "file10.txt"]);
    assert_eq!(names(&l, &order(&l, &Order { down: true, ..o }, now())), ["zeta", "alpha", "file10.txt", "File2.txt"]);
    assert_eq!(names(&l, &order(&l, &Order { by: By::Size, down: true, hidden: true, ..o }, now()))[2..], ["File2.txt", "file10.txt", ".hidden"]);
    assert_eq!(names(&l, &order(&l, &Order { by: By::Date, down: true, ..o }, now())), ["zeta", "alpha", "file10.txt", "File2.txt"]);
  }

  #[test]
  fn many_names_come_out_in_one_order_whatever_the_threads() {
    let mut l = Listing::default();
    for i in 0..9000u32 {
      let n = i.wrapping_mul(7919) % 9000;
      l.push(&format!("photo {n}.jpg").encode_utf16().collect::<Vec<_>>(), Entry::default());
    }
    let s = order(&l, &Order::default(), now());
    assert_eq!(s.rows.len(), 9000);
    assert!(s.rows.iter().enumerate().all(|(n, i)| l.name(*i as usize) == format!("photo {n}.jpg")));
  }

  #[test]
  fn groups_cover_every_row_once() {
    let l = made(&[("a.txt", false, 5, 0), ("b.png", false, 2 << 20, 1), ("c.txt", false, 0, 400), ("d", true, 0, 0), ("9", false, 1, 0)]);
    for by in COLUMNS {
      for (sort, down) in COLUMNS.iter().flat_map(|c| [(*c, false), (*c, true)]) {
        let s = order(&l, &Order { by: sort, down, group: Some(by), hidden: true }, now());
        let mut rows = s.rows.clone();
        rows.sort();
        assert_eq!(rows, [0, 1, 2, 3, 4]);
        assert_eq!(s.groups.iter().map(|g| g.len).sum::<usize>(), 5);
        assert!(s.groups.windows(2).all(|w| w[0].from + w[0].len == w[1].from && w[0].name != w[1].name), "{:?}", s.groups);
      }
    }
    let s = order(&l, &Order { by: By::Date, down: true, group: Some(By::Date), hidden: true }, now());
    assert_eq!(s.groups.iter().map(|g| g.name.as_str()).collect::<Vec<_>>(), ["Today", "Yesterday", "Older"]);
  }

  #[test]
  fn a_folder_of_pictures_is_seen_as_one() {
    assert!(mostly_pictures(&made(&[("a.JPG", false, 1, 0), ("b.png", false, 1, 0), ("c.heic", false, 1, 0), ("x", true, 0, 0)])));
    assert!(!mostly_pictures(&made(&[("a.jpg", false, 1, 0), ("b.txt", false, 1, 0), ("c.txt", false, 1, 0)])));
    assert!(!mostly_pictures(&Listing::default()));
  }
}
