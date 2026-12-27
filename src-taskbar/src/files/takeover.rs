use crate::config::write_whole;
use serde::{Deserialize, Serialize};
use std::io;
use std::path::{Path, PathBuf};
use winreg::enums::{RegType, HKEY_CURRENT_USER, KEY_ALL_ACCESS, REG_OPTION_NON_VOLATILE, REG_OPTION_VOLATILE};
use winreg::{RegKey, RegValue};

const VERBS: [&str; 3] = ["Folder\\shell\\open", "Folder\\shell\\explore", "CLSID\\{52205fd8-5dfb-447d-801a-d0b52f2e83e1}\\shell\\opennewwindow"];
const OURS: &str = "\\luna-files.exe\" --open";
const DELEGATE: &str = "DelegateExecute";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Before {
  key: String,
  name: String,
  kind: u32,
  bytes: Option<Vec<u8>>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
struct Note {
  before: Vec<Before>,
  made: Vec<String>,
}

pub struct Takeover {
  root: RegKey,
  note: PathBuf,
  real: bool,
}

fn missing(e: &io::Error) -> bool {
  e.kind() == io::ErrorKind::NotFound
}

fn kind_of(v: u32) -> RegType {
  use RegType::*;
  [REG_SZ, REG_EXPAND_SZ, REG_MULTI_SZ, REG_DWORD, REG_QWORD, REG_NONE].into_iter().find(|k| k.clone() as u32 == v).unwrap_or(REG_BINARY)
}

impl Takeover {
  pub fn real(dir: &Path) -> io::Result<Takeover> {
    let root = RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags("Software\\Classes", KEY_ALL_ACCESS)?;
    Ok(Takeover { root, note: dir.join("files-before.json"), real: true })
  }

  fn text(&self, key: &str, name: &str) -> Option<String> {
    self.root.open_subkey(key).ok()?.get_value(name).ok()
  }

  fn ours(&self, verb: &str) -> bool {
    self.text(&format!("{verb}\\command"), "").is_some_and(|v| v.to_lowercase().contains(OURS))
  }

  pub fn on(&self, exe: &Path) -> bool {
    let want = command(exe);
    VERBS.iter().all(|v| {
      let key = format!("{v}\\command");
      self.text(&key, "").as_deref() == Some(want.as_str()) && self.text(&key, DELEGATE).as_deref() == Some("")
    })
  }

  pub fn take(&self, exe: &Path) -> io::Result<()> {
    if self.on(exe) && self.note.exists() {
      return Ok(());
    }
    self.give_back()?;
    let mut note = Note::default();
    for verb in VERBS {
      let key = format!("{verb}\\command");
      for name in ["", DELEGATE] {
        let old = match self.root.open_subkey(&key).and_then(|k| k.get_raw_value(name)) {
          Ok(v) => Some((v.vtype.clone() as u32, v.bytes.into_owned())),
          Err(e) if missing(&e) => None,
          Err(e) => return Err(e),
        };
        note.before.push(Before { key: key.clone(), name: name.into(), kind: old.as_ref().map_or(1, |o| o.0), bytes: old.map(|o| o.1) });
      }
      let ends = key.match_indices('\\').map(|m| m.0).chain([key.len()]);
      for part in ends.map(|n| key[..n].to_string()) {
        if !note.made.contains(&part) && self.root.open_subkey(&part).is_err_and(|e| missing(&e)) {
          note.made.push(part);
        }
      }
    }
    write_whole(&self.note, &serde_json::to_vec(&note)?)?;
    let done = self.put(exe);
    if done.is_err() {
      let _ = self.give_back();
    }
    self.tell();
    done
  }

  fn put(&self, exe: &Path) -> io::Result<()> {
    for verb in VERBS {
      let key = format!("{verb}\\command");
      let ends: Vec<usize> = key.match_indices('\\').map(|m| m.0).chain([key.len()]).collect();
      let mut made = None;
      for n in ends {
        let how = if n < verb.len() { REG_OPTION_NON_VOLATILE } else { REG_OPTION_VOLATILE };
        made = Some(self.root.create_subkey_with_options_flags(&key[..n], how, KEY_ALL_ACCESS)?.0);
      }
      let Some(k) = made else { continue };
      k.set_value(DELEGATE, &"")?;
      k.set_value("", &command(exe))?;
    }
    Ok(())
  }

  pub fn give_back(&self) -> io::Result<()> {
    let note: Option<Note> = std::fs::read(&self.note).ok().and_then(|b| serde_json::from_slice(&b).ok());
    let mut changed = false;
    for verb in VERBS {
      if !self.ours(verb) {
        continue;
      }
      let key = format!("{verb}\\command");
      let k = self.root.open_subkey_with_flags(&key, KEY_ALL_ACCESS)?;
      for name in [DELEGATE, ""] {
        let old = note.iter().flat_map(|n| &n.before).find(|b| b.key == key && b.name == name);
        match old.and_then(|o| Some((o.kind, o.bytes.as_ref()?))) {
          Some((kind, b)) => k.set_raw_value(name, &RegValue { bytes: b.into(), vtype: kind_of(kind) })?,
          None => match k.delete_value(name) {
            Err(e) if !missing(&e) => return Err(e),
            _ => {}
          },
        }
      }
      changed = true;
    }
    let mut made = note.map(|n| n.made).unwrap_or_else(|| if changed { VERBS.iter().flat_map(|v| [v.to_string(), format!("{v}\\command")]).collect() } else { vec![] });
    made.sort_by_key(|k| std::cmp::Reverse(k.matches('\\').count()));
    for key in made {
      let bare = self.root.open_subkey(&key).and_then(|k| k.query_info()).is_ok_and(|i| i.sub_keys == 0 && i.values == 0);
      if bare {
        self.root.delete_subkey(&key)?;
      }
    }
    match std::fs::remove_file(&self.note) {
      Err(e) if !missing(&e) => return Err(e),
      _ => {}
    }
    if changed {
      self.tell();
    }
    Ok(())
  }

  fn tell(&self) {
    use windows::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};
    if self.real {
      unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
    }
  }
}

