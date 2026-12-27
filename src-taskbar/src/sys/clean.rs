use super::caches::{holds, low, Kind, Places};
use crate::canvas::{pcw, wide};
use crate::ui::bytes;
use std::cell::RefCell;
use std::ffi::c_void;
use std::fs::File;
use std::io;
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::os::windows::io::AsRawHandle;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime};
use windows::core::{implement, Ref, HRESULT, PCWSTR};
use windows::Win32::Foundation::{E_ABORT, HANDLE};
use windows::Win32::Storage::FileSystem::*;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
use windows::Win32::UI::Shell::*;

pub const TEMP_AGE: Duration = Duration::from_secs(2 * 86400);

#[derive(Clone, Debug, PartialEq)]
pub struct Plan {
  pub path: String,
  pub size: u64,
  pub kind: Option<Kind>,
  pub git: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Tally {
  pub freed: u64,
  pub left: u32,
}

pub fn is_link(looks: u32) -> bool {
  looks & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0
}

pub fn is_folder(looks: u32) -> bool {
  looks & FILE_ATTRIBUTE_DIRECTORY.0 != 0
}

fn whole(path: &Path) -> PathBuf {
  format!("\\\\?\\{}", path.display()).into()
}

pub fn pin(path: &Path) -> io::Result<File> {
  let f = File::options().access_mode(FILE_LIST_DIRECTORY.0 | FILE_READ_ATTRIBUTES.0).share_mode(FILE_SHARE_READ.0 | FILE_SHARE_WRITE.0).custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0).open(path)?;
  let looks = f.metadata()?.file_attributes();
  if is_link(looks) || !is_folder(looks) { Err(io::ErrorKind::NotADirectory.into()) } else { Ok(f) }
}

pub fn real(f: &File) -> String {
  let mut b = vec![0u16; 32768];
  let n = unsafe { GetFinalPathNameByHandleW(HANDLE(f.as_raw_handle()), &mut b, GETFINALPATHNAMEBYHANDLE_FLAGS(0)) } as usize;
  let s = String::from_utf16_lossy(&b[..n.min(b.len())]);
  low(Path::new(s.strip_prefix("\\\\?\\").unwrap_or(&s)))
}

pub fn is_itself(path: &Path) -> bool {
  pin(path).is_ok_and(|f| real(&f) == low(path))
}

fn unlink(path: &Path) -> io::Result<u64> {
  let f = File::options().access_mode(DELETE.0 | FILE_READ_ATTRIBUTES.0).share_mode(FILE_SHARE_READ.0 | FILE_SHARE_WRITE.0 | FILE_SHARE_DELETE.0).custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0).open(path)?;
  let h = HANDLE(f.as_raw_handle());
  let mut about = FILE_STANDARD_INFO::default();
  let known = unsafe { GetFileInformationByHandleEx(h, FileStandardInfo, &mut about as *mut _ as *mut c_void, size_of::<FILE_STANDARD_INFO>() as u32) }.is_ok();
  let size = if known && about.NumberOfLinks <= 1 { about.AllocationSize.max(0) as u64 } else { 0 };
  let how = FILE_DISPOSITION_INFO_EX { Flags: FILE_DISPOSITION_INFO_EX_FLAGS(FILE_DISPOSITION_FLAG_DELETE.0 | FILE_DISPOSITION_FLAG_POSIX_SEMANTICS.0 | FILE_DISPOSITION_FLAG_IGNORE_READONLY_ATTRIBUTE.0) };
  if let Err(e) = unsafe { SetFileInformationByHandle(h, FileDispositionInfoEx, &how as *const _ as *const c_void, size_of::<FILE_DISPOSITION_INFO_EX>() as u32) } {
    if e.code() != HRESULT::from_win32(1) && e.code() != HRESULT::from_win32(50) && e.code() != HRESULT::from_win32(87) {
      return Err(e.into());
    }
    let looks = f.metadata()?.file_attributes();
    drop(f);
    if is_folder(looks) { std::fs::remove_dir(path)? } else { std::fs::remove_file(path)? }
  }
  Ok(size)
}

