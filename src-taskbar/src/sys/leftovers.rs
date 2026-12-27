use super::caches::{holds, low};
use super::clean::{is_folder, is_link, marked, weigh};
use super::installed::{claimed, maker, named_like, others, short, solid, split, telling, Program};
use super::roots::*;
use super::system::{Facts, Rule};
use serde::{Deserialize, Serialize};
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use winreg::RegKey;

const IN_USE: &str = "Another installed app uses this";
const MOST_FILES: usize = 40_000;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "what", rename_all = "lowercase", deny_unknown_fields)]
pub enum Thing {
  Folder { path: String },
  Shortcut { path: String },
  Key { hive: Hive, path: String },
  Value { hive: Hive, path: String, name: String },
  Service { name: String },
  Task { path: String },
  Rule { rule: Box<Rule> },
}

impl Thing {
  pub fn place(&self) -> String {
    let hive = |h: &Hive| match h {
      Hive::User => r"HKCU\Software",
      Hive::Machine => r"HKLM\Software",
      Hive::Machine32 => r"HKLM\Software\WOW6432Node",
    };
    match self {
      Thing::Folder { path } | Thing::Shortcut { path } | Thing::Task { path } => path.clone(),
      Thing::Key { hive: h, path } => format!(r"{}\{path}", hive(h)),
      Thing::Value { hive: h, path, name } => format!(r"{}\{path}\{name}", hive(h)),
      Thing::Service { name } => name.clone(),
      Thing::Rule { rule } => format!("{} ({}{})", rule.name, match rule.protocol {
        6 => "TCP ",
        17 => "UDP ",
        _ => "",
      }, if rule.direction == 1 { "in" } else { "out" }),
    }
  }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Group {
  Sure,
  Guess,
  Saved,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Item {
  pub thing: Thing,
  pub app: String,
  pub why: String,
  pub size: u64,
  pub group: Group,
  pub admin: bool,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Gone {
  pub id: String,
  pub name: String,
  pub names: Vec<String>,
  pub called: Vec<String>,
  pub maker: String,
  pub folder: Option<String>,
  pub exes: Vec<String>,
  pub code: Option<String>,
  pub family: Option<String>,
  pub entry: Option<(Hive, String)>,
}

impl From<&Program> for Gone {
  fn from(p: &Program) -> Gone {
    let entry = p.hive.filter(|_| p.broken).map(|h| (h, p.key.clone()));
    Gone { id: p.id.clone(), name: p.name.clone(), names: p.names(), called: p.called(), maker: maker(&p.maker), folder: p.folder.clone(), exes: p.exes.clone(), code: p.code(), family: p.store().then(|| p.key.clone()), entry }
  }
}

pub struct Look<'a> {
  pub roots: &'a Roots,
  pub programs: &'a [Program],
  pub leaving: &'a [String],
}

const THROWAWAY: [&str; 24] = ["cache", "caches", "cacheddata", "cached", "code cache", "gpucache", "gpu cache", "dawncache", "dawngraphitecache", "dawnwebgpucache", "shadercache", "shader cache", "grshadercache", "crashpad", "crashes", "crash reports", "crashdumps", "crashreportclient", "logs", "log", "temp", "tmp", "pending", "locales"];
const PLAIN: [&str; 20] = ["log", "tmp", "etl", "dmp", "old", "lock", "exe", "dll", "pdb", "node", "asar", "pak", "msi", "cab", "nupkg", "lnk", "sys", "cat", "inf", "so"];
const SETTINGS: [&str; 4] = ["ini", "cfg", "conf", "config"];
const PARTS: [&str; 46] = [
  "txt", "json", "xml", "yml", "yaml", "toml", "html", "htm", "css", "js", "mjs", "cjs", "map", "md", "png", "jpg", "jpeg", "gif", "svg", "ico", "cur", "bmp", "webp", "ttf", "otf", "woff", "woff2", "rtf", "manifest", "bin", "res", "resources", "nls", "tlb", "winmd", "pri", "xaml", "xbf", "url", "bat", "cmd", "ps1", "wav", "ogg", "mui", "properties",
];
const PRECIOUS: [&str; 44] = [
  "save", "saves", "saved", "savegame", "savegames", "savedata", "profile", "profiles", "account", "accounts", "login", "logins", "cookie", "cookies", "token", "tokens", "credential", "credentials", "session", "sessions", "auth", "wallet", "wallets", "password", "passwords", "vault", "vaults", "project", "projects", "workspace", "workspaces", "world", "worlds", "document", "documents", "backup", "backups", "userdata", "character", "characters", "bookmarks", "database", "user", "users",
];

fn precious(name: &str) -> bool {
  let n = name.to_lowercase();
  let mut words = n.split(|c: char| !c.is_alphanumeric());
  words.any(|w| PRECIOUS.contains(&w)) || ["userdata", "user data", "login data", "web data", "local state", "savegame", "savedgame"].iter().any(|w| n.contains(w))
}

pub fn may_hold_saves(dir: &Path, installed_here: bool, stop: &AtomicBool) -> bool {
  let mut todo = vec![dir.to_path_buf()];
  let mut seen = 0;
  while let Some(d) = todo.pop() {
    let Ok(list) = std::fs::read_dir(&d) else { return true };
    for e in list {
      seen += 1;
      let Some(m) = e.as_ref().ok().and_then(|e| e.metadata().ok()).filter(|_| seen < MOST_FILES && !stop.load(Ordering::Relaxed)) else { return true };
      let Ok(e) = e else { return true };
      let name = e.file_name().to_string_lossy().to_lowercase();
      let looks = m.file_attributes();
      if is_link(looks) {
        return true;
      }
      if is_folder(looks) {
        if THROWAWAY.contains(&name.as_str()) {
          continue;
        }
        if precious(&name) {
          return true;
        }
        todo.push(e.path());
        continue;
      }
      let kind = name.rsplit_once('.').map_or("", |n| n.1);
      if PLAIN.contains(&kind) || m.len() == 0 {
        continue;
      }
      if precious(&name) || !SETTINGS.contains(&kind) && !(installed_here && PARTS.contains(&kind)) {
        return true;
      }
    }
  }
  false
}

fn keys_of(k: &RegKey) -> Vec<String> {
  k.enum_keys().flatten().collect()
}

pub fn strings(k: &RegKey, deep: u8, each: &mut dyn FnMut(&str, &str) -> bool) -> bool {
  for (name, _) in k.enum_values().flatten() {
    let text = k.get_value::<String, _>(&name).or_else(|_| k.get_value::<Vec<String>, _>(&name).map(|v| v.join("\n"))).unwrap_or_default();
    if !each(&name, &text) {
      return false;
    }
  }
  keys_of(k).iter().all(|s| deep > 0 && k.open_subkey(s).is_ok_and(|k| strings(&k, deep - 1, each)))
}

fn command_exe(k: &RegKey, path: &str) -> Option<String> {
  let c: String = k.open_subkey(path).ok()?.get_value("").ok()?;
  Some(split(&c).0).filter(|e| plain(e))
}

fn opener(k: &RegKey) -> Option<String> {
  let verbs = k.open_subkey("shell").ok()?;
  let exes: Vec<Option<String>> = keys_of(&verbs).iter().filter(|v| verbs.open_subkey(format!(r"{v}\command")).is_ok()).map(|v| command_exe(&verbs, &format!(r"{v}\command"))).collect();
  let first = exes.first()?.clone()?;
  exes.iter().all(|e| e.as_deref().is_some_and(|e| e.eq_ignore_ascii_case(&first))).then_some(first)
}

impl Look<'_> {
  fn claimed(&self, path: &str) -> bool {
    claimed(path, self.programs, self.leaving)
  }

  fn free_exe(&self, exe: &str) -> Option<&'static str> {
    if !plain(exe) || self.roots.of_windows(exe) || low(Path::new(exe)).contains("\\windowsapps\\") {
      return Some(SYSTEM);
    }
    if self.roots.places.own.iter().any(|o| holds(o, &low(Path::new(exe)))) {
      return Some(OWN);
    }
    if self.claimed(exe) {
      return Some(IN_USE);
    }
    self.roots.refuse_path(exe)
  }

