use super::clean::{pin, real, recycle, weigh};
use super::leftovers::{Look, Thing};
use super::roots::{Hive, Roots, Spot};
use super::system::{self, Rule};
use super::{caches::low, clean};
use crate::canvas::wide;
use crate::config::write_whole;
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io;
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::io::AsRawHandle;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use windows::Win32::Foundation::HANDLE;
use windows::Win32::Storage::FileSystem::*;
use winreg::enums::*;
use winreg::{RegKey, RegValue};

const REG_LINK_KEY: u32 = 8;
const MOST_BYTES: usize = 8 << 20;
const MOST_DEEP: u8 = 64;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Tree {
  pub values: Vec<(String, u32, String)>,
  pub keys: Vec<(String, Tree)>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "undo", rename_all = "lowercase")]
pub enum Undo {
  File { bin: String, to: String, id: String },
  Key { hive: Hive, path: String, tree: Tree },
  Value { hive: Hive, path: String, name: String, kind: u32, data: String },
  Service { name: String, tree: Tree },
  Task { path: String, xml: String },
  Rule { rule: Box<Rule> },
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Record {
  pub at: i64,
  pub name: String,
  pub size: u64,
  pub done: usize,
  pub undo: Vec<Undo>,
  pub admin: Option<String>,
  pub failed: Vec<(usize, String)>,
}

#[derive(Debug, PartialEq)]
pub enum Trouble {
  Denied,
  Said(String),
}

impl From<io::Error> for Trouble {
  fn from(e: io::Error) -> Trouble {
    match e.kind() {
      io::ErrorKind::PermissionDenied => Trouble::Denied,
      io::ErrorKind::NotFound => Trouble::Said("It is already gone".into()),
      _ => Trouble::Said("Windows did not remove it".into()),
    }
  }
}

impl From<windows::core::Error> for Trouble {
  fn from(e: windows::core::Error) -> Trouble {
    if e.code().0 as u32 == 0x8007_0005 { Trouble::Denied } else { Trouble::Said("Windows did not remove it".into()) }
  }
}

fn said<T>(s: &str) -> Result<T, Trouble> {
  Err(Trouble::Said(s.into()))
}

pub struct Journal {
  pub path: PathBuf,
  pub record: Record,
}

impl Journal {
  pub fn new(path: PathBuf, name: &str) -> Journal {
    Journal { path, record: Record { at: crate::when::now(), name: name.into(), ..Default::default() } }
  }

  pub fn save(&self) -> io::Result<()> {
    write_whole(&self.path, &serde_json::to_vec(&self.record)?)
  }

  fn keep(&mut self, u: Undo) -> Result<(), Trouble> {
    self.record.undo.push(u);
    self.save().or_else(|_| {
      self.record.undo.pop();
      said("The backup could not be written, so nothing was removed")
    })
  }

