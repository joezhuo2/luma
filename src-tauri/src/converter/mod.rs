pub mod config;
pub mod formats;

#[cfg(windows)]
pub mod archive;
#[cfg(windows)]
pub mod commands;
#[cfg(windows)]
pub mod convert;
#[cfg(windows)]
mod dropcatch;
#[cfg(windows)]
pub mod entry;
#[cfg(windows)]
mod hook;
#[cfg(windows)]
pub mod import;
#[cfg(windows)]
pub mod markdown;
#[cfg(windows)]
pub mod ocr;
#[cfg(windows)]
pub mod pdfmerge;
#[cfg(windows)]
mod queue;
#[cfg(windows)]
pub mod sys;
#[cfg(windows)]
pub mod tools;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::AppHandle;

use config::{Config, Preset};

const SETTINGS_KEY: &str = "converter";
const BACKUP_KEY: &str = "converter.bak";

static ACTIVE: AtomicBool = AtomicBool::new(false);

pub fn init(app: &AppHandle) {
  #[cfg(windows)]
  {
    use tauri::Manager;
    if let Ok(dir) = app.path().app_data_dir() {
      config::set_dir(dir.join("converter"));
    }
    load_config(app);
    queue::spawn(app.clone());
  }
  #[cfg(not(windows))]
  let _ = app;
}

pub fn is_active() -> bool {
  ACTIVE.load(Ordering::SeqCst)
}

pub fn activate(app: &AppHandle, active: bool) {
  #[cfg(windows)]
  {
    let _apply = entry::serial();
    ACTIVE.store(active, Ordering::SeqCst);
    if active {
      entry::apply(&load_config(app));
      let held = entry::take_held();
      if !held.is_empty() {
        deliver_files(held);
      }
    } else {
      entry::remove();
    }
  }
  #[cfg(not(windows))]
  let _ = (app, active);
}

pub(crate) fn shutdown() {
  #[cfg(windows)]
  queue::shutdown();
}

pub fn deliver_files(paths: Vec<PathBuf>) {
  crate::taskbar::link::give_files(paths.iter().map(|p| p.to_string_lossy().into_owned()).collect());
}

pub fn start_preset(paths: Vec<PathBuf>, preset: Preset) {
  #[cfg(windows)]
  {
    let (files, category, _) = commands::pick(paths);
    if category.is_some_and(|c| preset.matches(c)) {
      queue::start(files, preset);
    }
  }
  #[cfg(not(windows))]
  let _ = (paths, preset);
}

pub(crate) fn load_config(app: &AppHandle) -> Config {
  let config = match crate::settings::get(app, SETTINGS_KEY) {
    Some(value) => serde_json::from_value(value.clone()).unwrap_or_else(|err| {
      log::warn!("[converter] the saved config is unreadable, using the defaults: {err}");
      let config = Config::default();
      match crate::settings::set(app, BACKUP_KEY, value) {
        Ok(()) => {
          if let Err(err) = save_config(app, &config) {
            log::warn!("[converter] could not save the config: {err}");
          }
        }
        Err(err) => log::warn!("[converter] could not back up the config: {err}"),
      }
      config
    }),
    None => {
      let config = imported().unwrap_or_default();
      if let Err(err) = save_config(app, &config) {
        log::warn!("[converter] could not save the config: {err}");
      }
      config
    }
  };
  config::set_whisper_model(&config.whisper_model);
  config
}

pub(crate) fn save_config(app: &AppHandle, config: &Config) -> Result<(), String> {
  let value = serde_json::to_value(config).map_err(|e| e.to_string())?;
  crate::settings::set(app, SETTINGS_KEY, value)?;
  config::set_whisper_model(&config.whisper_model);
  Ok(())
}

pub(crate) fn check_presets(presets: &[Preset]) -> Result<(), String> {
  for (i, preset) in presets.iter().enumerate() {
    config::import_presets(&config::export_presets(std::slice::from_ref(preset)))
      .map_err(|e| e.replacen("Preset 1:", &format!("Preset {}:", i + 1), 1))?;
  }
  Ok(())
}

fn imported() -> Option<Config> {
  let path = PathBuf::from(std::env::var_os("APPDATA")?).join("crystal-converter").join("config.json");
  let mut config: Config = serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()?;
  config.presets.retain(|preset| check_presets(std::slice::from_ref(preset)).is_ok());
  Some(config)
}

#[cfg(not(windows))]
pub mod commands {
  const NEEDS_WINDOWS: &str = "The converter needs Windows.";

  #[tauri::command]
  pub async fn converter_config() -> Result<(), String> {
    Err(NEEDS_WINDOWS.into())
  }

  #[tauri::command]
  pub async fn converter_set_config() -> Result<(), String> {
    Err(NEEDS_WINDOWS.into())
  }

  #[tauri::command]
  pub async fn converter_presets_export() -> Result<(), String> {
    Err(NEEDS_WINDOWS.into())
  }

  #[tauri::command]
  pub async fn converter_presets_import() -> Result<(), String> {
    Err(NEEDS_WINDOWS.into())
  }

  #[tauri::command]
  pub async fn converter_restore_presets() -> Result<(), String> {
    Err(NEEDS_WINDOWS.into())
  }

  #[tauri::command]
  pub async fn converter_tools() -> Result<(), String> {
    Err(NEEDS_WINDOWS.into())
  }

  #[tauri::command]
  pub async fn converter_install_tool() -> Result<(), String> {
    Err(NEEDS_WINDOWS.into())
  }
}

#[cfg(test)]
mod tests {
  use super::check_presets;
  use super::config::Preset;

  #[test]
  fn checks_each_preset_without_the_import_cap() {
    let good = Preset::default();
    assert!(check_presets(&vec![good.clone(); 60]).is_ok());
    let bad = Preset { name: String::new(), ..Preset::default() };
    let err = check_presets(&[good.clone(), good, bad]).unwrap_err();
    assert!(err.starts_with("Preset 3:"), "{err}");
  }
}
