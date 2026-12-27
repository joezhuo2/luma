use super::apps;
use crate::canvas::{pcw, wide};
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use winreg::enums::{RegType, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_SET_VALUE};
use winreg::{RegKey, RegValue};

const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const RUN32: &str = r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run";
const APPROVED: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved";
const PACKAGES: &str = r"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\SystemAppData";
const HOSTS: &[&str] = &["cmd", "powershell", "pwsh", "wscript", "cscript", "rundll32", "mshta", "conhost", "msiexec", "node", "python", "pythonw", "java", "javaw", "update"];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Place {
  User,
  Machine,
  Machine32,
  UserFolder,
  MachineFolder,
  Package,
}

impl Place {
  fn approved(self) -> &'static str {
    match self {
      Place::Machine32 => "Run32",
      Place::UserFolder | Place::MachineFolder => "StartupFolder",
      _ => "Run",
    }
  }

  fn for_everyone(self) -> bool {
    matches!(self, Place::Machine | Place::Machine32 | Place::MachineFolder)
  }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Entry {
  pub place: Place,
  pub key: String,
  pub name: String,
  pub on: bool,
}

impl Entry {
  pub fn id(&self) -> String {
    format!("{:?}:{}", self.place, self.key)
  }
}

fn hive(place: Place) -> RegKey {
  RegKey::predef(if place.for_everyone() { HKEY_LOCAL_MACHINE } else { HKEY_CURRENT_USER })
}

fn is_on(bytes: Option<&[u8]>) -> bool {
  bytes.and_then(|b| b.first()).is_none_or(|b| b % 2 == 0)
}

fn mark(on: bool, now: u64) -> [u8; 12] {
  let mut b = [0; 12];
  b[0] = if on { 2 } else { 3 };
  if !on {
    b[4..].copy_from_slice(&now.to_le_bytes());
  }
  b
}

pub fn expand(s: &str) -> String {
  let mut parts = s.split('%');
  let mut out = parts.next().unwrap_or_default().to_string();
  let mut rest: Vec<&str> = parts.collect();
  rest.reverse();
  while let Some(name) = rest.pop() {
    match std::env::var(name) {
      Ok(v) if !rest.is_empty() => {
        out += &v;
        out += rest.pop().unwrap_or_default();
      }
      _ => {
        out.push('%');
        out += name;
      }
    }
  }
  out
}

pub fn exe_of(command: &str, exists: impl Fn(&str) -> bool) -> Option<String> {
  let s = command.trim();
  if let Some(rest) = s.strip_prefix('"') {
    return rest.split('"').next().filter(|p| !p.is_empty()).map(String::from);
  }
  let ends = s.match_indices(' ').map(|m| m.0).chain([s.len()]);
  let tries: Vec<&str> = ends.map(|i| &s[..i]).filter(|p| p.to_ascii_lowercase().ends_with(".exe")).collect();
  tries.iter().find(|p| exists(p)).or(tries.first()).map(|p| p.to_string())
}

fn name_of(key: &str, command: &str) -> String {
  let exe = exe_of(&expand(command), |p| Path::new(p).is_file()).filter(|p| {
    let stem = Path::new(p).file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default();
    !HOSTS.contains(&stem.as_str())
  });
  exe.and_then(|p| apps::describe(&p)).unwrap_or_else(|| key.to_string())
}

fn state(place: Place, key: &str) -> bool {
  let at = hive(place).open_subkey(format!(r"{APPROVED}\{}", place.approved()));
  is_on(at.and_then(|k| k.get_raw_value(key)).ok().as_ref().map(|v| &v.bytes[..]))
}

fn from_run(place: Place, path: &str, out: &mut Vec<Entry>) -> std::io::Result<()> {
  let run = match hive(place).open_subkey(path) {
    Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
    r => r?,
  };
  for (key, _) in run.enum_values().flatten() {
    let command: String = run.get_value(&key).unwrap_or_default();
    if !key.is_empty() && !command.trim().is_empty() {
      out.push(Entry { place, name: name_of(&key, &command), on: state(place, &key), key });
    }
  }
  Ok(())
}

fn from_folder(place: Place, folder: &Path, out: &mut Vec<Entry>) {
  for f in std::fs::read_dir(folder).into_iter().flatten().flatten() {
    let key = f.file_name().to_string_lossy().into_owned();
    if key.eq_ignore_ascii_case("desktop.ini") || !f.path().is_file() {
      continue;
    }
    let name = Path::new(&key).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    out.push(Entry { place, name, on: state(place, &key), key });
  }
}

