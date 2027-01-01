//! System tray: Show/Hide, Settings, privacy, Do Not Disturb, updates, and Quit.
//!
//! The Pomodoro timer lives in the webview (`src/lib/tasks/pomodoro.ts`), which
//! calls [`update_tray_pomodoro`] so the tooltip follows the store. Rust never
//! keeps its own copy of the countdown.

use serde::Deserialize;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Runtime};

use crate::window;

const CHECK_UPDATE_EVENT: &str = "tray://check-update";
const PRIVACY_EVENT: &str = "tray://privacy";
const INSTALL_UPDATE_EVENT: &str = "tray://install-update";

const ID_SHOW_HIDE: &str = "show-hide";
const ID_SETTINGS: &str = "settings";
const ID_PRIVACY: &str = "privacy";
const ID_DND: &str = "dnd";
const ID_CHECK_UPDATE: &str = "check-update";
const ID_INSTALL_UPDATE: &str = "update-status";
const ID_QUIT: &str = "quit";

/// macOS menu-bar icons are monochrome templates the system tints for light
/// and dark menu bars. Windows and Linux trays show the colour star.
#[cfg(target_os = "macos")]
const ICON: &[u8] = include_bytes!("../icons/tray/tray-template.png");
#[cfg(not(target_os = "macos"))]
const ICON: &[u8] = include_bytes!("../icons/tray/tray-color.png");

/// Shown until the webview reports in. Matches a fresh store.
const IDLE_LABEL: &str = "Focus 25:00 (paused)";

/// Mirrors `TrayPomodoroView` in src/lib/native/tray.ts.
#[derive(Deserialize)]
pub struct PomodoroView {
  tooltip: String,
}

/// Handles to the parts of the tray that change after startup.
pub struct TrayState<R: Runtime> {
  tray: TrayIcon<R>,
  update: MenuItem<R>,
}

pub fn init<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
  let show_hide = MenuItem::with_id(app, ID_SHOW_HIDE, "Show / Hide Luna", true, None::<&str>)?;
  let settings = MenuItem::with_id(app, ID_SETTINGS, "Settings", true, None::<&str>)?;
  let privacy = MenuItem::with_id(app, ID_PRIVACY, "Toggle privacy mode", true, None::<&str>)?;
  let dnd = MenuItem::with_id(app, ID_DND, "Toggle Do Not Disturb", true, None::<&str>)?;
  let version = app.package_info().version.to_string();
  let update = MenuItem::with_id(app, ID_INSTALL_UPDATE,update_label(None, &version), false, None::<&str>)?;
  let check_update = MenuItem::with_id(app, ID_CHECK_UPDATE, "Check for updates", true, None::<&str>)?;
  let quit = MenuItem::with_id(app, ID_QUIT, "Quit Luna", true, None::<&str>)?;

  let menu = Menu::with_items(
    app,
    &[
      &show_hide,
      &settings,
      &PredefinedMenuItem::separator(app)?,
      &privacy,
      &dnd,
      &PredefinedMenuItem::separator(app)?,
      &update,
      &check_update,
      &PredefinedMenuItem::separator(app)?,
      &quit,
    ],
  )?;

  let tray = TrayIconBuilder::with_id("main")
    .icon(Image::from_bytes(ICON)?)
    .icon_as_template(cfg!(target_os = "macos"))
    .tooltip(format!("Luna · {IDLE_LABEL}"))
    .menu(&menu)
    // Windows convention: left click toggles the window, right click opens
    // the menu. macOS menu-bar items open their menu on any click.
    .show_menu_on_left_click(cfg!(target_os = "macos"))
    .on_menu_event(|app, event| handle_menu(app, event.id().as_ref()))
    .on_tray_icon_event(|tray, event| {
      if let TrayIconEvent::Click {
        button: MouseButton::Left,
        button_state: MouseButtonState::Up,
        ..
      } = event
      {
        toggle_window(tray.app_handle());
      }
    })
    .build(app)?;

  app.manage(TrayState { tray, update });
  Ok(())
}

/// Clicking the tray takes focus from the window, so this checks visibility,
/// not focus as the hotkey does.
fn toggle_window<R: Runtime>(app: &AppHandle<R>) {
  match window::main_window(app) {
    Some(w) if window::is_shown(&w) => window::hide(app),
    _ => window::show(app),
  }
}

fn handle_menu<R: Runtime>(app: &AppHandle<R>, id: &str) {
  match id {
    ID_SHOW_HIDE => toggle_window(app),
    ID_SETTINGS => window::open_tab(app, "settings"),
    ID_PRIVACY => {
      let _ = app.emit(PRIVACY_EVENT, ());
    }
    ID_DND => {
      let _ = app.emit(crate::hotkey::TOGGLE_DND_EVENT, ());
    }
    ID_CHECK_UPDATE => {
      let _ = app.emit(CHECK_UPDATE_EVENT, ());
    }
    ID_INSTALL_UPDATE => {
      window::show(app);
      let _ = app.emit(INSTALL_UPDATE_EVENT, ());
    }
    // RunEvent::Exit in lib.rs still kills the sidecar.
    ID_QUIT => app.exit(0),
    _ => {}
  }
}

fn update_label(found: Option<&str>, current: &str) -> String {
  match found {
    Some(version) => format!("Install update (v{version})"),
    None => format!("Up to date (v{current})"),
  }
}

pub fn set_update(app: &AppHandle, found: Option<&str>) {
  if let Some(state) = app.try_state::<TrayState<tauri::Wry>>() {
    let _ = state.update.set_text(update_label(found, &app.package_info().version.to_string()));
    let _ = state.update.set_enabled(found.is_some());
  }
}

#[cfg(test)]
mod tests {
  use super::update_label;

  #[test]
  fn update_label_follows_state() {
    assert_eq!(update_label(None, "1.2.3"), "Up to date (v1.2.3)");
    assert_eq!(update_label(Some("1.3.0"), "1.2.3"), "Install update (v1.3.0)");
  }
}

/// Called by the webview whenever the Pomodoro store's visible state changes.
#[tauri::command]
pub async fn update_tray_pomodoro<R: Runtime>(app: AppHandle<R>, view: PomodoroView) -> Result<(), String> {
  let state = app.state::<TrayState<R>>();
  state.tray.set_tooltip(Some(&view.tooltip)).map_err(|e| e.to_string())
}
