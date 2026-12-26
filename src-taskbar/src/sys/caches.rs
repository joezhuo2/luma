use std::path::{Path, PathBuf};
use windows::core::GUID;
use windows::Win32::UI::Shell::{SHGetKnownFolderPath, KF_FLAG_DONT_VERIFY, *};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
  Rust,
  Node,
  Next,
  Python,
  Npm,
  Pip,
  Gradle,
  Cargo,
  Nuget,
  Temp,
}

impl Kind {
  pub fn label(self) -> &'static str {
    match self {
      Kind::Rust => "Rust build",
      Kind::Node => "Node packages",
      Kind::Next => "Next.js build",
      Kind::Python => "Python bytecode",
      Kind::Npm => "npm downloads",
      Kind::Pip => "pip downloads",
      Kind::Gradle => "Gradle cache",
      Kind::Cargo => "Cargo registry",
      Kind::Nuget => "NuGet packages",
      Kind::Temp => "Temporary files",
    }
  }

  pub fn of_a_project(self) -> bool {
    matches!(self, Kind::Rust | Kind::Node | Kind::Next | Kind::Python)
  }

  fn proven(self, at: &Path) -> bool {
    let has = |n: &str| at.join(n).symlink_metadata().is_ok();
    match self {
      Kind::Npm => has("_cacache"),
      Kind::Pip => ["http", "http-v2", "wheels", "selfcheck"].into_iter().any(has),
      Kind::Gradle => has("modules-2") || has("CACHEDIR.TAG"),
      Kind::Cargo => has("cache") && (has("index") || has("src")),
      Kind::Nuget => folders(at).take(5).any(|p| folders(&p).take(5).any(|v| v.join(".nupkg.metadata").is_file())),
      Kind::Temp => true,
      _ => false,
    }
  }
}

fn folders(at: &Path) -> impl Iterator<Item = PathBuf> {
  std::fs::read_dir(at).into_iter().flatten().flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_dir())).map(|e| e.path())
}

const SYSTEM: &str = "Windows and apps live here";
const DATA: &str = "Apps keep their data here";
const OWN: &str = "Luma uses this folder";
const SPECIAL: &str = "Windows needs this folder";
const TOP: [&str; 13] = ["$recycle.bin", "system volume information", "recovery", "boot", "efi", "config.msi", "windows", "windows.old", "program files", "program files (x86)", "programdata", "windowsapps", "$windows.~bt"];