  fn forget(&mut self) {
    self.record.undo.pop();
    let _ = self.save();
  }
}

fn to_hex(b: &[u8]) -> String {
  b.iter().map(|b| format!("{b:02x}")).collect()
}

fn from_hex(s: &str) -> Option<Vec<u8>> {
  s.is_ascii().then(|| (0..s.len() / 2).map(|i| u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()).collect()).flatten()
}

fn kind_of(n: u32) -> Option<RegType> {
  [REG_NONE, REG_SZ, REG_EXPAND_SZ, REG_BINARY, REG_DWORD, REG_DWORD_BIG_ENDIAN, REG_LINK, REG_MULTI_SZ, REG_RESOURCE_LIST, REG_FULL_RESOURCE_DESCRIPTOR, REG_RESOURCE_REQUIREMENTS_LIST, REG_QWORD].into_iter().nth(n as usize)
}

fn open_itself(k: &RegKey, path: &str, access: u32) -> io::Result<RegKey> {
  let k = k.open_subkey_with_options_flags(path, REG_LINK_KEY, access)?;
  match k.get_raw_value("SymbolicLinkValue") {
    Ok(v) if v.vtype == REG_LINK => Err(io::ErrorKind::InvalidInput.into()),
    _ => Ok(k),
  }
}

pub fn open_down(spot: &Spot, path: &str, access: u32) -> io::Result<RegKey> {
  let steps: Vec<&str> = path.split('\\').filter(|s| !s.is_empty()).collect();
  let mut k = spot.hive().open_subkey_with_flags(&spot.path, if steps.is_empty() { access } else { KEY_READ })?;
  for (i, s) in steps.iter().enumerate() {
    let access = if i + 1 == steps.len() { access } else { KEY_READ };
    let classes = i == 0 && !spot.machine && s.eq_ignore_ascii_case("Classes");
    k = if classes { k.open_subkey_with_flags(s, access)? } else { open_itself(&k, s, access)? };
  }
  Ok(k)
}

fn read_tree(k: &RegKey, deep: u8, left: &mut usize) -> io::Result<Tree> {
  let mut t = Tree::default();
  let full = || io::Error::from(io::ErrorKind::StorageFull);
  if deep == 0 {
    return Err(full());
  }
  for v in k.enum_values() {
    let (name, v) = v?;
    *left = left.checked_sub(v.bytes.len() + name.len() + 32).ok_or_else(full)?;
    t.values.push((name, v.vtype as u32, to_hex(&v.bytes)));
  }
  for s in k.enum_keys() {
    let s = s?;
    let below = read_tree(&open_itself(k, &s, KEY_READ)?, deep - 1, left)?;
    t.keys.push((s, below));
  }
  Ok(t)
}

pub fn tree_of(spot: &Spot, path: &str) -> io::Result<Tree> {
  read_tree(&open_down(spot, path, KEY_READ)?, MOST_DEEP, &mut MOST_BYTES.clone())
}

fn drop_tree(above: &RegKey, name: &str) -> io::Result<()> {
  let k = open_itself(above, name, KEY_READ)?;
  let below: Vec<String> = k.enum_keys().collect::<io::Result<_>>()?;
  for s in below {
    drop_tree(&k, &s)?;
  }
  above.delete_subkey(name)
}

fn write_tree(k: &RegKey, t: &Tree) -> io::Result<()> {
  let bad = || io::Error::from(io::ErrorKind::InvalidData);
  for (name, kind, data) in &t.values {
    let v = RegValue { bytes: from_hex(data).ok_or_else(bad)?.into(), vtype: kind_of(*kind).filter(|k| *k != REG_LINK).ok_or_else(bad)? };
    k.set_raw_value(name, &v)?;
  }
  for (name, below) in &t.keys {
    let (s, _) = k.create_subkey_with_flags(name, KEY_READ | KEY_WRITE)?;
    write_tree(&s, below)?;
  }
  Ok(())
}

pub fn hold_above(path: &Path) -> io::Result<Vec<File>> {
  let mut out = vec![];
  for a in path.ancestors().skip(1).filter(|a| a.parent().is_some()) {
    let f = pin(a)?;
    if real(&f) != low(a) {
      return Err(io::ErrorKind::NotADirectory.into());
    }
    out.push(f);
  }
  Ok(out)
}

fn open_it(path: &Path, access: u32) -> io::Result<File> {
  File::options().access_mode(access | FILE_READ_ATTRIBUTES.0).share_mode(7).custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0).open(path)
}

fn number_of(f: &File) -> io::Result<String> {
  let mut i = BY_HANDLE_FILE_INFORMATION::default();
  unsafe { GetFileInformationByHandle(HANDLE(f.as_raw_handle()), &mut i) }?;
  Ok(format!("{:x}-{:x}{:08x}", i.dwVolumeSerialNumber, i.nFileIndexHigh, i.nFileIndexLow))
}

fn bin_file(path: &Path, roots: &Roots, j: &mut Journal) -> Result<(), Trouble> {
  let through = "It is reached through a link, so it was left alone";
  let _held = hold_above(path).or(said(through))?;
  let f = open_it(path, 0)?;
  if real(&f) != low(path) || clean::marked(path).is_some() {
    return said(through);
  }
  let id = number_of(&f)?;
  drop(f);
  let me = low(path);
  if let Some(b) = clean::running().iter().find(|b| super::caches::holds(&me, b)) {
    return Err(Trouble::Said(format!("{} runs from here. Close it first", crate::store::file_name(b))));
  }
  let size = if path.is_dir() { weigh(path, &AtomicBool::new(false)) } else { path.metadata()?.len() };
  if !roots.live {
    let bin = PathBuf::from(format!("{}.binned", path.display()));
    std::fs::rename(path, &bin)?;
    j.record.size += size;
    return j.keep(Undo::File { bin: bin.to_string_lossy().into_owned(), to: path.to_string_lossy().into_owned(), id });
  }
  let bin = recycle(path, size).map_err(Trouble::Said)?;
  j.record.size += size;
  j.keep(Undo::File { bin, to: path.to_string_lossy().into_owned(), id }).or(said("It is in the Recycle Bin, but Luna's Undo cannot bring it back"))
}

