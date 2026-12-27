use super::apps::{read_shortcut, target_of};
use super::caches::{holds, known, low};
use super::clean::weigh;
use super::roots::{plain, Hive, Roots, HIVES, OWN, UNINSTALL};
use super::startup::{exe_of, expand};
use crate::canvas::{pcw, wide};
use crate::when::Day;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use windows::ApplicationModel::{Package, PackageSignatureKind};
use windows::Management::Deployment::PackageManager;
use windows::Win32::System::ApplicationInstallationAndServicing::{MsiQueryProductStateW, INSTALLSTATE_UNKNOWN};
use winreg::RegKey;

const RUNTIME: &str = "Other apps need this to run";
const DRIVER: &str = "This is a driver, or belongs to one";
const PART: &str = "This is part of Windows";

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Program {
  pub id: String,
  pub hive: Option<Hive>,
  pub key: String,
  pub full: String,
  pub name: String,
  pub maker: String,
  pub version: String,
  pub folder: Option<String>,
  pub paths: Vec<String>,
  pub exes: Vec<String>,
  pub picture: String,
  pub size: u64,
  pub at: i64,
  pub used: i64,
  pub command: String,
  pub broken: bool,
  pub part: bool,
  pub stays: Option<&'static str>,
}

impl Program {
  pub fn store(&self) -> bool {
    self.hive.is_none()
  }

  pub fn shown(&self) -> bool {
    !self.part && self.stays.is_none()
  }

  pub fn code(&self) -> Option<String> {
    is_guid(&self.key).then(|| self.key.to_lowercase())
  }

  pub fn called(&self) -> Vec<String> {
    let store = self.store().then(|| self.key.split('_').next().unwrap_or_default().rsplit('.').next().unwrap_or_default());
    let key = self.key.strip_suffix("_is1").unwrap_or(&self.key);
    let key = (!key.starts_with('{') && self.hive.is_some()).then_some(key);
    let exes = self.exes.iter().filter_map(|e| Path::new(e).file_stem()).map(|n| n.to_string_lossy().into_owned());
    let mut out: Vec<String> = [Some(self.name.as_str()), store, key].into_iter().flatten().map(short).chain(exes.map(|e| short(&e))).collect();
    out.sort();
    out.dedup();
    out.retain(|n| telling(n));
    out
  }

  pub fn names(&self) -> Vec<String> {
    let mut out = self.called();
    let folder = self.folder.as_deref().map(|f| short(&crate::store::file_name(f)));
    out.extend(folder.filter(|f| telling(f) && !out.contains(f)));
    out
  }
}