#[derive(Clone, Debug, Default)]
pub struct Places {
  pub home: String,
  pub users: String,
  pub closed: Vec<(String, &'static str)>,
  pub known: Vec<String>,
  pub own: Vec<String>,
  pub caches: Vec<(Kind, String)>,
}

pub fn low(p: &Path) -> String {
  p.to_string_lossy().trim_end_matches('\\').to_lowercase()
}

pub fn holds(outer: &str, inner: &str) -> bool {
  !outer.is_empty() && inner.strip_prefix(outer).is_some_and(|r| r.is_empty() || r.starts_with('\\'))
}

pub fn known(id: &GUID) -> Option<PathBuf> {
  let p = unsafe { SHGetKnownFolderPath(id, KF_FLAG_DONT_VERIFY, None) }.map(super::take).unwrap_or_default();
  (!p.is_empty()).then(|| p.into())
}

impl Places {
  pub fn here() -> Places {
    let env = |k: &str| std::env::var_os(k).map(PathBuf::from).filter(|p| p.is_absolute());
    let home = known(&FOLDERID_Profile).or(env("USERPROFILE")).unwrap_or_default();
    let users = home.parent().map(Path::to_path_buf).unwrap_or_default();
    let local = known(&FOLDERID_LocalAppData).unwrap_or(home.join("AppData\\Local"));
    let windows = known(&FOLDERID_Windows).unwrap_or("C:\\Windows".into());
    let mut closed: Vec<_> = [Some(windows.clone()), known(&FOLDERID_ProgramFiles), known(&FOLDERID_ProgramFilesX86), known(&FOLDERID_ProgramData)].into_iter().flatten().map(|p| (low(&p), SYSTEM)).collect();
    closed.extend([Some(home.join("AppData")), Some(local.clone()), known(&FOLDERID_RoamingAppData), known(&FOLDERID_LocalAppDataLow)].into_iter().flatten().map(|p| (low(&p), DATA)));
    let mut special: Vec<PathBuf> = [FOLDERID_Profile, FOLDERID_Documents, FOLDERID_Desktop, FOLDERID_Downloads, FOLDERID_Pictures, FOLDERID_Music, FOLDERID_Videos, FOLDERID_SavedGames, FOLDERID_Contacts, FOLDERID_Favorites, FOLDERID_Links, FOLDERID_SavedSearches, FOLDERID_Screenshots, FOLDERID_CameraRoll, FOLDERID_Public, FOLDERID_SkyDrive].iter().filter_map(known).collect();
    special.extend(["Documents", "Desktop", "Downloads", "Pictures", "Music", "Videos", "OneDrive"].map(|n| home.join(n)));
    special.extend(["OneDrive", "OneDriveConsumer", "OneDriveCommercial"].into_iter().filter_map(env));
    special.push(users.clone());
    let exe = std::env::current_exe().ok().and_then(|e| e.parent().map(Path::to_path_buf));
    let own = [Some(crate::config::dir()), Some(crate::config::cache_dir()), exe].into_iter().flatten();
    let caches = vec![
      (Kind::Npm, local.join("npm-cache")),
      (Kind::Pip, local.join("pip\\cache")),
      (Kind::Gradle, env("GRADLE_USER_HOME").unwrap_or(home.join(".gradle")).join("caches")),
      (Kind::Cargo, env("CARGO_HOME").unwrap_or(home.join(".cargo")).join("registry")),
      (Kind::Nuget, env("NUGET_PACKAGES").unwrap_or(home.join(".nuget\\packages"))),
      (Kind::Temp, local.join("Temp")),
      (Kind::Temp, windows.join("Temp")),
    ];
    Places { home: low(&home), users: low(&users), closed, known: special.iter().map(|p| low(p)).collect(), own: own.map(|p| low(&p)).collect(), caches: caches.into_iter().map(|(k, p)| (k, low(&p))).collect() }
  }

  pub fn refuse(&self, path: &Path, kind: Option<Kind>) -> Option<&'static str> {
    let s = low(path);
    let b = s.as_bytes();
    let plain = b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':' && !s[2..].contains(['/', ':']) && s[2..].split('\\').skip(1).all(|p| !p.is_empty() && p != "." && p != "..");
    if !plain {
      return Some("Luma cannot remove this place");
    }
    if b.len() == 2 {
      return Some("This is a whole drive");
    }
    let own = self.own.iter().any(|o| holds(&s, o) || holds(o, &s)).then_some(OWN);
    if kind.is_some_and(|k| self.caches.iter().any(|c| c.0 == k && c.1 == s)) {
      return own;
    }
    if self.known.iter().any(|k| holds(&s, k)) || self.closed.iter().any(|c| holds(&s, &c.0)) {
      return Some(SPECIAL);
    }
    if let Some(c) = self.closed.iter().find(|c| holds(&c.0, &s)) {
      return Some(c.1);
    }
    if s[2..].split('\\').nth(1).is_some_and(|t| TOP.contains(&t)) {
      return Some(SYSTEM);
    }
    if holds(&self.home, &s) {
      return s.get(self.home.len() + 1..).is_none_or(|r| r.starts_with('.')).then_some(DATA).or(own);
    }
    holds(&self.users, &s).then_some("This belongs to another account").or(own)
  }

