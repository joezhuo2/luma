use super::caches::{holds, known, low, Places};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use windows::Win32::UI::Shell::*;
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
use winreg::RegKey;

pub const UNINSTALL: &str = r"Microsoft\Windows\CurrentVersion\Uninstall";
pub const APP_PATHS: &str = r"Microsoft\Windows\CurrentVersion\App Paths";
pub const RUNS: [&str; 2] = [r"Microsoft\Windows\CurrentVersion\Run", r"Microsoft\Windows\CurrentVersion\RunOnce"];

pub const SYSTEM: &str = "Windows needs this";
pub const SHARED: &str = "Several apps share this place";
pub const ODD: &str = "Luna cannot remove this place";
pub const OWN: &str = "Luna uses this";
const OTHER: &str = "This belongs to another account";

const TOP: [&str; 26] = [
  "$recycle.bin", "system volume information", "recovery", "boot", "efi", "config.msi", "windows", "windows.old", "windowsapps", "$windows.~bt", "$windows.~ws", "$winreagent", "perflogs", "intel", "amd", "nvidia", "drivers", "inetpub", "msocache", "documents and settings", "onedrivetemp",
  "program files", "program files (x86)", "programdata", "users", "xboxgames",
];
const PROGRAMS: [&str; 22] = [
  "common files", "windowsapps", "modifiablewindowsapps", "windowspowershell", "internet explorer", "dotnet", "reference assemblies", "msbuild", "microsoft", "microsoft.net", "microsoft update health tools", "nvidia corporation", "nvidia", "intel", "amd", "ati technologies", "realtek", "synaptics", "uninstall information", "installshield installation information", "package cache", "desktop.ini",
];
const DATA: [&str; 26] = [
  "microsoft", "microsoft help", "packages", "programs", "temp", "package cache", "publishers", "virtualstore", "connecteddevicesplatform", "comms", "d3dscache", "history", "temporary internet files", "application data", "usoprivate", "usoshared", "softwaredistribution", "ssh", "regid.1991-06.com.microsoft", "windowsholographicdevices", "nvidia", "nvidia corporation", "intel", "amd", "ntuser.pol", "desktop",
];
const MAKERS: [&str; 30] = [
  "google", "adobe", "apple", "apple computer", "apple computer, inc.", "apple inc.", "mozilla", "mozilla.org", "oracle", "javasoft", "jetbrains", "valve", "epic games", "electronic arts", "ea games", "ubisoft", "logitech", "logi", "hp", "dell", "lenovo", "asus", "acer", "msi", "samsung", "sony", "razer", "corsair", "autodesk", "unity",
];
const HOME: [&str; 14] = [".config", ".cache", ".local", ".ssh", ".gnupg", ".aws", ".azure", ".kube", ".docker", ".nuget", ".android", ".git", "appdata", "onedrive"];
const MENUS: [&str; 9] = ["startup", "accessories", "administrative tools", "system tools", "windows powershell", "accessibility", "maintenance", "windows system", "windows tools"];
const KEYS: [&str; 20] = [
  "microsoft", "classes", "policies", "wow6432node", "clients", "registeredapplications", "odbc", "openssh", "khronos", "intel", "nvidia corporation", "amd", "ati technologies", "realtek", "windows", "defaultuserenvironment", "synaptics", "setup", "luna", "wow6432",
];
const CLASSES: [&str; 77] = [
  "http", "https", "ftp", "mailto", "file", "exefile", "txtfile", "lnkfile", "batfile", "cmdfile", "comfile", "regfile", "inffile", "inifile", "dllfile", "scrfile", "piffile", "msi.package", "msi.patch", "clsid", "interface", "typelib", "appid", "directory", "folder", "drive", "applications", "local settings", "systemfileassociations", "unknown", "mime", "protocols", "installer", "packagedcom", "activatableclasses", "network", "printers", "allfilesystemobjects", "component categories", "wow6432node", "virtualstore", "tel",
  "xmlfile", "xslfile", "htmlfile", "mhtmlfile", "cssfile", "jsfile", "jsefile", "vbsfile", "vbefile", "wsffile", "wshfile", "svgfile", "rtffile", "jpegfile", "pngfile", "giffile", "tiffile", "ttffile", "otffile", "fonfile", "compressedfolder", "cabfolder", "chm.file", "feed", "feeds", "webcal", "webcals", "callto", "sip", "sips", "im", "conf", "sms", "ldap", "search",
];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Hive {
  User,
  Machine,
  Machine32,
}

