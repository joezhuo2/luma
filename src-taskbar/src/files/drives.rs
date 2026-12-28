use crate::canvas::{pcw, wide};
use crate::sys::{take, text};
use std::path::{Path, PathBuf};
use windows::core::{w, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::NetworkManagement::WNet::WNetGetConnectionW;
use windows::Win32::Storage::FileSystem::*;
use windows::Win32::System::IO::DeviceIoControl;
use windows::Win32::UI::Shell::*;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
  Fixed,
  Usb,
  Net,
  Disc,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Drive {
  pub root: String,
  pub name: String,
  pub kind: Kind,
  pub free: u64,
  pub all: u64,
}

const ASK_STORAGE: u32 = 0x002d_1400;
const ON_CABLE: [u32; 3] = [7, 12, 13];

fn bus(letter: &str) -> Option<u32> {
  unsafe {
    let name = wide(&format!("\\\\.\\{letter}"));
    let h = CreateFileW(pcw(&name), 0, FILE_SHARE_READ | FILE_SHARE_WRITE, None, OPEN_EXISTING, FILE_FLAGS_AND_ATTRIBUTES(0), None).ok()?;
    let ask = [0u32; 3];
    let mut out = [0u32; 256];
    let mut n = 0;
    let done = DeviceIoControl(h, ASK_STORAGE, Some(ask.as_ptr() as _), 12, Some(out.as_mut_ptr() as _), 1024, Some(&mut n), None).is_ok();
    let _ = CloseHandle(HANDLE(h.0));
    (done && n >= 32).then(|| out[7])
  }
}

fn label(root: &[u16]) -> Option<String> {
  let mut out = [0u16; 261];
  unsafe { GetVolumeInformationW(pcw(root), Some(&mut out), None, None, None, None) }.ok()?;
  Some(text(&out))
}

fn shared_as(letter: &str) -> Option<String> {
  let name = wide(letter);
  let mut out = [0u16; 512];
  let mut n = out.len() as u32;
  let done = unsafe { WNetGetConnectionW(pcw(&name), Some(PWSTR(out.as_mut_ptr())), &mut n) };
  (done.0 == 0).then(|| text(&out))
}

fn fill(d: &mut Drive) {
  let root = wide(&d.root);
  let (mut free, mut all) = (0, 0);
  if unsafe { GetDiskFreeSpaceExW(pcw(&root), Some(&mut free), Some(&mut all), None) }.is_ok() {
    (d.free, d.all) = (free, all);
  }
}

pub fn list(ask_network: bool) -> Vec<Drive> {
  let all = unsafe { GetLogicalDrives() };
  let mut out = vec![];
  for i in (0..26u8).filter(|i| all & (1 << i) != 0) {
    let letter = format!("{}:", (b'A' + i) as char);
    let root = wide(&format!("{letter}\\"));
    let kind = match unsafe { GetDriveTypeW(pcw(&root)) } {
      2 => Kind::Usb,
      3 if bus(&letter).is_some_and(|b| ON_CABLE.contains(&b)) => Kind::Usb,
      3 | 6 => Kind::Fixed,
      4 => Kind::Net,
      5 => Kind::Disc,
      _ => continue,
    };
    let known = match kind {
      Kind::Net => shared_as(&letter).map(|s| s.trim_start_matches('\\').rsplit_once('\\').map_or(s.clone(), |(server, share)| format!("{share} on {server}"))),
      _ => label(&root).filter(|l| !l.is_empty()),
    };
    let name = known.unwrap_or_else(|| match kind {
      Kind::Fixed => "Disk".into(),
      Kind::Usb => "USB drive".into(),
      Kind::Net => "Network drive".into(),
      Kind::Disc => "Disc drive".into(),
    });
    let mut d = Drive { root: format!("{letter}\\"), name, kind, free: 0, all: 0 };
    if kind != Kind::Net || ask_network {
      fill(&mut d);
    }
    out.push(d);
  }
  out
}

pub fn eject(root: &str) -> bool {
  let name = wide(root);
  let mut s = SHELLEXECUTEINFOW { cbSize: size_of::<SHELLEXECUTEINFOW>() as u32, fMask: SEE_MASK_INVOKEIDLIST | SEE_MASK_NOASYNC, lpVerb: w!("eject"), lpFile: pcw(&name), ..Default::default() };
  unsafe { ShellExecuteExW(&mut s) }.is_ok()
}

#[derive(Clone, Debug, PartialEq)]
pub struct Known {
  pub name: String,
  pub icon: char,
  pub path: PathBuf,
}

pub fn known() -> Vec<Known> {
  let list = [(&FOLDERID_Desktop, "Desktop", '\u{E7F4}'), (&FOLDERID_Downloads, "Downloads", '\u{E896}'), (&FOLDERID_Documents, "Documents", '\u{E8A5}'), (&FOLDERID_Pictures, "Pictures", '\u{E8B9}'), (&FOLDERID_Music, "Music", '\u{E8D6}'), (&FOLDERID_Videos, "Videos", '\u{E714}')];
  list.into_iter().filter_map(|(id, name, icon)| Some(Known { name: name.into(), icon, path: take(unsafe { SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None) }.ok()?).into() })).collect()
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Marks {
  pub downloads: Option<PathBuf>,
  pub pictures: Option<PathBuf>,
}

impl Marks {
  pub fn of(known: &[Known]) -> Marks {
    let at = |n: &str| known.iter().find(|k| k.name == n).map(|k| k.path.clone());
    Marks { downloads: at("Downloads"), pictures: at("Pictures") }
  }
}

pub fn clouds() -> Vec<Known> {
  let mut out: Vec<Known> = vec![];
  for v in ["OneDriveConsumer", "OneDriveCommercial", "OneDrive"] {
    let Some(p) = std::env::var_os(v).map(PathBuf::from).filter(|p| p.is_dir()) else { continue };
    if !out.iter().any(|k| super::paths::same(&k.path, &p)) {
      out.push(Known { name: super::paths::name(&p), icon: '\u{E753}', path: p });
    }
  }
  out
}

fn distro(name: &str) -> Option<Known> {
  let inner = ["docker-desktop", "rancher-desktop"].iter().any(|n| name.starts_with(n));
  (!inner && !name.is_empty()).then(|| Known { name: name.into(), icon: super::views::folder_glyph(false), path: format!("\\\\wsl.localhost\\{name}\\").into() })
}

pub fn linux() -> Vec<Known> {
  let Ok(all) = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER).open_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Lxss") else { return vec![] };
  let ready = |k: &winreg::RegKey| k.get_value::<u32, _>("State").is_ok_and(|s| s == 1);
  let mut out: Vec<Known> = all.enum_keys().flatten().filter_map(|k| all.open_subkey(k).ok()).filter(ready).filter_map(|k| distro(&k.get_value::<String, _>("DistributionName").ok()?)).collect();
  out.sort_by_key(|k| k.name.to_lowercase());
  out
}