fn inside(dir: &Path) -> io::Result<Vec<(PathBuf, u32)>> {
  std::fs::read_dir(dir)?.map(|e| e.and_then(|e| Ok((e.path(), e.metadata()?.file_attributes())))).collect()
}

fn empty(dir: &Path, t: &mut Tally) {
  let Ok(_held) = pin(dir) else { return t.left += 1 };
  let Ok(list) = inside(dir) else { return t.left += 1 };
  for (p, looks) in list {
    remove(&p, looks, t);
  }
}

pub fn remove(path: &Path, looks: u32, t: &mut Tally) {
  let before = t.left;
  if is_folder(looks) && !is_link(looks) {
    empty(path, t);
  }
  match unlink(path) {
    Ok(n) => t.freed += n,
    Err(_) if t.left > before => {}
    Err(_) => t.left += 1,
  }
}

fn touched(m: &std::fs::Metadata) -> SystemTime {
  m.modified().unwrap_or(SystemTime::now()).max(m.created().unwrap_or(SystemTime::UNIX_EPOCH))
}

fn settled(path: &Path, before: SystemTime) -> bool {
  let Ok(m) = path.symlink_metadata() else { return false };
  let looks = m.file_attributes();
  if touched(&m) >= before {
    return false;
  }
  !is_folder(looks) || is_link(looks) || inside(path).is_ok_and(|l| l.iter().all(|(p, _)| settled(p, before)))
}

fn empty_old(dir: &Path, before: SystemTime, busy: &[String], t: &mut Tally) -> io::Result<()> {
  let bare = |p: &Path| low(Path::new(p.to_string_lossy().trim_start_matches("\\\\?\\")));
  let _held = pin(dir)?;
  for e in std::fs::read_dir(dir)?.flatten() {
    let (p, Ok(m)) = (e.path(), e.metadata()) else { continue };
    let s = bare(&p);
    if !busy.iter().any(|b| holds(&s, b)) && settled(&p, before) {
      remove(&p, m.file_attributes(), t);
    }
  }
  Ok(())
}

pub fn running() -> Vec<String> {
  use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
  let mut s = System::new();
  s.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_exe(UpdateKind::Always));
  s.processes().values().filter_map(|p| p.exe()).map(low).collect()
}

pub fn why_not(path: &Path, kind: Option<Kind>, places: &Places) -> Option<&'static str> {
  if let Some(why) = places.refuse(path, kind) {
    return Some(why);
  }
  marked(path)
}

pub fn marked(path: &Path) -> Option<&'static str> {
  let looks = path.symlink_metadata().map(|m| m.file_attributes()).unwrap_or(0);
  if is_link(looks) {
    return Some("This is a link, or OneDrive keeps it");
  }
  (looks & FILE_ATTRIBUTE_SYSTEM.0 != 0).then_some("Windows needs this folder")
}

pub fn is_repo(path: &Path) -> bool {
  path.join(".git").symlink_metadata().is_ok()
}

