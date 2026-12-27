use super::list::{self, Fail, Listing};
use crate::canvas::{pcw, wide};
use std::hash::{BuildHasher, Hasher};
use std::io::{Read, Write};
use std::os::windows::io::FromRawHandle;
use std::path::Path;
use std::sync::atomic::AtomicBool;
use windows::core::w;
use windows::Win32::Foundation::{CloseHandle, HWND, INVALID_HANDLE_VALUE};
use windows::Win32::Storage::FileSystem::{FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_INBOUND};
use windows::Win32::System::Pipes::*;
use windows::Win32::System::Threading::{GetProcessId, WaitForSingleObject, INFINITE};
use windows::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};

const MOST: u64 = 1 << 30;

struct Pipe {
  name: String,
  end: std::fs::File,
  raw: windows::Win32::Foundation::HANDLE,
}

fn pipe() -> Option<Pipe> {
  let mut h = std::collections::hash_map::RandomState::new().build_hasher();
  h.write_u32(std::process::id());
  let name = format!("\\\\.\\pipe\\luna-files-{:016x}", h.finish());
  let raw = unsafe { CreateNamedPipeW(pcw(&wide(&name)), PIPE_ACCESS_INBOUND | FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS, 1, 0, 1 << 16, 0, None) };
  (raw != INVALID_HANDLE_VALUE).then(|| Pipe { name, end: unsafe { std::fs::File::from_raw_handle(raw.0) }, raw })
}

impl Pipe {
  fn answer(mut self, from: Option<u32>) -> Option<Result<Listing, Fail>> {
    let _ = unsafe { ConnectNamedPipe(self.raw, None) };
    let mut who = 0;
    let known = unsafe { GetNamedPipeClientProcessId(self.raw, &mut who) }.is_ok();
    if !known || from.is_some_and(|f| f != who) {
      return None;
    }
    let mut b = vec![];
    (&mut self.end).take(MOST).read_to_end(&mut b).ok()?;
    let (kind, rest) = b.split_first()?;
    match kind {
      0 => Listing::from_bytes(rest).map(Ok),
      _ => Some(Err(Fail::from(u32::from_le_bytes(rest.get(..4)?.try_into().ok()?)))),
    }
  }
}

pub fn list(window: isize, path: &Path) -> Result<Listing, Fail> {
  let no = Err(Fail::NoAccess);
  let (Some(p), Ok(exe)) = (pipe(), std::env::current_exe()) else { return no };
  let file = wide(&exe.to_string_lossy());
  let args = wide(&format!("--list {} \"{}\"", p.name, path.display()));
  let mut s = SHELLEXECUTEINFOW { cbSize: size_of::<SHELLEXECUTEINFOW>() as u32, fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI, hwnd: HWND(window as _), lpVerb: w!("runas"), lpFile: pcw(&file), lpParameters: pcw(&args), ..Default::default() };
  if unsafe { ShellExecuteExW(&mut s) }.is_err() || s.hProcess.is_invalid() {
    return no;
  }
  let (process, name) = (s.hProcess.0 as isize, p.name.clone());
  let who = unsafe { GetProcessId(s.hProcess) };
  std::thread::spawn(move || {
    let process = windows::Win32::Foundation::HANDLE(process as _);
    unsafe {
      WaitForSingleObject(process, INFINITE);
      let _ = CloseHandle(process);
    }
    drop(std::fs::File::options().write(true).open(name));
  });
  p.answer(Some(who)).unwrap_or(no)
}

pub fn answer(name: &str, path: &Path) -> std::io::Result<()> {
  if !name.starts_with("\\\\.\\pipe\\luna-files-") {
    return Err(std::io::ErrorKind::InvalidInput.into());
  }
  let mut to = std::fs::File::options().write(true).open(name)?;
  match list::read(path, &AtomicBool::new(false), |_| ()) {
    Ok(l) => {
      to.write_all(&[0])?;
      to.write_all(&l.to_bytes())
    }
    Err(f) => {
      let code = match f {
        Fail::NoAccess => 5,
        Fail::Gone => 2,
        Fail::NotReady => 21,
        Fail::Offline => 53,
        Fail::NoList => 0,
        Fail::Other(c) => c,
        _ => 31,
      };
      to.write_all(&[1])?;
      to.write_all(&u32::to_le_bytes(code))
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn ask(path: &Path, from: Option<u32>) -> Option<Result<Listing, Fail>> {
    let p = pipe().unwrap();
    let (name, path) = (p.name.clone(), path.to_path_buf());
    let helper = std::thread::spawn(move || answer(&name, &path));
    let got = p.answer(from);
    let _ = helper.join();
    got
  }

  #[test]
  fn a_helper_sends_a_listing_and_a_stranger_is_not_heard() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("ü.txt"), "abc").unwrap();
    let me = Some(std::process::id());
    let l = ask(dir.path(), me).unwrap().unwrap();
    assert_eq!((l.len(), l.name(0), l.all[0].size), (1, "ü.txt".to_string(), 3));
    assert_eq!(ask(&dir.path().join("gone"), me), Some(Err(Fail::Gone)));
    assert_eq!(ask(dir.path(), Some(4)), None);
    assert!(answer("C:\\somewhere", dir.path()).is_err());
  }
}