pub fn solid(folder: &str, called: &[String], roots: &Roots) -> bool {
  let p = Path::new(folder);
  let name = |p: &Path| short(&p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
  let up = p.parent().unwrap_or(p);
  called.contains(&name(p)) || called.contains(&name(up)) || telling(&name(p)) && roots.programs.iter().any(|r| low(r) == low(up))
}

pub fn is_guid(s: &str) -> bool {
  s.len() == 38 && s.starts_with('{') && s.ends_with('}') && windows::core::GUID::try_from(&s[1..37]).is_ok()
}

const VAGUE: [&str; 74] = [
  "app", "apps", "application", "client", "launcher", "desktop", "setup", "install", "installer", "uninstall", "uninstaller", "update", "updater", "helper", "service", "services", "tools", "tool", "games", "game", "data", "bin", "common", "main", "start", "run", "user", "users", "windows", "microsoft", "google", "adobe", "apple", "mozilla", "nvidia", "amd",
  "intel", "realtek", "oracle", "java", "python", "node", "electron", "temp", "cache", "logs", "program", "programs", "packages", "system", "web", "server", "default", "public", "shared", "sdk", "music", "photos", "video", "camera", "mail", "store", "documents", "downloads", "pictures", "videos", "current", "software", "luna", "luma", "unins000", "editor", "studio", "player",
];

pub fn telling(n: &str) -> bool {
  n.chars().count() > 2 && !VAGUE.contains(&n) && n.chars().any(char::is_alphabetic)
}

pub fn short(name: &str) -> String {
  let mut s = name.to_lowercase();
  for (a, b) in [('(', ')'), ('[', ']')] {
    while let (Some(i), Some(j)) = (s.find(a), s.find(b)) {
      if j < i {
        break;
      }
      s.replace_range(i..j + b.len_utf8(), " ");
    }
  }
  let mut words: Vec<&str> = s.split_whitespace().collect();
  while words.len() > 1 {
    let last = words[words.len() - 1];
    let number = last.trim_start_matches('v').starts_with(|c: char| c.is_ascii_digit());
    if !number && !["version", "x64", "x86", "arm64", "bit", "-", "beta", "preview"].contains(&last) {
      break;
    }
    words.pop();
  }
  words.concat().chars().filter(|c| c.is_alphanumeric() || *c == '+' || *c == '#').collect()
}

pub fn maker(name: &str) -> String {
  const EXTRA: [&str; 24] = ["inc", "ltd", "llc", "gmbh", "corporation", "corp", "co", "company", "limited", "technologies", "technology", "software", "the", "foundation", "ag", "bv", "ab", "sro", "sa", "srl", "pty", "team", "labs", "interactive"];
  let s: String = name.to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect();
  s.split_whitespace().filter(|w| !EXTRA.contains(w)).collect()
}

pub fn split(command: &str) -> (String, String) {
  let s = expand(command.trim());
  if let Some((e, a)) = s.strip_prefix('"').and_then(|r| r.split_once('"')) {
    return (e.into(), a.trim().into());
  }
  match exe_of(&s, |p| Path::new(p).is_file()) {
    Some(e) => {
      let a = s[e.len()..].trim().to_string();
      (e, a)
    }
    None => s.split_once(' ').map_or((s.clone(), String::new()), |(e, a)| (e.into(), a.trim().into())),
  }
}

pub fn is_msi(exe: &str) -> bool {
  let n = crate::store::file_name(exe).to_lowercase();
  n == "msiexec.exe" || n == "msiexec"
}

fn text(k: &RegKey, name: &str) -> String {
  k.get_value::<String, _>(name).unwrap_or_default().trim_matches(['\0', ' ']).to_string()
}

fn icon_file(s: &str) -> String {
  let s = expand(s.trim());
  let s = s.trim_matches('"');
  let cut = s.rsplit_once(',').filter(|(_, n)| n.trim().trim_start_matches('-').parse::<u32>().is_ok()).map_or(s, |(p, _)| p);
  cut.trim().trim_matches('"').replace('/', "\\")
}

fn stays(name: &str, key: &str, publisher: &str, command: &str, paths: &[String], roots: &Roots) -> Option<&'static str> {
  let (n, k, by) = (name.to_lowercase(), key.to_lowercase(), publisher.to_lowercase());
  let has = |list: &[&str]| list.iter().any(|w| n.contains(w));
  let us = ["luna", "luma"].contains(&k.as_str()) && paths.iter().any(|p| p.ends_with("\\luna.exe") || p.ends_with("\\luma.exe") || p.ends_with("\\uninstall.exe"));
  if us || paths.iter().any(|p| roots.places.own.iter().any(|o| holds(o, p))) {
    return Some(OWN);
  }
  if has(&["microsoft visual c++", "microsoft .net", "asp.net core", "windows desktop runtime", "webview2", "windows app runtime", "vulkan run", "vulkanrt", "openal", "physx", "directx", "xna framework redist", "visual studio 2010 tools for office runtime", "microsoft games for windows", "edge update"]) {
    return Some(RUNTIME);
  }
  let word = |w: &str| n.split(|c: char| !c.is_alphanumeric()).any(|x| x == w);
  let chips = ["nvidia", "advanced micro devices", "amd", "intel", "realtek", "synaptics", "elan", "qualcomm", "mediatek"].iter().any(|b| by.starts_with(b));
  if word("driver") || word("drivers") || word("chipset") || k.contains("_display.") || command.to_lowercase().contains("nvi2.dll") && !n.contains("nvidia app") || chips && has(&["graphics", "audio", "amd software", "management engine", "serial io", "wireless", "bluetooth", "rapid storage", "ryzen", "thermal"]) || n == "pawnio" {
    return Some(DRIVER);
  }
  (n == "microsoft edge" || n.starts_with("microsoft onedrive") || n == "microsoft update health tools" || n.starts_with("update for windows")).then_some(PART)
}

fn date(s: &str) -> Option<i64> {
  let n: u32 = s.parse().ok().filter(|_| s.len() == 8)?;
  let day = crate::when::Day { y: (n / 10000) as i32, m: n / 100 % 100, d: n % 100 };
  (day.y > 1990 && (1..=12).contains(&day.m) && (1..=31).contains(&day.d)).then(|| day.number() * 86400 + 43200)
}