pub fn clean(plan: &Plan, places: &Places) -> Result<(String, Tally), String> {
  let path = Path::new(&plan.path);
  if let Some(why) = why_not(path, plan.kind, places) {
    return Err(format!("{why}. Nothing was removed"));
  }
  let held = pin(path).map_err(|e| if e.kind() == io::ErrorKind::NotFound { "That folder is already gone".to_string() } else { "That folder could not be opened. Nothing was removed".into() })?;
  if real(&held) != low(path) {
    return Err("That folder is reached through a link. Nothing was removed".into());
  }
  if plan.kind.is_some() && places.kind_of(path) != plan.kind {
    return Err("This is not a build cache any more. Nothing was removed".into());
  }
  if plan.kind.is_none() && is_repo(path) != plan.git {
    return Err("This folder has changed. Scan again first".into());
  }
  let busy = running();
  let me = low(path);
  if let Some(b) = busy.iter().find(|b| plan.kind != Some(Kind::Temp) && holds(&me, b)) {
    return Err(format!("{} runs from this folder. Close it first", crate::store::file_name(b)));
  }
  let mut t = Tally::default();
  match plan.kind {
    None => {
      drop(held);
      let size = weigh(path, &AtomicBool::new(false));
      recycle(path, size)?;
      return Ok(("Moved to the Recycle Bin".into(), Tally { freed: size, left: 0 }));
    }
    Some(Kind::Temp) => {
      let before = SystemTime::now() - TEMP_AGE;
      empty_old(&whole(path), before, &busy, &mut t).map_err(|_| "The temporary files could not be read".to_string())?;
    }
    Some(_) => {
      drop(held);
      remove(&whole(path), FILE_ATTRIBUTE_DIRECTORY.0, &mut t);
    }
  }
  if t.freed == 0 && t.left > 0 {
    return Err(format!("Nothing was freed, {}", still_there(&t, plan.kind)));
  }
  let more = if t.left > 0 { format!(", {}", still_there(&t, plan.kind)) } else { String::new() };
  Ok((format!("Freed {}{more}", bytes(t.freed)), t))
}

fn still_there(t: &Tally, kind: Option<Kind>) -> String {
  let what = if t.left == 1 { "file" } else { "files" };
  format!("{} {what} {}", t.left, if kind == Some(Kind::Temp) { "skipped" } else { "in use" })
}

pub fn weigh(path: &Path, stop: &AtomicBool) -> u64 {
  let mut todo = vec![whole(path)];
  let mut size = 0;
  while let Some(d) = todo.pop().filter(|_| !stop.load(Ordering::Relaxed)) {
    for e in std::fs::read_dir(d).into_iter().flatten().flatten() {
      let Ok(m) = e.metadata() else { continue };
      let looks = m.file_attributes();
      match is_folder(looks) {
        true if !is_link(looks) => todo.push(e.path()),
        true => {}
        false => size += m.len(),
      }
    }
  }
  size
}

pub fn room(path: &Path, size: u64) -> Result<(), String> {
  use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
  let drive = &path.to_string_lossy()[..2].to_uppercase();
  let no = |why: &str| Err(format!("{why}. Nothing was removed"));
  let root = wide(&format!("{drive}\\"));
  let read = |hive, key: &str, name: &str| winreg::RegKey::predef(hive).open_subkey(key).and_then(|k| k.get_value::<u32, _>(name)).ok();
  let rule = "Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\Explorer";
  if [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE].into_iter().any(|h| read(h, rule, "NoRecycleFiles") == Some(1)) {
    return no("The Recycle Bin is turned off");
  }
  let mut volume = [0u16; 64];
  let mut held = SHQUERYRBINFO { cbSize: size_of::<SHQUERYRBINFO>() as u32, ..Default::default() };
  let mut all = 0u64;
  unsafe {
    if GetVolumeNameForVolumeMountPointW(pcw(&root), &mut volume).is_err() || GetDiskFreeSpaceExW(pcw(&root), None, Some(&mut all), None).is_err() || SHQueryRecycleBinW(pcw(&root), &mut held).is_err() {
      return no(&format!("The Recycle Bin of {drive} could not be checked"));
    }
  }
  let volume = super::text(&volume);
  let key = format!("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\BitBucket\\Volume\\{}", volume.trim_start_matches("\\\\?\\Volume").trim_end_matches('\\'));
  if read(HKEY_CURRENT_USER, &key, "NukeOnDelete") == Some(1) {
    return no(&format!("The Recycle Bin of {drive} is turned off"));
  }
  let most = read(HKEY_CURRENT_USER, &key, "MaxCapacity").map_or(all / 20, |m| (m as u64) << 20);
  if (held.i64Size.max(0) as u64).saturating_add(size) >= most {
    return no(&format!("The Recycle Bin of {drive} has no room for {}", bytes(size)));
  }
  Ok(())
}

