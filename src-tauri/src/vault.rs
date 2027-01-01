//! Native Obsidian vault access for the desktop app.
//!
//! The webview gets no filesystem plugin and no fs permissions. Every vault
//! read and write goes through the commands below, which only ever touch `.md`
//! files under the root the user picked with the native folder dialog. That
//! root is persisted as `vaultPath` in `settings.json` (see settings.rs).
//!
//! Parsing, search, and quick-add formatting stay in TypeScript
//! (src/lib/obsidian/vaultCore.ts) so the web and desktop builds share one
//! implementation; this module is deliberately just bytes, paths, and events.

mod paths;
mod files;

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{new_debouncer, DebounceEventResult, Debouncer};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime, Window};

use paths::{ErrorCode, VaultError, check_root, clean_relative, is_ignored, is_note, join_inside, relative, without_verbatim_prefix};
use files::{MAX_BINARY_BYTES, MoveResult, VaultEntry, VaultFile, WriteResult, import_file, list_notes, move_path, read_binary, read_note, restore_path, trash_path, write_binary, write_note};

/// Emitted with a [`VaultChange`] when notes change on disk.
pub const CHANGED_EVENT: &str = "vault://changed";

/// Key in `settings.json`.
const SETTINGS_KEY: &str = "vaultPath";

/// Obsidian writes a note several times per save; collapse those into one event.
const DEBOUNCE: Duration = Duration::from_millis(250);

/// Vault-relative path worth telling the webview about: a note, or an
/// extension-less path that is probably a folder being renamed or removed.
fn changed_path(root: &Path, abs: &Path) -> Option<String> {
  let rel = relative(root, abs)?;
  if rel.split('/').any(is_ignored) {
    return None;
  }
  (is_note(&rel) || abs.extension().is_none()).then_some(rel)
}

/* ------------------------------------------------------------------ *
 * App state and watcher
 * ------------------------------------------------------------------ */

#[derive(Default)]
pub struct VaultState {
  /// The folder as picked, used for display and settings.
  picked: Mutex<Option<PathBuf>>,
  watcher: Mutex<Option<Debouncer<RecommendedWatcher>>>,
  /// Set from the watcher thread when it can no longer be trusted (the root
  /// vanished or the backend errored); the next command replaces it.
  stale: AtomicBool,
}

/// Mirrors `VaultStatus` in src/lib/native/vaultNative.ts.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultStatus {
  path: Option<String>,
  available: bool,
  watching: bool,
  error: Option<VaultError>,
}

/// Payload of [`CHANGED_EVENT`].
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct VaultChange {
  paths: Vec<String>,
  root_missing: bool,
}

fn start_watcher<R: Runtime>(
  app: &AppHandle<R>,
  root: &Path,
) -> Result<Debouncer<RecommendedWatcher>, String> {
  let handle = app.clone();
  let watched = root.to_path_buf();

  let mut debouncer = new_debouncer(DEBOUNCE, move |result: DebounceEventResult| {
    let state = handle.state::<VaultState>();
    let events = match result {
      Ok(events) => events,
      Err(err) => {
        log::warn!("[vault] watcher error: {err:?}");
        state.stale.store(true, Ordering::SeqCst);
        Vec::new()
      }
    };

    let paths: BTreeSet<String> =
      events.iter().filter_map(|event| changed_path(&watched, &event.path)).collect();
    let root_missing = !watched.is_dir();
    if root_missing {
      state.stale.store(true, Ordering::SeqCst);
    }

    if !paths.is_empty() || root_missing {
      let change = VaultChange { paths: paths.into_iter().collect(), root_missing };
      let _ = handle.emit(CHANGED_EVENT, change);
    }
  })
  .map_err(|e| e.to_string())?;

  debouncer.watcher().watch(root, RecursiveMode::Recursive).map_err(|e| e.to_string())?;
  Ok(debouncer)
}

/// Start the watcher if none is running or the running one went stale. A
/// failure is logged, not returned: reads still work without live updates.
fn ensure_watching<R: Runtime>(app: &AppHandle<R>, root: &Path) {
  let state = app.state::<VaultState>();
  let mut watcher = state.watcher.lock().unwrap();
  if watcher.is_some() && !state.stale.swap(false, Ordering::SeqCst) {
    return;
  }
  *watcher = None;
  state.stale.store(false, Ordering::SeqCst);
  match start_watcher(app, root) {
    Ok(debouncer) => *watcher = Some(debouncer),
    Err(err) => log::warn!("[vault] could not watch {}: {err}", root.display()),
  }
}

