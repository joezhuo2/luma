//! The one box: a small window over whichever app is in front, opened by its
//! own global hotkey (src/components/CommandBox.tsx). It only collects text or
//! speech and shows the outcome; the main webview files the entry or answers
//! the question, so the main window stays hidden.

use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindowBuilder, WindowEvent};

const LABEL: &str = "command";

/// Shows the box, or hides it when it is already up.
pub fn toggle<R: Runtime>(app: &AppHandle<R>) {
  if let Some(window) = app.get_webview_window(LABEL) {
    if window.is_visible().unwrap_or(false) {
      let _ = window.hide();
    } else {
      let _ = window.center();
      let _ = window.show();
      let _ = window.set_focus();
    }
    return;
  }

  // Built off the main thread: creating a window inside an event handler
  // deadlocks on Windows.
  let app = app.clone();
  std::thread::spawn(move || {
    let built = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("lite.html".into()))
      .title("Luma box")
      .additional_browser_args(crate::window::MAIN_BROWSER_ARGS)
      .inner_size(704.0, 196.0)
      .resizable(false)
      .decorations(false)
      .transparent(true)
      .shadow(false)
      .always_on_top(true)
      .skip_taskbar(true)
      .center()
      .focused(true)
      .build();
    match built {
      Ok(window) => {
        crate::portal::allow_own_requests(&app, LABEL);
        let handle = window.clone();
        window.on_window_event(move |event| {
          if let WindowEvent::Focused(false) = event {
            let _ = handle.hide();
          }
        });
      }
      Err(err) => log::warn!("[command] could not open the command box: {err}"),
    }
  });
}
