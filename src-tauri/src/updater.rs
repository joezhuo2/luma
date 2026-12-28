//! Settings → Install & update → Check for updates.
//!
//! `tauri-plugin-updater` reads `latest.json` from the newest GitHub release
//! (the endpoint and public key live in tauri.conf.json), checks the
//! installer's minisign signature against that key, and runs the NSIS setup in
//! passive mode. `npm run build:release` signs the installer and writes the
//! `latest.json` to attach to the release (scripts/updater-manifest.mjs).
//!
//! The webview gets no updater permission of its own: these commands are the
//! whole surface. Install runs only the update the check found and reinstall
//! only the running version, so nothing from the page picks what gets run.

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Update, UpdaterBuilder, UpdaterExt};

use crate::installer::OWNER_REPO;

const UPDATE_EVENT: &str = "installer://update";
/// One progress event per chunk this size, as for installer downloads.
const PROGRESS_STEP: u64 = 1024 * 1024;

/// The update the last check found, kept so install runs exactly that one.
#[derive(Default)]
pub struct UpdaterState {
  pending: Mutex<Option<Update>>,
  /// The verified installer for `pending`, fetched ahead so the restart does not wait on it.
  downloaded: Mutex<Option<Vec<u8>>>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
  version: String,
  current_version: String,
  notes: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct UpdateEvent {
  received: u64,
  total: u64,
  /// True once the download is verified and the installer is about to start.
  installing: bool,
}

// The plugin's own exit hook only tidies windows and the tray. The sidecar,
// shells and agents are child processes the installer would find holding
// files open, so they go first, the same as on a normal quit. The hook
// travels with the `Update`, so it is set where the update is found.
fn builder(app: &AppHandle) -> UpdaterBuilder {
  app.updater_builder().on_before_exit({
    let app = app.clone();
    move || {
      crate::stop_children(&app);
      app.cleanup_before_exit();
    }
  })
}

/// Asks the release endpoint for a newer version. Null when up to date.
#[tauri::command]
pub async fn update_check(app: AppHandle, state: State<'_, UpdaterState>) -> Result<Option<UpdateInfo>, String> {
  let update = builder(&app)
    .build()
    .map_err(|e| e.to_string())?
    .check()
    .await
    .map_err(|err| format!("Could not check for updates: {err}"))?;
  let info = update.as_ref().map(|update| UpdateInfo {
    version: update.version.clone(),
    current_version: update.current_version.clone(),
    notes: update.body.clone().filter(|body| !body.trim().is_empty()),
  });
  crate::tray::set_update(&app, info.as_ref().map(|info| info.version.as_str()));
  let mut pending = state.pending.lock().unwrap_or_else(|e| e.into_inner());
  let same = matches!((pending.as_ref(), update.as_ref()), (Some(a), Some(b)) if a.version == b.version);
  if !same {
    state.downloaded.lock().unwrap_or_else(|e| e.into_inner()).take();
  }
  *pending = update;
  Ok(info)
}

async fn download(app: &AppHandle, update: &Update) -> Result<Vec<u8>, String> {
  let mut received: u64 = 0;
  let mut announced: u64 = 0;
  update
    .download(
      |chunk, total| {
        received += chunk as u64;
        if received - announced < PROGRESS_STEP {
          return;
        }
        announced = received;
        let _ = app.emit(UPDATE_EVENT, UpdateEvent { received, total: total.unwrap_or(0), installing: false });
      },
      || {},
    )
    .await
    .map_err(|err| format!("Could not download the update: {err}"))
}

fn pending_update(state: &UpdaterState) -> Result<Update, String> {
  state
    .pending
    .lock()
    .unwrap_or_else(|e| e.into_inner())
    .clone()
    .ok_or_else(|| "No update is waiting. Check for updates first.".to_string())
}

/// Downloads and verifies the update found by `update_check` and keeps it,
/// so `update_install` can start the installer at once.
#[tauri::command]
pub async fn update_download(app: AppHandle, state: State<'_, UpdaterState>) -> Result<(), String> {
  let update = pending_update(&state)?;
  if state.downloaded.lock().unwrap_or_else(|e| e.into_inner()).is_some() {
    return Ok(());
  }
  let bytes = download(&app, &update).await?;
  *state.downloaded.lock().unwrap_or_else(|e| e.into_inner()) = Some(bytes);
  Ok(())
}

/// Downloads and verifies the update found by `update_check`, then starts the
/// installer. On Windows the app exits as the installer starts, so a success
/// never returns; progress arrives as `installer://update`.
#[tauri::command]
pub async fn update_install(app: AppHandle, state: State<'_, UpdaterState>) -> Result<(), String> {
  let update = pending_update(&state)?;
  let ready = state.downloaded.lock().unwrap_or_else(|e| e.into_inner()).take();
  let bytes = match ready {
    Some(bytes) => bytes,
    None => download(&app, &update).await?,
  };
  state.pending.lock().unwrap_or_else(|e| e.into_inner()).take();
  start(&app, &update, bytes)
}

fn start(app: &AppHandle, update: &Update, bytes: Vec<u8>) -> Result<(), String> {
  let received = bytes.len() as u64;
  let _ = app.emit(UPDATE_EVENT, UpdateEvent { received, total: received, installing: true });
  update.install(bytes).map_err(|err| format!("Could not start the installer: {err}"))
}

fn manifest_of(version: &str) -> String {
  format!("https://github.com/{OWNER_REPO}/releases/download/v{version}/latest.json")
}

/// Downloads, verifies and installs the running version again, which puts back
/// missing or damaged program files.
#[tauri::command]
pub async fn update_reinstall(app: AppHandle) -> Result<(), String> {
  let version = app.package_info().version.to_string();
  let endpoint = manifest_of(&version).parse().map_err(|_| "The release link is not valid".to_string())?;
  let update = builder(&app)
    .endpoints(vec![endpoint])
    .map_err(|e| e.to_string())?
    .version_comparator(|current, release| release.version == current)
    .build()
    .map_err(|e| e.to_string())?
    .check()
    .await
    .map_err(|err| format!("Could not get v{version}: {err}"))?
    .ok_or_else(|| format!("GitHub has no installer for v{version}"))?;
  let bytes = download(&app, &update).await?;
  start(&app, &update, bytes)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn reinstall_asks_for_the_release_of_the_running_version() {
    assert_eq!(manifest_of("0.23.6"), "https://github.com/joezhuo2/luna/releases/download/v0.23.6/latest.json");
  }
}