pub fn seconds(t: std::io::Result<std::time::SystemTime>) -> Option<i64> {
  t.ok()?.duration_since(std::time::UNIX_EPOCH).ok().map(|d| d.as_secs() as i64)
}

fn missing(path: &str) -> bool {
  let p = Path::new(path);
  plain(path) && Path::new(&path[..3]).exists() && p.symlink_metadata().is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
}

fn long(path: &str) -> String {
  let mut b = vec![0u16; 32768];
  let n = if path.contains('~') { unsafe { windows::Win32::Storage::FileSystem::GetLongPathNameW(pcw(&wide(path)), Some(&mut b)) as usize } } else { 0 };
  if n == 0 || n >= b.len() { path.into() } else { String::from_utf16_lossy(&b[..n]) }
}

fn entry(hive: Hive, key: String, k: &RegKey, roots: &Roots) -> Option<Program> {
  let name = text(k, "DisplayName");
  if name.is_empty() {
    return None;
  }
  let number = |n: &str| k.get_value::<u32, _>(n).unwrap_or(0);
  let command = text(k, "UninstallString");
  let (exe, args) = split(&command);
  let msi = is_msi(&exe) || number("WindowsInstaller") == 1;
  let exe = long(&exe);
  let icon = long(&icon_file(&text(k, "DisplayIcon")));
  let loc = long(expand(text(k, "InstallLocation").trim_matches('"')).replace('/', "\\").trim_end_matches('\\'));
  let fine = |p: &&str| plain(p) && !roots.of_windows(p) && !low(Path::new(p)).contains("\\package cache\\");
  let is_exe = |p: &str| p.to_lowercase().ends_with(".exe");
  let paths: Vec<String> = [loc.as_str(), &icon, &exe].into_iter().filter(fine).map(|p| low(Path::new(p))).collect();
  let above = |p: &str| Some(p).filter(fine).and_then(|p| Path::new(p).parent()).map(|p| p.to_string_lossy().into_owned());
  let guess = || {
    let (a, b) = (above(&icon)?, above(&exe)?);
    let (x, y) = (low(Path::new(&a)), low(Path::new(&b)));
    if holds(&x, &y) { Some(a) } else { holds(&y, &x).then_some(b) }
  };
  let folder = if loc.is_empty() { guess() } else { Some(loc).filter(|l| fine(&l.as_str())) }.filter(|f| roots.refuse_path(f).is_none());
  let gone = if msi {
    let id = if is_guid(&key) { key.clone() } else { args.find('{').and_then(|i| args.get(i..i + 38)).unwrap_or_default().to_string() };
    roots.live && is_guid(&id) && unsafe { MsiQueryProductStateW(pcw(&wide(&id))) } == INSTALLSTATE_UNKNOWN
  } else {
    missing(&exe)
  };
  let kind = text(k, "ReleaseType").to_lowercase();
  let maker = text(k, "Publisher");
  let part = number("SystemComponent") == 1 || number("NoRemove") == 1 || !text(k, "ParentKeyName").is_empty() || kind.contains("update") || kind == "hotfix" || command.is_empty() && !msi;
  let written = || k.query_info().ok().map(|i| {
    let t = i.get_last_write_time_system();
    Day { y: t.wYear as i32, m: t.wMonth as u32, d: t.wDay as u32 }.number() * 86400 + t.wHour as i64 * 3600
  });
  let made = || folder.as_ref().and_then(|f| seconds(std::fs::metadata(f).and_then(|m| m.created())));
  let exes = Some(&icon).filter(|p| is_exe(p) && fine(&p.as_str())).map(|p| low(Path::new(p))).into_iter().collect();
  Some(Program {
    id: format!("{hive:?}:{key}"),
    stays: stays(&name, &key, &maker, &command, &paths, roots),
    at: date(&text(k, "InstallDate")).or_else(made).or_else(written).unwrap_or(0),
    size: number("EstimatedSize") as u64 * 1024,
    version: text(k, "DisplayVersion"),
    picture: if plain(&icon) { icon } else { String::new() },
    broken: gone,
    hive: Some(hive), key, name, maker, folder, paths, exes, command, part,
    ..Default::default()
  })
}

pub fn desktop(roots: &Roots) -> Vec<Program> {
  let mut out = vec![];
  for h in HIVES {
    let Ok(all) = roots.soft(h).open(UNINSTALL) else { continue };
    for key in all.enum_keys().flatten() {
      out.extend(all.open_subkey(&key).ok().and_then(|k| entry(h, key, &k, roots)));
    }
  }
  out
}