  pub fn refuse(&self, thing: &Thing) -> Option<&'static str> {
    let r = self.roots;
    match thing {
      Thing::Folder { path } => r.refuse_path(path).or_else(|| self.claimed(path).then_some(IN_USE)).or_else(|| marked(Path::new(path))),
      Thing::Shortcut { path } => {
        let s = low(Path::new(path));
        let there = r.for_shortcuts().any(|d| holds(&low(d), &s)) && (s.ends_with(".lnk") || s.ends_with(".url"));
        if !there {
          return Some(ODD);
        }
        let target = || super::apps::read_shortcut(path).filter(|t| plain(&t.target) && self.claimed(&t.target)).map(|_| IN_USE);
        r.refuse_path(path).or_else(|| marked(Path::new(path))).or_else(target)
      }
      Thing::Key { hive, path } => self.refuse_key(*hive, path),
      Thing::Value { hive, path, name } => r.refuse_value(path, name).or_else(|| {
        let k = r.soft(*hive).open(path).ok()?;
        k.get_raw_value(name).ok()?;
        self.free_exe(&split(&k.get_value::<String, _>(name).unwrap_or_default()).0)
      }),
      Thing::Service { name } => match super::system::service(&r.services, name) {
        Some(s) if s.ordinary() && !name.contains('\\') => self.free_exe(&s.exe),
        Some(_) => Some(SYSTEM),
        None => None,
      },
      Thing::Task { path } => {
        if !path.starts_with('\\') || path.to_lowercase().starts_with("\\microsoft") || !r.live {
          return Some(SYSTEM);
        }
        let (t, _) = super::system::task(path)?;
        if t.plain { t.exes.iter().find_map(|e| self.free_exe(e)) } else { Some(SYSTEM) }
      }
      Thing::Rule { rule } => self.free_exe(&super::startup::expand(&rule.app)),
    }
  }

  fn refuse_key(&self, hive: Hive, path: &str) -> Option<&'static str> {
    if let Some(why) = self.roots.refuse_key(path) {
      return Some(why);
    }
    let k = self.roots.soft(hive).open(path).ok()?;
    let lower = path.to_lowercase();
    if lower.starts_with(&UNINSTALL.to_lowercase()) {
      let id = format!("{hive:?}:{}", crate::store::file_name(path));
      let own = self.programs.iter().find(|p| p.id.eq_ignore_ascii_case(&id));
      return own.is_none_or(|p| !p.broken || !p.shown()).then_some(IN_USE);
    }
    if lower.starts_with(&APP_PATHS.to_lowercase()) {
      return self.free_exe(&split(&k.get_value::<String, _>("").unwrap_or_default()).0);
    }
    if lower.starts_with("classes\\") {
      return opener(&k).map_or(Some(ODD), |e| self.free_exe(&e));
    }
    if named_like(path.rsplit('\\').next().unwrap_or_default(), self.programs, self.leaving) {
      return Some(IN_USE);
    }
    let fine = strings(&k, 16, &mut |_, text| !text.split([';', '\n', '"']).any(|t| plain(t.trim()) && others(self.programs, self.leaving).any(|p| p.paths.iter().any(|x| holds(x, &low(Path::new(t.trim())))))));
    (!fine).then_some(IN_USE)
  }

  pub fn admin(&self, thing: &Thing) -> bool {
    match thing {
      Thing::Key { hive, .. } | Thing::Value { hive, .. } => *hive != Hive::User && self.roots.soft(*hive).machine,
      Thing::Service { .. } | Thing::Rule { .. } => true,
      Thing::Task { .. } => false,
      Thing::Folder { path } | Thing::Shortcut { path } => may_not_move(Path::new(path)),
    }
  }
}