/// The canonical vault root, or why there is none. Also revives the watcher,
/// so a vault folder that comes back (a drive plugged in again) goes live.
fn active_root<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, VaultError> {
  let picked = app.state::<VaultState>().picked.lock().unwrap().clone();
  let picked = picked.ok_or_else(|| {
    VaultError::new(ErrorCode::NotConfigured, "Choose your Obsidian vault folder to open the Archive")
  })?;
  let root = check_root(&picked)?;
  ensure_watching(app, &root);
  Ok(root)
}

fn status<R: Runtime>(app: &AppHandle<R>) -> VaultStatus {
  let result = active_root(app);
  let state = app.state::<VaultState>();
  let path = state.picked.lock().unwrap().as_ref().map(|p| p.display().to_string());
  let watching = state.watcher.lock().unwrap().is_some() && !state.stale.load(Ordering::SeqCst);
  VaultStatus { path, available: result.is_ok(), watching: result.is_ok() && watching, error: result.err() }
}

/// Run blocking filesystem work off the async runtime's worker threads.
async fn blocking<T, F>(work: F) -> Result<T, VaultError>
where
  T: Send + 'static,
  F: FnOnce() -> Result<T, VaultError> + Send + 'static,
{
  tauri::async_runtime::spawn_blocking(work)
    .await
    .map_err(|err| VaultError::new(ErrorCode::Io, err.to_string()))?
}

/// Load the saved vault at startup. Never fails: a missing folder is reported
/// to the webview through [`get_vault_status`] instead.
pub fn init<R: Runtime>(app: &AppHandle<R>) {
  let Some(saved) = crate::settings::get_string(app, SETTINGS_KEY) else { return };
  *app.state::<VaultState>().picked.lock().unwrap() = Some(PathBuf::from(&saved));
  if let Err(err) = active_root(app) {
    log::warn!("[vault] {}", err.message);
  }
}

#[tauri::command]
pub async fn get_vault_status<R: Runtime>(app: AppHandle<R>) -> VaultStatus {
  status(&app)
}

/// Show the native folder picker and switch to the chosen vault. Resolves to
/// `None` when the dialog is cancelled.
#[tauri::command]
pub async fn pick_vault<R: Runtime>(
  app: AppHandle<R>,
  // Window, not WebviewWindow: the latter fails to extract once the Portal tab
  // has added child webviews to the main window.
  window: Window<R>,
) -> Result<Option<VaultStatus>, VaultError> {
  use tauri_plugin_dialog::DialogExt;

  let current = app.state::<VaultState>().picked.lock().unwrap().clone();
  let dialog = app.clone();
  let picked = blocking(move || {
    let mut builder = dialog.dialog().file().set_title("Choose your Obsidian vault").set_parent(&window);
    if let Some(dir) = current.filter(|dir| dir.is_dir()) {
      builder = builder.set_directory(dir);
    }
    Ok(builder.blocking_pick_folder())
  })
  .await?;

  let Some(picked) = picked else { return Ok(None) };
  let picked = picked
    .into_path()
    .map_err(|err| VaultError::new(ErrorCode::InvalidPath, err.to_string()))?;
  check_root(&picked)?;

  crate::settings::set(&app, SETTINGS_KEY, picked.display().to_string().into())
    .map_err(|err| VaultError::new(ErrorCode::Io, format!("Could not save the vault folder: {err}")))?;

  let state = app.state::<VaultState>();
  *state.picked.lock().unwrap() = Some(picked);
  state.stale.store(true, Ordering::SeqCst);
  Ok(Some(status(&app)))
}

/// Every note in the vault with its mtime and size, sorted by path.
#[tauri::command]
pub async fn list_vault<R: Runtime>(app: AppHandle<R>) -> Result<Vec<VaultEntry>, VaultError> {
  let root = active_root(&app)?;
  blocking(move || list_notes(&root)).await
}

#[tauri::command]
pub async fn read_vault_file<R: Runtime>(app: AppHandle<R>, path: String) -> Result<VaultFile, VaultError> {
  let root = active_root(&app)?;
  blocking(move || read_note(&root, &path)).await
}