pub const HIVES: [Hive; 3] = [Hive::User, Hive::Machine, Hive::Machine32];

#[derive(Clone, Debug, Default)]
pub struct Spot {
  pub machine: bool,
  pub path: String,
}

impl Spot {
  pub fn hive(&self) -> RegKey {
    RegKey::predef(if self.machine { HKEY_LOCAL_MACHINE } else { HKEY_CURRENT_USER })
  }

  pub fn at(&self, path: &str) -> String {
    format!(r"{}\{path}", self.path)
  }

  pub fn open(&self, path: &str) -> std::io::Result<RegKey> {
    self.hive().open_subkey(self.at(path))
  }
}

#[derive(Clone, Debug, Default)]
pub struct Roots {
  pub soft: [Spot; 3],
  pub services: Spot,
  pub places: Places,
  pub windows: PathBuf,
  pub home: PathBuf,
  pub local: PathBuf,
  pub lower: PathBuf,
  pub roaming: PathBuf,
  pub data: PathBuf,
  pub programs: Vec<PathBuf>,
  pub documents: Vec<PathBuf>,
  pub menus: Vec<PathBuf>,
  pub desks: Vec<PathBuf>,
  pub live: bool,
}

pub fn plain(s: &str) -> bool {
  let b = s.as_bytes();
  b.len() > 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && b[2] == b'\\' && !s[2..].contains(['/', ':', '*', '?', '"', '<', '>', '|']) && !s.chars().any(char::is_control) && s[3..].split('\\').all(|p| !p.is_empty() && !p.ends_with(['.', ' ']))
}

fn after<'a>(root: &Path, s: &'a str) -> Option<&'a str> {
  let r = low(root);
  (!r.is_empty() && holds(&r, s) && s.len() > r.len() + 1).then(|| &s[r.len() + 1..])
}

impl Roots {
  pub fn here() -> Roots {
    let mut places = Places::here();
    let get = |id| known(id).unwrap_or_default();
    let (local, roaming) = (get(&FOLDERID_LocalAppData), get(&FOLDERID_RoamingAppData));
    places.own.extend([&local, &roaming].into_iter().flat_map(|d| ["Luna", "Luma", "com.luna.desktop", "com.luma.desktop"].map(|n| low(&d.join(n)))));
    let programs: Vec<PathBuf> = [known(&FOLDERID_ProgramFiles), known(&FOLDERID_ProgramFilesX86), known(&FOLDERID_UserProgramFiles).or(Some(local.join("Programs")))].into_iter().flatten().collect();
    places.own.extend(programs.first().map(|p| low(&p.join("Luna"))));
    let soft = [(false, "Software"), (true, "SOFTWARE"), (true, r"SOFTWARE\WOW6432Node")].map(|(machine, p)| Spot { machine, path: p.into() });
    let documents = get(&FOLDERID_Documents);
    Roots {
      soft,
      services: Spot { machine: true, path: r"SYSTEM\CurrentControlSet\Services".into() },
      places,
      windows: get(&FOLDERID_Windows),
      home: get(&FOLDERID_Profile),
      lower: get(&FOLDERID_LocalAppDataLow),
      data: get(&FOLDERID_ProgramData),
      programs,
      documents: vec![documents.join("My Games"), documents, get(&FOLDERID_SavedGames)],
      menus: vec![get(&FOLDERID_Programs), get(&FOLDERID_CommonPrograms)],
      desks: vec![get(&FOLDERID_Desktop), get(&FOLDERID_PublicDesktop), roaming.join(r"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"), roaming.join(r"Microsoft\Internet Explorer\Quick Launch\User Pinned\StartMenu")],
      local,
      roaming,
      live: true,
    }
  }

  pub fn soft(&self, h: Hive) -> &Spot {
    &self.soft[h as usize]
  }

