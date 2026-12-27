use crate::canvas::{pcw, wide};
use crate::sys::take;
use windows::core::{Interface, HSTRING, PCWSTR};
use windows::Win32::Storage::EnhancedStorage::{PKEY_AppUserModel_ID, PKEY_Link_TargetParsingPath};
use windows::Win32::System::Com::{CoCreateInstance, IPersistFile, CLSCTX_INPROC_SERVER, STGM_READ};
use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
use windows::Win32::UI::Shell::*;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

#[derive(Clone, Debug, PartialEq)]
pub struct App {
  pub id: String,
  pub name: String,
}

pub fn shell_name(id: &str) -> String {
  if is_path(id) { id.to_string() } else { format!("shell:AppsFolder\\{id}") }
}

pub fn is_path(id: &str) -> bool {
  let b = id.as_bytes();
  (b.len() > 2 && b[1] == b':' && (b[2] == b'\\' || b[2] == b'/')) || id.starts_with("\\\\")
}

pub fn installed() -> Vec<App> {
  let found = (|| -> windows::core::Result<Vec<App>> {
    unsafe {
      let folder: IShellItem = SHCreateItemFromParsingName(windows::core::w!("shell:AppsFolder"), None)?;
      let items: IEnumShellItems = folder.BindToHandler(None, &BHID_EnumItems)?;
      let mut out = vec![];
      loop {
        let mut next = [None];
        let mut n = 0;
        if items.Next(&mut next, Some(&mut n)).is_err() || n == 0 {
          break;
        }
        let Some(i) = next[0].take() else { break };
        let name = i.GetDisplayName(SIGDN_NORMALDISPLAY).map(take).unwrap_or_default();
        let id = i.GetDisplayName(SIGDN_PARENTRELATIVEPARSING).map(take).unwrap_or_default();
        if !name.is_empty() && !id.is_empty() {
          out.push(App { id, name });
        }
      }
      Ok(out)
    }
  })();
  let mut apps = found.unwrap_or_default();
  apps.retain(|a| !a.id.starts_with("http") && !a.name.to_lowercase().starts_with("uninstall"));
  apps.sort_by_key(|a| a.name.to_lowercase());
  apps
}

pub fn describe(path: &str) -> Option<String> {
  use windows::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};
  let name = wide(path);
  unsafe {
    let size = GetFileVersionInfoSizeW(pcw(&name), None);
    if size == 0 {
      return None;
    }
    let mut data = vec![0u8; size as usize];
    GetFileVersionInfoW(pcw(&name), None, size, data.as_mut_ptr() as _).ok()?;
    let ask = |what: &str| {
      let (what, mut at, mut n) = (wide(what), std::ptr::null_mut(), 0u32);
      (VerQueryValueW(data.as_ptr() as _, pcw(&what), &mut at, &mut n).as_bool() && !at.is_null() && n > 0).then_some((at as *const u16, n as usize))
    };
    let mut tongues = vec![];
    if let Some((at, bytes)) = ask("\\VarFileInfo\\Translation") {
      let all = std::slice::from_raw_parts(at, bytes / 2);
      tongues.extend(all.chunks_exact(2).map(|t| format!("{:04x}{:04x}", t[0], t[1])));
    }
    tongues.extend(["040904b0".into(), "040904e4".into()]);
    tongues.iter().find_map(|t| {
      let (at, n) = ask(&format!("\\StringFileInfo\\{t}\\FileDescription"))?;
      let s = crate::sys::text(std::slice::from_raw_parts(at, n)).trim().to_string();
      (!s.is_empty()).then_some(s)
    })
  }
}

pub fn open(target: &str, args: &str, verb: Option<&str>) -> bool {
  let (t, a) = (wide(target), wide(args));
  let v = verb.map(wide);
  let r = unsafe { ShellExecuteW(None, v.as_ref().map(|v| pcw(v)).unwrap_or(PCWSTR::null()), pcw(&t), if args.is_empty() { PCWSTR::null() } else { pcw(&a) }, PCWSTR::null(), SW_SHOWNORMAL) };
  r.0 as isize > 32
}

pub fn launch(id: &str) -> bool {
  if is_path(id) { open(id, "", None) } else { open("explorer.exe", &shell_name(id), None) }
}

pub fn launch_as_admin(id: &str) -> bool {
  open(&shell_name(id), "", Some("runas"))
}

pub fn reveal(path: &str) -> bool {
  open("explorer.exe", &format!("/select,\"{path}\""), None)
}

