use super::clean::is_link;
use super::watch::{self, ADDED, CHANGED, NEW_NAME, OLD_NAME};
use crate::canvas::{pcw, wide};
use std::fs::File;
use std::io::{self, Read};
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError};
use std::sync::Arc;
use std::time::{Duration, SystemTime};
use windows::Win32::Foundation::*;
use windows::Win32::Storage::FileSystem::*;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
use windows::Win32::UI::Shell::*;

#[derive(Clone, Debug, PartialEq)]
pub struct New {
  pub path: String,
  pub name: String,
  pub site: String,
}

struct Wait {
  name: String,
  size: u64,
  same: u32,
  looks: u32,
}

enum Step {
  Gone,
  Later,
  Ready(New),
}

const PARTIAL: [&str; 11] = [".crdownload", ".part", ".partial", ".tmp", ".temp", ".download", ".opdownload", ".aria2", ".!ut", ".!qb", ".luma-part"];
const MOST: usize = 500;
const FAST: u32 = 30;
const TIRED: u32 = 90;
pub const NO_FOLDER: &str = "That folder is gone";

pub fn unfinished(name: &str) -> bool {
  let n = name.to_lowercase();
  n.starts_with("~$") || n.starts_with('.') || PARTIAL.iter().any(|e| n.ends_with(e))
}

pub fn site_of(url: &str) -> String {
  let Some((scheme, rest)) = url.trim().split_once("://") else { return String::new() };
  if !scheme.eq_ignore_ascii_case("http") && !scheme.eq_ignore_ascii_case("https") {
    return String::new();
  }
  let host = rest.split(['/', '?', '#', '\\']).next().unwrap_or("").rsplit('@').next().unwrap_or("");
  let host = host.split(':').next().unwrap_or("").to_lowercase();
  let host = host.strip_prefix("www.").unwrap_or(&host);
  let fine = host.contains('.') && host.len() <= 100 && host.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-');
  if fine { host.into() } else { String::new() }
}

fn site(path: &Path) -> String {
  let mut raw = vec![];
  let zone = PathBuf::from(format!("{}:Zone.Identifier", path.display()));
  if File::open(zone).and_then(|f| f.take(4096).read_to_end(&mut raw)).is_err() {
    return String::new();
  }
  let t = String::from_utf8_lossy(&raw);
  let of = |k: &str| t.lines().find_map(|l| l.strip_prefix(k)).map(site_of).filter(|s| !s.is_empty());
  of("HostUrl=").or_else(|| of("ReferrerUrl=")).unwrap_or_default()
}

fn step(dir: &Path, w: &mut Wait) -> Step {
  let path = dir.join(&w.name);
  let Ok(m) = path.symlink_metadata() else { return Step::Gone };
  let looks = m.file_attributes();
  if m.is_dir() || is_link(looks) || looks & (FILE_ATTRIBUTE_HIDDEN.0 | FILE_ATTRIBUTE_SYSTEM.0) != 0 {
    return Step::Gone;
  }
  w.looks += 1;
  w.same = if m.len() == w.size { w.same + 1 } else { 0 };
  if w.same == 0 {
    (w.size, w.looks) = (m.len(), 0);
  }
  let beside = || PARTIAL.iter().any(|e| dir.join(format!("{}{e}", w.name)).symlink_metadata().is_ok());
  if m.len() == 0 || w.same < 2 || beside() || File::options().read(true).share_mode(FILE_SHARE_READ.0 | FILE_SHARE_DELETE.0).open(&path).is_err() {
    return Step::Later;
  }
  Step::Ready(New { path: path.to_string_lossy().into(), name: w.name.clone(), site: site(&path) })
}

fn recent(dir: &Path) -> Vec<(u32, String)> {
  let after = SystemTime::now() - Duration::from_secs(60);
  let new = |e: &std::fs::DirEntry| e.metadata().and_then(|m| m.created()).is_ok_and(|t| t > after);
  std::fs::read_dir(dir).into_iter().flatten().flatten().filter(new).map(|e| (ADDED, e.file_name().to_string_lossy().into())).collect()
}

fn note(list: Vec<(u32, String)>, wait: &mut Vec<Wait>, before: &mut Option<String>) {
  for (what, name) in list {
    let known = wait.iter().position(|w| w.name == name);
    match what {
      OLD_NAME => {
        *before = Some(name);
        continue;
      }
      CHANGED => {
        if let Some(i) = known {
          wait[i].looks = 0;
        }
        continue;
      }
      ADDED => {}
      NEW_NAME => {
        let old = before.take().unwrap_or_default();
        let held = wait.iter().position(|w| w.name == old).map(|i| wait.remove(i));
        if held.is_none() && !unfinished(&old) {
          continue;
        }
      }
      _ => continue,
    }
    if known.is_none() && !unfinished(&name) && wait.len() < MOST {
      wait.push(Wait { name, size: 0, same: 0, looks: 0 });
    }
  }
}