#[implement(IFileOperationProgressSink)]
struct Watch {
  kept: Rc<RefCell<String>>,
}

#[allow(non_snake_case)]
impl IFileOperationProgressSink_Impl for Watch_Impl {
  fn PreDeleteItem(&self, how: u32, _: Ref<IShellItem>) -> windows::core::Result<()> {
    if how & TSF_DELETE_RECYCLE_IF_POSSIBLE.0 as u32 == 0 { Err(E_ABORT.into()) } else { Ok(()) }
  }
  fn PostDeleteItem(&self, _: u32, _: Ref<IShellItem>, done: HRESULT, new: Ref<IShellItem>) -> windows::core::Result<()> {
    if let Some(i) = new.as_ref().filter(|_| done.is_ok()) {
      self.kept.replace(unsafe { i.GetDisplayName(SIGDN_FILESYSPATH) }.map(super::take).unwrap_or_default());
    }
    Ok(())
  }
  fn StartOperations(&self) -> windows::core::Result<()> {
    Ok(())
  }
  fn FinishOperations(&self, _: HRESULT) -> windows::core::Result<()> {
    Ok(())
  }
  fn PreRenameItem(&self, _: u32, _: Ref<IShellItem>, _: &PCWSTR) -> windows::core::Result<()> {
    Ok(())
  }
  fn PostRenameItem(&self, _: u32, _: Ref<IShellItem>, _: &PCWSTR, _: HRESULT, _: Ref<IShellItem>) -> windows::core::Result<()> {
    Ok(())
  }
  fn PreMoveItem(&self, _: u32, _: Ref<IShellItem>, _: Ref<IShellItem>, _: &PCWSTR) -> windows::core::Result<()> {
    Ok(())
  }
  fn PostMoveItem(&self, _: u32, _: Ref<IShellItem>, _: Ref<IShellItem>, _: &PCWSTR, _: HRESULT, _: Ref<IShellItem>) -> windows::core::Result<()> {
    Ok(())
  }
  fn PreCopyItem(&self, _: u32, _: Ref<IShellItem>, _: Ref<IShellItem>, _: &PCWSTR) -> windows::core::Result<()> {
    Ok(())
  }
  fn PostCopyItem(&self, _: u32, _: Ref<IShellItem>, _: Ref<IShellItem>, _: &PCWSTR, _: HRESULT, _: Ref<IShellItem>) -> windows::core::Result<()> {
    Ok(())
  }
  fn PreNewItem(&self, _: u32, _: Ref<IShellItem>, _: &PCWSTR) -> windows::core::Result<()> {
    Ok(())
  }
  fn PostNewItem(&self, _: u32, _: Ref<IShellItem>, _: &PCWSTR, _: &PCWSTR, _: u32, _: HRESULT, _: Ref<IShellItem>) -> windows::core::Result<()> {
    Ok(())
  }
  fn UpdateProgress(&self, _: u32, _: u32) -> windows::core::Result<()> {
    Ok(())
  }
  fn ResetTimer(&self) -> windows::core::Result<()> {
    Ok(())
  }
  fn PauseTimer(&self) -> windows::core::Result<()> {
    Ok(())
  }
  fn ResumeTimer(&self) -> windows::core::Result<()> {
    Ok(())
  }
}

