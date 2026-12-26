use std::sync::atomic::{AtomicIsize, Ordering::Relaxed};
use std::sync::{mpsc, Mutex, MutexGuard, Once, PoisonError};

use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{COLORREF, HINSTANCE, HWND, LPARAM, LRESULT, POINTL, WPARAM};
use windows::Win32::Graphics::Gdi::{GetStockObject, BLACK_BRUSH, HBRUSH};
use windows::Win32::System::Com::IDataObject;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Ole::{
  IDropTarget, IDropTarget_Impl, OleInitialize, OleUninitialize, RegisterDragDrop, RevokeDragDrop, DROPEFFECT,
  DROPEFFECT_COPY, DROPEFFECT_NONE,
};
use windows::Win32::System::SystemServices::MODIFIERKEYS_FLAGS;
use windows::Win32::System::Threading::GetCurrentThreadId;
use windows::Win32::UI::WindowsAndMessaging::{
  CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetMessageW, GetSystemMetrics, KillTimer,
  PostMessageW, RegisterClassExW, SetLayeredWindowAttributes, SetTimer, SetWindowPos, ShowWindow, TranslateMessage,
  HWND_TOPMOST, LWA_ALPHA, MA_NOACTIVATE, MSG, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN,
  SM_YVIRTUALSCREEN, SWP_NOACTIVATE, SWP_SHOWWINDOW, SW_HIDE, WM_APP, WM_LBUTTONUP, WM_MOUSEACTIVATE, WM_RBUTTONUP,
  WM_TIMER, WNDCLASSEXW, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP,
};
use windows_core::{implement, Ref};

use super::config::Preset;
use super::{hook, import};

pub(super) const SHOW: u32 = WM_APP + 1;
pub(super) const HIDE: u32 = WM_APP + 2;
const CLASS: PCWSTR = w!("LunaDropCatch");
const TIMER: usize = 1;

static WINDOW: AtomicIsize = AtomicIsize::new(0);
static CHOSEN: Mutex<Option<Preset>> = Mutex::new(None);

struct Catcher(HWND);

impl Drop for Catcher {
  fn drop(&mut self) {
    unsafe {
      let _ = RevokeDragDrop(self.0);
      let _ = KillTimer(Some(self.0), TIMER);
      let _ = DestroyWindow(self.0);
    }
  }
}

pub(super) fn run(ready: mpsc::Sender<u32>) {
  unsafe {
    let ole = OleInitialize(None).is_ok();
    let catcher = create();
    let _ = ready.send(catcher.as_ref().map_or(0, |_| GetCurrentThreadId()));
    if catcher.is_some() {
      let mut msg = MSG::default();
      while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
        let _ = TranslateMessage(&msg);
        DispatchMessageW(&msg);
      }
    }
    drop(catcher);
    if ole {
      OleUninitialize();
    }
  }
}

fn create() -> Option<Catcher> {
  unsafe {
    let instance: HINSTANCE = GetModuleHandleW(None).ok()?.into();
    static REGISTERED: Once = Once::new();
    REGISTERED.call_once(|| {
      let class = WNDCLASSEXW {
        cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
        lpfnWndProc: Some(window_proc),
        hInstance: instance,
        hbrBackground: HBRUSH(GetStockObject(BLACK_BRUSH).0),
        lpszClassName: CLASS,
        ..Default::default()
      };
      RegisterClassExW(&class);
    });
    let hwnd = CreateWindowExW(
      WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TOPMOST,
      CLASS,
      w!(""),
      WS_POPUP,
      0,
      0,
      0,
      0,
      None,
      None,
      Some(instance),
      None,
    )
    .ok()?;
    let catcher = Catcher(hwnd);
    SetLayeredWindowAttributes(hwnd, COLORREF(0), 1, LWA_ALPHA).ok()?;
    let target: IDropTarget = DropTarget.into();
    RegisterDragDrop(hwnd, &target).ok()?;
    WINDOW.store(hwnd.0 as isize, Relaxed);
    Some(catcher)
  }
}