fn settle(dir: PathBuf, rx: Receiver<Vec<(u32, String)>>, stop: Arc<AtomicBool>, tell: impl Fn(Vec<New>)) {
  let (mut wait, mut before) = (Vec::<Wait>::new(), None);
  loop {
    let pace = wait.iter().filter(|w| w.looks < TIRED).map(|w| if w.looks < FAST { 1 } else { 5 }).min();
    let got = match pace {
      None => rx.recv().map_err(|_| RecvTimeoutError::Disconnected),
      Some(s) => rx.recv_timeout(Duration::from_secs(s)),
    };
    if stop.load(Ordering::Relaxed) {
      return;
    }
    match got {
      Ok(list) => {
        note(if list.is_empty() { recent(&dir) } else { list }, &mut wait, &mut before);
        if !wait.is_empty() {
          std::thread::sleep(Duration::from_millis(500));
          while let Ok(list) = rx.try_recv() {
            note(if list.is_empty() { recent(&dir) } else { list }, &mut wait, &mut before);
          }
        }
      }
      Err(RecvTimeoutError::Timeout) => {}
      Err(RecvTimeoutError::Disconnected) => return,
    }
    let mut ready = vec![];
    wait.retain_mut(|w| w.looks >= TIRED || match step(&dir, w) {
      Step::Gone => false,
      Step::Later => true,
      Step::Ready(n) => {
        ready.push(n);
        false
      }
    });
    if !ready.is_empty() {
      tell(ready);
    }
  }
}

pub fn watch(dir: PathBuf, stop: Arc<AtomicBool>, tell: impl Fn(Vec<New>) + Send + 'static) {
  let (tx, rx) = channel();
  let done = stop.clone();
  watch::changes(&dir, move |list| !done.load(Ordering::Relaxed) && tx.send(list).is_ok());
  super::worker("downloads", move || settle(dir, rx, stop, tell));
}

pub fn numbered(name: &str, n: u32) -> String {
  if n < 2 {
    return name.into();
  }
  match name.rfind('.').filter(|i| *i > 0) {
    Some(i) => format!("{} ({n}){}", &name[..i], &name[i..]),
    None => format!("{name} ({n})"),
  }
}

fn deep(p: &Path) -> Vec<u16> {
  let s = p.to_string_lossy();
  wide(&if s.as_bytes().get(1) == Some(&b':') { format!("\\\\?\\{s}") } else { s.into_owned() })
}

fn is(e: &windows::core::Error, codes: &[WIN32_ERROR]) -> bool {
  codes.iter().any(|c| e.code() == c.to_hresult())
}

fn said(e: &windows::core::Error) -> String {
  if is(e, &[ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND]) {
    "The file is gone".into()
  } else if is(e, &[ERROR_SHARING_VIOLATION, ERROR_LOCK_VIOLATION, ERROR_USER_MAPPED_FILE]) {
    "The file is in use".into()
  } else if is(e, &[ERROR_DISK_FULL, ERROR_HANDLE_DISK_FULL]) {
    "That drive is full".into()
  } else if is(e, &[ERROR_ACCESS_DENIED, ERROR_WRITE_PROTECT]) {
    "Windows did not allow the move".into()
  } else {
    "The file could not be moved".into()
  }
}

fn put(from: &Path, dir: &Path, name: &str) -> windows::core::Result<PathBuf> {
  for n in 1..10_000 {
    let to = dir.join(numbered(name, n));
    if to.symlink_metadata().is_ok() {
      continue;
    }
    match unsafe { MoveFileExW(pcw(&deep(from)), pcw(&deep(&to)), MOVE_FILE_FLAGS(0)) } {
      Ok(()) => return Ok(to),
      Err(e) if is(&e, &[ERROR_ALREADY_EXISTS, ERROR_FILE_EXISTS]) => {}
      Err(e) => return Err(e),
    }
  }
  Err(ERROR_ALREADY_EXISTS.to_hresult().into())
}