  pub fn kind_of(&self, path: &Path) -> Option<Kind> {
    let s = low(path);
    if let Some((k, _)) = self.caches.iter().find(|c| c.1 == s) {
      return k.proven(path).then_some(*k);
    }
    let name = path.file_name()?.to_string_lossy().to_lowercase();
    let beside = path.parent()?;
    let has = |n: &str| path.join(n).symlink_metadata().is_ok();
    let project = |n: &str| beside.join(n).is_file();
    let ours = || self.refuse(path, None).is_none_or(|w| w == OWN) && !has(".git");
    match name.as_str() {
      "node_modules" if project("package.json") && !part_of_an_app(beside) && ours() => Some(Kind::Node),
      ".next" if project("package.json") && (has("build-manifest.json") || has("BUILD_ID") || has("cache")) && ours() => Some(Kind::Next),
      "__pycache__" if only_bytecode(path) && ours() => Some(Kind::Python),
      _ if cargo_wrote(path) && ours() => Some(Kind::Rust),
      "target" if project("Cargo.toml") && !has("Cargo.toml") && !has("src") && ours() => Some(Kind::Rust),
      _ => None,
    }
  }
}

pub fn could_be(name: &str) -> bool {
  ["target", "node_modules", ".next", "__pycache__"].iter().any(|n| name.eq_ignore_ascii_case(n))
}

fn cargo_wrote(at: &Path) -> bool {
  use std::io::Read;
  let mut t = String::new();
  let read = std::fs::File::open(at.join("CACHEDIR.TAG")).is_ok_and(|f| f.take(1024).read_to_string(&mut t).is_ok());
  read && t.starts_with("Signature: 8a477f597d28d172789f06886806bc55") && t.contains("created by cargo")
}

fn only_bytecode(at: &Path) -> bool {
  std::fs::read_dir(at).is_ok_and(|l| l.flatten().all(|e| e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("pyc"))))
}

fn part_of_an_app(folder: &Path) -> bool {
  let s = low(folder);
  let exe = || std::fs::read_dir(folder).into_iter().flatten().flatten().any(|e| e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("exe")));
  s.contains("\\resources\\app") || s.contains("\\steamapps\\") || s.contains("\\extensions\\") || exe()
}

#[cfg(test)]
pub mod tests {
  use super::*;

  pub const TAG: &str = "Signature: 8a477f597d28d172789f06886806bc55\n# This file is a cache directory tag created by cargo.\n";

  pub fn put(root: &Path, file: &str, text: &str) -> PathBuf {
    let p = root.join(file);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(&p, text).unwrap();
    p
  }

  #[test]
  fn caches_are_known_by_their_markers() {
    let dir = tempfile::tempdir().unwrap();
    let r = dir.path();
    for (f, t) in [
      ("a/Cargo.toml", ""), ("a/target/debug/x", "x"), ("tagged/CACHEDIR.TAG", TAG), ("other/CACHEDIR.TAG", "Signature: 8a477f597d28d172789f06886806bc55\n# made by uv"),
      ("b/target/x", ""), ("crate/Cargo.toml", ""), ("crate/target/Cargo.toml", ""), ("crate/target/src/lib.rs", ""),
      ("web/package.json", "{}"), ("web/node_modules/x/i.js", ""), ("web/.next/BUILD_ID", ""), ("web/dist/i.js", ""), ("web/.venv/CACHEDIR.TAG", ""),
      ("loose/node_modules/x/i.js", ""), ("app/resources/app/package.json", ""), ("app/resources/app/node_modules/x", ""), ("tool/package.json", ""), ("tool/tool.exe", ""), ("tool/node_modules/x", ""),
      ("empty/package.json", ""), ("empty/.next/mine.txt", ""), ("repo/Cargo.toml", ""), ("repo/target/.git/HEAD", ""),
      ("py/__pycache__/a.pyc", ""), ("odd/__pycache__/a.pyc", ""), ("odd/__pycache__/notes.txt", ""), ("npm-cache/_cacache/x", ""), ("nuget/json/1.0/.nupkg.metadata", ""), ("pip/readme", ""),
    ] {
      put(r, f, t);
    }
    let at = |n: &str| low(&r.join(n));
    let p = Places { caches: vec![(Kind::Npm, at("npm-cache")), (Kind::Nuget, at("nuget")), (Kind::Pip, at("pip"))], ..Default::default() };
    let kind = |n: &str| p.kind_of(&r.join(n.replace('/', "\\")));
    for (n, k) in [("a/target", Kind::Rust), ("tagged", Kind::Rust), ("web/node_modules", Kind::Node), ("web/.next", Kind::Next), ("py/__pycache__", Kind::Python), ("npm-cache", Kind::Npm), ("nuget", Kind::Nuget)] {
      assert_eq!(kind(n), Some(k), "{n}");
    }
    for n in ["a", "a/target/debug", "other", "b/target", "crate/target", "web/dist", "web/.venv", "loose/node_modules", "app/resources/app/node_modules", "tool/node_modules", "empty/.next", "repo/target", "odd/__pycache__", "pip", "gone/target"] {
      assert_eq!(kind(n), None, "{n}");
    }
  }

