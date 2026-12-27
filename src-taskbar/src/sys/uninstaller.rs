use super::caches::{holds, low};
use super::installed::{claimed, is_guid, is_msi, solid, split, still_there, Program};
use super::roots::Roots;
use crate::canvas::{pcw, wide};
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::{Duration, Instant};
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use windows::core::BOOL;
use windows::Management::Deployment::PackageManager;
use windows::Win32::Foundation::{CloseHandle, ERROR_CANCELLED, FILETIME, HWND, LPARAM, WPARAM};
use windows::Win32::System::Diagnostics::ToolHelp::*;
use windows::Win32::System::SystemInformation::GetSystemDirectoryW;
use windows::Win32::System::Threading::{GetProcessId, GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
use windows::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
use windows::Win32::UI::WindowsAndMessaging::*;

const POLITE: Duration = Duration::from_secs(8);
const GRACE: Duration = Duration::from_secs(6);
const ELSEWHERE: Duration = Duration::from_secs(1800);
const TAIL: Duration = Duration::from_secs(20);
const TICK: Duration = Duration::from_millis(120);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Answer {
  Again,
  End,
  Skip,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
  Closing,
  StillOpen,
  Running,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Ended {
  Gone,
  Skipped,
  Failed(String),
}

pub struct Talk<'a> {
  pub tell: &'a dyn Fn(Step),
  pub answers: &'a Receiver<Answer>,
  pub stop: &'a AtomicBool,
  pub show: bool,
}

pub fn processes_of(p: &Program, list: &[Program], roots: &Roots) -> Vec<(u32, u64)> {
  let rest: Vec<Program> = list.iter().filter(|o| o.id != p.id && !o.part).cloned().collect();
  let base = p.folder.as_deref().filter(|f| solid(f, &p.called(), roots) && !claimed(f, &rest, &[])).map(|f| low(Path::new(f)));
  let package = p.paths.first().filter(|_| p.store()).cloned();
  let mine = |exe: &str| base.iter().chain(&package).any(|b| holds(b, exe)) || p.exes.iter().any(|e| e == exe);
  let mut s = System::new();
  s.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_exe(UpdateKind::Always));
  let own = std::process::id();
  let ours = |exe: &str| roots.places.own.iter().any(|o| holds(o, exe));
  s.processes().values().filter(|x| x.pid().as_u32() != own && x.exe().map(low).is_some_and(|e| mine(&e) && !ours(&e) && !roots.of_windows(&e))).map(|x| (x.pid().as_u32(), x.start_time())).collect()
}

fn ask_to_close(pids: &[u32]) {
  unsafe extern "system" fn each(w: HWND, out: LPARAM) -> BOOL {
    let pids = &*(out.0 as *const &[u32]);
    if IsWindowVisible(w).as_bool() && pids.contains(&super::windows::process_of(w)) {
      let _ = PostMessageW(Some(w), WM_CLOSE, WPARAM(0), LPARAM(0));
    }
    true.into()
  }
  let _ = unsafe { EnumWindows(Some(each), LPARAM(&pids as *const &[u32] as isize)) };
}

fn end(list: &[(u32, u64)]) {
  let mut s = System::new();
  let ids: Vec<sysinfo::Pid> = list.iter().map(|p| sysinfo::Pid::from_u32(p.0)).collect();
  s.refresh_processes_specifics(ProcessesToUpdate::Some(&ids), true, ProcessRefreshKind::nothing());
  for (id, started) in ids.iter().zip(list.iter().map(|p| p.1)) {
    if let Some(p) = s.process(*id).filter(|p| p.start_time() == started) {
      p.kill();
    }
  }
}

fn close(p: &Program, list: &[Program], roots: &Roots, t: &Talk, polite: Duration) -> Option<Ended> {
  let open = || processes_of(p, list, roots);
  let mut left = open();
  if left.is_empty() {
    return None;
  }
  loop {
    (t.tell)(Step::Closing);
    ask_to_close(&left.iter().map(|p| p.0).collect::<Vec<_>>());
    let since = Instant::now();
    while since.elapsed() < polite {
      std::thread::sleep(Duration::from_millis(400));
      left = open();
      if left.is_empty() {
        return None;
      }
      if t.stop.load(Ordering::Relaxed) {
        return Some(Ended::Skipped);
      }
    }
    (t.tell)(Step::StillOpen);
    loop {
      match t.answers.recv_timeout(Duration::from_secs(1)) {
        Ok(Answer::Again) => break,
        Ok(Answer::Skip) | Err(RecvTimeoutError::Disconnected) => return Some(Ended::Skipped),
        Ok(Answer::End) => {
          end(&open());
          std::thread::sleep(Duration::from_millis(600));
          break;
        }
        Err(RecvTimeoutError::Timeout) if t.stop.load(Ordering::Relaxed) => return Some(Ended::Skipped),
        Err(RecvTimeoutError::Timeout) => {}
      }
      if open().is_empty() {
        return None;
      }
    }
    left = open();
    if left.is_empty() {
      return None;
    }
  }
}