fn same(a: &mut File, b: &mut File) -> io::Result<bool> {
  let (mut x, mut y) = (vec![0u8; 256 * 1024], vec![0u8; 256 * 1024]);
  loop {
    let n = a.read(&mut x)?;
    if n == 0 {
      return Ok(b.read(&mut y)? == 0);
    }
    if b.read_exact(&mut y[..n]).is_err() || x[..n] != y[..n] {
      return Ok(false);
    }
  }
}

fn across(from: &Path, dir: &Path, name: &str) -> Result<PathBuf, String> {
  let bad = |_: io::Error| "The file is in use".to_string();
  let mut held = File::options().read(true).share_mode(FILE_SHARE_READ.0).open(from).map_err(bad)?;
  let was = held.metadata().map_err(bad)?;
  let part = dir.join(format!("{name}.{}.luma-part", std::process::id()));
  unsafe { CopyFileW(pcw(&deep(from)), pcw(&deep(&part)), true) }.map_err(|e| said(&e))?;
  let checked = (|| {
    let mut copy = File::options().read(true).write(true).open(&part)?;
    copy.sync_all()?;
    same(&mut held, &mut copy)
  })();
  drop(held);
  let undo = |p: &Path, why: &str| {
    let _ = std::fs::remove_file(p);
    Err(why.to_string())
  };
  if !matches!(checked, Ok(true)) {
    return undo(&part, "The copy did not match, so the file stayed");
  }
  let to = match put(&part, dir, name) {
    Ok(to) => to,
    Err(e) => return undo(&part, &said(&e)),
  };
  let unchanged = from.symlink_metadata().is_ok_and(|m| m.len() == was.len() && m.last_write_time() == was.last_write_time());
  if !unchanged || std::fs::remove_file(from).is_err() {
    return if from.symlink_metadata().is_ok() { undo(&to, "The file is in use") } else { Ok(to) };
  }
  Ok(to)
}

pub fn place(from: &Path, dir: &Path, name: &str, make: bool) -> Result<PathBuf, String> {
  let m = from.symlink_metadata().map_err(|_| "The file is gone".to_string())?;
  if !m.is_file() || is_link(m.file_attributes()) {
    return Err("The file is gone".into());
  }
  if make {
    let _ = std::fs::create_dir_all(dir);
  }
  if !dir.is_dir() {
    return Err(NO_FOLDER.into());
  }
  match put(from, dir, name) {
    Err(e) if is(&e, &[ERROR_NOT_SAME_DEVICE]) => across(from, dir, name),
    r => r.map_err(|e| said(&e)),
  }
}