pub fn take(thing: &Thing, look: &Look, j: &mut Journal) -> Result<(), Trouble> {
  if let Some(why) = look.refuse(thing) {
    return Err(Trouble::Said(why.into()));
  }
  let r = look.roots;
  match thing {
    Thing::Folder { path } | Thing::Shortcut { path } => return bin_file(Path::new(path), r, j),
    Thing::Key { hive, path } => {
      let spot = r.soft(*hive);
      let tree = tree_of(spot, path).map_err(|e| match e.kind() {
        io::ErrorKind::InvalidInput => Trouble::Said("It holds a link to another place, so it was left alone".into()),
        io::ErrorKind::StorageFull => Trouble::Said("It is too large to back up, so it was left alone".into()),
        _ => e.into(),
      })?;
      let (above, name) = path.rsplit_once('\\').unwrap_or(("", path));
      let above = open_down(spot, above, KEY_READ | KEY_WRITE)?;
      j.keep(Undo::Key { hive: *hive, path: path.clone(), tree })?;
      if let Err(e) = drop_tree(&above, name) {
        if above.open_subkey(name).is_ok() {
          let whole_again = restore_last(j, r);
          j.forget();
          return if whole_again { Err(e.into()) } else { said("Only a part of it could be removed") };
        }
      }
    }
    Thing::Value { hive, path, name } => {
      let k = open_down(r.soft(*hive), path, KEY_READ | KEY_SET_VALUE)?;
      let v = k.get_raw_value(name)?;
      j.keep(Undo::Value { hive: *hive, path: path.clone(), name: name.clone(), kind: v.vtype as u32, data: to_hex(&v.bytes) })?;
      if let Err(e) = k.delete_value(name) {
        j.forget();
        return Err(e.into());
      }
    }
    Thing::Service { name } => {
      let tree = tree_of(&r.services, name)?;
      j.keep(Undo::Service { name: name.clone(), tree })?;
      return undone(j, r, |r| if r.live { system::remove_service(name) } else { Ok(drop_tree(&open_down(&r.services, "", KEY_READ | KEY_WRITE)?, name)?) });
    }
    Thing::Task { path } => {
      let (_, xml) = system::task(path).ok_or(Trouble::Said("It is already gone".into()))?;
      j.keep(Undo::Task { path: path.clone(), xml })?;
      return undone(j, r, |r| if r.live { system::remove_task(path) } else { Ok(()) });
    }
    Thing::Rule { rule } => {
      j.keep(Undo::Rule { rule: rule.clone() })?;
      return undone(j, r, |r| if r.live { system::remove_rule(rule) } else { Ok(()) });
    }
  }
  Ok(())
}

fn restore_last(j: &Journal, r: &Roots) -> bool {
  let Some(Undo::Key { hive, path, tree }) = j.record.undo.last() else { return false };
  let spot = r.soft(*hive);
  spot.hive().create_subkey_with_flags(spot.at(path), KEY_READ | KEY_WRITE).and_then(|(k, _)| write_tree(&k, tree)).is_ok()
}

fn undone(j: &mut Journal, r: &Roots, run: impl FnOnce(&Roots) -> windows::core::Result<()>) -> Result<(), Trouble> {
  run(r).map_err(|e| {
    j.forget();
    e.into()
  })
}

fn put_back(bin: &Path, to: &Path, id: &str) -> io::Result<()> {
  if let Some(up) = to.parent().filter(|p| !p.exists()) {
    std::fs::create_dir_all(up)?;
  }
  let _held = hold_above(to)?;
  let f = open_it(bin, windows::Win32::Storage::FileSystem::DELETE.0)?;
  if number_of(&f)? != id || to.symlink_metadata().is_ok() {
    return Err(io::ErrorKind::AlreadyExists.into());
  }
  let name = wide(&format!(r"\\?\{}", to.display()));
  let head = std::mem::offset_of!(FILE_RENAME_INFO, FileName);
  let mut b = vec![0u64; (head + name.len() * 2).div_ceil(8) + 1];
  unsafe {
    let i = b.as_mut_ptr() as *mut FILE_RENAME_INFO;
    (*i).FileNameLength = ((name.len() - 1) * 2) as u32;
    std::ptr::copy_nonoverlapping(name.as_ptr(), (b.as_mut_ptr() as *mut u8).add(head) as *mut u16, name.len());
    SetFileInformationByHandle(HANDLE(f.as_raw_handle()), FileRenameInfo, i as _, (b.len() * 8) as u32)?;
  }
  let leaf = bin.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
  if let Some(rest) = leaf.strip_prefix("$R") {
    let _ = std::fs::remove_file(bin.with_file_name(format!("$I{rest}")));
  }
  Ok(())
}