#[tauri::command]
pub async fn write_vault_file<R: Runtime>(
  app: AppHandle<R>,
  path: String,
  content: String,
  expected_mtime: Option<f64>,
) -> Result<WriteResult, VaultError> {
  let root = active_root(&app)?;
  blocking(move || write_note(&root, &path, &content, expected_mtime)).await
}

#[tauri::command]
pub async fn read_vault_binary<R: Runtime>(
  app: AppHandle<R>,
  path: String,
) -> Result<tauri::ipc::Response, VaultError> {
  let root = active_root(&app)?;
  blocking(move || read_binary(&root, &path).map(tauri::ipc::Response::new)).await
}

#[tauri::command]
pub async fn import_vault_file<R: Runtime>(
  app: AppHandle<R>,
  source: String,
  path: String,
) -> Result<WriteResult, VaultError> {
  let root = active_root(&app)?;
  blocking(move || import_file(&root, Path::new(&source), &path)).await
}

#[tauri::command]
pub async fn write_vault_binary<R: Runtime>(
  app: AppHandle<R>,
  path: String,
  data: String,
  overwrite: bool,
) -> Result<WriteResult, VaultError> {
  let root = active_root(&app)?;
  blocking(move || {
    if data.len() as u64 > MAX_BINARY_BYTES / 3 * 4 + 4 {
      return Err(VaultError::new(ErrorCode::Io, "File is too large to save"));
    }
    let bytes = BASE64
      .decode(data)
      .map_err(|err| VaultError::new(ErrorCode::Io, format!("invalid data: {err}")))?;
    write_binary(&root, &path, &bytes, overwrite)
  })
  .await
}

#[tauri::command]
pub async fn move_vault_path<R: Runtime>(
  app: AppHandle<R>,
  from: String,
  to: String,
) -> Result<MoveResult, VaultError> {
  let root = active_root(&app)?;
  blocking(move || move_path(&root, &from, &to)).await
}

#[tauri::command]
pub async fn trash_vault_path<R: Runtime>(app: AppHandle<R>, path: String) -> Result<MoveResult, VaultError> {
  let root = active_root(&app)?;
  blocking(move || trash_path(&root, &path)).await
}

#[tauri::command]
pub async fn restore_vault_path<R: Runtime>(
  app: AppHandle<R>,
  trash_path: String,
  to: String,
) -> Result<MoveResult, VaultError> {
  let root = active_root(&app)?;
  blocking(move || restore_path(&root, &trash_path, &to)).await
}

/// Open a folder inside the vault in the system file manager, or show a file selected in its folder.
#[tauri::command]
pub async fn reveal_vault_path<R: Runtime>(app: AppHandle<R>, path: String) -> Result<(), VaultError> {
  use tauri_plugin_opener::OpenerExt;
  let root = active_root(&app)?;
  let rel = clean_relative(&path)?;
  let abs = join_inside(&root, &rel)?;
  let opened = if abs.is_dir() {
    app.opener().open_path(without_verbatim_prefix(&abs), None::<&str>)
  } else if abs.is_file() {
    app.opener().reveal_item_in_dir(&abs)
  } else {
    return Err(VaultError::new(ErrorCode::NotFound, format!("Not found: {rel}")));
  };
  opened.map_err(|err| VaultError::new(ErrorCode::Io, format!("Could not open {rel}: {err}")))
}

/// Restart the file watcher, e.g. after the webview notices events stopped.
#[tauri::command]
pub async fn watch_vault<R: Runtime>(app: AppHandle<R>) -> Result<VaultStatus, VaultError> {
  app.state::<VaultState>().stale.store(true, Ordering::SeqCst);
  active_root(&app)?;
  Ok(status(&app))
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn filters_watcher_paths() {
    let root = Path::new("/vault");
    assert_eq!(changed_path(root, Path::new("/vault/a/b.md")), Some("a/b.md".into()));
    assert_eq!(changed_path(root, Path::new("/vault/Projects")), Some("Projects".into()));
    assert_eq!(changed_path(root, Path::new("/vault/img.png")), None);
    assert_eq!(changed_path(root, Path::new("/vault/.obsidian/workspace.json")), None);
    assert_eq!(changed_path(root, Path::new("/vault/.Inbox.md.crystal-tmp")), None);
    assert_eq!(changed_path(root, Path::new("/vault")), None);
  }
}