fn from_packages(out: &mut Vec<Entry>) {
  let Ok(root) = RegKey::predef(HKEY_CURRENT_USER).open_subkey(PACKAGES) else { return };
  let manager = windows::Management::Deployment::PackageManager::new();
  for family in root.enum_keys().flatten() {
    let Ok(app) = root.open_subkey(&family) else { continue };
    let tasks: Vec<(String, u32)> = app.enum_keys().flatten().filter_map(|t| Some((app.open_subkey(&t).ok()?.get_value("State").ok()?, t))).map(|(s, t)| (t, s)).filter(|t| t.1 <= 2).collect();
    if tasks.is_empty() {
      continue;
    }
    let found = manager.as_ref().ok().and_then(|m| m.FindPackagesByUserSecurityIdPackageFamilyName(&"".into(), &family.as_str().into()).ok());
    let Some(name) = found.and_then(|l| l.into_iter().next()).and_then(|p| p.DisplayName().ok()) else { continue };
    for (task, state) in tasks {
      out.push(Entry { place: Place::Package, key: format!(r"{family}\{task}"), name: name.to_string(), on: state == 2 });
    }
  }
}

fn folder(id: &windows::core::GUID) -> PathBuf {
  use windows::Win32::UI::Shell::{SHGetKnownFolderPath, KF_FLAG_DEFAULT};
  PathBuf::from(unsafe { SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None) }.map(super::take).unwrap_or_default())
}

fn tidy(mut list: Vec<Entry>) -> Vec<Entry> {
  let names: Vec<String> = list.iter().map(|e| e.name.to_lowercase()).collect();
  for (i, e) in list.iter_mut().enumerate() {
    if names.iter().filter(|n| **n == names[i]).count() > 1 {
      let key = e.key.rsplit('\\').next().unwrap_or_default();
      if !key.eq_ignore_ascii_case(&e.name) {
        e.name = format!("{} ({key})", e.name);
      }
    }
  }
  list.sort_by_key(|e| (e.name.to_lowercase(), e.id()));
  list
}

pub fn list() -> Result<Vec<Entry>, String> {
  use windows::Win32::UI::Shell::{FOLDERID_CommonStartup, FOLDERID_Startup};
  let mut out = vec![];
  let read = from_run(Place::User, RUN, &mut out).and_then(|_| from_run(Place::Machine, RUN, &mut out)).and_then(|_| from_run(Place::Machine32, RUN32, &mut out));
  read.map_err(|_| "Windows did not share the startup apps".to_string())?;
  from_folder(Place::UserFolder, &folder(&FOLDERID_Startup), &mut out);
  from_folder(Place::MachineFolder, &folder(&FOLDERID_CommonStartup), &mut out);
  from_packages(&mut out);
  Ok(tidy(out))
}

fn write(root: &RegKey, path: &str, key: &str, bytes: &[u8]) -> std::io::Result<()> {
  let (at, _) = root.create_subkey_with_flags(path, KEY_READ | KEY_SET_VALUE)?;
  at.set_raw_value(key, &RegValue { bytes: bytes.into(), vtype: RegType::REG_BINARY })
}

