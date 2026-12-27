use super::ops::Kind;
use super::paths;
use crate::sys::drops::files_in;
use std::cell::{Cell, RefCell};
use std::path::{Path, PathBuf};
use std::rc::Rc;
use windows::core::{implement, Ref, Result};
use windows::Win32::Foundation::{HWND, POINT, POINTL};
use windows::Win32::Graphics::Gdi::ScreenToClient;
use windows::Win32::System::Com::IDataObject;
use windows::Win32::System::Ole::*;
use windows::Win32::System::SystemServices::*;
use windows::Win32::UI::Shell::Common::ITEMIDLIST;
use windows::Win32::UI::Shell::*;

pub enum Hover<'f> {
  Over((f32, f32), &'f [PathBuf], Keys),
  Gone,
  Drop((f32, f32), &'f [PathBuf], Keys),
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Keys {
  pub ctrl: bool,
  pub shift: bool,
  pub alt: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum How {
  No,
  Put(Kind),
  Link,
}

pub fn how(files: &[PathBuf], to: &Path, k: Keys) -> How {
  let Some(first) = files.first() else { return How::No };
  if super::bin::is(to) {
    return if k == Keys::default() || k.shift && !k.ctrl { How::Put(Kind::Move) } else { How::No };
  }
  let own = files.iter().any(|f| paths::same(f, to));
  if own || files.iter().any(|f| paths::holds(f, to)) {
    return How::No;
  }
  if super::archive::is_lent(first) {
    return How::Put(Kind::Copy);
  }
  let how = match (k.ctrl, k.shift, k.alt) {
    (true, true, _) | (_, _, true) => How::Link,
    (true, ..) => How::Put(Kind::Copy),
    (_, true, _) => How::Put(Kind::Move),
    _ if super::drives::drive_of(first) == super::drives::drive_of(to) => How::Put(Kind::Move),
    _ => How::Put(Kind::Copy),
  };
  let stays = files.iter().all(|f| f.parent().is_some_and(|u| paths::same(u, to)));
  if stays && how == How::Put(Kind::Move) { How::No } else { how }
}

type Tell = Box<dyn Fn(Hover) -> How>;

#[implement(IDropTarget)]
struct Target {
  window: HWND,
  tell: Tell,
  files: RefCell<Rc<Vec<PathBuf>>>,
}

fn effect_of(how: How, allowed: DROPEFFECT) -> DROPEFFECT {
  let want = match how {
    How::No => DROPEFFECT_NONE,
    How::Put(Kind::Copy) => DROPEFFECT_COPY,
    How::Put(Kind::Move) => DROPEFFECT_MOVE,
    How::Link => DROPEFFECT_LINK,
  };
  if want.0 & allowed.0 != 0 { want } else if how != How::No && allowed.0 & DROPEFFECT_COPY.0 != 0 { DROPEFFECT_COPY } else { DROPEFFECT_NONE }
}

impl Target {
  fn go(&self, keys: MODIFIERKEYS_FLAGS, p: &POINTL, effect: *mut DROPEFFECT, drop: bool) {
    let mut at = POINT { x: p.x, y: p.y };
    let _ = unsafe { ScreenToClient(self.window, &mut at) };
    let at = (at.x as f32, at.y as f32);
    let files = self.files.borrow().clone();
    let k = Keys { ctrl: keys.0 & MK_CONTROL.0 != 0, shift: keys.0 & MK_SHIFT.0 != 0, alt: keys.0 & 0x20 != 0 };
    if effect.is_null() {
      return;
    }
    let allowed = unsafe { *effect };
    let how = if files.is_empty() { How::No } else { (self.tell)(Hover::Over(at, &files, k)) };
    let shown = effect_of(how, allowed);
    if !drop {
      return unsafe { *effect = shown };
    }
    unsafe { *effect = if shown == DROPEFFECT_MOVE { DROPEFFECT_NONE } else { shown } };
    if shown != DROPEFFECT_NONE {
      let k = if shown == DROPEFFECT_COPY { Keys { ctrl: true, ..Keys::default() } } else { k };
      (self.tell)(Hover::Drop(at, &files, k));
    }
  }
}

impl IDropTarget_Impl for Target_Impl {
  fn DragEnter(&self, d: Ref<IDataObject>, keys: MODIFIERKEYS_FLAGS, p: &POINTL, effect: *mut DROPEFFECT) -> Result<()> {
    let files = d.as_ref().and_then(files_in).unwrap_or_default();
    self.files.replace(Rc::new(files.into_iter().map(PathBuf::from).collect()));
    self.go(keys, p, effect, false);
    Ok(())
  }

  fn DragOver(&self, keys: MODIFIERKEYS_FLAGS, p: &POINTL, effect: *mut DROPEFFECT) -> Result<()> {
    self.go(keys, p, effect, false);
    Ok(())
  }

  fn DragLeave(&self) -> Result<()> {
    (self.tell)(Hover::Gone);
    Ok(())
  }

  fn Drop(&self, _: Ref<IDataObject>, keys: MODIFIERKEYS_FLAGS, p: &POINTL, effect: *mut DROPEFFECT) -> Result<()> {
    self.go(keys, p, effect, true);
    (self.tell)(Hover::Gone);
    Ok(())
  }
}

pub fn accept(window: HWND, tell: impl Fn(Hover) -> How + 'static) {
  let t: IDropTarget = Target { window, tell: Box::new(tell), files: RefCell::default() }.into();
  let _ = unsafe { RegisterDragDrop(window, &t) };
}

struct Ids(Vec<*const ITEMIDLIST>);

impl Drop for Ids {
  fn drop(&mut self) {
    self.0.iter().for_each(|i| unsafe { ILFree(Some(*i)) });
  }
}

pub fn data(files: &[PathBuf]) -> Option<IDataObject> {
  use crate::canvas::{pcw, wide};
  let mut ids = Ids(vec![]);
  for f in files {
    let mut id = std::ptr::null_mut();
    if unsafe { SHParseDisplayName(pcw(&wide(&f.to_string_lossy())), None, &mut id, 0, None) }.is_ok() && !id.is_null() {
      ids.0.push(id);
    }
  }
  if ids.0.is_empty() {
    return None;
  }
  unsafe { SHCreateShellItemArrayFromIDLists(&ids.0).ok()?.BindToHandler(None, &BHID_DataObject).ok() }
}

thread_local! {
  static OURS: Cell<bool> = const { Cell::new(false) };
}

pub fn ours() -> bool {
  OURS.get()
}

pub fn out(window: HWND, files: &[PathBuf]) {
  if let Some(d) = data(files) {
    OURS.set(true);
    let _ = unsafe { SHDoDragDrop(Some(window), &d, None, if files.iter().any(|f| super::archive::is_lent(f)) { DROPEFFECT_COPY } else { DROPEFFECT_COPY | DROPEFFECT_MOVE | DROPEFFECT_LINK }) };
    OURS.set(false);
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn keys_and_drives_decide_what_a_drop_does() {
    let f = |l: &[&str]| l.iter().map(PathBuf::from).collect::<Vec<_>>();
    let (none, ctrl, shift, alt) = (Keys::default(), Keys { ctrl: true, ..Default::default() }, Keys { shift: true, ..Default::default() }, Keys { alt: true, ..Default::default() });
    let a = f(&["C:\\x\\a.txt"]);
    assert_eq!(how(&a, Path::new("C:\\y"), none), How::Put(Kind::Move));
    assert_eq!(how(&a, Path::new("D:\\y"), none), How::Put(Kind::Copy));
    assert_eq!(how(&a, Path::new("C:\\y"), ctrl), How::Put(Kind::Copy));
    assert_eq!(how(&a, Path::new("D:\\y"), shift), How::Put(Kind::Move));
    assert_eq!(how(&a, Path::new("C:\\x"), none), How::No);
    assert_eq!(how(&a, Path::new("C:\\x"), ctrl), How::Put(Kind::Copy));
    assert_eq!((how(&a, Path::new("C:\\x"), alt), how(&a, Path::new("C:\\y"), Keys { ctrl: true, shift: true, alt: false })), (How::Link, How::Link));
    let bin = Path::new(super::super::bin::MARKER);
    assert_eq!((how(&a, bin, none), how(&a, bin, ctrl)), (How::Put(Kind::Move), How::No));
    let dir = f(&["C:\\x"]);
    assert_eq!((how(&dir, Path::new("c:\\X"), ctrl), how(&dir, Path::new("C:\\x\\in"), ctrl), how(&[], Path::new("C:\\"), none)), (How::No, How::No, How::No));
  }

  #[test]
  fn a_source_that_only_allows_copies_gets_a_copy() {
    assert_eq!(effect_of(How::Put(Kind::Move), DROPEFFECT_COPY), DROPEFFECT_COPY);
    assert_eq!(effect_of(How::Put(Kind::Move), DROPEFFECT_LINK), DROPEFFECT_NONE);
    assert_eq!(effect_of(How::No, DROPEFFECT_COPY), DROPEFFECT_NONE);
  }

  #[test]
  fn dragged_files_are_offered_the_way_windows_does() {
    crate::sys::com_ui();
    let dir = tempfile::tempdir().unwrap();
    let f = dir.path().join("ü b.txt");
    std::fs::write(&f, "x").unwrap();
    let d = data(&[f.clone(), dir.path().join("gone")]).unwrap();
    assert_eq!(files_in(&d).unwrap().len(), 1);
    assert!(data(&[dir.path().join("gone")]).is_none());
  }
}
