//! WebView2-only parts of the Portal: page snapshots and shortcut forwarding.

use std::sync::mpsc::{self, Receiver, Sender};

use tauri::{Emitter, EventTarget, Manager, Runtime, Webview};
use webview2_com::Microsoft::Web::WebView2::Win32::{
  ICoreWebView2Controller, ICoreWebView2Environment, ICoreWebView2Environment8, ICoreWebView2_19, ICoreWebView2_8, COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_JPEG, COREWEBVIEW2_KEY_EVENT_KIND,
  COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN, COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
  COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL, COREWEBVIEW2_PERMISSION_KIND_GEOLOCATION,
  COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
  COREWEBVIEW2_PERMISSION_STATE_ALLOW, COREWEBVIEW2_PHYSICAL_KEY_STATUS, COREWEBVIEW2_PROCESS_KIND_GPU,
};
use webview2_com::{
  AcceleratorKeyPressedEventHandler, CapturePreviewCompletedHandler, IsDocumentPlayingAudioChangedEventHandler,
  PermissionRequestedEventHandler,
};
use windows::core::Interface;
use windows::Win32::Foundation::{CloseHandle, HGLOBAL};
use windows::Win32::System::Com::StructuredStorage::CreateStreamOnHGlobal;
use windows::Win32::System::Com::{IStream, STREAM_SEEK_SET};
use windows::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyState, VIRTUAL_KEY, VK_CONTROL, VK_MENU, VK_SHIFT};

use super::shortcuts::shortcut_for;
use super::{MAIN, SHORTCUT_EVENT};

pub type Snapshot = Result<Vec<u8>, String>;

/// Starts a JPEG capture of what the webview is showing. The receiver gets
/// the image, or an error, once WebView2 has encoded it.
pub fn capture<R: Runtime>(webview: &Webview<R>) -> Result<Receiver<Snapshot>, String> {
  let (tx, rx) = mpsc::channel();
  webview
    .with_webview(move |platform| {
      let failed = tx.clone();
      if let Err(err) = unsafe { start_capture(&platform.controller(), tx) } {
        let _ = failed.send(Err(err.message()));
      }
    })
    .map_err(|e| e.to_string())?;
  Ok(rx)
}

unsafe fn start_capture(controller: &ICoreWebView2Controller, tx: Sender<Snapshot>) -> windows::core::Result<()> {
  let core = controller.CoreWebView2()?;
  let stream = CreateStreamOnHGlobal(HGLOBAL::default(), true)?;
  let output = stream.clone();
  let handler = CapturePreviewCompletedHandler::create(Box::new(move |result| {
    let _ = tx.send(result.and_then(|()| read_stream(&output)).map_err(|e| e.message()));
    Ok(())
  }));
  core.CapturePreview(COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_JPEG, &stream, &handler)
}

unsafe fn read_stream(stream: &IStream) -> windows::core::Result<Vec<u8>> {
  stream.Seek(0, STREAM_SEEK_SET, None)?;
  let mut bytes = Vec::new();
  let mut chunk = [0u8; 64 * 1024];
  loop {
    let mut read = 0u32;
    stream.Read(chunk.as_mut_ptr().cast(), chunk.len() as u32, Some(&mut read)).ok()?;
    if read == 0 {
      return Ok(bytes);
    }
    bytes.extend_from_slice(&chunk[..read as usize]);
  }
}

/// Asks WebView2 to trim what an off-screen page holds in memory: renderer
/// caches, decoded images and GPU tiles. Sockets, timers and scripts keep
/// running, so a message app still receives messages and its unread count
/// stays current; only the caches go. The page is put back to `Normal` before
/// it is shown again, and rebuilds them as it paints.
///
/// Needs WebView2 runtime 114 or newer (`ICoreWebView2_19`). On older runtimes
/// the cast fails and the page simply stays at its normal level.
pub fn set_memory_saving<R: Runtime>(webview: &Webview<R>, saving: bool) -> Result<(), String> {
  let level = if saving {
    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
  } else {
    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
  };
  webview
    .with_webview(move |platform| unsafe {
      let Ok(core) = platform.controller().CoreWebView2() else { return };
      let Ok(core) = core.cast::<ICoreWebView2_19>() else { return };
      // A low memory target evicts media buffers, which stalls background playback every few minutes (issue 171).
      let mut playing = windows::core::BOOL::default();
      if saving && core.IsDocumentPlayingAudio(&mut playing).is_ok() && playing.as_bool() {
        return;
      }
      if let Err(err) = core.SetMemoryUsageTargetLevel(level) {
        log::warn!("[portal] could not set the memory level: {err}");
      }
    })
    .map_err(|e| e.to_string())
}

pub fn restart_gpu<R: Runtime>(webview: &Webview<R>) -> Result<(), String> {
  webview
    .with_webview(move |platform| unsafe {
      if let Err(err) = end_gpu(&platform.environment()) {
        log::warn!("[webview] could not restart the GPU process: {err}");
      }
    })
    .map_err(|e| e.to_string())
}