const STORE_STAYS: [&str; 20] = [
  "microsoft.windowsstore", "microsoft.desktopappinstaller", "microsoft.storepurchaseapp", "microsoft.sechealthui", "microsoft.vclibs", "microsoft.ui.xaml", "microsoft.net.native", "microsoft.windowsappruntime", "microsoft.winappruntime", "microsoftwindows.", "microsoft.languageexperiencepack", "microsoft.services.store", "windows.", "nvidiacorp.", "appup.intel", "advancedmicrodevices", "realteksemiconductorcorp", "dolbylaboratories", "microsoftcorporationii.winappruntime", "microsoft.win32webviewhost",
];

fn package(p: &Package) -> windows::core::Result<Option<Program>> {
  let id = p.Id()?;
  let (family, full) = (id.FamilyName()?.to_string(), id.FullName()?.to_string());
  let low_family = family.to_lowercase();
  let codec = low_family.starts_with("microsoft.") && (low_family.contains("extension") || low_family.contains("codec"));
  let system = p.SignatureKind()? == PackageSignatureKind::System;
  let tiles = p.GetAppListEntries();
  let first = tiles.as_ref().ok().and_then(|l| l.GetAt(0).ok());
  let part = p.IsFramework()? || p.IsResourcePackage()? || p.IsOptional().unwrap_or(false) || system || first.is_none();
  let name = p.DisplayName().map(|n| n.to_string()).unwrap_or_default();
  if name.is_empty() {
    return Ok(None);
  }
  let folder = p.InstalledPath().map(|x| x.to_string()).unwrap_or_default();
  Ok(Some(Program {
    id: format!("Store:{family}"),
    maker: p.PublisherDisplayName().map(|n| n.to_string()).unwrap_or_default(),
    at: p.InstalledDate().map(|d| d.UniversalTime / 10_000_000 - 11_644_473_600).unwrap_or(0),
    picture: first.and_then(|t| t.AppUserModelId().ok()).map(|n| n.to_string()).unwrap_or_default(),
    paths: if plain(&folder) { vec![low(Path::new(&folder))] } else { vec![] },
    stays: if system { Some(PART) } else { STORE_STAYS.iter().any(|s| low_family.starts_with(s)).then_some(RUNTIME).or(codec.then_some(RUNTIME)) },
    key: family, full, name, part,
    ..Default::default()
  }))
}

pub fn store() -> Vec<Program> {
  let all = PackageManager::new().and_then(|m| m.FindPackagesByUserSecurityId(&"".into()));
  all.into_iter().flatten().filter_map(|p| package(&p).ok().flatten()).collect()
}

pub fn all(roots: &Roots) -> Vec<Program> {
  let mut out = desktop(roots);
  if roots.live {
    out.extend(store());
  }
  out
}