pub fn may_not_move(path: &Path) -> bool {
  use std::os::windows::fs::OpenOptionsExt;
  use windows::Win32::Storage::FileSystem::*;
  let open = std::fs::File::options().access_mode(DELETE.0 | FILE_READ_ATTRIBUTES.0).share_mode(7).custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0).open(path);
  open.is_err_and(|e| e.kind() == std::io::ErrorKind::PermissionDenied)
}

struct Finder<'a> {
  look: Look<'a>,
  facts: &'a Facts,
  stop: &'a AtomicBool,
  out: Vec<Item>,
}

fn folders(at: &Path) -> Vec<PathBuf> {
  std::fs::read_dir(at).into_iter().flatten().flatten().filter(|e| e.metadata().is_ok_and(|m| is_folder(m.file_attributes()) && !is_link(m.file_attributes()))).map(|e| e.path()).collect()
}

fn leaf(p: &Path) -> String {
  p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

fn matches(leaf: &str, names: &[String]) -> bool {
  let whole = short(leaf);
  let l = leaf.to_lowercase();
  let base = l.strip_suffix("-updater").map(short);
  names.iter().any(|n| *n == whole || base.as_ref() == Some(n) || n.len() > 3 && l.contains('.') && l.split('.').any(|c| short(c) == *n))
}

impl Finder<'_> {
  fn stopped(&self) -> bool {
    self.stop.load(Ordering::Relaxed)
  }

  fn put(&mut self, app: &str, thing: Thing, why: &str, group: Group) {
    if self.stopped() || self.out.iter().any(|i| i.thing == thing) || self.look.refuse(&thing).is_some() {
      return;
    }
    let size = match &thing {
      Thing::Folder { path } => weigh(Path::new(path), self.stop),
      Thing::Shortcut { path } => std::fs::metadata(path).map(|m| m.len()).unwrap_or(0),
      _ => 0,
    };
    let admin = self.look.admin(&thing);
    self.out.push(Item { thing, app: app.into(), why: why.into(), size, group, admin });
  }

  fn folder(&mut self, app: &str, path: &Path, why: &str, group: Group, installed_here: bool) {
    let at = Thing::Folder { path: path.to_string_lossy().into_owned() };
    if path.is_dir() && self.look.refuse(&at).is_none() {
      let r = self.look.roots;
      let yours = r.documents.iter().chain(&r.desks).any(|d| holds(&low(d), &low(path)));
      let saved = yours || may_hold_saves(path, installed_here, self.stop);
      self.put(app, at, why, if saved { Group::Saved } else { group });
    }
  }

  fn named_folders(&mut self, g: &Gone, why: [&str; 2]) {
    let r = self.look.roots;
    let taken = |n: &str| named_like(n, self.look.programs, self.look.leaving);
    let mut found = vec![];
    for root in [&r.local, &r.lower, &r.roaming, &r.data].into_iter().chain(&r.programs).chain(&r.documents) {
      for d in folders(root) {
        let n = leaf(&d);
        if matches(&n, &g.names) && !taken(&n) {
          found.push((d, why[0]));
        } else if !g.maker.is_empty() && maker(&n) == g.maker {
          found.extend(folders(&d).into_iter().filter(|x| matches(&leaf(x), &g.names) && !taken(&leaf(x))).map(|x| (x, why[1])));
        }
      }
    }
    found.extend(folders(&r.home).into_iter().filter(|d| leaf(d).strip_prefix('.').is_some_and(|n| matches(n, &g.names) && !taken(n))).map(|d| (d, why[0])));
    for (d, why) in found {
      self.folder(&g.name, &d, why, Group::Guess, false);
    }
  }

  fn named_keys(&mut self, g: &Gone, folder: Option<&str>) {
    let mut found = vec![];
    for h in HIVES {
      let Ok(soft) = self.look.roots.soft(h).hive().open_subkey(&self.look.roots.soft(h).path) else { continue };
      for a in keys_of(&soft) {
        if matches(&a, &g.names) {
          found.push((h, a, "Same name as the app"));
        } else if !g.maker.is_empty() && maker(&a) == g.maker {
          let below = soft.open_subkey(&a).map(|k| keys_of(&k)).unwrap_or_default();
          found.extend(below.into_iter().filter(|b| matches(b, &g.names)).map(|b| (h, format!(r"{a}\{b}"), "Same name, under its maker")));
        }
      }
    }
    for (h, path, why) in found {
      let Ok(k) = self.look.roots.soft(h).open(&path) else { continue };
      let mut points = false;
      let bare = strings(&k, 4, &mut |name, text| {
        let here = folder.is_some_and(|f| holds(f, &low(Path::new(text.trim_matches('"')))));
        points |= here;
        here || text.is_empty() || ["path", "version", "displayversion", "language", "installer language", "start menu folder"].contains(&name.to_lowercase().as_str())
      });
      let (why, group) = match (h == Hive::User && !bare, points) {
        (true, _) => ("Its settings, which can hold saves or sign-ins", Group::Saved),
        (false, true) => ("Has the app's name and its install folder", Group::Sure),
        _ => (why, Group::Guess),
      };
      self.put(&g.name, Thing::Key { hive: h, path }, why, group);
    }
  }

  fn tied(&mut self, why: impl Fn(&str) -> Option<(String, String, Group)>) {
    let (r, facts) = (self.look.roots, self.facts);
    let mut menus: Vec<(PathBuf, String, String, Group)> = vec![];
    for l in &facts.links {
      if let Some((app, w, g)) = why(&l.target) {
        let dir = Path::new(&l.path).parent().unwrap_or(Path::new("")).to_path_buf();
        self.put(&app, Thing::Shortcut { path: l.path.clone() }, &w, g);
        menus.push((dir, app, w, g));
      }
    }
    for (dir, app, w, g) in menus {
      let inside: Vec<String> = std::fs::read_dir(&dir).into_iter().flatten().flatten().map(|e| e.path().to_string_lossy().into_owned()).collect();
      let mine = |out: &[Item]| inside.iter().all(|p| out.iter().any(|i| matches!(&i.thing, Thing::Shortcut { path } if path == p)));
      if r.menus.iter().any(|m| holds(&low(m), &low(&dir)) && low(m) != low(&dir)) && !inside.is_empty() && mine(&self.out) {
        let before = self.out.len();
        self.put(&app, Thing::Folder { path: dir.to_string_lossy().into_owned() }, &w, g);
        if self.out.len() > before {
          self.out.retain(|i| !matches!(&i.thing, Thing::Shortcut { path } if inside.contains(path)));
        }
      }
    }
    for h in HIVES {
      let soft = r.soft(h);
      for path in RUNS {
        let Ok(k) = soft.open(path) else { continue };
        for (n, _) in k.enum_values().flatten() {
          let command: String = k.get_value(&n).unwrap_or_default();
          if let Some((app, w, g)) = why(&split(&command).0) {
            self.put(&app, Thing::Value { hive: h, path: path.into(), name: n }, &w, g);
          }
        }
      }
      if h == Hive::Machine32 {
        continue;
      }
      if let Ok(k) = soft.open(APP_PATHS) {
        for n in keys_of(&k) {
          let exe: String = k.open_subkey(&n).and_then(|k| k.get_value("")).unwrap_or_default();
          if let Some((app, w, g)) = why(&split(&exe).0) {
            self.put(&app, Thing::Key { hive: h, path: format!(r"{APP_PATHS}\{n}") }, &w, g);
          }
        }
      }
      for root in ["Classes", r"Classes\Applications"] {
        let Ok(k) = soft.open(root) else { continue };
        for n in keys_of(&k) {
          if self.stopped() {
            return;
          }
          let path = format!(r"{root}\{n}");
          if r.refuse_key(&path).is_none() {
            if let Some((app, w, g)) = k.open_subkey(&n).ok().and_then(|k| opener(&k)).and_then(|e| why(&e)) {
              self.put(&app, Thing::Key { hive: h, path }, &w, g);
            }
          }
        }
      }
    }
    for s in &facts.services {
      if let Some((app, w, g)) = why(&s.exe) {
        self.put(&app, Thing::Service { name: s.name.clone() }, &w, g);
      }
    }
    for t in facts.tasks.iter().filter(|t| t.plain) {
      let all: Vec<_> = t.exes.iter().map(|e| why(e)).collect();
      if let Some(Some((app, w, g))) = all.first().filter(|_| all.iter().all(Option::is_some)) {
        self.put(app, Thing::Task { path: t.path.clone() }, w, *g);
      }
    }
    for x in &facts.rules {
      if let Some((app, w, g)) = why(&super::startup::expand(&x.app)) {
        self.put(&app, Thing::Rule { rule: Box::new(x.clone()) }, &w, g);
      }
    }
  }

  fn after(&mut self, g: &Gone) {
    let shared = |f: &str| self.look.claimed(f);
    let folder = g.folder.as_deref().filter(|f| self.look.roots.refuse_path(f).is_none() && !shared(f)).map(str::to_string);
    let loose = folder.as_deref().is_some_and(|f| {
      let n = maker(&leaf(Path::new(f)));
      n == g.maker && short(&g.name) != n || !solid(f, &g.called, self.look.roots)
    });
    if let Some((hive, key)) = &g.entry {
      self.put(&g.name, Thing::Key { hive: *hive, path: format!(r"{UNINSTALL}\{key}") }, "Its uninstaller is missing, so only this entry is left", Group::Sure);
    }
    if let Some(f) = &folder {
      let (why, group) = if loose { ("It was installed here, but the folder may hold other things too", Group::Guess) } else { ("It was installed here", Group::Sure) };
      self.folder(&g.name, Path::new(f), why, group, true);
    }
    if let Some(code) = &g.code {
      for root in [&self.look.roots.data, &self.look.roots.local] {
        self.folder(&g.name, &root.join("Package Cache").join(code), "Its product code is the folder's name", Group::Sure, true);
      }
    }
    if let Some(f) = &g.family {
      let at = self.look.roots.local.join("Packages").join(f);
      self.folder(&g.name, &at, "This is the app's own data folder", Group::Saved, false);
    }
    let base = folder.as_deref().filter(|_| !loose).map(|f| low(Path::new(f)));
    let exes: Vec<String> = g.exes.iter().filter(|e| !self.look.claimed(e)).cloned().collect();
    self.tied(|target| {
      let t = low(Path::new(target));
      let hit = !t.is_empty() && (base.as_deref().is_some_and(|b| holds(b, &t)) || exes.contains(&t));
      hit.then(|| (g.name.clone(), format!("Points to {} of this app", crate::store::file_name(target)), Group::Sure))
    });
    self.named_keys(g, base.as_deref());
    self.named_folders(g, ["Same name as the app", "Same name, in its maker's folder"]);
  }
}

