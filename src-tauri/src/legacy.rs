use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

struct Old {
  id: &'static str,
  slug: &'static str,
  name: &'static str,
  menu_key: &'static str,
}

const OLD: [Old; 2] = [
  Old { id: "com.luma.desktop", slug: "luma", name: "Luma", menu_key: r"Software\Classes\*\shell\Luma.Convert" },
  Old { id: "com.crystalos.desktop", slug: "crystal-os", name: "Crystal OS", menu_key: r"Software\Classes\*\shell\CrystalOS.Convert" },
];
const NEW_ID: &str = "com.luna.desktop";
const NEW_SLUG: &str = "luna";
const TRIES: u32 = 40;
const WAIT: Duration = Duration::from_millis(250);

fn env_dir(var: &str) -> Option<PathBuf> {
  std::env::var_os(var).filter(|v| !v.is_empty()).map(PathBuf::from)
}

fn move_path(from: &Path, to: &Path, tries: u32) -> Result<bool, String> {
  if !from.exists() || to.exists() {
    return Ok(false);
  }
  let mut last = String::new();
  for n in 0..tries {
    if n > 0 {
      std::thread::sleep(WAIT);
    }
    match fs::rename(from, to) {
      Ok(()) => return Ok(true),
      Err(err) => last = format!("could not move {} to {}: {err}", from.display(), to.display()),
    }
  }
  Err(last)
}

pub fn migrate(claude_dir: &Path) -> Result<(), String> {
  let (roaming, local) = (env_dir("APPDATA"), env_dir("LOCALAPPDATA"));
  for old in &OLD {
    let mut moved = false;
    for base in [&local, &roaming].into_iter().flatten() {
      moved |= move_path(&base.join(old.id), &base.join(NEW_ID), TRIES)?;
    }
    let extra = [
      roaming.as_ref().map(|b| (b.join(old.slug), b.join(NEW_SLUG))),
      Some((claude_dir.join(format!("{}-island-token", old.slug)), claude_dir.join(format!("{NEW_SLUG}-island-token")))),
    ];
    for (from, to) in extra.into_iter().flatten() {
      if let Err(err) = move_path(&from, &to, 1) {
        eprintln!("[legacy] {err}");
      }
    }
    if moved {
      remove_registry(old);
    }
  }
  Ok(())
}

#[cfg(windows)]
pub fn tell_locked(err: &str) {
  use windows::core::{w, HSTRING};
  use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONWARNING, MB_OK};
  let text = format!("Your data from Luma could not be moved, because something still uses it. Quit Luma from the tray, or restart the computer, then open Luna again. Nothing was lost.\n\n{err}");
  unsafe { MessageBoxW(None, &HSTRING::from(text), w!("Luna"), MB_OK | MB_ICONWARNING) };
}

#[cfg(not(windows))]
pub fn tell_locked(err: &str) {
  eprintln!("[legacy] {err}");
}

#[cfg(windows)]
fn remove_registry(old: &Old) {
  use windows::core::HSTRING;
  use windows::Win32::System::Registry::{RegDeleteKeyValueW, RegDeleteTreeW, HKEY_CURRENT_USER};
  unsafe {
    let _ = RegDeleteTreeW(HKEY_CURRENT_USER, &HSTRING::from(old.menu_key));
    let _ = RegDeleteTreeW(HKEY_CURRENT_USER, &HSTRING::from(format!(r"Software\Classes\AppUserModelId\{}", old.id)));
    let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, &HSTRING::from(r"Software\Microsoft\Windows\CurrentVersion\Run"), &HSTRING::from(old.name));
  }
}

#[cfg(not(windows))]
fn remove_registry(old: &Old) {
  let _ = (old.menu_key, old.name);
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn moves_only_when_the_new_folder_is_missing() {
    let dir = tempfile::tempdir().unwrap();
    let (old, new) = (dir.path().join("old"), dir.path().join("new"));
    fs::create_dir(&old).unwrap();
    fs::write(old.join("a.txt"), "x").unwrap();
    assert_eq!(move_path(&old, &new, 1), Ok(true));
    assert_eq!(fs::read_to_string(new.join("a.txt")).unwrap(), "x");
    fs::create_dir(&old).unwrap();
    assert_eq!(move_path(&old, &new, 1), Ok(false));
    assert!(old.exists());
  }

  #[test]
  #[cfg(windows)]
  fn a_folder_in_use_is_reported_and_kept() {
    let dir = tempfile::tempdir().unwrap();
    let (old, new) = (dir.path().join("old"), dir.path().join("new"));
    fs::create_dir(&old).unwrap();
    let held = fs::File::create(old.join("a.txt")).unwrap();
    assert!(move_path(&old, &new, 2).is_err());
    assert!(old.join("a.txt").exists() && !new.exists());
    drop(held);
    assert_eq!(move_path(&old, &new, 2), Ok(true));
  }
}