unsafe fn end_gpu(environment: &ICoreWebView2Environment) -> windows::core::Result<()> {
  let list = environment.cast::<ICoreWebView2Environment8>()?.GetProcessInfos()?;
  let mut count = 0;
  list.Count(&mut count)?;
  for index in 0..count {
    let info = list.GetValueAtIndex(index)?;
    let (mut kind, mut id) = (Default::default(), 0);
    info.Kind(&mut kind)?;
    info.ProcessId(&mut id)?;
    if kind == COREWEBVIEW2_PROCESS_KIND_GPU {
      let process = OpenProcess(PROCESS_TERMINATE, false, id as u32)?;
      let ended = TerminateProcess(process, 0);
      let _ = CloseHandle(process);
      return ended;
    }
  }
  Ok(())
}

fn held(key: VIRTUAL_KEY) -> bool {
  unsafe { GetKeyState(i32::from(key.0)) < 0 }
}

/// Calls `on_change` on the main thread whenever the page starts or stops playing audio.
pub fn watch_audio<R: Runtime>(webview: &Webview<R>, on_change: impl Fn(bool) + Send + 'static) -> Result<(), String> {
  webview
    .with_webview(move |platform| unsafe {
      let Ok(core) = platform.controller().CoreWebView2() else { return };
      let Ok(core) = core.cast::<ICoreWebView2_8>() else { return };
      let handler = IsDocumentPlayingAudioChangedEventHandler::create(Box::new(move |sender, _| {
        let mut playing = windows::core::BOOL::default();
        if let Some(sender) = sender.and_then(|s| s.cast::<ICoreWebView2_8>().ok()) {
          if sender.IsDocumentPlayingAudio(&mut playing).is_ok() {
            on_change(playing.as_bool());
          }
        }
        Ok(())
      }));
      let mut token = 0i64;
      if let Err(err) = core.add_IsDocumentPlayingAudioChanged(&handler, &mut token) {
        log::warn!("[portal] could not watch audio: {err}");
      }
    })
    .map_err(|e| e.to_string())
}

/// Keys pressed inside an app page never reach the main webview, so the
/// Portal's tab shortcuts are caught here, before the page sees them, and sent
/// to the view.
pub fn forward_shortcuts<R: Runtime>(webview: &Webview<R>) -> Result<(), String> {
  let app = webview.app_handle().clone();
  webview
    .with_webview(move |platform| unsafe {
      let handler = AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()) };
        let mut kind = COREWEBVIEW2_KEY_EVENT_KIND::default();
        args.KeyEventKind(&mut kind)?;
        if kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN && kind != COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN {
          return Ok(());
        }
        let mut status = COREWEBVIEW2_PHYSICAL_KEY_STATUS::default();
        args.PhysicalKeyStatus(&mut status)?;
        let key = match (status.ScanCode, status.IsExtendedKey.as_bool()) {
          (0x1C, _) => 0x1C,
          (code, true) => 0xE000 | code,
          (code, false) => code,
        };
        let Some(shortcut) = shortcut_for(key, held(VK_CONTROL), held(VK_SHIFT), held(VK_MENU)) else {
          return Ok(());
        };
        // Handled even when repeating, so the page never acts on it (Ctrl+R
        // would reload the page without the loading skeleton).
        args.SetHandled(true)?;
        if !status.WasKeyDown.as_bool() {
          let _ = app.emit_to(EventTarget::webview(MAIN), SHORTCUT_EVENT, shortcut);
        }
        Ok(())
      }));
      let mut token = 0i64;
      if let Err(err) = platform.controller().add_AcceleratorKeyPressed(&handler, &mut token) {
        log::warn!("[portal] could not forward shortcuts: {err}");
      }
    })
    .map_err(|e| e.to_string())
}

/// Answers location and microphone requests from Luna's own pages without
/// WebView2's own prompt, which opens in the window's top-left corner in the
/// system theme. Location is asked for in a themed dialog first
/// (WeatherPage.tsx); the microphone only starts on its button (voice.ts).
pub fn allow_own_requests<R: Runtime>(webview: &Webview<R>) -> Result<(), String> {
  webview
    .with_webview(move |platform| unsafe {
      let Ok(core) = platform.controller().CoreWebView2() else { return };
      let handler = PermissionRequestedEventHandler::create(Box::new(|_, args| {
        let Some(args) = args else { return Ok(()) };
        let mut kind = Default::default();
        args.PermissionKind(&mut kind)?;
        if kind == COREWEBVIEW2_PERMISSION_KIND_GEOLOCATION || kind == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE {
          args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
        }
        Ok(())
      }));
      let mut token = 0i64;
      if let Err(err) = core.add_PermissionRequested(&handler, &mut token) {
        log::warn!("[webview] could not answer permission requests: {err}");
      }
    })
    .map_err(|e| e.to_string())
}
