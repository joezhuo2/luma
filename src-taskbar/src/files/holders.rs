use super::app::{App, Over, Running};
use super::engine::Why;
use super::ops::{self, Job, Report};
use super::{paths, work};
use crate::canvas::{pcw, wide};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{ERROR_MORE_DATA, ERROR_SUCCESS};
use windows::Win32::System::RestartManager::*;

const FILES: usize = 400;
const LOOK_FOR: Duration = Duration::from_millis(1500);
const OURS: [&str; 5] = ["luna.exe", "luna-bar.exe", "luna-files.exe", "luna-terminal.exe", "luna-api.exe"];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Do {
  Close,
  Force,
  ForceNow,
  Again,
  Show,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Holder {
  pub pid: u32,
  started: (u32, u32),
  pub name: String,
  pub stays: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stage {
  Looking,
  Ready,
  Closing,
  Forcing,
  Refused,
  Sure,
}

impl Stage {
  pub fn busy(self) -> bool {
    matches!(self, Stage::Closing | Stage::Forcing)
  }
}

#[derive(Clone, Debug)]
pub struct Held {
  pub id: u64,
  pub path: PathBuf,
  pub verb: &'static str,
  pub stage: Stage,
  pub list: Vec<Holder>,
  job: Job,
}

impl Held {
  pub fn new(id: u64, path: PathBuf, verb: &'static str, job: Job) -> Held {
    Held { id, path, verb, stage: Stage::Looking, list: vec![], job }
  }

  pub fn closable(&self) -> Vec<Holder> {
    self.list.iter().filter(|h| !h.stays).cloned().collect()
  }

  pub fn who(&self) -> String {
    match self.closable().as_slice() {
      [] => String::new(),
      [one] => one.name.clone(),
      l => format!("{} apps", l.len()),
    }
  }
}

struct Session(u32);

impl Session {
  fn new() -> Option<Session> {
    let (mut id, mut key) = (0, [0u16; CCH_RM_SESSION_KEY as usize + 1]);
    (unsafe { RmStartSession(&mut id, None, PWSTR(key.as_mut_ptr())) } == ERROR_SUCCESS).then_some(Session(id))
  }

  fn list(&self) -> Option<Vec<RM_PROCESS_INFO>> {
    let mut room = 8;
    for _ in 0..5 {
      let (mut need, mut n, mut why) = (0, room as u32, 0);
      let mut l = vec![RM_PROCESS_INFO::default(); room];
      match unsafe { RmGetList(self.0, &mut need, &mut n, Some(l.as_mut_ptr()), &mut why) } {
        ERROR_SUCCESS => {
          l.truncate(n as usize);
          return Some(l);
        }
        ERROR_MORE_DATA => room = need as usize + 4,
        _ => return None,
      }
    }
    None
  }
}

impl Drop for Session {
  fn drop(&mut self) {
    let _ = unsafe { RmEndSession(self.0) };
  }
}

fn inside(paths: &[PathBuf]) -> Vec<PathBuf> {
  let end = Instant::now() + LOOK_FOR;
  let (mut out, mut todo) = (vec![], paths.to_vec());
  while let Some(p) = todo.pop() {
    if out.len() >= FILES || Instant::now() > end {
      break;
    }
    match paths::whole(&p).symlink_metadata() {
      Ok(m) if m.is_dir() && !m.file_type().is_symlink() => todo.extend(std::fs::read_dir(paths::whole(&p)).into_iter().flatten().flatten().map(|e| p.join(e.file_name()))),
      Ok(m) if m.is_file() => out.push(p),
      _ => {}
    }
  }
  out
}

fn of_windows(exe: &str) -> bool {
  let root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into()).to_lowercase();
  exe.is_empty() || exe.to_lowercase().starts_with(&format!("{}\\", root.trim_end_matches('\\')))
}

fn read(i: &RM_PROCESS_INFO) -> Holder {
  let pid = i.Process.dwProcessId;
  let exe = crate::sys::windows::exe_of(pid);
  let file = Path::new(&exe).file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
  let stem = Path::new(&exe).file_stem().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
  let said = crate::sys::text(&i.strAppName);
  let name = if !said.trim().is_empty() { said } else if !stem.is_empty() { stem } else { "A program".into() };
  let kind = i.ApplicationType;
  let ours = pid == std::process::id() || OURS.contains(&file.as_str());
  let stays = ours || [RmCritical, RmService, RmExplorer].contains(&kind) || of_windows(&exe);
  Holder { pid, started: (i.Process.ProcessStartTime.dwLowDateTime, i.Process.ProcessStartTime.dwHighDateTime), name, stays }
}

pub fn who(paths: &[PathBuf]) -> Vec<Holder> {
  let files: Vec<Vec<u16>> = inside(paths).iter().map(|p| wide(&p.to_string_lossy())).collect();
  let Some(s) = Session::new().filter(|_| !files.is_empty()) else { return vec![] };
  let names: Vec<PCWSTR> = files.iter().map(|f| pcw(f)).collect();
  if unsafe { RmRegisterResources(s.0, Some(&names), None, None) } != ERROR_SUCCESS {
    return vec![];
  }
  let mut out: Vec<Holder> = s.list().unwrap_or_default().iter().map(read).collect();
  out.sort_by_key(|h| (h.stays, h.name.to_lowercase()));
  out
}

pub fn close(list: &[Holder], force: bool) -> bool {
  let apps: Vec<RM_UNIQUE_PROCESS> = list.iter().filter(|h| !h.stays).map(|h| RM_UNIQUE_PROCESS { dwProcessId: h.pid, ProcessStartTime: windows::Win32::Foundation::FILETIME { dwLowDateTime: h.started.0, dwHighDateTime: h.started.1 } }).collect();
  let Some(s) = Session::new().filter(|_| !apps.is_empty()) else { return false };
  if unsafe { RmRegisterResources(s.0, None, Some(&apps), None) } != ERROR_SUCCESS {
    return false;
  }
  let Some(now) = s.list() else { return false };
  let known = |i: &RM_PROCESS_INFO| list.iter().any(|h| h.pid == i.Process.dwProcessId);
  if now.iter().any(|i| !known(i) || read(i).stays) {
    return false;
  }
  now.is_empty() || unsafe { RmShutdown(s.0, if force { RmForceShutdown.0 as u32 } else { 0 }, None) } == ERROR_SUCCESS
}

impl App {
  pub fn in_use(&mut self, w: usize, j: &Running, r: &Report) -> bool {
    let held: Vec<PathBuf> = r.misses.iter().filter(|m| m.why == Why::InUse).map(|m| m.path.clone()).collect();
    let Some(path) = held.first().cloned() else { return false };
    let Some(job) = j.job.as_ref().and_then(|job| ops::left(job, &held)) else { return false };
    let verb = j.job.as_ref().map_or("changed", Job::failed);
    let id = self.id();
    let h = Held::new(id, path, verb, job);
    if self.live {
      let there = j.job.iter().filter_map(|job| if let Job::Put(_, _, to) = job { Some(held.iter().map(|p| to.join(paths::name(p)))) } else { None }).flatten().collect::<Vec<_>>();
      work::holders(&self.post, id, held.iter().cloned().chain(there).collect());
    }
    if self.wins[w].over.is_some() || self.wins[w].typing.is_some() {
      self.held = Some(h);
      return false;
    }
    self.wins[w].over = Some(Over::Held(h));
    true
  }

  fn held(&mut self, id: u64) -> Option<&mut Held> {
    let open = self.wins.iter_mut().filter_map(|w| if let Some(Over::Held(h)) = &mut w.over { Some(h) } else { None });
    open.chain(self.held.as_mut()).find(|h| h.id == id)
  }

  pub fn on_holders(&mut self, id: u64, list: Vec<Holder>) {
    if let Some(h) = self.held(id).filter(|h| h.stage == Stage::Looking) {
      (h.list, h.stage) = (list, Stage::Ready);
    }
  }

  pub fn on_closed(&mut self, id: u64, done: bool) {
    let Some(h) = self.held(id).filter(|h| h.stage.busy()) else { return };
    h.stage = Stage::Refused;
    let w = self.wins.iter().position(|w| matches!(&w.over, Some(Over::Held(h)) if h.id == id));
    if let (true, Some(w)) = (done, w) {
      self.held_act(w, Do::Again);
    }
  }

  pub fn held_act(&mut self, w: usize, d: Do) {
    if d == Do::Show {
      self.leave_field(w);
      self.wins[w].note = None;
      self.wins[w].over = self.held.take().map(Over::Held);
      return;
    }
    let post = self.post.clone();
    let live = self.live;
    let Some(Over::Held(h)) = &mut self.wins[w].over else { return };
    match (d, h.stage) {
      (Do::Again, s) if !s.busy() || h.closable().is_empty() => {}
      (Do::Close, Stage::Ready) | (Do::ForceNow, Stage::Sure) if !h.closable().is_empty() => {
        let force = d == Do::ForceNow;
        h.stage = if force { Stage::Forcing } else { Stage::Closing };
        if live {
          work::close_holders(&post, h.id, h.closable(), force);
        }
        return;
      }
      (Do::Force, Stage::Refused) => return h.stage = Stage::Sure,
      _ => return,
    }
    let job = h.job.clone();
    self.wins[w].over = None;
    self.start(w, job, false);
  }
}

#[cfg(test)]
impl Holder {
  pub fn sample(name: &str, stays: bool) -> Holder {
    Holder { pid: 1, started: (0, 0), name: name.into(), stays }
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::process::{Child, Command, Stdio};

  struct Other(Child);

  impl Drop for Other {
    fn drop(&mut self) {
      let _ = self.0.kill();
      let _ = self.0.wait();
    }
  }

  fn holding(p: &Path) -> Other {
    let line = format!("$f=[IO.File]::Open('{}','Open','Read','None'); [Console]::Out.WriteLine('held'); Start-Sleep 60", p.display());
    let mut c = Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", &line]).stdout(Stdio::piped()).spawn().unwrap();
    let mut first = String::new();
    std::io::BufRead::read_line(&mut std::io::BufReader::new(c.stdout.take().unwrap()), &mut first).unwrap();
    assert_eq!(first.trim(), "held");
    Other(c)
  }

  #[test]
  fn the_program_that_holds_a_file_is_named_even_deep_in_a_folder() {
    let dir = tempfile::tempdir().unwrap();
    let deep = dir.path().join("a\\b");
    std::fs::create_dir_all(&deep).unwrap();
    let f = deep.join("held.txt");
    std::fs::write(&f, "x").unwrap();
    assert_eq!(who(std::slice::from_ref(&f)), []);
    let other = holding(&f);
    for at in [&f, &dir.path().to_path_buf()] {
      let l = who(std::slice::from_ref(at));
      assert_eq!(l.iter().map(|h| h.pid).collect::<Vec<_>>(), [other.0.id()], "{l:?}");
      assert!(!l[0].name.is_empty() && l[0].stays);
    }
    let l = who(std::slice::from_ref(&f));
    assert!(!close(&l, true) && who(std::slice::from_ref(&f)).len() == 1);
  }

  #[test]
  fn parts_of_windows_and_of_luna_are_never_offered() {
    let root = std::env::var("SystemRoot").unwrap();
    assert!(of_windows(&format!("{root}\\System32\\svchost.exe")) && of_windows("") && !of_windows("C:\\Program Files\\x\\x.exe"));
    assert!(!of_windows("C:\\Windows Apps\\x.exe"));
    let me = tempfile::NamedTempFile::new().unwrap();
    let l = who(&[me.path().to_path_buf()]);
    assert!(l.iter().any(|h| h.pid == std::process::id()) && l.iter().all(|h| h.stays), "{l:?}");
  }
}