  #[test]
  fn places_that_must_stay_are_refused() {
    let p = Places {
      home: "c:\\users\\me".into(),
      users: "c:\\users".into(),
      closed: vec![("c:\\windows".into(), SYSTEM), ("c:\\program files".into(), SYSTEM), ("c:\\programdata".into(), SYSTEM), ("c:\\users\\me\\appdata".into(), DATA)],
      known: ["c:\\users", "c:\\users\\me", "c:\\users\\me\\documents", "c:\\users\\me\\onedrive", "e:\\big\\pictures"].map(String::from).to_vec(),
      own: vec!["d:\\apps\\luma".into()],
      caches: vec![(Kind::Temp, "c:\\windows\\temp".into()), (Kind::Cargo, "c:\\users\\me\\.cargo\\registry".into())],
    };
    let no = |s: &str| p.refuse(Path::new(s), None).is_some();
    for s in [
      "C:\\", "C:", "D:\\", "", "\\\\server\\share\\x", "\\\\?\\C:\\x", "relative\\x", "C:\\a\\..\\Windows", "C:/Windows", "C:\\x:stream", "C:\\Windows", "c:\\WINDOWS\\", "C:\\Windows\\Temp", "C:\\Windows\\System32\\x", "C:\\Program Files\\App", "C:\\ProgramData\\x",
      "C:\\Users", "C:\\Users\\Me", "C:\\Users\\Me\\Documents", "C:\\Users\\me\\OneDrive\\", "C:\\Users\\me\\AppData", "C:\\Users\\me\\AppData\\Local\\x", "C:\\Users\\me\\.ssh", "C:\\Users\\me\\.cargo\\registry", "C:\\Users\\other\\x",
      "D:\\apps", "D:\\apps\\luma", "D:\\apps\\luma\\x", "D:\\Program Files\\x", "D:\\$Recycle.Bin\\S-1", "E:\\big", "E:\\big\\Pictures",
    ] {
      assert!(no(s), "{s}");
    }
    for s in ["C:\\Users\\me\\Documents\\old", "C:\\Users\\me\\Games", "D:\\Steam\\game", "D:\\apps\\lumax", "C:\\Windows2"] {
      assert!(!no(s), "{s}");
    }
    assert_eq!(p.refuse(Path::new("C:\\Windows\\Temp"), Some(Kind::Temp)), None);
    assert_eq!(p.refuse(Path::new("C:\\Users\\me\\.cargo\\registry"), Some(Kind::Cargo)), None);
    assert!(p.refuse(Path::new("C:\\Windows\\Temp"), Some(Kind::Rust)).is_some());
    assert!(p.refuse(Path::new("C:\\Program Files\\x\\node_modules"), Some(Kind::Node)).is_some());
    let here = Places::here();
    for id in [FOLDERID_Profile, FOLDERID_Documents, FOLDERID_Desktop, FOLDERID_Downloads, FOLDERID_Pictures, FOLDERID_Windows, FOLDERID_ProgramFiles, FOLDERID_ProgramData] {
      let at = super::known(&id).unwrap();
      assert!(here.refuse(&at, None).is_some(), "{at:?}");
      assert!(here.refuse(at.parent().unwrap(), None).is_some(), "{at:?}");
    }
  }
}
