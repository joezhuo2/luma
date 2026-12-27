use std::path::Path;

const EXTENSION: &str = "fcoeoabgfenejglbffodgkkbkcdhcgfn";

fn profile_with_claude(data: &Path) -> Option<String> {
  let state: serde_json::Value = serde_json::from_slice(&std::fs::read(data.join("Local State")).ok()?).ok()?;
  let has = |name: &str| data.join(name).join("Extensions").join(EXTENSION).is_dir();
  let last = state["profile"]["last_used"].as_str().unwrap_or("Default");
  if has(last) {
    return Some(last.to_string());
  }
  state["profile"]["info_cache"].as_object()?.keys().find(|name| has(name)).cloned()
}

#[cfg(windows)]
mod windows {
  use std::path::PathBuf;
  use std::time::{Duration, Instant};
  use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};

  const WAIT: Duration = Duration::from_secs(20);
  const SETTLE: Duration = Duration::from_secs(1);

  fn connected() -> bool {
    std::fs::read_dir(r"\\.\pipe\").is_ok_and(|pipes| pipes.flatten().any(|p| p.file_name().to_string_lossy().starts_with("claude-mcp-browser-bridge-")))
  }

  fn program() -> Option<PathBuf> {
    [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE].into_iter().find_map(|root| {
      let key = winreg::RegKey::predef(root).open_subkey(r"Software\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe").ok()?;
      let path = PathBuf::from(key.get_value::<String, _>("").ok()?.trim_matches('"'));
      path.is_file().then_some(path)
    })
  }

  pub fn open() -> Result<bool, String> {
    if connected() {
      return Ok(true);
    }
    let mut command = std::process::Command::new(program().ok_or("Google Chrome was not found on this PC")?);
    let data = std::env::var_os("LOCALAPPDATA").map(|dir| PathBuf::from(dir).join(r"Google\Chrome\User Data"));
    if let Some(profile) = data.and_then(|dir| super::profile_with_claude(&dir)) {
      command.arg(format!("--profile-directory={profile}"));
    }
    command.spawn().map_err(|e| format!("Chrome did not start: {e}"))?;
    let end = Instant::now() + WAIT;
    while Instant::now() < end {
      std::thread::sleep(Duration::from_millis(300));
      if connected() {
        std::thread::sleep(SETTLE);
        return Ok(true);
      }
    }
    Ok(false)
  }

  #[cfg(test)]
  mod tests {
    #[test]
    fn finds_chrome_and_reads_the_pipes() {
      assert!(std::fs::read_dir(r"\\.\pipe\").unwrap().flatten().next().is_some());
      if let Some(path) = super::program() {
        assert!(path.ends_with("chrome.exe"));
      }
    }
  }
}

#[tauri::command]
pub async fn open_chrome() -> Result<bool, String> {
  #[cfg(windows)]
  return tauri::async_runtime::spawn_blocking(windows::open).await.map_err(|e| e.to_string())?;
  #[cfg(not(windows))]
  Err("Open Chrome yourself, then press Run today again".to_string())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn picks_a_profile_that_has_the_claude_extension() {
    let dir = tempfile::tempdir().unwrap();
    let data = dir.path();
    assert_eq!(profile_with_claude(data), None);
    std::fs::write(data.join("Local State"), r#"{"profile":{"last_used":"Profile 2","info_cache":{"Default":{},"Profile 1":{},"Profile 2":{}}}}"#).unwrap();
    assert_eq!(profile_with_claude(data), None);
    std::fs::create_dir_all(data.join("Profile 1").join("Extensions").join(EXTENSION)).unwrap();
    assert_eq!(profile_with_claude(data).as_deref(), Some("Profile 1"));
    std::fs::create_dir_all(data.join("Profile 2").join("Extensions").join(EXTENSION)).unwrap();
    assert_eq!(profile_with_claude(data).as_deref(), Some("Profile 2"));
  }
}
