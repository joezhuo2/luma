use crate::canvas::{pcw, wide};
use std::ffi::c_void;
use std::path::Path;
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use windows::core::{Result, PCWSTR, PWSTR};
use windows::Win32::Foundation::*;
use windows::Win32::Security::TOKEN_QUERY;
use windows::Win32::Storage::FileSystem::{ReadFile, WriteFile};
use windows::Win32::System::Console::*;
use windows::Win32::System::Environment::{CreateEnvironmentBlock, DestroyEnvironmentBlock};
use windows::Win32::System::Pipes::CreatePipe;
use windows::Win32::System::Threading::*;

pub enum Told<'a> {
  Bytes(&'a [u8]),
  Left(u32),
}

type Console = Arc<Mutex<Option<isize>>>;

struct Owned(isize);

impl Owned {
  fn get(&self) -> HANDLE {
    HANDLE(self.0 as _)
  }
}

impl Drop for Owned {
  fn drop(&mut self) {
    let _ = unsafe { CloseHandle(self.get()) };
  }
}

pub struct Pty {
  console: Console,
  stop: Arc<Owned>,
  keys: Sender<Vec<u8>>,
}

fn size((cols, rows): (usize, usize)) -> COORD {
  COORD { X: cols.clamp(1, 9999) as i16, Y: rows.clamp(1, 9999) as i16 }
}

fn pipe() -> Result<(Owned, Owned)> {
  let (mut r, mut w) = Default::default();
  unsafe { CreatePipe(&mut r, &mut w, None, 0)? };
  Ok((Owned(r.0 as isize), Owned(w.0 as isize)))
}

pub fn fresh_env() -> Vec<(String, String)> {
  let read = || unsafe {
    let mut token = HANDLE::default();
    OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token)?;
    let token = Owned(token.0 as isize);
    let mut block: *mut c_void = std::ptr::null_mut();
    CreateEnvironmentBlock(&mut block, Some(token.get()), false)?;
    let (mut at, mut out) = (block as *const u16, vec![]);
    while *at != 0 {
      let line = PCWSTR(at);
      at = at.add(line.len() + 1);
      let text = String::from_utf16_lossy(line.as_wide());
      if let Some(i) = text.char_indices().skip(1).find(|c| c.1 == '=').map(|c| c.0) {
        out.push((text[..i].to_string(), text[i + 1..].to_string()));
      }
    }
    let _ = DestroyEnvironmentBlock(block);
    Result::Ok(out)
  };
  read().unwrap_or_else(|_| std::env::vars().collect())
}

pub fn env_block(mut vars: Vec<(String, String)>, own: &[(String, String)]) -> Vec<u16> {
  vars.retain(|v| !own.iter().any(|o| o.0.eq_ignore_ascii_case(&v.0)));
  vars.extend(own.iter().cloned());
  vars.sort_by_key(|v| v.0.to_uppercase());
  vars.iter().flat_map(|(k, v)| wide(&format!("{k}={v}"))).chain(Some(0)).collect()
}

impl Pty {
  pub fn start(line: &str, dir: &Path, env: &[(String, String)], cells: (usize, usize), mut told: impl FnMut(Told) + Send + 'static) -> Result<Pty> {
    let ((in_read, in_write), (out_read, out_write)) = (pipe()?, pipe()?);
    unsafe {
      let console = CreatePseudoConsole(size(cells), in_read.get(), out_write.get(), 0)?;
      drop((in_read, out_write));
      let console: Console = Arc::new(Mutex::new(Some(console.0)));
      let made = spawn(&console, line, dir, env);
      let (process, thread) = match made {
        Ok(p) => (Owned(p.hProcess.0 as isize), Owned(p.hThread.0 as isize)),
        Err(e) => {
          drop(out_read);
          close(&console);
          return Err(e);
        }
      };
      drop(thread);
      let stop = Arc::new(Owned(CreateEventW(None, true, false, None)?.0 as isize));
      let process = Arc::new(process);
      let (p, s, c) = (process.clone(), stop.clone(), console.clone());
      std::thread::spawn(move || {
        WaitForMultipleObjects(&[p.get(), s.get()], false, INFINITE);
        close(&c);
      });
      std::thread::spawn(move || {
        let mut buf = vec![0u8; 64 << 10];
        let mut n = 0;
        while ReadFile(out_read.get(), Some(&mut buf), Some(&mut n), None).is_ok() && n > 0 {
          told(Told::Bytes(&buf[..n as usize]));
        }
        WaitForSingleObject(process.get(), 2_000);
        let mut code = 0;
        let _ = GetExitCodeProcess(process.get(), &mut code);
        told(Told::Left(code));
      });
      let (keys, typed) = channel::<Vec<u8>>();
      std::thread::spawn(move || {
        for bytes in typed {
          let mut rest = &bytes[..];
          while !rest.is_empty() {
            let mut n = 0;
            if WriteFile(in_write.get(), Some(rest), Some(&mut n), None).is_err() || n == 0 {
              return;
            }
            rest = &rest[n as usize..];
          }
        }
      });
      Ok(Pty { console, stop, keys })
    }
  }