pub(super) fn post(msg: u32, wparam: usize) {
  unsafe {
    let _ = PostMessageW(Some(window()), msg, WPARAM(wparam), LPARAM(0));
  }
}

fn window() -> HWND {
  HWND(WINDOW.load(Relaxed) as _)
}

fn chosen() -> MutexGuard<'static, Option<Preset>> {
  CHOSEN.lock().unwrap_or_else(PoisonError::into_inner)
}

fn show(hwnd: HWND, index: usize) {
  let Some(preset) = hook::preset(index) else { return };
  *chosen() = Some(preset);
  unsafe {
    let _ = SetWindowPos(
      hwnd,
      Some(HWND_TOPMOST),
      GetSystemMetrics(SM_XVIRTUALSCREEN),
      GetSystemMetrics(SM_YVIRTUALSCREEN),
      GetSystemMetrics(SM_CXVIRTUALSCREEN),
      GetSystemMetrics(SM_CYVIRTUALSCREEN),
      SWP_NOACTIVATE | SWP_SHOWWINDOW,
    );
    SetTimer(Some(hwnd), TIMER, 100, None);
  }
}

fn hide(hwnd: HWND) {
  *chosen() = None;
  unsafe {
    let _ = KillTimer(Some(hwnd), TIMER);
    let _ = ShowWindow(hwnd, SW_HIDE);
  }
}

fn release(hwnd: HWND) {
  hook::HELD.store(0, Relaxed);
  hide(hwnd);
}

unsafe extern "system" fn window_proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
  match msg {
    SHOW => {
      show(hwnd, wparam.0);
      LRESULT(0)
    }
    HIDE => {
      hide(hwnd);
      LRESULT(0)
    }
    WM_LBUTTONUP | WM_RBUTTONUP => {
      release(hwnd);
      LRESULT(0)
    }
    WM_TIMER if wparam.0 == TIMER => {
      if !hook::mouse_down() {
        release(hwnd);
      }
      LRESULT(0)
    }
    WM_MOUSEACTIVATE => LRESULT(MA_NOACTIVATE as isize),
    _ => unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) },
  }
}

#[implement(IDropTarget)]
struct DropTarget;

fn set_effect(effect: *mut DROPEFFECT, accept: bool) {
  if !effect.is_null() {
    unsafe { *effect = if accept { DROPEFFECT_COPY } else { DROPEFFECT_NONE } };
  }
}

impl IDropTarget_Impl for DropTarget_Impl {
  fn DragEnter(
    &self,
    _data: Ref<IDataObject>,
    _keys: MODIFIERKEYS_FLAGS,
    _pt: &POINTL,
    effect: *mut DROPEFFECT,
  ) -> windows_core::Result<()> {
    set_effect(effect, chosen().is_some());
    Ok(())
  }

  fn DragOver(&self, _keys: MODIFIERKEYS_FLAGS, _pt: &POINTL, effect: *mut DROPEFFECT) -> windows_core::Result<()> {
    set_effect(effect, chosen().is_some());
    Ok(())
  }

  fn DragLeave(&self) -> windows_core::Result<()> {
    hide(window());
    Ok(())
  }

  fn Drop(
    &self,
    data: Ref<IDataObject>,
    _keys: MODIFIERKEYS_FLAGS,
    _pt: &POINTL,
    effect: *mut DROPEFFECT,
  ) -> windows_core::Result<()> {
    let preset = chosen().take();
    hide(window());
    let files = match (data.ok(), &preset) {
      (Ok(data), Some(_)) => import::dropped_files(data),
      _ => Vec::new(),
    };
    let start = preset.filter(|_| !files.is_empty());
    set_effect(effect, start.is_some());
    if let Some(preset) = start {
      std::thread::spawn(move || super::start_preset(files, preset));
    }
    Ok(())
  }
}