pub fn recycle(path: &Path, size: u64) -> Result<String, String> {
  room(path, size)?;
  let path = path.to_path_buf();
  let job = std::thread::Builder::new().name("recycle".into()).spawn(move || {
    super::com_ui();
    let kept = Rc::new(RefCell::new(String::new()));
    let done = (|| unsafe {
      let op: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_ALL)?;
      op.SetOperationFlags(FOF_ALLOWUNDO | FOFX_RECYCLEONDELETE | FOFX_ADDUNDORECORD | FOFX_EARLYFAILURE | FOF_NORECURSEREPARSE | FOF_NO_CONNECTED_ELEMENTS | FOF_NO_UI)?;
      let sink: IFileOperationProgressSink = Watch { kept: kept.clone() }.into();
      let item: IShellItem = SHCreateItemFromParsingName(pcw(&wide(&path.to_string_lossy())), None)?;
      op.DeleteItem(&item, &sink)?;
      op.PerformOperations()?;
      if op.GetAnyOperationsAborted()?.as_bool() { Err(windows::core::Error::from(E_ABORT)) } else { Ok(()) }
    })();
    (done, kept.take(), path.symlink_metadata().is_ok())
  });
  let failed = "Windows could not move it to the Recycle Bin. A program may be using it";
  match job.map_err(|_| failed.to_string())?.join() {
    Ok((Ok(()), kept, false)) if !kept.is_empty() => Ok(kept),
    Ok((_, _, false)) => Err("It is gone, but Windows did not confirm it is in the Recycle Bin".into()),
    _ => Err(failed.into()),
  }
}

#[cfg(test)]
pub mod tests {
  use super::super::caches::tests::{put, TAG};
  use super::*;

  pub fn junction(at: &Path, to: &Path) {
    let done = std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(at).arg(to).output().unwrap();
    assert!(done.status.success(), "{done:?}");
  }

  pub fn plan(path: &Path, kind: Option<Kind>) -> Plan {
    Plan { path: path.to_string_lossy().into_owned(), size: 1, kind, git: false }
  }

  pub fn long(dir: &tempfile::TempDir) -> PathBuf {
    let s = std::fs::canonicalize(dir.path()).unwrap().to_string_lossy().into_owned();
    s.trim_start_matches("\\\\?\\").into()
  }

  #[test]
  fn a_link_inside_a_cache_goes_and_its_target_stays() {
    let dir = tempfile::tempdir().unwrap();
    let r = long(&dir);
    let precious = put(&r, "precious/deep/letter.txt", "keep me");
    put(&r, "web/package.json", "{}");
    let read_only = put(&r, "web/node_modules/a/index.js", &"x".repeat(20_000));
    let mut p = read_only.metadata().unwrap().permissions();
    p.set_readonly(true);
    std::fs::set_permissions(&read_only, p).unwrap();
    put(&r, &format!("web/node_modules/{}/x.js", vec!["a".repeat(60); 6].join("/")).replace('/', "\\"), "x");
    junction(&r.join("web\\node_modules\\linked"), &r.join("precious"));
    junction(&r.join("web\\node_modules\\a\\linked"), &r.join("precious\\deep"));
    let (said, t) = clean(&plan(&r.join("web\\node_modules"), Some(Kind::Node)), &Places::default()).unwrap();
    assert!(said.starts_with("Freed ") && t.freed >= 20_000 && t.left == 0, "{said} {t:?}");
    assert!(!r.join("web\\node_modules").exists() && r.join("web\\package.json").exists());
    assert_eq!(std::fs::read_to_string(precious).unwrap(), "keep me");
  }

  #[test]
  fn files_in_use_stay_and_are_counted() {
    let dir = tempfile::tempdir().unwrap();
    let r = long(&dir);
    put(&r, "a/target/CACHEDIR.TAG", TAG);
    put(&r, "a/target/debug/big", &"x".repeat(50_000));
    let held = put(&r, "a/target/debug/deps/held", "x");
    let open = File::options().read(true).share_mode(FILE_SHARE_READ.0).open(&held).unwrap();
    let (said, t) = clean(&plan(&r.join("a\\target"), Some(Kind::Rust)), &Places::default()).unwrap();
    assert!(said.ends_with(", 1 file in use") && t.left == 1, "{said}");
    assert!(held.exists() && !r.join("a\\target\\debug\\big").exists());
    drop(open);
  }