pub struct Shortcut {
  pub target: String,
  pub app: Option<String>,
}

pub fn target_of(id: &str) -> Option<String> {
  if is_path(id) {
    return Some(id.into());
  }
  let item: IShellItem2 = unsafe { SHCreateItemFromParsingName(&HSTRING::from(shell_name(id)), None) }.ok()?;
  unsafe { item.GetString(&PKEY_Link_TargetParsingPath) }.ok().map(take).filter(|t| is_path(t))
}

pub fn read_shortcut(path: &str) -> Option<Shortcut> {
  unsafe {
    let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).ok()?;
    link.cast::<IPersistFile>().ok()?.Load(&HSTRING::from(path), STGM_READ).ok()?;
    let mut buf = [0u16; 1024];
    let _ = link.GetPath(&mut buf, std::ptr::null_mut(), 0);
    let app = link.cast::<IPropertyStore>().ok().and_then(|s| s.GetValue(&PKEY_AppUserModel_ID).ok()).and_then(|v| windows::Win32::System::Com::StructuredStorage::PropVariantToStringAlloc(&v).ok()).map(take).filter(|s| !s.is_empty());
    Some(Shortcut { target: crate::sys::text(&buf), app })
  }
}

pub fn windows_pins() -> Vec<String> {
  let dir = std::path::PathBuf::from(std::env::var_os("APPDATA").unwrap_or_default()).join("Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar");
  let mut files: Vec<_> = std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("lnk"))).collect();
  files.sort();
  files
    .iter()
    .filter_map(|p| read_shortcut(&p.to_string_lossy()))
    .filter_map(|s| s.app.or((!s.target.is_empty()).then_some(s.target)))
    .collect()
}

pub fn steam_games() -> Vec<App> {
  let Some(root) = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER).open_subkey("Software\\Valve\\Steam").ok().and_then(|k| k.get_value::<String, _>("SteamPath").ok()) else { return vec![] };
  let apps = std::path::Path::new(&root).join("steamapps");
  let libraries = std::fs::read_to_string(apps.join("libraryfolders.vdf")).map(|t| vdf_values(&t, "path")).unwrap_or_default();
  let mut dirs: Vec<std::path::PathBuf> = libraries.iter().map(|l| std::path::Path::new(&l.replace("\\\\", "\\")).join("steamapps")).collect();
  if dirs.is_empty() {
    dirs.push(apps);
  }
  let mut out: Vec<App> = dirs
    .iter()
    .flat_map(|d| std::fs::read_dir(d).into_iter().flatten().flatten())
    .filter(|e| e.file_name().to_string_lossy().starts_with("appmanifest_"))
    .filter_map(|e| {
      let t = std::fs::read_to_string(e.path()).ok()?;
      let (id, name) = (vdf_values(&t, "appid").pop()?, vdf_values(&t, "name").into_iter().next()?);
      (id != "228980").then(|| App { id: format!("steam://rungameid/{id}"), name })
    })
    .collect();
  out.sort_by_key(|a| a.name.to_lowercase());
  out.dedup_by(|a, b| a.id == b.id);
  out
}

fn vdf_values(text: &str, key: &str) -> Vec<String> {
  text
    .lines()
    .filter_map(|l| {
      let mut parts = l.trim().split('"').filter(|s| !s.trim().is_empty());
      (parts.next()? == key).then(|| parts.next().map(str::to_string)).flatten()
    })
    .collect()
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn reads_steam_files() {
    let t = "\"libraryfolders\"\n{\n\t\"0\"\n\t{\n\t\t\"path\"\t\t\"C:\\\\Steam\"\n\t\t\"label\"\t\t\"\"\n\t}\n}";
    assert_eq!(vdf_values(t, "path"), ["C:\\\\Steam"]);
    assert_eq!(vdf_values("\"name\"\t\t\"Half-Life 2\"", "name"), ["Half-Life 2"]);
  }

  #[test]
  fn paths_and_app_ids_are_told_apart() {
    assert!(is_path("C:\\a\\b.exe") && is_path("\\\\server\\x.exe"));
    assert!(!is_path("Microsoft.WindowsTerminal_8wekyb3d8bbwe!App"));
    assert_eq!(shell_name("Chrome"), "shell:AppsFolder\\Chrome");
  }

  #[test]
  fn finds_installed_apps() {
    crate::sys::com_worker();
    let apps = installed();
    assert!(apps.len() > 10);
  }
}

pub fn uninstall() -> bool {
  open("ms-settings:appsfeatures", "", None)
}
