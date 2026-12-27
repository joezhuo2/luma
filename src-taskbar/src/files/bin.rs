use super::act::{Cmd, Do};
use super::app::{App, Over};
use super::engine::{self, Hooks, Progress, Step, Why};
use super::list::{self, Listing};
use super::model::{Got, Pane};
use super::ops::{from_bin, plain_folder, side, there, to_bin, Ask, Choice, Clash, Job, Miss, Pair, Record, Report, Side};
use super::place::Place;
use super::{drives, ipc, paths};
use std::collections::HashMap;
use std::ffi::OsString;
use std::os::windows::ffi::{OsStrExt, OsStringExt};
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_HIDDEN;
use windows::Win32::UI::Shell::{SHChangeNotify, SHCNE_UPDATEDIR, SHCNF_PATHW};

pub const MARKER: &str = "shell:RecycleBinFolder";
const CLASS: &str = "::{645ff040-5081-101b-9f08-00aa002f954e}";
const PART: Duration = Duration::from_millis(400);
const DEEP: usize = 16 << 20;

pub fn is(p: &Path) -> bool {
  let s = p.as_os_str();
  s.eq_ignore_ascii_case(MARKER) || s.eq_ignore_ascii_case(CLASS)
}

fn fake() -> Option<PathBuf> {
  std::env::var_os("LUNA_FAKE_BIN").filter(|_| ipc::testing()).map(PathBuf::from)
}

pub fn of_drive(root: &str) -> PathBuf {
  Path::new(root).join("$Recycle.Bin").join(crate::sys::elevated::user())
}

pub fn own() -> PathBuf {
  fake().unwrap_or_else(|| of_drive(&drives::drive_of(&paths::home()).unwrap_or_else(|| "C:\\".into())))
}

pub fn roots() -> Vec<PathBuf> {
  if let Some(f) = fake() {
    return vec![f];
  }
  drives::list(false).iter().filter(|d| matches!(d.kind, drives::Kind::Fixed | drives::Kind::Usb) && d.all > 0).map(|d| of_drive(&d.root)).collect()
}

struct Note {
  size: u64,
  when: i64,
  path: PathBuf,
}

fn read_note(b: &[u8]) -> Option<Note> {
  let long = |i: usize| Some(u64::from_le_bytes(b.get(i..i + 8)?.try_into().ok()?));
  let text = match long(0)? {
    1 => b.get(24..)?,
    2 => b.get(28..)?,
    _ => return None,
  };
  let text: Vec<u16> = text.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).take_while(|c| *c != 0).collect();
  let path = PathBuf::from(OsString::from_wide(&text));
  (path.is_absolute() && path.file_name().is_some()).then_some(Note { size: long(8)?, when: long(16)? as i64, path })
}

fn note_at(at: &Path) -> Option<Note> {
  read_note(&std::fs::read(paths::whole(at)).ok()?)
}

fn note_of(real: &Path) -> Option<PathBuf> {
  Some(real.with_file_name(format!("$I{}", real.file_name()?.to_str()?.strip_prefix("$R")?)))
}

pub fn read(roots: &[PathBuf], stop: &AtomicBool, part: &mut dyn FnMut(&Listing)) -> Listing {
  let mut out = Listing::default();
  let mut folders: HashMap<PathBuf, Arc<Path>> = HashMap::new();
  let mut told = Instant::now();
  for r in roots {
    let Ok(l) = list::read(r, stop, |_| ()) else { continue };
    let names: Vec<String> = (0..l.len()).map(|i| l.name(i)).collect();
    let held: HashMap<&str, usize> = names.iter().enumerate().filter_map(|(i, n)| Some((n.strip_prefix("$R")?, i))).collect();
    for name in &names {
      if stop.load(Ordering::Relaxed) {
        return out;
      }
      let Some(i) = name.strip_prefix("$I").and_then(|id| held.get(id).copied()) else { continue };
      let Some(n) = note_at(&r.join(name)) else { continue };
      let (Some(up), Some(own)) = (n.path.parent(), n.path.file_name()) else { continue };
      let mut e = l.all[i];
      (e.size, e.when, e.weighed) = (n.size, n.when, true);
      e.looks &= !FILE_ATTRIBUTE_HIDDEN.0;
      let folder = folders.entry(up.into()).or_insert_with(|| up.into()).clone();
      out.push_held(&own.encode_wide().collect::<Vec<_>>(), e, folder, r.join(l.os(i)));
      if told.elapsed() >= PART {
        part(&out);
        told = Instant::now();
      }
    }
  }
  out
}

fn still((from, real): &Pair) -> bool {
  there(real).is_some() && note_of(real).and_then(|n| note_at(&n)).is_some_and(|n| paths::same(&n.path, from))
}