  pub fn of_windows(&self, path: &str) -> bool {
    holds(&low(&self.windows), &low(Path::new(path)))
  }

  pub fn for_shortcuts(&self) -> impl Iterator<Item = &PathBuf> {
    self.menus.iter().chain(&self.desks)
  }

  pub fn refuse_path(&self, path: &str) -> Option<&'static str> {
    let s = low(Path::new(path));
    if !plain(&s) {
      return Some(ODD);
    }
    let p = &self.places;
    if p.own.iter().any(|o| holds(&s, o) || holds(o, &s)) {
      return Some(OWN);
    }
    let pillars = self.programs.iter().chain(&self.documents).chain(self.for_shortcuts()).chain([&self.windows, &self.home, &self.local, &self.lower, &self.roaming, &self.data]);
    if p.known.iter().any(|k| holds(&s, k)) || p.closed.iter().any(|c| holds(&s, &c.0)) || pillars.into_iter().any(|r| holds(&s, &low(r))) || self.of_windows(&s) {
      return Some(SYSTEM);
    }
    let comps: Vec<&str> = s[3..].split('\\').collect();
    if TOP.contains(&comps[0]) && (comps.len() == 1 || TOP[..21].contains(&comps[0])) {
      return Some(SYSTEM);
    }
    if let Some(inside) = self.for_shortcuts().find_map(|m| after(m, &s)) {
      return MENUS.contains(&inside).then_some(SYSTEM);
    }
    if holds(&p.users, &s) && !holds(&low(&self.home), &s) {
      return Some(OTHER);
    }
    let first = |s: &str| s.split('\\').next().unwrap_or_default().to_string();
    if let Some(r) = self.programs.iter().find_map(|d| after(d, &s)) {
      let f = first(r);
      return (PROGRAMS.contains(&f.as_str()) || MAKERS.contains(&r) || f.starts_with("windows ")).then_some(SHARED);
    }
    if let Some(r) = after(&self.data, &s).or(after(&self.local, &s)) {
      let parts: Vec<&str> = r.split('\\').collect();
      let own_place = match parts[..] {
        ["package cache", id] => id.starts_with('{'),
        ["packages", family] => family.contains('_'),
        ["microsoft", "winget", "packages", ..] => parts.len() == 4,
        _ => false,
      };
      return (DATA.contains(&parts[0]) && !own_place || MAKERS.contains(&r)).then_some(SHARED);
    }
    if let Some(r) = after(&self.roaming, &s).or(after(&self.lower, &s)) {
      return (DATA.contains(&first(r).as_str()) || MAKERS.contains(&r)).then_some(SHARED);
    }
    after(&self.home, &s).is_some_and(|r| HOME.contains(&first(r).as_str())).then_some(SHARED)
  }

  pub fn refuse_key(&self, path: &str) -> Option<&'static str> {
    let p = path.to_lowercase();
    if p.chars().any(char::is_control) || p.split('\\').any(|c| c.trim().is_empty() || c == "." || c == "..") {
      return Some(ODD);
    }
    let under = |root: &str| p.strip_prefix(&format!("{}\\", root.to_lowercase())).filter(|r| !r.contains('\\')).map(str::to_string);
    if under(UNINSTALL).is_some() || under(APP_PATHS).is_some_and(|k| k.ends_with(".exe")) || under(r"Classes\Applications").is_some_and(|k| k.ends_with(".exe")) {
      return None;
    }
    if let Some(k) = under("Classes") {
      return (k.starts_with(['.', '*']) || k.starts_with("ms-") || k.starts_with("microsoft") || k.starts_with("windows") || CLASSES.contains(&k.as_str())).then_some(SYSTEM);
    }
    let parts: Vec<&str> = p.split('\\').collect();
    (parts.len() > 2 || KEYS.contains(&parts[0]) || MAKERS.contains(&p.as_str()) || parts[0].starts_with("microsoft")).then_some(SHARED)
  }

  pub fn refuse_value(&self, path: &str, name: &str) -> Option<&'static str> {
    (!RUNS.iter().any(|r| r.eq_ignore_ascii_case(path)) || name.is_empty() || name.chars().any(char::is_control)).then_some(ODD)
  }
}
