use crate::canvas::{pcw, wide};
use std::path::{Path, PathBuf};
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::Storage::FileSystem::*;

pub const ADDED: u32 = 1;
pub const CHANGED: u32 = 3;
pub const OLD_NAME: u32 = 4;
pub const NEW_NAME: u32 = 5;

pub fn folder(path: &Path, tell: impl Fn(Vec<String>) + Send + 'static) {
  changes(path, move |list| {
    let mut out: Vec<String> = vec![];
    for (_, name) in list {
      if !out.contains(&name) {
        out.push(name);
      }
    }
    tell(out);
    true
  });
}

pub fn changes(path: &Path, tell: impl Fn(Vec<(u32, String)>) -> bool + Send + 'static) {
  let path: PathBuf = path.into();
  std::thread::spawn(move || unsafe {
    let name = wide(&path.to_string_lossy());
    let Ok(dir) = CreateFileW(pcw(&name), FILE_LIST_DIRECTORY.0, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, None, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, None) else { return };
    let mut buf = vec![0u32; 4096];
    loop {
      let mut n = 0u32;
      let what = FILE_NOTIFY_CHANGE_FILE_NAME | FILE_NOTIFY_CHANGE_LAST_WRITE | FILE_NOTIFY_CHANGE_SIZE;
      if ReadDirectoryChangesW(HANDLE(dir.0), buf.as_mut_ptr() as _, (buf.len() * 4) as u32, false, what, Some(&mut n), None, None).is_err() {
        break;
      }
      let raw = std::slice::from_raw_parts(buf.as_ptr() as *const u8, n as usize);
      if !tell(names(raw)) {
        break;
      }
    }
    let _ = CloseHandle(dir);
  });
}

fn names(raw: &[u8]) -> Vec<(u32, String)> {
  let word = |i: usize| raw.get(i..i + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize);
  let (mut out, mut at) = (vec![], 0);
  while let (Some(next), Some(what), Some(len)) = (word(at), word(at + 4), word(at + 8)) {
    let Some(b) = raw.get(at + 12..at + 12 + len) else { break };
    let name: Vec<u16> = b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
    out.push((what as u32, String::from_utf16_lossy(&name)));
    if next == 0 {
      break;
    }
    at += next;
  }
  out
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn tells_which_file_changed() {
    let dir = tempfile::tempdir().unwrap();
    let (tx, rx) = std::sync::mpsc::channel();
    folder(dir.path(), move |n| {
      let _ = tx.send(n);
    });
    std::thread::sleep(std::time::Duration::from_millis(200));
    std::fs::write(dir.path().join("héllo.json"), "x").unwrap();
    let got = rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap();
    assert_eq!(got, ["héllo.json"]);
  }
}