fn put_back(to: &Path, real: &Path, hooks: &Hooks) -> Result<(), Why> {
  if !hooks.admin {
    return from_bin(to, real);
  }
  let (Some(dir), Some(name)) = (to.parent(), to.file_name()) else { return Err(Why::Gone) };
  engine::run(&[Step::Move(real.into(), dir.into(), name.to_string_lossy().into_owned())], hooks).done.remove(0).map_err(Why::from)?;
  if let Some(n) = note_of(real) {
    let _ = std::fs::remove_file(paths::whole(&n));
  }
  Ok(())
}

fn step(hooks: &Hooks, n: usize, all: usize) -> bool {
  (hooks.tell)(Progress { part: n as f32 / all.max(1) as f32, size: (0, 0), items: (n as u64, all as u64) });
  hooks.stop.load(Ordering::Relaxed)
}

fn show_change(l: &[Pair]) {
  let bins: std::collections::HashSet<&Path> = l.iter().filter_map(|p| p.1.parent()).collect();
  for b in bins {
    let name = crate::canvas::wide(&b.to_string_lossy());
    unsafe { SHChangeNotify(SHCNE_UPDATEDIR, SHCNF_PATHW, Some(name.as_ptr() as _), None) };
  }
}

pub fn restore(list: &[Pair], ask: Ask, hooks: &Hooks) -> Report {
  let mut r = Report::default();
  let (mut back, mut swapped, mut always) = (vec![], vec![], None);
  for (n, pair) in list.iter().enumerate() {
    if step(hooks, n, list.len()) {
      r.stopped = true;
      break;
    }
    let (from, real) = pair;
    let miss = |why| Miss { path: from.clone(), why };
    let Some(new) = there(real).filter(|_| still(pair)) else {
      r.misses.push(miss(Why::Gone));
      continue;
    };
    let mut to = from.clone();
    let mut old_at = None;
    if let Some(old) = there(from) {
      let choice = if plain_folder(&new) || plain_folder(&old) {
        Choice::Both
      } else if let Some(c) = always {
        c
      } else {
        let coming = Side { path: Path::new("Recycle Bin").join(from.file_name().unwrap_or_default()), ..side(real, &new) };
        let Some((c, all)) = ask(&Clash { new: coming, old: side(from, &old), merge: false }) else {
          r.stopped = true;
          break;
        };
        always = all.then_some(c);
        c
      };
      match choice {
        Choice::Skip => continue,
        Choice::Both => to = from.with_file_name(paths::free_name(&paths::name(from), new.is_dir(), false, |x| there(&from.with_file_name(x)).is_some())),
        Choice::Replace => match to_bin(std::slice::from_ref(from), hooks).remove(0) {
          Ok(bin) => old_at = Some(bin),
          Err(why) => {
            r.misses.push(miss(why));
            continue;
          }
        },
      }
    }
    match put_back(&to, real, hooks) {
      Ok(()) => {
        r.made.push(to.clone());
        back.push((to, real.clone()));
        swapped.extend(old_at.map(|b| (from.clone(), b)));
      }
      Err(why) => {
        r.misses.push(miss(why));
        if let Some(b) = old_at.filter(|b| from_bin(from, b).is_err()) {
          swapped.push((from.clone(), b));
        }
      }
    }
  }
  show_change(list);
  if !back.is_empty() || !swapped.is_empty() {
    r.record = Some(Record::Back(back, swapped));
  }
  r
}

pub fn erase(list: &[Pair], hooks: &Hooks) -> Report {
  let work = || {
    let mut r = Report::default();
    for (n, pair) in list.iter().enumerate() {
      if step(hooks, n, list.len()) {
        r.stopped = true;
        break;
      }
      let (from, real) = pair;
      let Some(m) = there(real) else { continue };
      if !still(pair) {
        r.misses.push(Miss { path: from.clone(), why: Why::Gone });
        continue;
      }
      let mut t = Default::default();
      crate::sys::clean::remove(&paths::whole(real), m.file_attributes(), &mut t);
      if there(real).is_some() {
        r.misses.push(Miss { path: from.clone(), why: Why::InUse });
      } else if let Some(n) = note_of(real) {
        let _ = std::fs::remove_file(paths::whole(&n));
      }
    }
    r
  };
  let done = std::thread::scope(|s| std::thread::Builder::new().stack_size(DEEP).spawn_scoped(s, work).ok().and_then(|t| t.join().ok()));
  show_change(list);
  done.unwrap_or_else(|| Report { misses: list.iter().map(|p| Miss { path: p.0.clone(), why: Why::Other(0) }).collect(), ..Default::default() })
}

fn pairs(p: &Pane, items: &[u32]) -> Vec<Pair> {
  items.iter().filter_map(|i| Some((p.list.first_path(*i as usize)?, p.path(*i)))).collect()
}