  #[test]
  fn everything_is_checked_again_right_before() {
    let dir = tempfile::tempdir().unwrap();
    let r = long(&dir);
    put(&r, "real/target/CACHEDIR.TAG", TAG);
    put(&r, "plain/photo.jpg", "x");
    put(&r, "repo/.git/HEAD", "x");
    junction(&r.join("link"), &r.join("real"));
    junction(&r.join("real\\other"), &r.join("plain"));
    let p = Places::default();
    let no = |n: &str, k| clean(&plan(&r.join(n), k), &p).unwrap_err();
    assert!(no("plain", Some(Kind::Rust)).contains("not a build cache any more"));
    assert!(no("link\\target", Some(Kind::Rust)).ends_with("Nothing was removed"));
    assert!(no("real\\other", None).contains("a link"));
    assert!(no("gone", None).contains("already gone"));
    assert!(no("repo", None).contains("changed"));
    let here = std::env::current_exe().unwrap();
    assert!(clean(&plan(here.parent().unwrap(), None), &p).unwrap_err().contains("runs from this folder"));
    let own = Places { own: vec![low(&r.join("real\\target\\debug"))], ..Default::default() };
    assert!(clean(&plan(&r.join("real\\target"), Some(Kind::Rust)), &own).unwrap_err().contains("Luna uses"));
    let shut = Places { known: vec![low(&r.join("plain"))], ..Default::default() };
    assert!(clean(&plan(&r.join("plain"), None), &shut).unwrap_err().contains("Windows needs"));
    for f in ["real/target/CACHEDIR.TAG", "plain/photo.jpg", "repo/.git/HEAD"] {
      assert!(r.join(f).exists(), "{f}");
    }
  }

  #[test]
  fn only_old_temporary_files_go() {
    let dir = tempfile::tempdir().unwrap();
    let r = long(&dir);
    let old = SystemTime::now() + Duration::from_secs(60);
    for f in ["old.tmp", "old/a/b.tmp", "mixed/a.tmp", "app/app.exe", "app/data.json"] {
      put(&r, f, "x");
    }
    let mut t = Tally::default();
    empty_old(&whole(&r), SystemTime::now() - TEMP_AGE, &[], &mut t).unwrap();
    assert_eq!((t, std::fs::read_dir(&r).unwrap().count()), (Tally::default(), 4));
    File::options().write(true).open(r.join("mixed/a.tmp")).unwrap().set_modified(old + Duration::from_secs(60)).unwrap();
    empty_old(&whole(&r), old, &[low(&r.join("app\\app.exe"))], &mut t).unwrap();
    let mut left: Vec<_> = std::fs::read_dir(&r).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
    left.sort();
    assert_eq!(left, ["app", "mixed"]);
    assert!(r.join("app\\data.json").exists() && t.left == 0);
  }

  #[test]
  #[ignore]
  fn a_folder_goes_to_the_recycle_bin_whole() {
    let dir = tempfile::Builder::new().prefix("luna-bin-test").tempdir().unwrap();
    let r = long(&dir);
    put(&r, "old/a.txt", "hello");
    let size = weigh(&r.join("old"), &AtomicBool::new(false));
    assert_eq!(size, 5);
    assert!(room(&r, u64::MAX / 4).unwrap_err().contains("no room"));
    let held = File::options().read(true).share_mode(FILE_SHARE_READ.0).open(r.join("old\\a.txt")).unwrap();
    println!("in use: {:?}", recycle(&r.join("old"), size));
    assert!(r.join("old\\a.txt").exists());
    drop(held);
    assert_eq!(clean(&plan(&r.join("old"), None), &Places::default()).unwrap().0, "Moved to the Recycle Bin");
    assert!(!r.join("old").exists());
  }
}