fn tidy(mut out: Vec<Item>) -> Vec<Item> {
  let dirs: Vec<(String, Group)> = out.iter().filter_map(|i| if let Thing::Folder { path } = &i.thing { Some((low(Path::new(path)), i.group)) } else { None }).collect();
  out.retain(|i| match &i.thing {
    Thing::Folder { path } | Thing::Shortcut { path } => !dirs.iter().any(|d| d.0 != low(Path::new(path)) && holds(&d.0, &low(Path::new(path)))),
    _ => true,
  });
  out.sort_by_key(|i| (i.group, std::cmp::Reverse(i.size), i.thing.place().to_lowercase()));
  out
}

pub fn find(gone: &[Gone], programs: &[Program], roots: &Roots, facts: &Facts, stop: &AtomicBool) -> Option<Vec<Item>> {
  let leaving: Vec<String> = gone.iter().map(|g| g.id.clone()).collect();
  let mut f = Finder { look: Look { roots, programs, leaving: &leaving }, facts, stop, out: vec![] };
  for g in gone {
    f.after(g);
  }
  (!f.stopped()).then(|| tidy(f.out))
}

pub fn dead(path: &str, roots: &Roots) -> bool {
  use windows::Win32::Storage::FileSystem::GetDriveTypeW;
  let p = Path::new(path);
  let gone = plain(path) && !roots.of_windows(path) && !low(p).contains("\\windowsapps\\") && p.symlink_metadata().is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound);
  gone && unsafe { GetDriveTypeW(crate::canvas::pcw(&crate::canvas::wide(&path[..3]))) } == 3
}