impl App {
  pub fn restore(&mut self, w: usize) {
    let p = self.wins[w].book.pane();
    let l = pairs(p, &p.picked_items());
    self.start(w, Job::Restore(l), false);
  }

  pub fn ask_clear(&mut self, w: usize, all: bool) {
    let p = self.wins[w].book.pane();
    if p.place != Place::Bin || p.reading || !matches!(p.got, Got::Ready) {
      return self.wins[w].say("Wait until the Recycle Bin has loaded, then try again", false, None);
    }
    let items = if all { p.sorted.rows.clone() } else { p.picked_items() };
    let list = pairs(p, &items);
    if list.is_empty() {
      return self.wins[w].say(if all { "The Recycle Bin is empty" } else { "Select what to delete first" }, false, None);
    }
    let size = items.iter().map(|i| p.list.all[*i as usize].size).sum();
    let whole = all && p.sorted.sieve.is_none();
    self.wins[w].stop_typing();
    self.wins[w].over = Some(Over::Clear { list, size, whole });
  }

  pub fn clear_now(&mut self, w: usize) {
    if let Some(Over::Clear { list, .. }) = self.wins[w].over.take() {
      self.start(w, Job::Clear(list), false);
    }
  }

  pub fn refused(&mut self, w: usize, c: Cmd) {
    let bin = self.wins[w].book.pane().place == Place::Bin;
    match c {
      Cmd::Open | Cmd::OpenWith | Cmd::Copy | Cmd::Cut | Cmd::Rename if bin => self.wins[w].say("Restore it first. Things in the Recycle Bin can't be used", false, Some(("Restore", Do::Run(Cmd::Restore)))),
      Cmd::Paste if bin => self.wins[w].say("Drag things here or press Del to put them in the Recycle Bin", false, None),
      Cmd::Paste | Cmd::New | Cmd::NewFolder if !bin => self.wins[w].say("These results come from many folders. Open one of them first", false, None),
      _ => {}
    }
  }
}

#[cfg(test)]
pub mod tests {
  use super::*;

  pub struct Fake {
    pub dir: tempfile::TempDir,
    pub bin: PathBuf,
    pub home: PathBuf,
  }

  pub fn note(path: &Path, size: u64, when: i64, old: bool) -> Vec<u8> {
    let mut name: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    let mut b = if old { 1u64 } else { 2 }.to_le_bytes().to_vec();
    b.extend(size.to_le_bytes());
    b.extend(when.to_le_bytes());
    if old {
      name.resize(260, 0);
    } else {
      b.extend((name.len() as u32).to_le_bytes());
    }
    b.extend(name.iter().flat_map(|u| u.to_le_bytes()));
    b
  }

  impl Fake {
    pub fn new() -> Fake {
      crate::sys::com_ui();
      let dir = tempfile::Builder::new().prefix("luna-ops-bin").tempdir().unwrap();
      let r = paths::plain(&std::fs::canonicalize(dir.path()).unwrap());
      let (bin, home) = (r.join("bin"), r.join("home"));
      std::fs::create_dir_all(&bin).unwrap();
      std::fs::create_dir_all(&home).unwrap();
      Fake { dir, bin, home }
    }

    pub fn put(&self, id: &str, from: &str, text: &str, old: bool) -> Pair {
      let from = self.home.join(from);
      let real = self.bin.join(format!("$R{id}"));
      if text.is_empty() {
        std::fs::create_dir_all(real.join("deep")).unwrap();
        std::fs::write(real.join("deep").join("in.txt"), "in").unwrap();
      } else {
        std::fs::write(&real, text).unwrap();
      }
      std::fs::write(self.bin.join(format!("$I{id}")), note(&from, 7, 132_000_000_000_000_000, old)).unwrap();
      (from, real)
    }

    fn list(&self) -> Listing {
      read(std::slice::from_ref(&self.bin), &AtomicBool::new(false), &mut |_| ())
    }

    fn text(&self, p: &str) -> String {
      std::fs::read_to_string(self.home.join(p)).unwrap_or_else(|_| "(gone)".into())
    }
  }

  impl Drop for Fake {
    fn drop(&mut self) {
      if let Ok(real) = std::fs::canonicalize(self.dir.path()) {
        crate::files::ops::tests::empty_bin_of(&paths::plain(&real));
      }
    }
  }

  fn never(_: &Clash) -> Option<(Choice, bool)> {
    panic!("nothing should be asked")
  }

