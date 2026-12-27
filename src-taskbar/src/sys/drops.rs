use super::clip::{dropped, file_list};
use std::cell::Cell;
use windows::core::{implement, Ref, Result, BOOL, HRESULT};
use windows::Win32::Foundation::{DRAGDROP_S_CANCEL, DRAGDROP_S_DROP, DRAGDROP_S_USEDEFAULTCURSORS, DV_E_FORMATETC, E_NOTIMPL, HGLOBAL, HWND, OLE_E_ADVISENOTSUPPORTED, POINT, POINTL, S_OK};
use windows::Win32::Graphics::Gdi::ScreenToClient;
use windows::Win32::System::Com::{IAdviseSink, IDataObject, IDataObject_Impl, IEnumFORMATETC, IEnumSTATDATA, DVASPECT_CONTENT, FORMATETC, STGMEDIUM, STGMEDIUM_0, TYMED_HGLOBAL};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
use windows::Win32::System::Ole::*;
use windows::Win32::System::SystemServices::{MK_LBUTTON, MODIFIERKEYS_FLAGS};
use windows::Win32::UI::Shell::{SHCreateStdEnumFmtEtc, HDROP};

const FILES: u16 = CF_HDROP.0;
const WORDS: u16 = CF_UNICODETEXT.0;

pub enum Drop {
  Over(f32, f32, bool),
  Gone,
  Files(f32, f32, Vec<String>),
  Text(f32, f32, String),
}

fn format(kind: u16) -> FORMATETC {
  FORMATETC { cfFormat: kind, ptd: std::ptr::null_mut(), dwAspect: DVASPECT_CONTENT.0, lindex: -1, tymed: TYMED_HGLOBAL.0 as u32 }
}

pub fn files_in(d: &IDataObject) -> Option<Vec<String>> {
  unsafe {
    let mut m = d.GetData(&format(FILES)).ok()?;
    let out = dropped(HDROP(m.u.hGlobal.0));
    ReleaseStgMedium(&mut m);
    (!out.is_empty()).then_some(out)
  }
}

fn text_in(d: &IDataObject) -> Option<String> {
  unsafe {
    let mut m = d.GetData(&format(WORDS)).ok()?;
    let p = GlobalLock(m.u.hGlobal) as *const u16;
    let out = (!p.is_null()).then(|| {
      let n = windows::Win32::System::Memory::GlobalSize(m.u.hGlobal) / 2;
      super::text(std::slice::from_raw_parts(p, n))
    });
    let _ = GlobalUnlock(m.u.hGlobal);
    ReleaseStgMedium(&mut m);
    out.filter(|s| !s.is_empty())
  }
}

#[implement(IDropTarget)]
struct Target {
  window: HWND,
  tell: Box<dyn Fn(Drop) -> bool>,
  files: Cell<bool>,
  usable: Cell<bool>,
}

impl Target {
  fn at(&self, p: &POINTL) -> (f32, f32) {
    let mut p = POINT { x: p.x, y: p.y };
    let _ = unsafe { ScreenToClient(self.window, &mut p) };
    (p.x as f32, p.y as f32)
  }

  fn over(&self, p: &POINTL, effect: *mut DROPEFFECT) {
    let (x, y) = self.at(p);
    let ok = self.usable.get() && (self.tell)(Drop::Over(x, y, self.files.get()));
    if !effect.is_null() {
      unsafe {
        let allowed = *effect;
        *effect = if !ok { DROPEFFECT_NONE } else if allowed.0 & DROPEFFECT_COPY.0 != 0 { DROPEFFECT_COPY } else { DROPEFFECT_LINK };
      }
    }
  }
}

impl IDropTarget_Impl for Target_Impl {
  fn DragEnter(&self, d: Ref<IDataObject>, _: MODIFIERKEYS_FLAGS, p: &POINTL, effect: *mut DROPEFFECT) -> Result<()> {
    if let Some(d) = d.as_ref() {
      let has = |k| unsafe { d.QueryGetData(&format(k)) } == S_OK;
      self.files.set(has(FILES));
      self.usable.set(self.files.get() || has(WORDS));
    }
    self.over(p, effect);
    Ok(())
  }

  fn DragOver(&self, _: MODIFIERKEYS_FLAGS, p: &POINTL, effect: *mut DROPEFFECT) -> Result<()> {
    self.over(p, effect);
    Ok(())
  }

  fn DragLeave(&self) -> Result<()> {
    (self.tell)(Drop::Gone);
    Ok(())
  }

