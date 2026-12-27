use super::engine::{self, Hooks, Step, Why};
use super::ops::{Miss, Record, Report};
use super::paths;
use crate::canvas::{pcw, wide};
use crate::sys::{clip, pictures, settings};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_NORMAL;
use windows::Win32::System::Environment::ExpandEnvironmentStringsW;
use windows::Win32::System::SystemInformation::GetLocalTime;
use windows::Win32::UI::Shell::{SHGetFileInfoW, SHFILEINFOW, SHGFI_TYPENAME, SHGFI_USEFILEATTRIBUTES};
use winreg::enums::{RegType, HKEY_CLASSES_ROOT};
use winreg::RegKey;

const TRIES: usize = 200;
const MOST: u64 = 64 << 20;

#[derive(Clone, Debug, PartialEq)]
pub enum What {
  Empty,
  Bytes(Arc<Vec<u8>>),
  Like(PathBuf),
  Clip,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Kind {
  pub name: String,
  pub ext: String,
  pub what: What,
}

impl Kind {
  pub fn file(&self) -> String {
    let base: String = self.name.chars().map(|c| if c.is_control() || "\\/:*?\"<>|".contains(c) { ' ' } else { c }).collect();
    format!("New {}.{}", base.trim(), self.ext)
  }
}

fn expand(s: &str) -> String {
  let raw = wide(s);
  let mut out = vec![0u16; 4096];
  let n = unsafe { ExpandEnvironmentStringsW(pcw(&raw), Some(&mut out)) } as usize;
  if n == 0 || n > out.len() { s.into() } else { crate::sys::text(&out) }
}

fn template(name: &str, more: &Path) -> Option<PathBuf> {
  let name = expand(name.trim_matches('"'));
  let direct = PathBuf::from(&name);
  if direct.is_absolute() {
    return direct.is_file().then_some(direct);
  }
  if name.contains("..") {
    return None;
  }
  let under = |var: &str, rest: &str| std::env::var_os(var).map(|d| PathBuf::from(d).join(rest));
  let places = [under("APPDATA", "Microsoft\\Windows\\Templates"), under("ProgramData", "Microsoft\\Windows\\Templates"), under("SystemRoot", "ShellNew"), Some(more.into())];
  places.into_iter().flatten().map(|d| d.join(&name)).find(|p| p.is_file())
}

fn read_key(k: &RegKey) -> Option<What> {
  if k.get_raw_value("Handler").is_ok() || k.get_raw_value("Command").is_ok() {
    return None;
  }
  if let Ok(name) = k.get_value::<String, _>("FileName") {
    return template(&name, Path::new("")).map(What::Like);
  }
  if let Ok(v) = k.get_raw_value("Data") {
    let bytes = if v.vtype == RegType::REG_BINARY { v.bytes.to_vec() } else { k.get_value::<String, _>("Data").ok()?.into_bytes() };
    return Some(What::Bytes(Arc::new(bytes)));
  }
  k.get_raw_value("NullFile").ok().map(|_| What::Empty)
}

fn class_name(class: &RegKey) -> Option<String> {
  ["FriendlyTypeName", ""].iter().find_map(|v| settings::said(&class.get_value::<String, _>(v).ok()?))
}

fn type_name(root: &RegKey, class: Option<&str>, ext: &str) -> String {
  if let Some(n) = class.and_then(|c| root.open_subkey(c).ok()).and_then(|k| class_name(&k)) {
    return n;
  }
  let name = wide(&format!("x.{ext}"));
  let mut info = SHFILEINFOW::default();
  let got = unsafe { SHGetFileInfoW(pcw(&name), FILE_ATTRIBUTE_NORMAL, Some(&mut info), size_of::<SHFILEINFOW>() as u32, SHGFI_TYPENAME | SHGFI_USEFILEATTRIBUTES) };
  let name = if got == 0 { String::new() } else { crate::sys::text(&info.szTypeName) };
  if name.trim().is_empty() || class == Some(name.as_str()) { format!("{} file", ext.to_uppercase()) } else { name }
}

pub fn kinds() -> Vec<Kind> {
  let root = RegKey::predef(HKEY_CLASSES_ROOT);
  let mut out: Vec<Kind> = vec![];
  for key in root.enum_keys().flatten().filter(|k| k.starts_with('.')) {
    let ext = key[1..].to_lowercase();
    if ext == "txt" || paths::bad_name(&format!("x.{ext}")).is_some() {
      continue;
    }
    let Ok(k) = root.open_subkey(&key) else { continue };
    let class = k.get_value::<String, _>("").ok().filter(|t| !t.is_empty());
    let of_type = || class.as_ref().and_then(|t| k.open_subkey(format!("{t}\\ShellNew")).ok());
    if let Some(what) = k.open_subkey("ShellNew").ok().as_ref().and_then(read_key).or_else(|| of_type().as_ref().and_then(read_key)) {
      out.push(Kind { name: type_name(&root, class.as_deref(), &ext), ext, what });
    }
  }
  out.sort_by_key(|k| k.name.to_lowercase());
  out
}

fn code(e: std::io::Error) -> Why {
  Why::from(0x8007_0000 | e.raw_os_error().unwrap_or(31) as u32 & 0xffff)
}

fn write_new(dir: &Path, name: &str, bytes: &[u8], hooks: &Hooks) -> Result<PathBuf, Why> {
  if hooks.admin {
    let own = std::env::temp_dir().join(format!("luna-files-new-{}", std::process::id()));
    std::fs::create_dir_all(&own).map_err(code)?;
    let from = own.join("new");
    let done = std::fs::write(&from, bytes).map_err(code).and_then(|()| {
      let name = paths::free_name(name, false, false, |n| paths::whole(&dir.join(n)).symlink_metadata().is_ok());
      match engine::run(&[Step::Copy(from.clone(), dir.into(), name.clone())], hooks).done.remove(0) {
        Ok(p) if !p.as_os_str().is_empty() => Ok(paths::plain(&p)),
        Ok(_) => Ok(dir.join(name)),
        Err(c) => Err(Why::from(c)),
      }
    });
    let _ = std::fs::remove_file(&from);
    let _ = std::fs::remove_dir(&own);
    return done;
  }
  for _ in 0..TRIES {
    let name = paths::free_name(name, false, false, |n| paths::whole(&dir.join(n)).symlink_metadata().is_ok());
    let at = dir.join(name);
    match std::fs::File::options().write(true).create_new(true).open(paths::whole(&at)) {
      Ok(mut f) => {
        if let Err(e) = f.write_all(bytes).and_then(|()| f.sync_all()) {
          drop(f);
          let _ = std::fs::remove_file(paths::whole(&at));
          return Err(code(e));
        }
        return Ok(at);
      }
      Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
      Err(e) => return Err(code(e)),
    }
  }
  Err(Why::Taken)
}

fn markdown(text: &str) -> Option<Option<&str>> {
  let (mut signs, mut bullets, mut title) = (0, 0, None);
  for l in text.lines().take(400) {
    let t = l.trim_start();
    let marks = t.chars().take_while(|c| *c == '#').count();
    if (1..=6).contains(&marks) && t[marks..].starts_with(' ') && !t[marks..].trim().is_empty() {
      signs += if marks > 1 { 2 } else { 1 };
      title = title.or(Some(t[marks..].trim()).filter(|_| signs <= 2));
    }
    bullets += (t.starts_with("- ") || t.starts_with("* ")) as usize;
    signs += 2 * (t.starts_with("```") || t.starts_with("- [ ] ") || t.starts_with("- [x] ") || t.starts_with("| --") || t.starts_with("|--")) as usize;
    signs += (l.contains("](") && l.contains('[')) as usize + (l.matches("**").count() >= 2) as usize;
  }
  signs += (bullets >= 2) as usize;
  (signs >= 2).then_some(title)
}

pub fn text_name(text: &str) -> String {
  let Some(title) = markdown(text) else { return "Pasted text.txt".into() };
  let clean: String = title.unwrap_or("").chars().map(|c| if c.is_control() || "\\/:*?\"<>|`".contains(c) { ' ' } else { c }).collect();
  let mut stem = String::new();
  for word in clean.split_whitespace() {
    if stem.chars().count() + word.chars().count() > 60 {
      break;
    }
    if !stem.is_empty() {
      stem.push(' ');
    }
    stem.push_str(word);
  }
  let name = format!("{}.md", stem.trim_end_matches('.'));
  if stem.is_empty() || paths::bad_name(&name).is_some() { "Pasted text.md".into() } else { name }
}

fn picture_name() -> String {
  let t = unsafe { GetLocalTime() };
  format!("Picture {:04}-{:02}-{:02} {:02}.{:02}.png", t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute)
}

fn pasted() -> Result<(String, Vec<u8>), Why> {
  match clip::copied().ok_or(Why::NoClip)? {
    clip::Copied::Text(t) => Ok((text_name(&t), t.into_bytes())),
    clip::Copied::Png(b) => Ok((picture_name(), b)),
    clip::Copied::Picture(i) => {
      let at = std::env::temp_dir().join(format!("luna-files-clip-{}-{:?}.png", std::process::id(), std::thread::current().id()));
      let made = pictures::save_png(&at, &i).map_err(|e| Why::from(e.code().0 as u32)).and_then(|()| std::fs::read(&at).map_err(code));
      let _ = std::fs::remove_file(&at);
      made.map(|b| (picture_name(), b))
    }
  }
}

pub fn make(dir: &Path, name: &str, what: &What, hooks: &Hooks) -> Report {
  let (mut name, mut failed) = (name.to_string(), None);
  let bytes = match what {
    What::Empty => Ok(vec![]),
    What::Bytes(b) => Ok(b.to_vec()),
    What::Like(p) => match p.metadata() {
      Ok(m) if m.len() > MOST => Err(Why::TooBig),
      _ => {
        failed = Some(p.clone());
        std::fs::read(p).map_err(code)
      }
    },
    What::Clip => pasted().map(|(n, b)| {
      name = n;
      b
    }),
  };
  let at = |name: &str| dir.join(if name.is_empty() { "The clipboard" } else { name });
  let done = match bytes {
    Ok(b) => write_new(dir, &name, &b, hooks).map_err(|why| (at(&name), why)),
    Err(why) => Err((failed.unwrap_or_else(|| at(&name)), why)),
  };
  match done {
    Ok(p) => Report { record: Some(Record::File(p.clone(), None)), made: vec![p], ..Default::default() },
    Err((path, why)) => Report { misses: vec![Miss { path, why }], ..Default::default() },
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_new_file_never_takes_the_place_of_another() {
    let dir = tempfile::tempdir().unwrap();
    let go = |what: &What| make(dir.path(), "New a.txt", what, &Hooks::quiet());
    std::fs::write(dir.path().join("new A.TXT"), "mine").unwrap();
    let like = dir.path().join("like");
    std::fs::write(&like, "template").unwrap();
    for (what, name, text) in [(What::Empty, "New a (2).txt", ""), (What::Bytes(Arc::new(b"PK".to_vec())), "New a (3).txt", "PK"), (What::Like(like.clone()), "New a (4).txt", "template")] {
      let r = go(&what);
      assert_eq!((r.made, r.misses), (vec![dir.path().join(name)], vec![]));
      assert_eq!(std::fs::read_to_string(dir.path().join(name)).unwrap(), text);
    }
    assert_eq!(std::fs::read_to_string(dir.path().join("New a.txt")).unwrap(), "mine");
    std::fs::remove_file(&like).unwrap();
    assert_eq!(go(&What::Like(like)).misses[0].why, Why::Gone);
    assert_eq!(make(&dir.path().join("gone"), "x.txt", &What::Empty, &Hooks::quiet()).misses[0].why, Why::Gone);
  }

  #[test]
  fn what_this_computer_can_make_has_a_name_and_never_runs_a_program() {
    crate::sys::com_worker();
    let l = kinds();
    println!("{:?}", l.iter().map(|k| (k.file(), std::mem::discriminant(&k.what))).collect::<Vec<_>>());
    let classes = RegKey::predef(HKEY_CLASSES_ROOT);
    assert!(l.iter().all(|k| !k.name.contains('.') || classes.open_subkey(&k.name).is_err()));
    assert!(l.iter().all(|k| paths::bad_name(&k.file()).is_none() && !["txt", "lnk", "library-ms"].contains(&k.ext.as_str())));
    let exts: std::collections::HashSet<_> = l.iter().map(|k| &k.ext).collect();
    assert_eq!(exts.len(), l.len());
  }

  #[test]
  fn pasted_text_gets_a_fitting_name() {
    for (text, name) in [
      ("hello", "Pasted text.txt"),
      ("# install\nsudo apt update\n", "Pasted text.txt"),
      ("# Trip: plan / Rome?\n\n- one\n- two", "Trip plan Rome.md"),
      ("intro\n## Steps.\nmore", "Steps.md"),
      ("```\ncode\n```", "Pasted text.md"),
      ("# con\n- [ ] a", "Pasted text.md"),
      ("see [a](http://x) and **b**", "Pasted text.md"),
      ("", "Pasted text.txt"),
    ] {
      assert_eq!(text_name(text), name, "{text}");
    }
    let long = format!("## {}", "word ".repeat(60));
    assert!(text_name(&long).chars().count() <= 64);
    assert!(paths::bad_name(&picture_name()).is_none());
  }
}