  #[test]
  fn the_bin_lists_what_was_deleted_with_its_old_place() {
    let f = Fake::new();
    f.put("A1.txt", "docs\\a.txt", "one", false);
    f.put("B2", "old folder", "", true);
    std::fs::write(f.bin.join("$Ilost.txt"), note(Path::new("C:\\x\\lost.txt"), 1, 1, false)).unwrap();
    std::fs::write(f.bin.join("$Rorphan.txt"), "x").unwrap();
    std::fs::write(f.bin.join("$RC3"), "x").unwrap();
    std::fs::write(f.bin.join("$IC3"), "damaged").unwrap();
    std::fs::write(f.bin.join("desktop.ini"), "x").unwrap();
    let l = f.list();
    assert_eq!(l.len(), 2);
    let (a, b) = (l.find("a.txt").unwrap(), l.find("old folder").unwrap());
    assert_eq!((l.first_path(a).unwrap(), l.path(a).unwrap()), (f.home.join("docs\\a.txt"), f.bin.join("$RA1.txt")));
    assert_eq!((l.all[a].size, l.all[a].when, l.all[b].folder(), l.all[b].known_size()), (7, 132_000_000_000_000_000, true, Some(7)));
    assert!(is(Path::new("SHELL:recyclebinfolder")) && !is(Path::new("C:\\")));
  }

  #[test]
  fn restoring_never_overwrites_and_makes_folders_that_are_gone() {
    let f = Fake::new();
    let far = f.put("A", "gone\\deep\\a.txt", "a", false);
    let clash = f.put("B", "b.txt", "from bin", false);
    let dir = f.put("C", "d", "", false);
    std::fs::write(f.home.join("b.txt"), "mine").unwrap();
    std::fs::create_dir(f.home.join("d")).unwrap();
    let r = restore(&[far, clash.clone()], &mut |c| {
      assert_eq!((paths::name(&c.new.path), paths::name(c.new.path.parent().unwrap())), ("b.txt".into(), "Recycle Bin".into()));
      Some((Choice::Skip, false))
    }, &Hooks::quiet());
    assert_eq!((r.misses.len(), f.text("gone\\deep\\a.txt").as_str(), f.text("b.txt").as_str()), (0, "a", "mine"));
    let r = restore(&[clash.clone()], &mut |_| None, &Hooks::quiet());
    assert_eq!((r.stopped, r.record, f.text("b.txt").as_str()), (true, None, "mine"));
    let r = restore(&[clash.clone(), dir], &mut |_| Some((Choice::Both, false)), &Hooks::quiet());
    assert_eq!((r.misses.len(), f.text("b.txt").as_str(), f.text("b (2).txt").as_str(), f.text("d (2)\\deep\\in.txt").as_str()), (0, "mine", "from bin", "in"));
    assert_eq!(f.list().len(), 0);
    assert_eq!(std::fs::read_dir(&f.bin).unwrap().count(), 0);
    assert_eq!(restore(&[clash], &mut never, &Hooks::quiet()).misses[0].why, Why::Gone);
  }

  #[test]
  fn an_answer_to_replace_keeps_the_old_file_in_the_real_bin_until_undo() {
    let f = Fake::new();
    if crate::sys::clean::room(&f.home, 1 << 20).is_err() {
      return;
    }
    let p = f.put("B", "b.txt", "from bin", false);
    std::fs::write(f.home.join("b.txt"), "mine").unwrap();
    let r = restore(&[p], &mut |_| Some((Choice::Replace, false)), &Hooks::quiet());
    assert_eq!((r.misses.len(), f.text("b.txt").as_str()), (0, "from bin"));
    let back = super::super::ops::run(&Job::Undo(r.record.unwrap()), &mut never, &Hooks::quiet());
    assert_eq!((back.misses.len(), f.text("b.txt").as_str()), (0, "mine"));
  }

  #[test]
  fn deleting_for_good_takes_only_what_was_asked_and_checks_it_is_still_that() {
    let f = Fake::new();
    let (a, b, c) = (f.put("A", "a.txt", "a", false), f.put("B", "folder", "", false), f.put("C", "c.txt", "c", false));
    let precious = f.home.join("precious");
    std::fs::create_dir(&precious).unwrap();
    std::fs::write(precious.join("letter"), "keep").unwrap();
    crate::sys::clean::tests::junction(&b.1.join("door"), &precious);
    std::fs::write(f.bin.join("$IC"), note(Path::new("C:\\other.txt"), 1, 1, false)).unwrap();
    let r = erase(&[a.clone(), b.clone(), c.clone()], &Hooks::quiet());
    assert_eq!(r.misses, [Miss { path: c.0, why: Why::Gone }]);
    assert!(!a.1.exists() && !b.1.exists() && c.1.exists() && precious.join("letter").exists());
    assert_eq!(f.list().len(), 1);
    let held = f.put("D", "held", "", false);
    let open = crate::files::ops::tests::hold(&held.1.join("deep\\in.txt"));
    let r = erase(&[held.clone()], &Hooks::quiet());
    drop(open);
    assert_eq!((r.misses[0].why, f.list().len()), (Why::InUse, 2));
    let stop = Hooks::quiet();
    stop.stop.store(true, Ordering::Relaxed);
    assert!(erase(&[held.clone()], &stop).stopped && held.1.exists());
  }
}