fn command(exe: &Path) -> String {
  format!("\"{}\" --open \"%1\"", exe.display())
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::sync::atomic::{AtomicU32, Ordering};

  const TOP: &str = "Software\\LunaFilesTest";

  struct Fake {
    t: Takeover,
    name: String,
    dir: tempfile::TempDir,
  }

  impl Fake {
    fn new() -> Fake {
      static N: AtomicU32 = AtomicU32::new(0);
      let name = format!("{TOP}\\{}-{}", std::process::id(), N.fetch_add(1, Ordering::Relaxed));
      let (root, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(&name).unwrap();
      let dir = tempfile::tempdir().unwrap();
      Fake { t: Takeover { root, note: dir.path().join("before.json"), real: false }, name, dir }
    }

    fn all(&self) -> Vec<String> {
      fn look(k: &RegKey, at: &str, out: &mut Vec<String>) {
        for (n, v) in k.enum_values().flatten() {
          out.push(format!("{at}@{n}={:?}{:?}", v.vtype, v.bytes));
        }
        for n in k.enum_keys().flatten() {
          out.push(format!("{at}\\{n}"));
          look(&k.open_subkey(&n).unwrap(), &format!("{at}\\{n}"), out);
        }
      }
      let mut out = vec![];
      look(&self.t.root, "", &mut out);
      out.sort();
      out
    }

    fn put(&self, key: &str, name: &str, value: &str) {
      self.t.root.create_subkey(key).unwrap().0.set_value(name, &value).unwrap();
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

  const EXE: &str = "C:\\Program Files\\Luna\\luna-files.exe";

  #[test]
  fn an_empty_registry_is_empty_again_afterwards() {
    let f = Fake::new();
    f.t.take(Path::new(EXE)).unwrap();
    assert!(f.t.on(Path::new(EXE)));
    assert_eq!(f.t.text("Folder\\shell\\open\\command", "").unwrap(), "\"C:\\Program Files\\Luna\\luna-files.exe\" --open \"%1\"");
    f.t.give_back().unwrap();
    assert_eq!((f.all(), f.t.note.exists()), (vec![], false));
    f.t.give_back().unwrap();
  }

  #[test]
  fn another_file_manager_gets_its_own_values_back_byte_for_byte() {
    let f = Fake::new();
    f.put("Folder\\shell\\open\\command", "", "\"C:\\other.exe\" %1");
    f.put("Folder\\shell\\open\\command", DELEGATE, "{x}");
    f.put("Folder\\shell\\open", "Icon", "keep");
    f.put("Folder\\shell", "", "open");
    let odd = RegValue { bytes: vec![1, 0, 2, 0, 0, 0].into(), vtype: RegType::REG_EXPAND_SZ };
    f.t.root.create_subkey("Folder\\shell\\explore\\command").unwrap().0.set_raw_value("", &odd).unwrap();
    let before = f.all();
    for exe in [EXE, EXE, "D:\\moved\\luna-files.exe"] {
      f.t.take(Path::new(exe)).unwrap();
      assert!(f.t.on(Path::new(exe)));
    }
    f.t.give_back().unwrap();
    assert_eq!(f.all(), before);
  }

  #[test]
  fn what_someone_else_wrote_meanwhile_stays() {
    let f = Fake::new();
    f.t.take(Path::new(EXE)).unwrap();
    f.t.root.open_subkey_with_flags("Folder\\shell\\open\\command", KEY_ALL_ACCESS).unwrap().set_value("", &"\"C:\\new.exe\"").unwrap();
    f.t.root.create_subkey("Folder\\shell\\theirs").unwrap();
    f.t.give_back().unwrap();
    assert_eq!(f.t.text("Folder\\shell\\open\\command", "").unwrap(), "\"C:\\new.exe\"");
    assert!(f.t.root.open_subkey("Folder\\shell\\theirs").is_ok() && f.t.root.open_subkey("CLSID").is_err() && f.t.root.open_subkey("Folder\\shell\\explore").is_err());
  }

  #[test]
  fn a_lost_or_damaged_note_still_takes_our_commands_out() {
    for damaged in [true, false] {
      let f = Fake::new();
      f.t.take(Path::new(EXE)).unwrap();
      if damaged { std::fs::write(&f.t.note, "{").unwrap() } else { std::fs::remove_file(&f.t.note).unwrap() }
      f.t.give_back().unwrap();
      assert!(VERBS.iter().all(|v| f.t.root.open_subkey(v).is_err()));
    }
  }

  #[test]
  fn the_commands_do_not_outlive_the_sign_in() {
    let f = Fake::new();
    f.t.take(Path::new(EXE)).unwrap();
    for v in VERBS {
      let k = f.t.root.open_subkey_with_flags(v, KEY_ALL_ACCESS).unwrap();
      assert!(k.create_subkey("lasting").is_err(), "only a key that goes away at sign-out refuses lasting children");
      assert!(f.t.root.open_subkey_with_flags(&v[..v.rfind('\\').unwrap()], KEY_ALL_ACCESS).unwrap().create_subkey("lasting").is_ok());
    }
    assert!(f.dir.path().join("before.json").exists());
  }
}