fn born(pid: u32) -> u64 {
  unsafe {
    let Ok(p) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return 0 };
    let mut t = [FILETIME::default(); 4];
    let [a, b, c, d] = &mut t;
    let _ = GetProcessTimes(p, a, b, c, d);
    let _ = CloseHandle(p);
    (t[0].dwHighDateTime as u64) << 32 | t[0].dwLowDateTime as u64
  }
}

#[derive(Default)]
struct Family {
  known: HashMap<u32, (Option<Instant>, u64)>,
}

impl Family {
  fn alive(&mut self) -> bool {
    let mut rows = vec![];
    unsafe {
      let Ok(s) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return true };
      let mut e = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
      let mut more = Process32FirstW(s, &mut e).is_ok();
      while more {
        rows.push((e.th32ProcessID, e.th32ParentProcessID));
        more = Process32NextW(s, &mut e).is_ok();
      }
      let _ = CloseHandle(s);
    }
    self.seen(&rows, Instant::now(), born)
  }

  fn seen(&mut self, rows: &[(u32, u32)], now: Instant, born: impl Fn(u32) -> u64) -> bool {
    for (id, (dead, _)) in self.known.iter_mut() {
      if dead.is_none() && !rows.iter().any(|r| r.0 == *id) {
        *dead = Some(now);
      }
    }
    loop {
      let near = |r: &(u32, u32)| {
        let (dead, since) = self.known.get(&r.1).filter(|_| !self.known.contains_key(&r.0))?;
        let at = born(r.0);
        (dead.is_none_or(|t| now - t < Duration::from_secs(10)) && (at == 0 || at >= *since)).then_some((r.0, (None, at)))
      };
      let fresh: Vec<_> = rows.iter().filter_map(near).collect();
      if fresh.is_empty() {
        break;
      }
      self.known.extend(fresh);
    }
    self.known.values().any(|k| k.0.is_none())
  }
}

pub fn command(p: &Program) -> Option<(String, String)> {
  let (exe, args) = split(&p.command);
  let mut b = [0u16; 260];
  unsafe { GetSystemDirectoryW(Some(&mut b)) };
  if is_msi(&exe) || exe.is_empty() {
    let id = p.code().or_else(|| args.find('{').and_then(|i| args.get(i..i + 38)).map(str::to_string)).filter(|c| is_guid(c))?;
    return Some((format!(r"{}\msiexec.exe", super::text(&b)), format!("/x {id} /qb /norestart")));
  }
  if [".cmd", ".bat"].iter().any(|x| exe.to_lowercase().ends_with(x)) {
    return Some((format!(r"{}\cmd.exe", super::text(&b)), format!("/d /c \"\"{exe}\" {args}\"")));
  }
  Some((exe, args))
}

fn start(exe: &str, args: &str, show: bool) -> Result<u32, String> {
  let mut b = [0u16; 260];
  unsafe { GetSystemDirectoryW(Some(&mut b)) };
  let (file, args, dir) = (wide(exe), wide(args), wide(&super::text(&b)));
  let mut e = SHELLEXECUTEINFOW { cbSize: size_of::<SHELLEXECUTEINFOW>() as u32, fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI, lpFile: pcw(&file), lpParameters: pcw(&args), lpDirectory: pcw(&dir), nShow: if show { SW_SHOWNORMAL.0 } else { SW_HIDE.0 }, ..Default::default() };
  unsafe {
    ShellExecuteExW(&mut e).map_err(|e| if e.code() == ERROR_CANCELLED.to_hresult() { "You did not allow its uninstaller to run".to_string() } else { "Its uninstaller could not start".into() })?;
    let pid = if e.hProcess.is_invalid() { 0 } else { GetProcessId(e.hProcess) };
    if pid != 0 {
      let _ = CloseHandle(e.hProcess);
    }
    Ok(pid)
  }
}