fn gone_by(exe: &str, roots: &Roots) -> Option<(String, Gone)> {
  let s = low(Path::new(exe));
  let roots = roots.programs.iter().chain([&roots.local, &roots.roaming]);
  let root = roots.filter(|r| holds(&low(r), &s)).max_by_key(|r| r.as_os_str().len())?;
  let rest: Vec<&str> = exe.get(root.as_os_str().len() + 1..)?.split('\\').collect();
  let names: Vec<String> = rest[..rest.len().saturating_sub(1)].iter().take(2).map(|n| short(n)).filter(|n| telling(n)).collect();
  let name = rest.first().filter(|_| rest.len() > 1)?.to_string();
  Some((root.join(&name).to_string_lossy().into_owned(), Gone { name, names, ..Default::default() }))
}

fn holds_a_program(dir: &Path) -> bool {
  let mut todo = vec![(dir.to_path_buf(), 0)];
  let mut seen = 0;
  while let Some((d, deep)) = todo.pop() {
    let Ok(list) = std::fs::read_dir(d) else { return true };
    for e in list.flatten() {
      seen += 1;
      let p = e.path();
      let is_dir = e.file_type().is_ok_and(|t| t.is_dir());
      if seen > 5_000 || is_dir && deep >= 6 || p.extension().is_some_and(|x| ["exe", "dll", "sys", "bat", "cmd", "jar", "py", "ps1"].iter().any(|k| x.eq_ignore_ascii_case(k))) {
        return true;
      }
      if is_dir {
        todo.push((p, deep + 1));
      }
    }
  }
  false
}

