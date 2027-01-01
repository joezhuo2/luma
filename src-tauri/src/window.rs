//! Main-window visibility helpers shared by the global hotkey and the tray.
//!
//! These use the plain `Window`, not `WebviewWindow`: once the Portal tab adds
//! child webviews to "main", Tauri stops treating it as a webview window and
//! `get_webview_window("main")` returns `None`.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewWindowBuilder, Window};

/// Tells the main webview whether the window is on screen, so it can pause
/// animation and polling while hidden (src/lib/app/appActivity.ts).
const VISIBILITY_EVENT: &str = "app://visibility";
const REST_EVENT: &str = "app://rest";
const OPEN_TAB_EVENT: &str = "tab://open";

pub const MAIN_BROWSER_ARGS: &str =
  "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,BackForwardCache,SkiaGraphite";

const REST_AFTER: Duration = Duration::from_secs(30);
const AWAY_AFTER: Duration = Duration::from_secs(10);
const IN_TRAY: &str = "window.__LUNA_IN_TRAY__ = true;";

static RESTING: AtomicBool = AtomicBool::new(false);
static TURN: AtomicU64 = AtomicU64::new(0);
static GPU_USED: AtomicBool = AtomicBool::new(true);

pub fn create<R: Runtime>(app: &AppHandle<R>, in_tray: bool) -> tauri::Result<()> {
  let mut window = WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?;
  if in_tray {
    RESTING.store(true, Ordering::SeqCst);
    window = window.initialization_script(IN_TRAY);
  }
  window.build().map(|_| ())
}

pub fn main_window<R: Runtime>(app: &AppHandle<R>) -> Option<Window<R>> {
  app.get_window("main")
}

/// True when the window is on screen (visible and not minimised).
pub fn is_shown<R: Runtime>(window: &Window<R>) -> bool {
  window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false)
}

/// Restore, show, and focus the main window. It is only re-centred when it was
/// hidden or minimised, so focusing a visible window does not move it.
pub fn show<R: Runtime>(app: &AppHandle<R>) {
  let Some(window) = main_window(app) else { return };

  let minimized = window.is_minimized().unwrap_or(false);
  if minimized {
    let _ = window.unminimize();
  }
  if !window.is_visible().unwrap_or(false) || minimized {
    let _ = window.center();
  }
  // Gives the main page and the Portal app on screen their caches back before
  // they are painted; the others stay trimmed until they are shown.
  crate::portal::set_all_memory_saving(app, false);
  TURN.fetch_add(1, Ordering::SeqCst);
  GPU_USED.store(true, Ordering::SeqCst);
  RESTING.store(false, Ordering::SeqCst);
  let _ = window.show();
  let _ = app.emit(VISIBILITY_EVENT, true);
  let _ = window.set_focus();
  // The window alone taking focus leaves keys going nowhere until a click, so
  // hand focus to the Portal app on screen or the main webview.
  crate::portal::focus_content(app);
}

#[tauri::command]
pub fn window_trim<R: Runtime>(app: AppHandle<R>) -> bool {
  let shown = app.webview_windows().values().any(|w| w.is_visible().unwrap_or(true));
  if shown || !RESTING.load(Ordering::SeqCst) || !GPU_USED.load(Ordering::SeqCst) {
    return true;
  }
  if !user_away() {
    return false;
  }
  GPU_USED.store(false, Ordering::SeqCst);
  #[cfg(windows)]
  if let Err(err) = crate::portal::restart_gpu(&app) {
    log::warn!("[window] could not restart the GPU process: {err}");
  }
  true
}

#[cfg(windows)]
fn user_away() -> bool {
  use windows::Win32::System::SystemInformation::GetTickCount;
  use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};

  let mut last = LASTINPUTINFO { cbSize: size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
  unsafe { !GetLastInputInfo(&mut last).as_bool() || long_ago(last.dwTime, GetTickCount()) }
}

#[cfg(not(windows))]
fn user_away() -> bool {
  true
}

fn long_ago(input: u32, now: u32) -> bool {
  Duration::from_millis(now.wrapping_sub(input).into()) >= AWAY_AFTER
}

/// True when the window is the one the user is working in. `is_focused` is not
/// enough: it turns false once a Portal app page takes keyboard focus, even
/// though the window is still in front.
#[cfg(windows)]
pub fn is_foreground<R: Runtime>(window: &Window<R>) -> bool {
  use windows::Win32::UI::WindowsAndMessaging::{GetAncestor, GetForegroundWindow, GA_ROOT};

  let Ok(hwnd) = window.hwnd() else { return false };
  let foreground = unsafe { GetForegroundWindow() };
  !foreground.is_invalid() && (foreground == hwnd || unsafe { GetAncestor(foreground, GA_ROOT) } == hwnd)
}

#[cfg(not(windows))]
pub fn is_foreground<R: Runtime>(window: &Window<R>) -> bool {
  window.is_focused().unwrap_or(false)
}

pub fn open_tab<R: Runtime>(app: &AppHandle<R>, tab: &str) {
  show(app);
  let _ = app.emit(OPEN_TAB_EVENT, tab);
}

pub fn hide<R: Runtime>(app: &AppHandle<R>) {
  if let Some(window) = main_window(app) {
    let _ = window.hide();
    let _ = app.emit(VISIBILITY_EVENT, false);
    // Nothing is on screen once the window is in the tray, so every Portal app
    // drops its caches at once rather than waiting out the idle delay. This is
    // where the Portal spends most of its time.
    crate::portal::set_all_memory_saving(app, true);
    rest_soon(app);
  }
}

fn rest_soon<R: Runtime>(app: &AppHandle<R>) {
  let turn = TURN.fetch_add(1, Ordering::SeqCst) + 1;
  let app = app.clone();
  std::thread::spawn(move || {
    std::thread::sleep(REST_AFTER);
    if TURN.load(Ordering::SeqCst) == turn {
      RESTING.store(true, Ordering::SeqCst);
      let _ = app.emit(REST_EVENT, ());
    }
  });
}

pub fn resized<R: Runtime>(window: &Window<R>) {
  static AWAY: AtomicBool = AtomicBool::new(false);
  let away = window.is_minimized().unwrap_or(false);
  if AWAY.swap(away, Ordering::SeqCst) != away {
    let _ = window.emit(VISIBILITY_EVENT, !away && window.is_visible().unwrap_or(true));
  }
}

#[cfg(test)]
mod tests {
  use super::{long_ago, MAIN_BROWSER_ARGS};

  #[test]
  fn the_user_is_away_after_ten_seconds_without_input() {
    assert!(!long_ago(5_000, 14_999));
    assert!(long_ago(5_000, 15_000));
    assert!(!long_ago(u32::MAX - 1_000, 5_000));
    assert!(long_ago(u32::MAX - 1_000, 9_000));
  }

  #[test]
  fn extra_windows_share_the_main_window_browser_args() {
    let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    assert_eq!(conf["app"]["windows"][0]["additionalBrowserArgs"], MAIN_BROWSER_ARGS);
  }
}
