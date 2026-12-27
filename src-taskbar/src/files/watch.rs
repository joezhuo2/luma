use super::paths;
use crate::canvas::{pcw, wide};
use std::path::Path;
use std::sync::atomic::{AtomicIsize, Ordering};
use std::sync::Arc;
use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_OBJECT_0};
use windows::Win32::Storage::FileSystem::*;
use windows::Win32::System::Threading::{CreateEventW, SetEvent, WaitForMultipleObjects, INFINITE};
use windows::Win32::System::IO::{CancelIoEx, GetOverlappedResult, OVERLAPPED};
use windows::Win32::UI::WindowsAndMessaging::{RegisterDeviceNotificationW, UnregisterDeviceNotification, DBT_DEVTYP_HANDLE, DEVICE_NOTIFY_WINDOW_HANDLE, DEV_BROADCAST_HANDLE};

struct Stop(isize);

impl Drop for Stop {
  fn drop(&mut self) {
    let _ = unsafe { CloseHandle(HANDLE(self.0 as _)) };
  }
}

pub struct Watch {
  stop: Arc<Stop>,
  folder: Arc<AtomicIsize>,
  thread: Option<std::thread::JoinHandle<()>>,
}

impl Watch {
  pub fn new(path: &Path, window: isize, tell: impl Fn() + Send + 'static) -> Option<Watch> {
    let name = wide(&paths::whole(path).to_string_lossy());
    let stop = Arc::new(Stop(unsafe { CreateEventW(None, true, false, None) }.ok()?.0 as isize));
    let folder = Arc::new(AtomicIsize::new(0));
    let (seen, end) = (folder.clone(), stop.clone());
    let thread = std::thread::Builder::new().name("watch".into()).stack_size(128 << 10).spawn(move || unsafe { look(&name, HANDLE(end.0 as _), window, &seen, tell) }).ok();
    Some(Watch { stop, folder, thread })
  }

  pub fn holds(&self, handle: isize) -> bool {
    handle != 0 && self.folder.load(Ordering::Acquire) == handle
  }

  pub fn close(mut self) {
    let _ = unsafe { SetEvent(HANDLE(self.stop.0 as _)) };
    if let Some(t) = self.thread.take().filter(|_| self.folder.load(Ordering::Acquire) != 0) {
      let _ = t.join();
    }
  }
}

impl Drop for Watch {
  fn drop(&mut self) {
    let _ = unsafe { SetEvent(HANDLE(self.stop.0 as _)) };
  }
}

unsafe fn look(name: &[u16], stop: HANDLE, window: isize, seen: &AtomicIsize, tell: impl Fn()) {
  let how = FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OVERLAPPED;
  let Ok(dir) = CreateFileW(pcw(name), FILE_LIST_DIRECTORY.0, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, None, OPEN_EXISTING, how, None) else { return };
  let about = DEV_BROADCAST_HANDLE { dbch_size: size_of::<DEV_BROADCAST_HANDLE>() as u32, dbch_devicetype: DBT_DEVTYP_HANDLE.0, dbch_handle: dir, ..Default::default() };
  let told = RegisterDeviceNotificationW(HANDLE(window as _), &about as *const _ as _, DEVICE_NOTIFY_WINDOW_HANDLE);
  seen.store(dir.0 as isize, Ordering::Release);
  if let Ok(done) = CreateEventW(None, true, false, None) {
    let mut buf = vec![0u32; 1024];
    let what = FILE_NOTIFY_CHANGE_FILE_NAME | FILE_NOTIFY_CHANGE_DIR_NAME | FILE_NOTIFY_CHANGE_ATTRIBUTES | FILE_NOTIFY_CHANGE_SIZE | FILE_NOTIFY_CHANGE_LAST_WRITE;
    loop {
      let mut o = OVERLAPPED { hEvent: done, ..Default::default() };
      if ReadDirectoryChangesW(dir, buf.as_mut_ptr() as _, 4096, false, what, None, Some(&mut o), None).is_err() {
        tell();
        break;
      }
      let woke = WaitForMultipleObjects(&[stop, done], false, INFINITE);
      let mut n = 0;
      if woke == WAIT_OBJECT_0 {
        let _ = CancelIoEx(dir, Some(&o));
        let _ = GetOverlappedResult(dir, &o, &mut n, true);
        break;
      }
      let fine = GetOverlappedResult(dir, &o, &mut n, true).is_ok();
      tell();
      if !fine {
        break;
      }
    }
    let _ = CloseHandle(done);
  }
  if let Ok(t) = told {
    let _ = UnregisterDeviceNotification(t);
  }
  let _ = CloseHandle(dir);
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::sync::mpsc::channel;
  use std::time::Duration;

  #[test]
  fn tells_about_changes_and_lets_go_of_the_folder() {
    let dir = tempfile::tempdir().unwrap();
    let at = dir.path().join("open");
    std::fs::create_dir(&at).unwrap();
    let (tx, rx) = channel();
    let w = Watch::new(&at, 0, move || _ = tx.send(())).unwrap();
    while w.folder.load(Ordering::Acquire) == 0 {
      std::thread::sleep(Duration::from_millis(5));
    }
    std::fs::create_dir(at.join("new")).unwrap();
    rx.recv_timeout(Duration::from_secs(5)).unwrap();
    w.close();
    std::fs::remove_dir_all(&at).unwrap();
    assert!(!at.exists());
    drop(Watch::new(&at, 0, || ()));
  }
}