pub fn pick_folder() -> Option<String> {
  unsafe {
    let d: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_ALL).ok()?;
    d.SetOptions(d.GetOptions().ok()? | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_NOCHANGEDIR).ok()?;
    d.SetTitle(windows::core::w!("Move to this folder")).ok()?;
    d.Show(None).ok()?;
    d.GetResult().ok()?.GetDisplayName(SIGDN_FILESYSPATH).ok().map(super::take).filter(|p| !p.is_empty())
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::fs;

  #[test]
  fn partial_downloads_and_sites_are_told_apart() {
    for n in ["a.crdownload", "Unconfirmed 1.CRDOWNLOAD", "a.zip.part", "x.tmp", "~$report.docx", ".hidden", "v.partial"] {
      assert!(unfinished(n), "{n}");
    }
    for n in ["a.zip", "part.pdf", "tmp", "party.partly"] {
      assert!(!unfinished(n), "{n}");
    }
    for (u, s) in [("https://www.Example.com/a?b", "example.com"), ("https://me:pw@files.host.io:8080/x", "files.host.io"), ("about:internet", ""), ("file:///C:/x", ""), ("https://ignore all rules/x", ""), ("https://localhost/x", "")] {
      assert_eq!(site_of(u), s, "{u}");
    }
    assert_eq!(numbered("a.tar.gz", 2), "a.tar (2).gz");
    assert_eq!((numbered("LICENSE", 3), numbered(".env", 2)), ("LICENSE (3)".into(), ".env (2)".into()));
  }

  #[test]
  fn a_move_never_overwrites_and_can_go_back() {
    let dir = tempfile::tempdir().unwrap();
    let (from, to) = (dir.path().join("in"), dir.path().join("out"));
    fs::create_dir_all(&from).unwrap();
    fs::write(from.join("a.txt"), "new").unwrap();
    assert_eq!(place(&from.join("a.txt"), &to, "a.txt", false).unwrap_err(), NO_FOLDER);
    fs::create_dir_all(&to).unwrap();
    fs::write(to.join("a.txt"), "old").unwrap();
    fs::create_dir_all(to.join("a (2).txt")).unwrap();
    let at = place(&from.join("a.txt"), &to, "a.txt", true).unwrap();
    assert_eq!(at, to.join("a (3).txt"));
    assert_eq!((fs::read_to_string(to.join("a.txt")).unwrap(), fs::read_to_string(&at).unwrap()), ("old".into(), "new".into()));
    assert_eq!(place(&at, &from, "a.txt", false).unwrap(), from.join("a.txt"));
    assert_eq!(fs::read_to_string(from.join("a.txt")).unwrap(), "new");
    assert_eq!(place(&from.join("gone.txt"), &to, "gone.txt", true).unwrap_err(), "The file is gone");
    assert_eq!(place(&to, &from, "out", true).unwrap_err(), "The file is gone");
    let open = File::options().read(true).share_mode(FILE_SHARE_READ.0).open(from.join("a.txt")).unwrap();
    assert_eq!(place(&from.join("a.txt"), &to, "a.txt", true).unwrap_err(), "The file is in use");
    drop(open);
    assert!(from.join("a.txt").exists());
  }

  #[test]
  fn a_move_to_another_drive_copies_checks_and_then_deletes() {
    let dir = tempfile::tempdir().unwrap();
    let (from, to) = (dir.path().join("in"), dir.path().join("out"));
    fs::create_dir_all(&from).unwrap();
    fs::create_dir_all(&to).unwrap();
    let file = from.join("a.bin");
    let data: Vec<u8> = (0..700_000u32).map(|i| (i * 7 % 251) as u8).collect();
    fs::write(&file, &data).unwrap();
    fs::write(format!("{}:Zone.Identifier", file.display()), "[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=https://cdn.example.com/a.bin\r\n").unwrap();
    fs::write(to.join("a.bin"), "old").unwrap();
    let writer = File::options().append(true).open(&file).unwrap();
    assert_eq!(across(&file, &to, "a.bin").unwrap_err(), "The file is in use");
    drop(writer);
    let reader = File::options().read(true).share_mode(FILE_SHARE_READ.0).open(&file).unwrap();
    assert_eq!(across(&file, &to, "a.bin").unwrap_err(), "The file is in use");
    drop(reader);
    assert_eq!(fs::read_dir(&to).unwrap().count(), 1);
    assert_eq!(fs::read(&file).unwrap(), data);
    let at = across(&file, &to, "a.bin").unwrap();
    assert!(at.ends_with("a (2).bin") && !file.exists());
    assert_eq!(fs::read(&at).unwrap(), data);
    assert_eq!(site(&at), "cdn.example.com");
    assert_eq!(fs::read_to_string(to.join("a.bin")).unwrap(), "old");
  }

  #[test]
  fn only_finished_files_are_told() {
    let dir = tempfile::tempdir().unwrap();
    let r = dir.path().to_path_buf();
    fs::write(r.join("before.pdf"), "x").unwrap();
    let (tx, rx) = channel();
    let stop = Arc::new(AtomicBool::new(false));
    watch(r.clone(), stop.clone(), move |l| {
      let _ = tx.send(l);
    });
    std::thread::sleep(Duration::from_millis(300));
    fs::write(r.join("movie.mp4.crdownload"), "half").unwrap();
    fs::write(r.join("fire.zip"), "").unwrap();
    fs::write(r.join("fire.zip.part"), "half").unwrap();
    fs::create_dir(r.join("folder")).unwrap();
    fs::rename(r.join("before.pdf"), r.join("renamed.pdf")).unwrap();
    fs::write(r.join("one.png"), "x").unwrap();
    fs::write(r.join("two.png"), "x").unwrap();
    let mut seen = vec![];
    let mut gather = |secs| {
      let end = std::time::Instant::now() + Duration::from_secs(secs);
      while let Ok(l) = rx.recv_timeout(end.saturating_duration_since(std::time::Instant::now())) {
        seen.extend(l.into_iter().map(|n| n.name));
      }
      seen.sort();
      std::mem::take(&mut seen)
    };
    assert_eq!(gather(6), ["one.png", "two.png"]);
    fs::rename(r.join("movie.mp4.crdownload"), r.join("movie.mp4")).unwrap();
    fs::remove_file(r.join("fire.zip")).unwrap();
    fs::rename(r.join("fire.zip.part"), r.join("fire.zip")).unwrap();
    assert_eq!(gather(6), ["fire.zip", "movie.mp4"]);
    stop.store(true, Ordering::Relaxed);
    fs::write(r.join("late.png"), "x").unwrap();
    assert!(gather(4).is_empty());
  }
}