pub fn drive_of(path: &Path) -> Option<String> {
  super::paths::root(path).map(|r| r.to_string_lossy().to_uppercase())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn this_computer_has_a_system_drive_and_folders() {
    let all = list(false);
    let c = all.iter().find(|d| d.root == "C:\\").unwrap();
    assert!(c.kind == Kind::Fixed && c.all > c.free && c.free > 0, "{c:?}");
    assert!(known().iter().any(|k| k.name == "Downloads"));
    assert_eq!(drive_of(Path::new("c:\\x\\y")), Some("C:\\".into()));
  }

  #[test]
  fn a_linux_system_is_a_folder_and_helpers_of_other_apps_are_not() {
    let u = distro("Ubuntu-24.04").unwrap();
    assert_eq!(super::super::paths::root(&u.path), Some(u.path.clone()));
    assert_eq!(u.path, Path::new("\\\\wsl.localhost\\Ubuntu-24.04\\"));
    assert!(["docker-desktop", "docker-desktop-data", ""].iter().all(|n| distro(n).is_none()));
  }

  #[test]
  #[ignore = "starts WSL"]
  fn a_linux_system_lists_its_folders() {
    for k in linux() {
      let names: Vec<_> = std::fs::read_dir(super::super::paths::whole(&k.path)).unwrap().flatten().map(|e| e.file_name()).collect();
      assert!(names.iter().any(|n| n == "home"), "{}: {names:?}", k.name);
    }
  }
}
