use super::super::list::KEPT_ELSEWHERE;
use super::super::paths;
use super::Bad;
use std::fs::{File, OpenOptions};
use std::os::windows::fs::{FileExt, MetadataExt, OpenOptionsExt};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use windows::core::{implement, Error, Ref, Result, HRESULT};
use windows::Win32::Foundation::{E_NOTIMPL, S_OK, STG_E_ACCESSDENIED, STG_E_INVALIDFUNCTION, STG_E_REVERTED};
use windows::Win32::Storage::FileSystem::FILE_FLAG_OPEN_NO_RECALL;
use windows::Win32::System::Com::{ISequentialStream_Impl, IStream, IStream_Impl, LOCKTYPE, STATFLAG, STATSTG, STGC, STGTY_STREAM, STREAM_SEEK, STREAM_SEEK_CUR, STREAM_SEEK_END, STREAM_SEEK_SET};

const SHARE_ALL: u32 = 7;

#[derive(Default)]
struct Inside {
  file: Option<Arc<File>>,
  gone: bool,
}

#[derive(Default)]
pub struct Hold(Mutex<Inside>);

impl Hold {
  pub fn open(&self, path: &Path, fetch: bool) -> std::result::Result<std::fs::Metadata, Bad> {
    let whole = paths::whole(path);
    let elsewhere = |m: &std::fs::Metadata| m.file_attributes() & KEPT_ELSEWHERE != 0;
    if !fetch && std::fs::symlink_metadata(&whole).is_ok_and(|m| elsewhere(&m)) {
      return Err(Bad::Online);
    }
    let flags = if fetch { 0 } else { FILE_FLAG_OPEN_NO_RECALL.0 };
    let file = OpenOptions::new().read(true).share_mode(SHARE_ALL).custom_flags(flags).open(&whole).map_err(|e| Bad::from_code(e.raw_os_error().unwrap_or(0) as u32))?;
    let about = file.metadata().map_err(|_| Bad::Unreadable)?;
    if !fetch && elsewhere(&about) {
      return Err(Bad::Online);
    }
    let mut i = self.0.lock().map_err(|_| Bad::Unreadable)?;
    if i.gone {
      return Err(Bad::Unreadable);
    }
    i.file = Some(Arc::new(file));
    Ok(about)
  }

  pub fn let_go(&self) {
    if let Ok(mut i) = self.0.lock() {
      (i.file, i.gone) = (None, true);
    }
  }

  pub fn close(&self) {
    if let Ok(mut i) = self.0.lock() {
      i.file = None;
    }
  }

  pub fn gone(&self) -> bool {
    self.0.lock().is_ok_and(|i| i.gone)
  }

  fn file(&self) -> Option<Arc<File>> {
    self.0.lock().ok()?.file.clone()
  }

  pub fn read(&self, at: u64, into: &mut [u8]) -> Option<usize> {
    self.file()?.seek_read(into, at).ok()
  }

  pub fn first(&self, most: usize) -> Option<Vec<u8>> {
    let mut out = vec![0u8; most];
    let mut have = 0;
    while have < most {
      match self.read(have as u64, &mut out[have..])? {
        0 => break,
        n => have += n,
      }
    }
    out.truncate(have);
    Some(out)
  }

  pub fn stream(self: &Arc<Self>) -> IStream {
    Reader { hold: self.clone(), at: AtomicU64::new(0) }.into()
  }
}

#[implement(IStream)]
struct Reader {
  hold: Arc<Hold>,
  at: AtomicU64,
}

impl ISequentialStream_Impl for Reader_Impl {
  fn Read(&self, to: *mut core::ffi::c_void, n: u32, got: *mut u32) -> HRESULT {
    let into = unsafe { std::slice::from_raw_parts_mut(to as *mut u8, n as usize) };
    let Some(have) = self.hold.read(self.at.load(Ordering::Relaxed), into) else { return STG_E_REVERTED };
    self.at.fetch_add(have as u64, Ordering::Relaxed);
    if !got.is_null() {
      unsafe { *got = have as u32 };
    }
    S_OK
  }

  fn Write(&self, _: *const core::ffi::c_void, _: u32, _: *mut u32) -> HRESULT {
    STG_E_ACCESSDENIED
  }
}

