use crate::canvas::{pcw, wide};
use std::cell::{Cell, RefCell};
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use windows::core::{implement, Ref, HRESULT, PCWSTR};
use windows::Win32::Foundation::{E_ABORT, HWND};
use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_DIRECTORY;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
use windows::Win32::UI::Shell::PropertiesSystem::{PDOPSTATUS, PDOPS_CANCELLED, PDOPS_RUNNING};
use windows::Win32::UI::Shell::*;

const NOT_RUN: u32 = 0x8027_0001;
const NO_BIN: u32 = 0x8027_003A;
const SLIPS: u32 = 0xA0DE_0001;
const TELL_AFTER: Duration = Duration::from_millis(60);

#[derive(Clone, Debug, PartialEq)]
pub enum Step {
  Copy(PathBuf, PathBuf, String),
  Move(PathBuf, PathBuf, String),
  Rename(PathBuf, String),
  New(PathBuf, String),
  Bin(PathBuf),
  Erase(PathBuf),
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Progress {
  pub part: f32,
  pub size: (u64, u64),
  pub items: (u64, u64),
}

#[derive(Clone)]
pub struct Hooks {
  pub window: isize,
  pub admin: bool,
  pub stop: Arc<AtomicBool>,
  pub tell: Arc<dyn Fn(Progress) + Send + Sync>,
}

#[cfg(test)]
impl Hooks {
  pub fn quiet() -> Hooks {
    Hooks { window: 0, admin: false, stop: Default::default(), tell: Arc::new(|_| ()) }
  }
}

pub type Done = Result<PathBuf, u32>;

struct Board {
  done: Vec<Option<Done>>,
  inner: Vec<(usize, PathBuf, u32)>,
}

#[implement(IFileOperationProgressSink)]
struct Sink {
  at: Option<(usize, PathBuf)>,
  now: Rc<Cell<usize>>,
  bin: bool,
  stop: Arc<AtomicBool>,
  board: Rc<RefCell<Board>>,
}

fn named(i: &IShellItem) -> Option<PathBuf> {
  Some(crate::sys::take(unsafe { i.GetDisplayName(SIGDN_FILESYSPATH) }.ok()?).into())
}

fn path_of(i: Ref<IShellItem>) -> Option<PathBuf> {
  named(i.as_ref()?)
}

impl Sink_Impl {
  fn before(&self) -> windows::core::Result<()> {
    if let Some((n, _)) = &self.at {
      self.now.set(*n);
    }
    if self.stop.load(Ordering::Relaxed) { Err(E_ABORT.into()) } else { Ok(()) }
  }