fn text_in(t: &Tree, name: &str) -> String {
  let b = t.values.iter().find(|v| v.0.eq_ignore_ascii_case(name)).and_then(|v| from_hex(&v.2)).unwrap_or_default();
  super::text(&b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).chain([0]).collect::<Vec<_>>())
}

fn number_in(t: &Tree, name: &str) -> u32 {
  let b = t.values.iter().find(|v| v.0.eq_ignore_ascii_case(name)).and_then(|v| from_hex(&v.2)).unwrap_or_default();
  b.try_into().map(u32::from_le_bytes).unwrap_or(0)
}

fn restore(u: &Undo, r: &Roots) -> Result<(), (String, bool)> {
  let there = |s: String| Err((format!("{s} is there again already"), false));
  let later = |s: String| (s, true);
  match u {
    Undo::File { bin, to, id } => put_back(Path::new(bin), Path::new(to), id).map_err(|e| match e.kind() {
      io::ErrorKind::NotFound => (format!("{} is not in the Recycle Bin any more", crate::store::file_name(to)), false),
      io::ErrorKind::AlreadyExists => (format!("{} is there again already", crate::store::file_name(to)), false),
      _ => later(format!("{} could not be moved back. It is still in the Recycle Bin", crate::store::file_name(to))),
    }),
    Undo::Key { hive, path, tree } => {
      let spot = r.soft(*hive);
      if spot.open(path).is_ok() {
        return there(crate::store::file_name(path));
      }
      spot.hive().create_subkey_with_flags(spot.at(path), KEY_READ | KEY_WRITE).and_then(|(k, _)| write_tree(&k, tree)).map_err(|_| later(format!("{} could not be written back", crate::store::file_name(path))))
    }
    Undo::Value { hive, path, name, kind, data } => {
      let spot = r.soft(*hive);
      let k = spot.hive().create_subkey_with_flags(spot.at(path), KEY_READ | KEY_SET_VALUE);
      if k.as_ref().is_ok_and(|(k, _)| k.get_raw_value(name).is_ok()) {
        return there(name.clone());
      }
      let failed = || later(format!("{name} could not be written back"));
      let v = from_hex(data).zip(kind_of(*kind)).ok_or_else(failed)?;
      k.and_then(|(k, _)| k.set_raw_value(name, &RegValue { bytes: v.0.into(), vtype: v.1 })).map_err(|_| failed())
    }
    Undo::Service { name, tree } => {
      let failed = |_| later(format!("The service {name} could not be made again"));
      let mut tree = tree.clone();
      tree.keys.retain(|k| !["security", "enum"].contains(&k.0.to_lowercase().as_str()));
      if r.live {
        system::restore_service(name, &text_in(&tree, "ImagePath"), number_in(&tree, "Type"), number_in(&tree, "Start"), &text_in(&tree, "ObjectName")).map_err(|e| failed(e.to_string()))?;
      }
      r.services.hive().create_subkey_with_flags(r.services.at(name), KEY_READ | KEY_WRITE).and_then(|(k, _)| write_tree(&k, &tree)).map_err(|e| failed(e.to_string()))
    }
    Undo::Task { path, xml } => system::restore_task(path, xml).map_err(|_| later(format!("The task {} could not be made again", crate::store::file_name(path)))),
    Undo::Rule { rule } => system::restore_rule(rule).map_err(|_| later(format!("The firewall rule {} could not be made again", rule.name))),
  }
}

pub fn restore_all(list: &mut Vec<Undo>, r: &Roots) -> (usize, Vec<String>) {
  let (all, mut bad) = (list.len(), vec![]);
  list.retain(|u| match restore(u, r) {
    Ok(()) => false,
    Err((why, again)) => {
      bad.push(why);
      again
    }
  });
  (all - bad.len(), bad)
}