fn remove_package(p: &Program) -> Result<(), String> {
  let failed = |e: windows::core::Error| if e.message().is_empty() { "Windows did not remove it".to_string() } else { e.message() };
  let r = PackageManager::new().and_then(|m| m.RemovePackageAsync(&p.full.as_str().into())).and_then(|o| o.join()).map_err(failed)?;
  match r.ErrorText().map(|t| t.to_string()) {
    Ok(t) if !t.is_empty() => Err(t),
    _ => Ok(()),
  }
}

pub fn run(p: &Program, list: &[Program], roots: &Roots, t: &Talk) -> Ended {
  uninstall(p, list, roots, t, POLITE, GRACE)
}

fn uninstall(p: &Program, list: &[Program], roots: &Roots, t: &Talk, polite: Duration, grace: Duration) -> Ended {
  if !p.shown() {
    return Ended::Failed(p.stays.unwrap_or("This is part of another app").into());
  }
  if !still_there(p, roots) {
    return Ended::Gone;
  }
  if let Some(e) = close(p, list, roots, t, polite) {
    return e;
  }
  (t.tell)(Step::Running);
  if p.store() {
    return match remove_package(p) {
      _ if !still_there(p, roots) => Ended::Gone,
      Err(e) => Ended::Failed(e),
      Ok(()) => Ended::Failed("Windows says it is done, but the app is still there".into()),
    };
  }
  let Some((exe, args)) = command(p) else { return Ended::Failed("It names no uninstaller".into()) };
  let pid = match start(&exe, &args, t.show) {
    Ok(p) => p,
    Err(e) => return Ended::Failed(e),
  };
  let mut family = Family::default();
  if pid != 0 {
    family.known.insert(pid, (None, born(pid)));
  }
  let grace = if args.contains("://") { ELSEWHERE } else { grace };
  let (mut quiet, mut gone): (Option<Instant>, Option<Instant>) = (None, None);
  loop {
    let alive = family.alive();
    let there = still_there(p, roots);
    gone = if there { None } else { gone.or(Some(Instant::now())) };
    quiet = if alive { None } else { quiet.or(Some(Instant::now())) };
    if gone.is_some_and(|g| !alive || g.elapsed() > TAIL) {
      return Ended::Gone;
    }
    if there && quiet.is_some_and(|q| q.elapsed() > grace) {
      return Ended::Failed("Its uninstaller ended, but the app is still installed".into());
    }
    if t.stop.load(Ordering::Relaxed) {
      return Ended::Failed("Luna stopped waiting. Its uninstaller may still be open".into());
    }
    std::thread::sleep(TICK);
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::sys::removal_tests::World;
  use crate::sys::roots::{Hive, UNINSTALL};
  use std::cell::RefCell;
  use std::sync::mpsc::channel;

  fn app(w: &World, script: &str) -> Program {
    w.install(Hive::User, "Foo", "Foo", "Acme", r"%P\Foo Bar", "foo.exe");
    let run = w.file(r"%P\Foo Bar\remove.cmd", script);
    w.set(Hive::User, &format!(r"{UNINSTALL}\Foo"), "UninstallString", &format!("\"{run}\" /x"));
    w.program("Foo")
  }

  fn drop_key(w: &World) -> String {
    let spot = w.roots.soft(Hive::User);
    format!("reg delete \"HKCU\\{}\" /f >nul\r\n", spot.at(&format!(r"{UNINSTALL}\Foo")))
  }

  fn go(w: &World, p: &Program, polite: u64, answers: &[Answer]) -> (Ended, Vec<Step>) {
    let (tx, rx) = channel();
    let steps = RefCell::new(vec![]);
    answers.iter().for_each(|a| tx.send(*a).unwrap());
    let stop = AtomicBool::new(false);
    let ended = uninstall(p, &w.list(), &w.roots, &Talk { tell: &|s| steps.borrow_mut().push(s), answers: &rx, stop: &stop, show: false }, Duration::from_millis(polite), Duration::from_secs(1));
    (ended, steps.into_inner())
  }

  #[test]
  fn an_uninstaller_that_hands_over_to_a_copy_is_waited_for() {
    let w = World::new();
    let later = w.file("later.cmd", &format!("ping -n 4 127.0.0.1 >nul\r\n{}", drop_key(&w)));
    let p = app(&w, &format!("start \"\" /b cmd /c \"{later}\"\r\nexit /b 0\r\n"));
    let since = Instant::now();
    assert_eq!(go(&w, &p, 100, &[]), (Ended::Gone, vec![Step::Running]));
    assert!(since.elapsed() > Duration::from_secs(2));
    assert!(!w.list().iter().any(|p| p.key == "Foo"));
  }

  #[test]
  fn an_app_whose_entry_stays_is_not_called_uninstalled() {
    let w = World::new();
    let p = app(&w, "exit /b 0\r\n");
    assert!(matches!(go(&w, &p, 100, &[]).0, Ended::Failed(s) if s.contains("still installed")));
    let mut p = w.program("Foo");
    p.command = format!("\"{}\"", w.at("nowhere.exe"));
    assert!(matches!(go(&w, &p, 100, &[]).0, Ended::Failed(s) if s.contains("could not start")));
    p.stays = Some("Other apps need this to run");
    assert_eq!(go(&w, &p, 100, &[]).0, Ended::Failed("Other apps need this to run".into()));
  }

  #[test]
  fn an_open_app_is_asked_first_and_ended_only_when_told() {
    let w = World::new();
    let p = app(&w, &drop_key(&w));
    let exe = w.at(r"%P\Foo Bar\foo.exe");
    std::fs::copy(r"C:\Windows\System32\PING.EXE", &exe).unwrap();
    let open = || std::process::Command::new(&exe).args(["-n", "60", "127.0.0.1"]).stdout(std::process::Stdio::null()).spawn().unwrap();
    let mut child = open();
    let near = w.install(Hive::User, "Bar", "Bar", "Acme", r"%P\Bar", "bar.exe");
    std::fs::copy(&exe, &near).unwrap();
    let mut other = std::process::Command::new(&near).args(["-n", "60", "127.0.0.1"]).stdout(std::process::Stdio::null()).spawn().unwrap();
    assert_eq!(processes_of(&p, &w.list(), &w.roots).iter().map(|p| p.0).collect::<Vec<_>>(), [child.id()]);
    let skipped = go(&w, &p, 500, &[Answer::Again, Answer::Skip]);
    let alive = child.try_wait().unwrap().is_none();
    let ended = go(&w, &p, 500, &[Answer::End]);
    let left = (child.try_wait().unwrap().is_some(), other.try_wait().unwrap().is_none());
    let _ = (child.kill(), other.kill());
    let _ = (child.wait(), other.wait());
    assert_eq!(skipped, (Ended::Skipped, vec![Step::Closing, Step::StillOpen, Step::Closing, Step::StillOpen]));
    assert!(alive);
    assert_eq!(ended, (Ended::Gone, vec![Step::Closing, Step::StillOpen, Step::Running]));
    assert_eq!(left, (true, true));
  }

  #[test]
  fn a_family_follows_children_of_a_parent_that_left() {
    let now = Instant::now();
    let after = |s: u64| now + Duration::from_secs(s);
    let born = |p: u32| if p == 30 { 3 } else { 5 + p as u64 };
    let mut f = Family { known: [(10, (None, 15))].into() };
    assert!(f.seen(&[(10, 1), (11, 10), (20, 1), (30, 10)], now, born));
    assert!(f.seen(&[(11, 10), (12, 11), (20, 1), (30, 10)], now, born));
    assert!(f.seen(&[(12, 11), (13, 11), (30, 10)], after(1), born));
    assert!(!f.seen(&[(20, 1), (30, 10)], after(2), born), "a process that is older than its parent's number is no child");
    assert!(!f.seen(&[(21, 13)], after(60), born));
  }

  #[test]
  fn an_installer_package_is_removed_by_its_code() {
    let id = "{0F1E2D3C-0000-1111-2222-333344445555}";
    let p = |key: &str, command: &str| Program { key: key.into(), command: command.into(), hive: Some(Hive::Machine), ..Default::default() };
    let (exe, args) = command(&p(id, &format!("MsiExec.exe /I{id}"))).unwrap();
    assert!(exe.to_lowercase().ends_with(r"\system32\msiexec.exe"));
    assert_eq!(args.to_lowercase(), format!("/x {id} /qb /norestart").to_lowercase());
    assert_eq!(command(&p("Foo", &format!("msiexec /i {id} FOO=1"))).unwrap().1.to_lowercase(), args.to_lowercase());
    assert_eq!(command(&p("Foo", "msiexec /i foo.msi")), None);
    assert_eq!(command(&p("Foo", r#""C:\Foo\un.exe" /S"#)), Some((r"C:\Foo\un.exe".into(), "/S".into())));
  }
}
