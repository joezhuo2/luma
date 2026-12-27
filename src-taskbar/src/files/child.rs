use std::io::{Read, Write};
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
use windows_sys::Win32::System::JobObjects::*;

const LOOK: Duration = Duration::from_millis(40);
const NO_WINDOW: u32 = 0x0800_0000;

struct Cage(HANDLE);

unsafe impl Sync for Cage {}

impl Drop for Cage {
  fn drop(&mut self) {
    unsafe { CloseHandle(self.0) };
  }
}

impl Cage {
  fn new(memory: usize, alone: bool) -> Option<Cage> {
    unsafe {
      let c = Cage(CreateJobObjectW(std::ptr::null(), std::ptr::null()));
      if c.0.is_null() {
        return None;
      }
      let mut l: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
      l.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_JOB_MEMORY | if alone { JOB_OBJECT_LIMIT_ACTIVE_PROCESS } else { 0 };
      l.BasicLimitInformation.ActiveProcessLimit = 1;
      l.JobMemoryLimit = memory;
      (SetInformationJobObject(c.0, JobObjectExtendedLimitInformation, &l as *const _ as _, size_of_val(&l) as u32) != 0).then_some(c)
    }
  }

  fn kill(&self) {
    unsafe { TerminateJobObject(self.0, 1) };
  }
}

pub struct Limits {
  pub memory: usize,
  pub alone: bool,
  pub time: Option<Duration>,
}

pub fn run(cmd: &mut Command, input: &[u8], limits: Limits, stop: &AtomicBool, read: impl FnOnce(&mut dyn Read)) -> Option<i32> {
  let cage = Cage::new(limits.memory, limits.alone)?;
  let mut c = cmd.creation_flags(NO_WINDOW).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()?;
  if unsafe { AssignProcessToJobObject(cage.0, c.as_raw_handle() as HANDLE) } == 0 {
    let _ = c.kill();
    let _ = c.wait();
    return None;
  }
  let (over, killed) = (AtomicBool::new(false), AtomicBool::new(false));
  let since = Instant::now();
  std::thread::scope(|s| {
    let guard = std::thread::Builder::new().stack_size(64 << 10).spawn_scoped(s, || {
      while !over.load(Ordering::Acquire) {
        if stop.load(Ordering::Relaxed) || limits.time.is_some_and(|t| since.elapsed() > t) {
          killed.store(true, Ordering::Release);
          return cage.kill();
        }
        std::thread::park_timeout(LOOK);
      }
    });
    if let Some(mut i) = c.stdin.take() {
      let _ = i.write_all(input);
    }
    if let Some(mut o) = c.stdout.take() {
      read(&mut o);
    }
    let _ = c.wait();
    over.store(true, Ordering::Release);
    if let Ok(g) = guard {
      g.thread().unpark();
    }
  });
  let code = c.wait().ok()?.code();
  if killed.load(Ordering::Acquire) { None } else { code }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn ask(args: &[&str], time: Option<u64>, stop: &AtomicBool) -> (Option<i32>, String) {
    let mut text = String::new();
    let mut cmd = Command::new(super::super::hand::windows_file("System32\\cmd.exe"));
    let code = run(cmd.args(args), b"", Limits { memory: 256 << 20, alone: false, time: time.map(Duration::from_millis) }, stop, |r| _ = r.read_to_string(&mut text));
    (code, text)
  }

  #[test]
  fn a_child_answers_and_never_outlives_its_limits() {
    let go = AtomicBool::new(false);
    assert_eq!(ask(&["/c", "echo hi& exit 3"], None, &go), (Some(3), "hi\r\n".into()));
    let since = Instant::now();
    assert_eq!(ask(&["/c", "ping -n 30 127.0.0.1 >nul"], Some(300), &go).0, None);
    assert_eq!(ask(&["/c", "ping -n 30 127.0.0.1 >nul"], None, &AtomicBool::new(true)).0, None);
    assert!(since.elapsed().as_secs() < 8);
  }
}