  fn Drop(&self, d: Ref<IDataObject>, _: MODIFIERKEYS_FLAGS, p: &POINTL, effect: *mut DROPEFFECT) -> Result<()> {
    self.over(p, effect);
    let (x, y) = self.at(p);
    let taken = d.as_ref().is_some_and(|d| match (files_in(d), text_in(d)) {
      (Some(f), _) => (self.tell)(Drop::Files(x, y, f)),
      (_, Some(t)) => (self.tell)(Drop::Text(x, y, t)),
      _ => false,
    });
    if !taken && !effect.is_null() {
      unsafe { *effect = DROPEFFECT_NONE };
    }
    (self.tell)(Drop::Gone);
    Ok(())
  }
}

pub fn accept(window: HWND, tell: impl Fn(Drop) -> bool + 'static) -> bool {
  let t: IDropTarget = Target { window, tell: Box::new(tell), files: Cell::new(false), usable: Cell::new(false) }.into();
  unsafe { RegisterDragDrop(window, &t) }.is_ok()
}

pub fn refuse(window: HWND) {
  let _ = unsafe { RevokeDragDrop(window) };
}

#[implement(IDataObject)]
struct Load(Vec<String>);

impl IDataObject_Impl for Load_Impl {
  fn GetData(&self, f: *const FORMATETC) -> Result<STGMEDIUM> {
    let f = unsafe { &*f };
    if f.cfFormat != FILES || f.tymed & TYMED_HGLOBAL.0 as u32 == 0 {
      return Err(DV_E_FORMATETC.into());
    }
    let b = file_list(&self.0);
    unsafe {
      let h = GlobalAlloc(GMEM_MOVEABLE, b.len())?;
      let p = GlobalLock(h) as *mut u8;
      std::ptr::copy_nonoverlapping(b.as_ptr(), p, b.len());
      let _ = GlobalUnlock(h);
      Ok(STGMEDIUM { tymed: TYMED_HGLOBAL.0 as u32, u: STGMEDIUM_0 { hGlobal: HGLOBAL(h.0) }, ..Default::default() })
    }
  }

  fn GetDataHere(&self, _: *const FORMATETC, _: *mut STGMEDIUM) -> Result<()> {
    Err(E_NOTIMPL.into())
  }

  fn QueryGetData(&self, f: *const FORMATETC) -> HRESULT {
    let f = unsafe { &*f };
    if f.cfFormat == FILES && f.tymed & TYMED_HGLOBAL.0 as u32 != 0 { S_OK } else { DV_E_FORMATETC }
  }

  fn GetCanonicalFormatEtc(&self, _: *const FORMATETC, out: *mut FORMATETC) -> HRESULT {
    unsafe { (*out).ptd = std::ptr::null_mut() };
    E_NOTIMPL
  }

  fn SetData(&self, _: *const FORMATETC, _: *const STGMEDIUM, _: BOOL) -> Result<()> {
    Err(E_NOTIMPL.into())
  }

  fn EnumFormatEtc(&self, _: u32) -> Result<IEnumFORMATETC> {
    unsafe { SHCreateStdEnumFmtEtc(&[format(FILES)]) }
  }

  fn DAdvise(&self, _: *const FORMATETC, _: u32, _: Ref<IAdviseSink>) -> Result<u32> {
    Err(OLE_E_ADVISENOTSUPPORTED.into())
  }

  fn DUnadvise(&self, _: u32) -> Result<()> {
    Err(OLE_E_ADVISENOTSUPPORTED.into())
  }

  fn EnumDAdvise(&self) -> Result<IEnumSTATDATA> {
    Err(OLE_E_ADVISENOTSUPPORTED.into())
  }
}

#[implement(IDropSource)]
struct Source;

impl IDropSource_Impl for Source_Impl {
  fn QueryContinueDrag(&self, escape: BOOL, keys: MODIFIERKEYS_FLAGS) -> HRESULT {
    if escape.as_bool() {
      DRAGDROP_S_CANCEL
    } else if keys.0 & MK_LBUTTON.0 == 0 {
      DRAGDROP_S_DROP
    } else {
      S_OK
    }
  }

  fn GiveFeedback(&self, _: DROPEFFECT) -> HRESULT {
    DRAGDROP_S_USEDEFAULTCURSORS
  }
}

pub fn drag(files: Vec<String>) -> bool {
  let files: Vec<String> = files.into_iter().filter(|f| std::path::Path::new(f).exists()).collect();
  if files.is_empty() {
    return false;
  }
  let data: IDataObject = Load(files).into();
  let source: IDropSource = Source.into();
  let mut effect = DROPEFFECT_NONE;
  unsafe { DoDragDrop(&data, &source, DROPEFFECT_COPY | DROPEFFECT_LINK, &mut effect) == DRAGDROP_S_DROP && effect != DROPEFFECT_NONE }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn dragged_files_arrive_whole() {
    let files = vec!["C:\\a b\\ü.txt".to_string(), "D:\\x".to_string()];
    let d: IDataObject = Load(files.clone()).into();
    assert_eq!(files_in(&d), Some(files));
    assert_eq!(text_in(&d), None);
  }
}