fn reg_args(place: Place, key: &str, bytes: &[u8]) -> Option<String> {
  if key.contains('"') || key.ends_with('\\') || key.chars().any(char::is_control) {
    return None;
  }
  let hex: String = bytes.iter().map(|b| format!("{b:02X}")).collect();
  Some(format!(r#"add "HKLM\{APPROVED}\{}" /v "{key}" /t REG_BINARY /d {hex} /f"#, place.approved()))
}

fn as_admin(args: &str) -> Result<bool, windows::core::Error> {
  use windows::Win32::Foundation::CloseHandle;
  use windows::Win32::System::SystemInformation::GetSystemDirectoryW;
  use windows::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject};
  use windows::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
  use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;
  unsafe {
    let mut buf = [0u16; 260];
    GetSystemDirectoryW(Some(&mut buf));
    let (verb, file, args) = (wide("runas"), wide(&format!(r"{}\reg.exe", super::text(&buf))), wide(args));
    let mut e = SHELLEXECUTEINFOW { cbSize: size_of::<SHELLEXECUTEINFOW>() as u32, fMask: SEE_MASK_NOCLOSEPROCESS, lpVerb: pcw(&verb), lpFile: pcw(&file), lpParameters: pcw(&args), nShow: SW_HIDE.0, ..Default::default() };
    ShellExecuteExW(&mut e)?;
    let mut code = 1;
    WaitForSingleObject(e.hProcess, 15_000);
    let _ = GetExitCodeProcess(e.hProcess, &mut code);
    let _ = CloseHandle(e.hProcess);
    Ok(code == 0)
  }
}

pub fn set(e: &Entry, on: bool) -> Result<(), String> {
  let failed = || format!("Windows did not change {}", e.name);
  if e.place == Place::Package {
    let at = RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(format!(r"{PACKAGES}\{}", e.key), KEY_READ | KEY_SET_VALUE).map_err(|_| failed())?;
    at.set_value("State", &(if on { 2u32 } else { 1 })).map_err(|_| failed())?;
    if on {
      let _ = at.set_value("UserEnabledStartupOnce", &1u32);
    }
    return Ok(());
  }
  let now = unsafe { windows::Win32::System::SystemInformation::GetSystemTimeAsFileTime() };
  let bytes = mark(on, (now.dwHighDateTime as u64) << 32 | now.dwLowDateTime as u64);
  match write(&hive(e.place), &format!(r"{APPROVED}\{}", e.place.approved()), &e.key, &bytes) {
    Err(x) if x.kind() == ErrorKind::PermissionDenied && e.place.for_everyone() => {
      let args = reg_args(e.place, &e.key, &bytes).ok_or_else(failed)?;
      as_admin(&args).map_err(|_| format!("{} needs administrator permission to change", e.name))?;
    }
    r => r.map_err(|_| failed())?,
  }
  if state(e.place, &e.key) == on { Ok(()) } else { Err(failed()) }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_mark_says_on_or_off() {
    assert!(is_on(None) && is_on(Some(&[])) && is_on(Some(&[6, 0])));
    assert!(!is_on(Some(&[3, 0])) && !is_on(Some(&[7])));
    assert_eq!(mark(true, 9), [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert_eq!(mark(false, 0x0102), [3, 0, 0, 0, 2, 1, 0, 0, 0, 0, 0, 0]);
  }

  #[test]
  fn the_program_is_found_in_a_command() {
    let none = |_: &str| false;
    assert_eq!(exe_of(r#""C:\My App\a.exe" --quiet"#, none).as_deref(), Some(r"C:\My App\a.exe"));
    assert_eq!(exe_of(r"C:\My App\b.exe --open c.exe", |p| p == r"C:\My App\b.exe").as_deref(), Some(r"C:\My App\b.exe"));
    assert_eq!(exe_of(r"C:\a.exe x.exe", none).as_deref(), Some(r"C:\a.exe"));
    assert_eq!(exe_of("explorer", none), None);
    assert_eq!(exe_of("\"", none), None);
    let root = std::env::var("SystemRoot").unwrap();
    assert_eq!(expand(r"%SystemRoot%\x.exe 5% %no such%"), format!(r"{root}\x.exe 5% %no such%"));
    assert_eq!(name_of("Thing", r"C:\nowhere\thing.exe"), "Thing");
    assert_eq!(name_of("Script", r"%SystemRoot%\System32\cmd.exe /c x"), "Script");
    assert_ne!(name_of("Pad", r"%SystemRoot%\System32\notepad.exe"), "Pad");
  }

  #[test]
  fn an_admin_change_cannot_carry_other_commands() {
    let args = reg_args(Place::Machine32, "My App", &mark(true, 0)).unwrap();
    assert!(args.ends_with(r#"StartupApproved\Run32" /v "My App" /t REG_BINARY /d 020000000000000000000000 /f"#), "{args}");
    assert!([r#"a" /f & x"#, r"a\", "a\nb"].iter().all(|k| reg_args(Place::Machine, k, &[2]).is_none()));
  }

  #[test]
  fn a_change_is_written_and_read_back() {
    let path = format!(r"Software\LunaTest\{}", std::process::id());
    let root = RegKey::predef(HKEY_CURRENT_USER);
    for on in [false, true] {
      write(&root, &path, "App", &mark(on, 77)).unwrap();
      let v = root.open_subkey(&path).unwrap().get_raw_value("App").unwrap();
      assert!(v.vtype == RegType::REG_BINARY && v.bytes.len() == 12);
      assert_eq!(is_on(Some(&v.bytes)), on);
    }
    root.delete_subkey_all(&path).unwrap();
    let _ = root.delete_subkey(r"Software\LunaTest");
  }

  #[test]
  fn entries_with_one_name_are_told_apart() {
    let e = |place, key: &str, name: &str| Entry { place, key: key.into(), name: name.into(), on: true };
    let names: Vec<String> = tidy(vec![e(Place::User, "b", "Same"), e(Place::Machine, "a", "same"), e(Place::Package, r"F\T", "Alone")]).into_iter().map(|e| e.name).collect();
    assert_eq!(names, ["Alone", "same (a)", "Same (b)"]);
  }

  #[test]
  fn this_machine_lists_without_failing() {
    super::super::com_worker();
    assert!(list().unwrap().iter().all(|e| !e.name.is_empty()));
  }
}