pub fn orphans(programs: &[Program], roots: &Roots, facts: &Facts, stop: &AtomicBool) -> Option<Vec<Item>> {
  let mut f = Finder { look: Look { roots, programs, leaving: &[] }, facts, stop, out: vec![] };
  let seen: std::cell::RefCell<Vec<String>> = Default::default();
  f.tied(|target| {
    (roots.refuse_path(target).is_none() && dead(target, roots)).then(|| {
      seen.borrow_mut().push(target.into());
      (gone_by(target, roots).map(|g| g.1.name).unwrap_or_default(), format!("{} is gone", crate::store::file_name(target)), Group::Guess)
    })
  });
  let mut apps: Vec<(String, Gone)> = vec![];
  for (at, g) in seen.take().iter().filter_map(|s| gone_by(s, roots)) {
    if !apps.iter().any(|a| a.0.eq_ignore_ascii_case(&at)) {
      apps.push((at, g));
    }
  }
  for (at, g) in &apps {
    let had = Path::new(at);
    if !holds_a_program(had) {
      f.folder(&g.name, had, "No installed app uses it, and it holds no program", Group::Guess, true);
    }
    f.named_folders(g, ["Same name as an app that is gone"; 2]);
  }
  for d in roots.programs.iter().flat_map(|r| folders(r)) {
    if !f.stopped() && !named_like(&leaf(&d), programs, &[]) && !holds_a_program(&d) {
      f.folder(&leaf(&d), &d, "No installed app uses it, and it holds no program", Group::Guess, true);
    }
  }
  (!f.stopped()).then(|| tidy(f.out))
}
