use std::collections::HashSet;
use std::fs::{File, OpenOptions};
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::io::{AsRawHandle, FromRawHandle};
use std::path::{Path, PathBuf};
use windows::Win32::Foundation::{ERROR_NO_MORE_FILES, HANDLE};
use windows::Win32::Storage::FileSystem::*;
use windows::Win32::System::Ioctl::*;
use windows::Win32::System::IO::DeviceIoControl;

const ALL: u32 = FILE_SHARE_READ.0 | FILE_SHARE_WRITE.0 | FILE_SHARE_DELETE.0;
const LISTED: u32 = USN_REASON_FILE_CREATE | USN_REASON_FILE_DELETE | USN_REASON_RENAME_OLD_NAME | USN_REASON_RENAME_NEW_NAME | USN_REASON_HARD_LINK_CHANGE | USN_REASON_REPARSE_POINT_CHANGE;
const PARENT: usize = std::mem::offset_of!(USN_RECORD_V2, ParentFileReferenceNumber);

pub type Buffer = Vec<u64>;

pub fn buffer() -> Buffer {
  vec![0; 512]
}

fn handle(f: &File) -> HANDLE {
  HANDLE(f.as_raw_handle())
}

pub struct Journal(File);

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Place {
  pub journal: u64,
  pub next: i64,
}

impl Journal {
  pub fn of(root: &str) -> Option<Journal> {
    let drive = root.get(..2).filter(|d| d.ends_with(':'))?;
    OpenOptions::new().access_mode(FILE_TRAVERSE.0).share_mode(ALL).open(format!("\\\\.\\{drive}")).ok().map(Journal)
  }

  fn state(&self) -> Option<USN_JOURNAL_DATA_V0> {
    let (mut s, mut n) = (USN_JOURNAL_DATA_V0::default(), 0);
    unsafe { DeviceIoControl(handle(&self.0), FSCTL_QUERY_USN_JOURNAL, None, 0, Some(&mut s as *mut _ as _), size_of_val(&s) as u32, Some(&mut n), None) }.ok()?;
    Some(s)
  }

  pub fn now(&self) -> Option<Place> {
    self.state().map(|s| Place { journal: s.UsnJournalID, next: s.NextUsn })
  }

  pub fn changed(&self, since: Place) -> Option<(HashSet<u64>, Place)> {
    let s = self.state()?;
    if s.UsnJournalID != since.journal || since.next < s.FirstUsn || since.next > s.NextUsn {
      return None;
    }
    let (mut at, mut out) = (since.next, HashSet::new());
    let mut buf = vec![0u64; 32 << 10];
    while at < s.NextUsn {
      let q = READ_USN_JOURNAL_DATA_V1 { StartUsn: at, ReasonMask: LISTED, UsnJournalID: s.UsnJournalID, MinMajorVersion: 2, MaxMajorVersion: 2, ..Default::default() };
      let mut n = 0;
      unsafe { DeviceIoControl(handle(&self.0), FSCTL_READ_UNPRIVILEGED_USN_JOURNAL, Some(&q as *const _ as _), size_of_val(&q) as u32, Some(buf.as_mut_ptr() as _), size_of_val(&buf[..]) as u32, Some(&mut n), None) }.ok()?;
      let b = unsafe { std::slice::from_raw_parts(buf.as_ptr() as *const u8, n as usize) };
      let (next, mut rest) = b.split_first_chunk::<8>()?;
      while let Some(size) = rest.first_chunk::<4>().map(|n| u32::from_le_bytes(*n) as usize).filter(|n| (PARENT + 8..=rest.len()).contains(n)) {
        out.insert(u64::from_le_bytes(rest[PARENT..PARENT + 8].try_into().ok()?));
        rest = &rest[size..];
      }
      let next = i64::from_le_bytes(*next);
      if next <= at {
        break;
      }
      at = next;
    }
    Some((out, Place { journal: s.UsnJournalID, next: s.NextUsn }))
  }
}

pub fn open(folder: &Path) -> Option<File> {
  OpenOptions::new().access_mode(FILE_LIST_DIRECTORY.0).share_mode(ALL).custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0).open(folder).ok()
}

pub fn open_id(near: &File, id: u64) -> Option<File> {
  let what = FILE_ID_DESCRIPTOR { dwSize: size_of::<FILE_ID_DESCRIPTOR>() as u32, Type: FileIdType, Anonymous: FILE_ID_DESCRIPTOR_0 { FileId: id as i64 } };
  let h = unsafe { OpenFileById(handle(near), &what, FILE_LIST_DIRECTORY.0, FILE_SHARE_MODE(ALL), None, FILE_FLAG_BACKUP_SEMANTICS) }.ok()?;
  Some(unsafe { File::from_raw_handle(h.0) })
}

pub fn id_of(f: &File) -> u64 {
  let mut i = BY_HANDLE_FILE_INFORMATION::default();
  let ok = unsafe { GetFileInformationByHandle(handle(f), &mut i) };
  ok.map_or(0, |_| (i.nFileIndexHigh as u64) << 32 | i.nFileIndexLow as u64)
}

pub fn path_of(f: &File) -> Option<PathBuf> {
  let mut b = vec![0u16; 1 << 15];
  let n = unsafe { GetFinalPathNameByHandleW(handle(f), &mut b, GETFINALPATHNAMEBYHANDLE_FLAGS(0)) } as usize;
  (n > 0 && n < b.len()).then(|| String::from_utf16_lossy(&b[..n]).into())
}

pub fn children(folder: &File, buf: &mut Buffer, mut each: impl FnMut(&[u16], u32, u64)) -> bool {
  let mut first = true;
  loop {
    if let Err(e) = unsafe { GetFileInformationByHandleEx(handle(folder), FileIdBothDirectoryInfo, buf.as_mut_ptr() as _, size_of_val(&buf[..]) as u32) } {
      return !first || e.code() == ERROR_NO_MORE_FILES.to_hresult();
    }
    first = false;
    let mut at = buf.as_ptr() as *const u8;
    loop {
      let e = unsafe { &*(at as *const FILE_ID_BOTH_DIR_INFO) };
      let name = unsafe { std::slice::from_raw_parts(std::ptr::addr_of!((*(at as *const FILE_ID_BOTH_DIR_INFO)).FileName) as *const u16, e.FileNameLength as usize / 2) };
      if !matches!(name, [46] | [46, 46]) {
        each(name, e.FileAttributes, e.FileId as u64);
      }
      if e.NextEntryOffset == 0 {
        break;
      }
      at = unsafe { at.add(e.NextEntryOffset as usize) };
    }
  }
}