  fn after(&self, from: Ref<IShellItem>, done: HRESULT, new: Option<PathBuf>) -> windows::core::Result<()> {
    let mut b = self.board.borrow_mut();
    let from = path_of(from).unwrap_or_default();
    match &self.at {
      Some((_, own)) if !own.as_os_str().is_empty() && from != *own => {}
      Some((n, _)) => b.done[*n] = Some(if done.is_ok() { Ok(new.unwrap_or_default()) } else { Err(done.0 as u32) }),
      None if done.is_err() => b.inner.push((self.now.get(), from, done.0 as u32)),
      None => {}
    }
    Ok(())
  }
}

#[allow(non_snake_case)]
impl IFileOperationProgressSink_Impl for Sink_Impl {
  fn StartOperations(&self) -> windows::core::Result<()> {
    Ok(())
  }
  fn FinishOperations(&self, _: HRESULT) -> windows::core::Result<()> {
    Ok(())
  }
  fn PreRenameItem(&self, _: u32, _: Ref<IShellItem>, _: &PCWSTR) -> windows::core::Result<()> {
    self.before()
  }
  fn PostRenameItem(&self, _: u32, i: Ref<IShellItem>, _: &PCWSTR, done: HRESULT, new: Ref<IShellItem>) -> windows::core::Result<()> {
    self.after(i, done, path_of(new))
  }
  fn PreMoveItem(&self, _: u32, _: Ref<IShellItem>, _: Ref<IShellItem>, _: &PCWSTR) -> windows::core::Result<()> {
    self.before()
  }
  fn PostMoveItem(&self, _: u32, i: Ref<IShellItem>, _: Ref<IShellItem>, _: &PCWSTR, done: HRESULT, new: Ref<IShellItem>) -> windows::core::Result<()> {
    self.after(i, done, path_of(new))
  }
  fn PreCopyItem(&self, _: u32, _: Ref<IShellItem>, _: Ref<IShellItem>, _: &PCWSTR) -> windows::core::Result<()> {
    self.before()
  }
  fn PostCopyItem(&self, _: u32, i: Ref<IShellItem>, _: Ref<IShellItem>, _: &PCWSTR, done: HRESULT, new: Ref<IShellItem>) -> windows::core::Result<()> {
    self.after(i, done, path_of(new))
  }
  fn PreDeleteItem(&self, how: u32, _: Ref<IShellItem>) -> windows::core::Result<()> {
    if self.bin && how & TSF_DELETE_RECYCLE_IF_POSSIBLE.0 as u32 == 0 {
      return Err(E_ABORT.into());
    }
    self.before()
  }
  fn PostDeleteItem(&self, _: u32, i: Ref<IShellItem>, done: HRESULT, new: Ref<IShellItem>) -> windows::core::Result<()> {
    let kept = path_of(new);
    let done = if self.bin && done.is_ok() && kept.is_none() { HRESULT(NO_BIN as i32) } else { done };
    self.after(i, done, kept)
  }
  fn PreNewItem(&self, _: u32, _: Ref<IShellItem>, _: &PCWSTR) -> windows::core::Result<()> {
    self.before()
  }
  fn PostNewItem(&self, _: u32, _: Ref<IShellItem>, _: &PCWSTR, _: &PCWSTR, _: u32, done: HRESULT, new: Ref<IShellItem>) -> windows::core::Result<()> {
    self.after(Ref::default(), done, path_of(new))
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

#[implement(IOperationsProgressDialog)]
struct Meter {
  hooks: Hooks,
  last: Cell<Option<Instant>>,
}

#[allow(non_snake_case)]
impl IOperationsProgressDialog_Impl for Meter_Impl {
  fn StartProgressDialog(&self, _: HWND, _: u32) -> windows::core::Result<()> {
    Ok(())
  }
  fn StopProgressDialog(&self) -> windows::core::Result<()> {
    Ok(())
  }
  fn SetOperation(&self, _: SPACTION) -> windows::core::Result<()> {
    Ok(())
  }
  fn SetMode(&self, _: u32) -> windows::core::Result<()> {
    Ok(())
  }
  fn UpdateProgress(&self, at: u64, all: u64, size: u64, sizes: u64, item: u64, items: u64) -> windows::core::Result<()> {
    if self.last.get().is_none_or(|t| t.elapsed() >= TELL_AFTER) {
      self.last.set(Some(Instant::now()));
      (self.hooks.tell)(Progress { part: if all == 0 { 0.0 } else { (at as f64 / all as f64) as f32 }, size: (size, sizes), items: (item, items) });
    }
    Ok(())
  }
  fn UpdateLocations(&self, _: Ref<IShellItem>, _: Ref<IShellItem>, _: Ref<IShellItem>) -> windows::core::Result<()> {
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
  fn GetMilliseconds(&self, a: *mut u64, b: *mut u64) -> windows::core::Result<()> {
    unsafe {
      if !a.is_null() {
        *a = 0;
      }
      if !b.is_null() {
        *b = 0;
      }
    }
    Ok(())
  }
  fn GetOperationStatus(&self) -> windows::core::Result<PDOPSTATUS> {
    Ok(if self.hooks.stop.load(Ordering::Relaxed) { PDOPS_CANCELLED } else { PDOPS_RUNNING })
  }
}

pub fn item(path: &Path) -> windows::core::Result<IShellItem> {
  if super::paths::slips(path) {
    return Err(HRESULT(SLIPS as i32).into());
  }
  let name = |p: &Path| wide(&p.to_string_lossy());
  unsafe {
    SHCreateItemFromParsingName(pcw(&name(path)), None).or_else(|e| {
      if path.as_os_str().len() < 240 {
        return Err(e);
      }
      SHCreateItemFromParsingName(pcw(&name(&super::paths::whole(path))), None)
    })
  }
}

pub struct Ran {
  pub done: Vec<Done>,
  pub inner: Vec<(usize, PathBuf, u32)>,
}

pub fn run(steps: &[Step], hooks: &Hooks) -> Ran {
  let board = Rc::new(RefCell::new(Board { done: vec![None; steps.len()], inner: vec![] }));
  let now = Rc::new(Cell::new(0));
  let sink = |at: Option<(usize, PathBuf)>, bin: bool| -> IFileOperationProgressSink { Sink { at, now: now.clone(), bin, stop: hooks.stop.clone(), board: board.clone() }.into() };
  let worked = (|| unsafe {
    let op: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_ALL)?;
    let mut how = FOF_NOCONFIRMATION | FOF_NOCONFIRMMKDIR | FOF_NOERRORUI | FOF_RENAMEONCOLLISION | FOF_NO_CONNECTED_ELEMENTS | FOF_NORECURSEREPARSE;
    if steps.iter().any(|s| matches!(s, Step::Bin(_))) {
      how = how | FOF_ALLOWUNDO | FOFX_RECYCLEONDELETE;
    }
    if !steps.iter().any(|s| matches!(s, Step::Rename(..))) {
      how = how | FOFX_PRESERVEFILEEXTENSIONS;
    }
    if hooks.admin {
      how = how | FOFX_SHOWELEVATIONPROMPT | FOFX_REQUIREELEVATION;
    }
    op.SetOperationFlags(how)?;
    if hooks.window != 0 {
      op.SetOwnerWindow(HWND(hooks.window as _))?;
    }
    op.SetProgressDialog(&IOperationsProgressDialog::from(Meter { hooks: hooks.clone(), last: Cell::new(None) }))?;
    let bin = steps.iter().any(|s| matches!(s, Step::Bin(_)));
    let cookie = op.Advise(&sink(None, bin))?;
    let mut any = false;
    for (n, s) in steps.iter().enumerate() {
      let put = (|| -> windows::core::Result<()> {
        let (Step::Copy(on, ..) | Step::Move(on, ..) | Step::Rename(on, _) | Step::New(on, _) | Step::Bin(on) | Step::Erase(on)) = s;
        let on = item(on)?;
        let own = if matches!(s, Step::New(..)) { PathBuf::new() } else { named(&on).unwrap_or_default() };
        let sink = sink(Some((n, own)), matches!(s, Step::Bin(_)));
        match s {
          Step::Copy(_, dir, name) => op.CopyItem(&on, &item(dir)?, pcw(&wide(name)), &sink),
          Step::Move(_, dir, name) => op.MoveItem(&on, &item(dir)?, pcw(&wide(name)), &sink),
          Step::Rename(_, name) => op.RenameItem(&on, pcw(&wide(name)), &sink),
          Step::New(_, name) => op.NewItem(&on, FILE_ATTRIBUTE_DIRECTORY.0, pcw(&wide(name)), PCWSTR::null(), &sink),
          Step::Bin(_) | Step::Erase(_) => op.DeleteItem(&on, &sink),
        }
      })();
      match put {
        Ok(()) => any = true,
        Err(e) => board.borrow_mut().done[n] = Some(Err(e.code().0 as u32)),
      }
    }
    if any {
      let ran = op.PerformOperations();
      let _ = op.Unadvise(cookie);
      ran?;
    }
    windows::core::Result::Ok(())
  })();
  let left = worked.err().map_or(NOT_RUN, |e| e.code().0 as u32);
  let mut b = board.borrow_mut();
  Ran { done: b.done.drain(..).map(|d| d.unwrap_or(Err(left))).collect(), inner: std::mem::take(&mut b.inner) }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Why {
  Denied,
  InUse,
  Full,
  TooLong,
  Gone,
  Protected,
  NoBin,
  Stopped,
  Taken,
  Inside,
  Network,
  TooBig,
  NoClip,
  Swap,
  Locked,
  Damaged,
  Foreign,
  TooMany,
  Trap,
  Unsafe,
  TooMuch,
  Slips,
  Kept,
  Other(u32),
}

impl Why {
  pub fn from(code: u32) -> Why {
    let low = code & 0xffff;
    match code {
      0x8000_4004 | 0x8027_0000 | 0x8027_0001 | 0x8007_04c7 => Why::Stopped,
      NO_BIN => Why::NoBin,
      SLIPS => Why::Slips,
      0x8027_0021 | 0x8027_0022 | 0x8027_003F | 0x8007_0005 | 0x8007_02e4 => Why::Denied,
      0x8027_0027 | 0x8027_0028 | 0x8007_0020 | 0x8007_0021 => Why::InUse,
      0x8027_0032 | 0x8027_0033 | 0x8007_0070 => Why::Full,
      0x8027_001D | 0x8027_001E | 0x8027_003B | 0x8027_003C | 0x8007_00ce => Why::TooLong,
      0x8027_0023 | 0x8027_0024 | 0x8027_0035 | 0x8007_0002 | 0x8007_0003 => Why::Gone,
      0x8027_000F..=0x8027_0014 | 0x8007_0013 => Why::Protected,
      0x8027_0029..=0x8027_002C | 0x8007_0050 | 0x8007_00b7 => Why::Taken,
      0x8027_0009 | 0x8027_000A => Why::Inside,
      0x8027_0025 | 0x8027_0026 | 0x8007_0035 | 0x8007_0040 => Why::Network,
      0x8027_000D | 0x8007_00df => Why::TooBig,
      _ if code & 0xffff_0000 == 0x8007_0000 && low == 5 => Why::Denied,
      _ => Why::Other(code),
    }
  }

  pub fn words(self) -> &'static str {
    match self {
      Why::Denied => "Windows needs administrator permission",
      Why::InUse => "A program is using it. Close it and try again",
      Why::Full => "The drive is full. Free some space and try again",
      Why::TooLong => "The path is too long. Use shorter folder names",
      Why::Gone => "It is not there any more",
      Why::Protected => "The drive is read-only",
      Why::NoBin => "The Recycle Bin can't take it",
      Why::Stopped => "Stopped",
      Why::Taken => "There is already something with this name",
      Why::Inside => "A folder can't go inside itself",
      Why::Network => "The network place did not answer",
      Why::TooBig => "The file is too large for this drive",
      Why::NoClip => "There is nothing to paste any more. Copy it again",
      Why::Swap => "It swaps names with something that could not be renamed",
      Why::Locked => "It has a password. Open it with an app that can ask for it",
      Why::Damaged => "The archive could not be read and may be damaged. Get it again and retry",
      Why::Foreign => "This kind of archive can't be read here. Try another app",
      Why::TooMany => "It holds too many files. Try another app",
      Why::Trap => "It would grow to far more than its size, which looks like a trap, so nothing was kept",
      Why::Unsafe => "It is a link, or its name leads outside the folder, so it was left out",
      Why::TooMuch => "It is too large for a temporary copy. Extract the archive first",
      Why::Slips => "Its name or a folder it is in ends with a dot or a space, so Windows could pick another file. Rename that first",
      Why::Kept => "The old one can't go to the Recycle Bin here, so it was kept. Choose Keep both, or delete it first",
      Why::Other(_) => "Windows could not do it. Try again",
    }
  }
}