  pub fn keys(&self) -> Sender<Vec<u8>> {
    self.keys.clone()
  }

  pub fn resize(&self, cells: (usize, usize)) {
    if let Some(c) = *self.console.lock().unwrap() {
      let _ = unsafe { ResizePseudoConsole(HPCON(c), size(cells)) };
    }
  }
}

impl Drop for Pty {
  fn drop(&mut self) {
    let _ = unsafe { SetEvent(self.stop.get()) };
  }
}

fn close(c: &Console) {
  let taken = c.lock().unwrap().take();
  if let Some(c) = taken {
    unsafe { ClosePseudoConsole(HPCON(c)) };
  }
}

unsafe fn spawn(console: &Console, line: &str, dir: &Path, env: &[(String, String)]) -> Result<PROCESS_INFORMATION> {
  let handle = console.lock().unwrap().unwrap_or_default();
  let mut need = 0;
  let _ = InitializeProcThreadAttributeList(None, 1, None, &mut need);
  let mut room = vec![0usize; need.div_ceil(size_of::<usize>())];
  let list = LPPROC_THREAD_ATTRIBUTE_LIST(room.as_mut_ptr() as _);
  InitializeProcThreadAttributeList(Some(list), 1, None, &mut need)?;
  UpdateProcThreadAttribute(list, 0, PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE as usize, Some(handle as *const c_void), size_of::<isize>(), None, None)?;
  let mut s = STARTUPINFOEXW { lpAttributeList: list, ..Default::default() };
  s.StartupInfo.cb = size_of::<STARTUPINFOEXW>() as u32;
  s.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
  let (mut line, dir, env) = (wide(line), wide(&dir.to_string_lossy()), env_block(fresh_env(), env));
  let mut p = PROCESS_INFORMATION::default();
  let made = CreateProcessW(None, Some(PWSTR(line.as_mut_ptr())), None, None, false, EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT, Some(env.as_ptr() as _), pcw(&dir), &s.StartupInfo, &mut p);
  DeleteProcThreadAttributeList(list);
  made.map(|_| p)
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::time::Duration;

  #[test]
  fn own_values_replace_the_same_name_in_any_case() {
    let block = env_block(vec![("Path".into(), "a".into()), ("B".into(), "1".into())], &[("PATH".into(), "x=y".into())]);
    assert_eq!(String::from_utf16_lossy(&block), "B=1\0PATH=x=y\0\0");
    assert!(fresh_env().iter().any(|v| v.0.eq_ignore_ascii_case("path") && !v.1.is_empty()));
  }

  #[test]
  fn a_program_runs_answers_and_tells_how_it_left() {
    let (tx, rx) = channel();
    let mut all = vec![];
    let p = Pty::start("cmd.exe /d /q /c \"echo %LUNA_TRY% & exit 7\"", Path::new("C:\\"), &[("LUNA_TRY".into(), "moon".into())], (80, 24), move |t| match t {
      Told::Bytes(b) => all.extend_from_slice(b),
      Told::Left(c) => _ = tx.send((String::from_utf8_lossy(&all).into_owned(), c)),
    })
    .unwrap();
    p.resize((100, 30));
    let (text, code) = rx.recv_timeout(Duration::from_secs(20)).unwrap();
    assert!(text.contains("moon"), "{text}");
    assert_eq!(code, 7);
  }

  #[test]
  fn closing_ends_the_shell() {
    let (tx, rx) = channel();
    let p = Pty::start("cmd.exe /d", Path::new("C:\\"), &[], (80, 24), move |t| if let Told::Left(_) = t { let _ = tx.send(()); }).unwrap();
    std::thread::sleep(Duration::from_millis(300));
    drop(p);
    rx.recv_timeout(Duration::from_secs(20)).unwrap();
  }

  #[test]
  fn a_missing_program_is_an_error() {
    assert!(Pty::start("no-such-shell.exe", Path::new("C:\\"), &[], (80, 24), |_| {}).is_err());
  }
}