impl IStream_Impl for Reader_Impl {
  fn Seek(&self, by: i64, from: STREAM_SEEK, new: *mut u64) -> Result<()> {
    let start = match from {
      STREAM_SEEK_SET => 0,
      STREAM_SEEK_CUR => self.at.load(Ordering::Relaxed) as i64,
      STREAM_SEEK_END => self.size()? as i64,
      _ => return Err(STG_E_INVALIDFUNCTION.into()),
    };
    let to = start.checked_add(by).filter(|t| *t >= 0).ok_or(Error::from(STG_E_INVALIDFUNCTION))? as u64;
    self.at.store(to, Ordering::Relaxed);
    if !new.is_null() {
      unsafe { *new = to };
    }
    Ok(())
  }

  fn SetSize(&self, _: u64) -> Result<()> {
    Err(STG_E_ACCESSDENIED.into())
  }

  fn CopyTo(&self, _: Ref<IStream>, _: u64, _: *mut u64, _: *mut u64) -> Result<()> {
    Err(E_NOTIMPL.into())
  }

  fn Commit(&self, _: &STGC) -> Result<()> {
    Ok(())
  }

  fn Revert(&self) -> Result<()> {
    Ok(())
  }

  fn LockRegion(&self, _: u64, _: u64, _: &LOCKTYPE) -> Result<()> {
    Err(STG_E_INVALIDFUNCTION.into())
  }

  fn UnlockRegion(&self, _: u64, _: u64, _: u32) -> Result<()> {
    Err(STG_E_INVALIDFUNCTION.into())
  }

  fn Stat(&self, to: *mut STATSTG, _: &STATFLAG) -> Result<()> {
    unsafe { *to = STATSTG { r#type: STGTY_STREAM.0 as u32, cbSize: self.size()?, ..Default::default() } };
    Ok(())
  }

  fn Clone(&self) -> Result<IStream> {
    Ok(Reader { hold: self.hold.clone(), at: AtomicU64::new(self.at.load(Ordering::Relaxed)) }.into())
  }
}

impl Reader {
  fn size(&self) -> Result<u64> {
    let f = self.hold.file().ok_or(Error::from(STG_E_REVERTED))?;
    f.metadata().map(|m| m.len()).map_err(|_| STG_E_REVERTED.into())
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::os::windows::ffi::OsStrExt;
  use windows::Win32::Storage::FileSystem::{SetFileAttributesW, FILE_FLAGS_AND_ATTRIBUTES};

  #[test]
  fn an_open_file_can_be_renamed_deleted_and_let_go() {
    let dir = tempfile::tempdir().unwrap();
    let (a, b) = (dir.path().join("a.bin"), dir.path().join("b.bin"));
    std::fs::write(&a, b"0123456789").unwrap();
    let h = Arc::new(Hold::default());
    h.open(&a, false).unwrap();
    std::fs::rename(&a, &b).unwrap();
    assert_eq!(h.first(4).unwrap(), b"0123");
    let s = h.stream();
    let mut to = [0u8; 4];
    unsafe {
      s.Seek(-3, STREAM_SEEK_END, None).unwrap();
      let mut n = 0;
      s.Read(to.as_mut_ptr() as _, 4, Some(&mut n)).unwrap();
      assert_eq!((n, &to[..3]), (3, &b"789"[..]));
      assert!(s.Seek(-1, STREAM_SEEK_SET, None).is_err());
    }
    std::fs::remove_file(&b).unwrap();
    assert!(!b.exists());
    h.let_go();
    assert!(h.first(4).is_none() && unsafe { s.Read(to.as_mut_ptr() as _, 4, None) }.is_err());
    std::fs::write(&a, b"x").unwrap();
    assert!(h.open(&a, false).is_err());
  }

  #[test]
  fn a_file_kept_online_is_not_opened_without_a_yes() {
    let dir = tempfile::tempdir().unwrap();
    let a = dir.path().join("a.txt");
    std::fs::write(&a, b"far away").unwrap();
    let name: Vec<u16> = a.as_os_str().encode_wide().chain([0]).collect();
    unsafe { SetFileAttributesW(crate::canvas::pcw(&name), FILE_FLAGS_AND_ATTRIBUTES(0x1000)) }.unwrap();
    let h = Hold::default();
    assert_eq!(h.open(&a, false).err(), Some(Bad::Online));
    assert!(h.file().is_none());
    assert!(h.open(&a, true).is_ok());
    assert_eq!(h.first(100).unwrap(), b"far away");
    assert_eq!(Hold::default().open(&dir.path().join("none"), false).err(), Some(Bad::Gone));
  }
}