pub fn still_there(p: &Program, roots: &Roots) -> bool {
  match p.hive {
    Some(h) => roots.soft(h).open(&format!(r"{UNINSTALL}\{}", p.key)).is_ok_and(|k| !text(&k, "DisplayName").is_empty()),
    None => PackageManager::new().and_then(|m| m.FindPackagesByUserSecurityIdPackageFamilyName(&"".into(), &p.key.as_str().into())).is_ok_and(|l| l.into_iter().next().is_some()),
  }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Link {
  pub path: String,
  pub target: String,
  pub app: String,
}

pub fn links(roots: &Roots, stop: &AtomicBool) -> Vec<Link> {
  let mut out = vec![];
  let mut todo: Vec<(PathBuf, u8)> = roots.for_shortcuts().map(|d| (d.clone(), 0)).collect();
  while let Some((d, deep)) = todo.pop().filter(|_| !stop.load(Ordering::Relaxed)) {
    for e in std::fs::read_dir(d).into_iter().flatten().flatten() {
      let (p, Ok(kind)) = (e.path(), e.file_type()) else { continue };
      if kind.is_dir() && deep < 5 {
        todo.push((p, deep + 1));
      } else if kind.is_file() && p.extension().is_some_and(|x| x.eq_ignore_ascii_case("lnk")) {
        let path = p.to_string_lossy().into_owned();
        if let Some(s) = read_shortcut(&path) {
          out.push(Link { path, target: s.target, app: s.app.unwrap_or_default() });
        }
      }
    }
  }
  out
}

fn rot13(s: &str) -> String {
  s.chars().map(|c| match c {
    'a'..='z' => ((c as u8 - b'a' + 13) % 26 + b'a') as char,
    'A'..='Z' => ((c as u8 - b'A' + 13) % 26 + b'A') as char,
    _ => c,
  }).collect()
}

fn opened() -> HashMap<String, i64> {
  let mut out = HashMap::new();
  let root = RegKey::predef(winreg::enums::HKEY_CURRENT_USER).open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\UserAssist");
  for g in root.iter().flat_map(|r| r.enum_keys().flatten()) {
    let Ok(k) = root.as_ref().unwrap().open_subkey(format!(r"{g}\Count")) else { continue };
    for (name, v) in k.enum_values().flatten() {
      let Some(t) = v.bytes.get(60..68).and_then(|b| b.try_into().ok()).map(u64::from_le_bytes).filter(|t| *t > 0) else { continue };
      let name = rot13(&name);
      let whole = name.split_once('}').and_then(|(g, rest)| Some(known(&windows::core::GUID::try_from(g.strip_prefix('{')?).ok()?)?.join(rest.trim_start_matches('\\'))));
      let name = whole.map_or(name.to_lowercase(), |p| low(&p));
      let at = (t / 10_000_000) as i64 - 11_644_473_600;
      let old = out.entry(name).or_insert(0);
      *old = at.max(*old);
    }
  }
  out
}

pub fn put_used(list: &mut [Program], links: &[Link]) {
  let mut seen = opened();
  for l in links {
    let t = seen.get(&l.path.to_lowercase()).copied().unwrap_or(0).max(seen.get(&l.app.to_lowercase()).copied().unwrap_or(0));
    if t > 0 && !l.target.is_empty() {
      let old = seen.entry(low(Path::new(&l.target))).or_insert(0);
      *old = t.max(*old);
    }
  }
  for p in list.iter_mut().filter(|p| p.shown()) {
    let folder = p.folder.as_deref().map(|f| low(Path::new(f))).unwrap_or_default();
    let family = format!("{}!", p.key.to_lowercase());
    let mine = |n: &str| if p.store() { n.starts_with(&family) } else { holds(&folder, n) || p.exes.iter().any(|e| e == n) };
    p.used = seen.iter().filter(|(n, _)| mine(n)).map(|(_, t)| *t).max().unwrap_or(0);
  }
}

pub fn measure(p: &Program, roots: &Roots, stop: &AtomicBool) -> u64 {
  let dirs = match (&p.folder, p.store()) {
    (_, true) => p.paths.iter().map(PathBuf::from).chain([roots.local.join("Packages").join(&p.key)]).collect(),
    (Some(f), _) => vec![PathBuf::from(f)],
    _ => vec![],
  };
  dirs.iter().map(|d| weigh(d, stop)).sum()
}

pub fn others<'a>(list: &'a [Program], leaving: &'a [String]) -> impl Iterator<Item = &'a Program> {
  list.iter().filter(move |p| !(p.broken && leaving.contains(&p.id)))
}

pub fn claimed(path: &str, list: &[Program], leaving: &[String]) -> bool {
  let s = low(Path::new(path));
  others(list, leaving).any(|p| p.paths.iter().any(|x| holds(&s, x)) || p.folder.as_deref().is_some_and(|f| holds(&low(Path::new(f)), &s)) || p.store() && s.ends_with(&format!("\\packages\\{}", p.key.to_lowercase())))
}

pub fn named_like(name: &str, list: &[Program], leaving: &[String]) -> bool {
  let n = short(name);
  others(list, leaving).any(|p| {
    let whole = short(&p.name);
    maker(&p.maker) == n || p.names().contains(&n) || n.len() > 3 && (whole.starts_with(&n) || whole.ends_with(&n))
  })
}

pub fn find(id: &str, list: &[Program]) -> Option<String> {
  if let Some((family, _)) = id.split_once('!') {
    return list.iter().find(|p| p.store() && p.key.eq_ignore_ascii_case(family)).map(|p| p.id.clone());
  }
  let target = low(Path::new(&target_of(id)?));
  let near = |p: &&Program| !p.part && (p.folder.as_deref().is_some_and(|f| holds(&low(Path::new(f)), &target)) || p.exes.contains(&target));
  list.iter().filter(near).max_by_key(|p| p.folder.as_ref().map_or(0, |f| f.len())).map(|p| p.id.clone())
}
