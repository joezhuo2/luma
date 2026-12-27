use std::io;
use std::path::Path;

use serde::Deserialize;
use winreg::enums::{RegType, HKEY_CURRENT_USER, KEY_ALL_ACCESS};
use winreg::{RegKey, RegValue};

const VERBS: [&str; 3] = ["Folder\\shell\\open", "Folder\\shell\\explore", "CLSID\\{52205fd8-5dfb-447d-801a-d0b52f2e83e1}\\shell\\opennewwindow"];
const OURS: &str = "\\luna-files.exe\" --open";
const DELEGATE: &str = "DelegateExecute";
const NOTE: &str = "files-before.json";

#[derive(Deserialize)]
struct Before {
  key: String,
  name: String,
  kind: u32,
  bytes: Option<Vec<u8>>,
}

#[derive(Deserialize)]
struct Note {
  before: Vec<Before>,
  made: Vec<String>,
}

fn kind_of(v: u32) -> RegType {
  use RegType::*;
  [REG_SZ, REG_EXPAND_SZ, REG_MULTI_SZ, REG_DWORD, REG_QWORD, REG_NONE].into_iter().find(|k| k.clone() as u32 == v).unwrap_or(REG_BINARY)
}

fn is_ours(root: &RegKey, key: &str) -> bool {
  root.open_subkey(key).and_then(|k| k.get_value::<String, _>("")).is_ok_and(|v| v.to_lowercase().contains(OURS))
}

fn unless_missing(done: io::Result<()>) -> io::Result<()> {
  match done {
    Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
    done => done,
  }
}

fn give_back_in(root: &RegKey, note_file: &Path) -> io::Result<bool> {
  let ours: Vec<String> = VERBS.iter().map(|v| format!("{v}\\command")).filter(|key| is_ours(root, key)).collect();
  if ours.is_empty() {
    return Ok(false);
  }
  let note: Option<Note> = std::fs::read(note_file).ok().and_then(|b| serde_json::from_slice(&b).ok());
  for key in &ours {
    let k = root.open_subkey_with_flags(key, KEY_ALL_ACCESS)?;
    for name in [DELEGATE, ""] {
      let old = note.iter().flat_map(|n| &n.before).find(|b| b.key == *key && b.name == name);
      match old.and_then(|o| Some((o.kind, o.bytes.as_ref()?))) {
        Some((kind, bytes)) => k.set_raw_value(name, &RegValue { bytes: bytes.into(), vtype: kind_of(kind) })?,
        None => unless_missing(k.delete_value(name))?,
      }
    }
  }
  let mut made = note.map(|n| n.made).unwrap_or_else(|| VERBS.iter().flat_map(|v| [v.to_string(), format!("{v}\\command")]).collect());
  made.sort_by_key(|k| std::cmp::Reverse(k.matches('\\').count()));
  for key in made {
    if root.open_subkey(&key).and_then(|k| k.query_info()).is_ok_and(|i| i.sub_keys == 0 && i.values == 0) {
      root.delete_subkey(&key)?;
    }
  }
  unless_missing(std::fs::remove_file(note_file))?;
  Ok(true)
}

pub fn give_back(dir: &Path) -> io::Result<bool> {
  use windows::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};
  let root = RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags("Software\\Classes", KEY_ALL_ACCESS)?;
  let changed = give_back_in(&root, &dir.join(NOTE))?;
  if changed {
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
  }
  Ok(changed)
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::sync::atomic::{AtomicU32, Ordering};

  const TOP: &str = "Software\\LunaFoldersTest";
  const OPEN: &str = "Folder\\shell\\open\\command";
  const COMMAND: &str = "\"C:\\Program Files\\Luna\\luna-files.exe\" --open \"%1\"";

  struct Fake {
    root: RegKey,
    name: String,
    dir: tempfile::TempDir,
  }

  impl Fake {
    fn new() -> Fake {
      static N: AtomicU32 = AtomicU32::new(0);
      let name = format!("{TOP}\\{}-{}", std::process::id(), N.fetch_add(1, Ordering::Relaxed));
      let (root, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(&name).unwrap();
      Fake { root, name, dir: tempfile::tempdir().unwrap() }
    }

    fn put(&self, key: &str, name: &str, value: &str) {
      self.root.create_subkey(key).unwrap().0.set_value(name, &value).unwrap();
    }

    fn take(&self) {
      for verb in VERBS {
        self.put(&format!("{verb}\\command"), "", COMMAND);
        self.put(&format!("{verb}\\command"), DELEGATE, "");
      }
    }

    fn text(&self, key: &str, name: &str) -> Option<String> {
      self.root.open_subkey(key).ok()?.get_value(name).ok()
    }

    fn give_back(&self) -> bool {
      give_back_in(&self.root, &self.dir.path().join(NOTE)).unwrap()
    }
  }

  impl Drop for Fake {
    fn drop(&mut self) {
      let user = RegKey::predef(HKEY_CURRENT_USER);
      let _ = user.delete_subkey_all(&self.name);
      if user.open_subkey(TOP).and_then(|k| k.query_info()).is_ok_and(|i| i.sub_keys == 0) {
        let _ = user.delete_subkey(TOP);
      }
    }
  }

  #[test]
  fn our_commands_go_away_without_a_note() {
    let f = Fake::new();
    f.take();
    assert!(f.give_back());
    assert!(VERBS.iter().all(|v| f.root.open_subkey(v).is_err()));
    assert!(!f.give_back());
  }

  #[test]
  fn a_recorded_command_comes_back() {
    let f = Fake::new();
    f.take();
    let bytes: Vec<u8> = "\"C:\\other.exe\" %1\0".encode_utf16().flat_map(u16::to_le_bytes).collect();
    let note = serde_json::json!({
      "before": [{ "key": OPEN, "name": "", "kind": 1, "bytes": bytes }, { "key": OPEN, "name": DELEGATE, "kind": 1, "bytes": null }],
      "made": ["Folder\\shell\\explore", "Folder\\shell\\explore\\command"],
    });
    std::fs::write(f.dir.path().join(NOTE), note.to_string()).unwrap();
    assert!(f.give_back());
    assert_eq!(f.text(OPEN, "").as_deref(), Some("\"C:\\other.exe\" %1"));
    assert_eq!(f.text(OPEN, DELEGATE), None);
    assert!(f.root.open_subkey("Folder\\shell\\explore").is_err());
    assert!(!f.dir.path().join(NOTE).exists());
  }

  #[test]
  fn what_someone_else_wrote_stays() {
    let f = Fake::new();
    f.take();
    f.put(OPEN, "", "\"C:\\new.exe\"");
    f.put(OPEN, DELEGATE, "{x}");
    assert!(f.give_back());
    assert_eq!((f.text(OPEN, "").as_deref(), f.text(OPEN, DELEGATE).as_deref()), (Some("\"C:\\new.exe\""), Some("{x}")));
    assert!(!f.give_back());
  }
}
