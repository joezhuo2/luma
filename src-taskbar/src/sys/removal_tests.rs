use super::caches::{low, Places};
use super::elevated::{self, Request};
use super::installed::{self, claimed, short, split, Program};
use super::leftovers::{find, may_hold_saves, orphans, Gone, Group, Item, Look, Thing};
use super::remove::{restore_all, take, tree_of, Journal, Trouble, Undo};
use super::roots::*;
use super::system::Facts;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use winreg::enums::{HKEY_CURRENT_USER, KEY_ALL_ACCESS};
use winreg::RegKey;

const TEST_KEY: &str = r"Software\LunaUninstallTest";

pub struct World {
  _dir: tempfile::TempDir,
  pub root: PathBuf,
  pub roots: Roots,
  key: String,
}

impl Drop for World {
  fn drop(&mut self) {
    let me = RegKey::predef(HKEY_CURRENT_USER);
    let _ = me.delete_subkey_all(&self.key);
    if me.open_subkey(TEST_KEY).is_ok_and(|k| k.enum_keys().next().is_none()) {
      let _ = me.delete_subkey(TEST_KEY);
    }
  }
}

impl World {
  pub fn new() -> World {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    super::com_worker();
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    let root = PathBuf::from(root.to_string_lossy().trim_start_matches(r"\\?\"));
    let key = format!(r"{TEST_KEY}\{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed));
    let home = root.join(r"Users\Me");
    let (local, roaming) = (home.join(r"AppData\Local"), home.join(r"AppData\Roaming"));
    let spot = |n: &str| Spot { machine: false, path: format!(r"{key}\{n}") };
    let roots = Roots {
      soft: ["User", "Machine", "Machine32"].map(spot),
      services: spot("Services"),
      places: Places { home: low(&home), users: low(&root.join("Users")), own: vec![low(&local.join("Luna")), low(&local.join("com.luna.desktop"))], known: vec![low(&home.join("Desktop"))], ..Default::default() },
      windows: root.join("Windows"),
      lower: home.join(r"AppData\LocalLow"),
      data: root.join("ProgramData"),
      programs: vec![root.join("Program Files"), root.join("Program Files (x86)"), local.join("Programs")],
      documents: vec![home.join(r"Documents\My Games"), home.join("Documents"), home.join("Saved Games")],
      menus: vec![roaming.join(r"Microsoft\Windows\Start Menu\Programs")],
      desks: vec![home.join("Desktop")],
      live: false,
      home, local, roaming,
    };
    let w = World { _dir: dir, root, roots, key };
    for d in w.roots.programs.iter().chain(&w.roots.documents).chain(&w.roots.menus).chain(&w.roots.desks).chain([&w.roots.windows, &w.roots.lower, &w.roots.data]) {
      std::fs::create_dir_all(d).unwrap();
    }
    w
  }

  pub fn at(&self, path: &str) -> String {
    let path = path.replace("%L", r"Users\Me\AppData\Local").replace("%R", r"Users\Me\AppData\Roaming").replace("%P", "Program Files");
    self.root.join(path).to_string_lossy().into_owned()
  }

  pub fn file(&self, path: &str, text: &str) -> String {
    let p = self.at(path);
    std::fs::create_dir_all(Path::new(&p).parent().unwrap()).unwrap();
    std::fs::write(&p, text).unwrap();
    p
  }

  pub fn set(&self, h: Hive, path: &str, name: &str, value: &str) {
    let spot = self.roots.soft(h);
    spot.hive().create_subkey(spot.at(path)).unwrap().0.set_value(name, &value).unwrap();
  }

  pub fn install(&self, h: Hive, key: &str, name: &str, maker: &str, folder: &str, exe: &str) -> String {
    let at = format!(r"{UNINSTALL}\{key}");
    let exe = self.file(&format!(r"{folder}\{exe}"), "MZ");
    let remover = self.file(&format!(r"{folder}\uninstall.exe"), "MZ");
    for (n, v) in [("DisplayName", name), ("Publisher", maker), ("InstallLocation", &self.at(folder)), ("DisplayIcon", &format!("{exe},0")), ("UninstallString", &format!("\"{remover}\""))] {
      self.set(h, &at, n, v);
    }
    exe
  }

  pub fn drop_entry(&self, h: Hive, key: &str) {
    let spot = self.roots.soft(h);
    spot.hive().delete_subkey_all(spot.at(&format!(r"{UNINSTALL}\{key}"))).unwrap();
  }

  pub fn list(&self) -> Vec<Program> {
    installed::desktop(&self.roots)
  }

  pub fn program(&self, key: &str) -> Program {
    self.list().into_iter().find(|p| p.key == key).unwrap()
  }

  fn service(&self, name: &str, exe: &str) {
    let (k, _) = self.roots.services.hive().create_subkey(self.roots.services.at(name)).unwrap();
    k.set_value("ImagePath", &format!("\"{exe}\" --run")).unwrap();
    k.set_value("ObjectName", &"LocalSystem").unwrap();
    k.set_value("Type", &0x10u32).unwrap();
    k.create_subkey("Parameters").unwrap().0.set_value("x", &7u32).unwrap();
  }

  fn link(&self, path: &str, target: &str) -> String {
    use windows::core::{Interface, HSTRING};
    use windows::Win32::System::Com::{CoCreateInstance, IPersistFile, CLSCTX_INPROC_SERVER};
    use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};
    let p = self.file(path, "");
    unsafe {
      let l: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).unwrap();
      l.SetPath(&HSTRING::from(target)).unwrap();
      l.cast::<IPersistFile>().unwrap().Save(&HSTRING::from(p.as_str()), true).unwrap();
    }
    p
  }

  fn facts(&self) -> Facts {
    Facts::read(&self.roots, &AtomicBool::new(false))
  }

  fn after(&self, gone: &[Gone]) -> Vec<Item> {
    find(gone, &self.list(), &self.roots, &self.facts(), &AtomicBool::new(false)).unwrap()
  }

  fn journal(&self) -> Journal {
    Journal::new(self.root.join(r"backup\b.json"), "Test")
  }
}

fn folder(path: &str) -> Thing {
  Thing::Folder { path: path.into() }
}

fn of(items: &[Item], g: Group) -> Vec<String> {
  items.iter().filter(|i| i.group == g).map(|i| i.thing.place()).collect()
}

fn has(items: &[Item], g: Group, place: &str) -> bool {
  of(items, g).iter().any(|p| p.eq_ignore_ascii_case(place))
}

fn junction(from: &str, to: &str) {
  assert!(std::process::Command::new("cmd").args(["/c", "mklink", "/J", from, to]).output().unwrap().status.success());
}

#[test]
fn places_that_windows_or_several_apps_share_are_refused() {
  let w = World::new();
  let r = &w.roots;
  for p in [
    "Windows", r"Windows\System32", r"Windows\System32\drivers\x", "%P", r"%P\Common Files", r"%P\Common Files\Acme", r"%P\dotnet", r"%P\dotnet\shared", r"%P\WindowsApps\A_1", r"%P\Windows Defender", r"%P\NVIDIA Corporation\x", r"%P\Google", r"%P\Adobe", r"%P\Microsoft\EdgeWebView",
    "ProgramData", r"ProgramData\Microsoft", r"ProgramData\Microsoft\Windows\Start Menu", r"ProgramData\Package Cache", r"ProgramData\Package Cache\x", "Users", r"Users\Me", r"Users\Me\AppData", "%L", "%R", r"%L\Programs", r"%L\Packages", r"%L\Temp", r"%L\Temp\x", r"%L\Microsoft\Edge", r"%R\Microsoft", r"%R\Adobe",
    r"Users\Other", r"Users\Other\AppData\Local\Foo", r"Users\Public\Foo", r"Users\Me\Documents", r"Users\Me\Documents\My Games", r"Users\Me\Saved Games", r"Users\Me\Desktop", r"Users\Me\.ssh", r"Users\Me\.config\foo", r"%L\Luna", r"%L\Luna\data", r"%L\com.luna.desktop",
    r"%R\Microsoft\Windows\Start Menu\Programs", r"%R\Microsoft\Windows\Start Menu\Programs\Startup", r"%R\Microsoft\Windows\Start Menu\Programs\System Tools",
  ] {
    assert!(r.refuse_path(&w.at(p)).is_some(), "{p}");
    assert!(r.refuse_path(&w.at(p).to_uppercase()).is_some(), "{p}");
  }
  for p in [r"C:\", "C:", "", r"\\server\share\Foo", r"C:\Windows", r"C:\$Recycle.Bin\x", r"C:\Program Files", r"C:\Users", r"C:\ProgramData", r"C:\Drivers\x", r"Foo\Bar", r"C:\Foo\..\Windows", r"C:\Foo\.\x", r"C:\\Foo", r"C:/Foo", r"C:\Foo.", r"C:\Foo ", r"C:\Foo:stream", r"C:\Foo\*", r"\\?\C:\Foo", "C:\\Foo\nx", r"%APPDATA%\Foo"] {
    assert!(r.refuse_path(p).is_some(), "{p:?}");
  }
  for p in [r"%P\Foo", r"%P\Google\Chrome", r"%L\Foo", r"%L\Google\Chrome", r"%L\Programs\Foo", r"%L\Packages\Foo_abc", r"%R\Foo", r"ProgramData\Foo", r"ProgramData\Package Cache\{0F1E}", r"Users\Me\Documents\My Games\Foo", r"Users\Me\.foo", r"Games\Foo", r"%R\Microsoft\Windows\Start Menu\Programs\Foo", r"%R\Microsoft\Windows\Start Menu\Programs\Startup\Foo.lnk"] {
    assert_eq!(r.refuse_path(&w.at(p)), None, "{p}");
  }
}

#[test]
fn this_pc_guards_its_own_places() {
  let r = Roots::here();
  let first = r.programs[0].to_string_lossy().into_owned();
  for p in [r.windows.clone(), r.home.clone(), r.local.clone(), r.roaming.clone(), r.data.clone(), r.local.join("Luna"), r.local.join("com.luna.desktop"), r.programs[0].join("Luna"), r.programs[0].join("Common Files"), r.local.join("Microsoft")] {
    assert!(r.refuse_path(&p.to_string_lossy()).is_some(), "{p:?}");
  }
  assert_eq!(r.refuse_path(&format!(r"{first}\Some App")), None);
}

#[test]
fn shared_keys_and_other_values_are_refused() {
  let r = World::new();
  let r = &r.roots;
  for k in ["", " ", "Microsoft", r"Microsoft\Windows", r"Microsoft\Windows\CurrentVersion\Uninstall", r"Microsoft\Windows\CurrentVersion\Run", r"Microsoft\Windows\CurrentVersion\App Paths\foo", "Classes", r"Classes\CLSID", r"Classes\.txt", r"Classes\*", r"Classes\exefile", r"Classes\http", r"Classes\ms-settings", r"Classes\Foo\shell", r"Classes\CLSID\{0}", "Policies", "WOW6432Node", r"WOW6432Node\Foo", "NVIDIA Corporation", "Google", "Luna", r"Foo\Bar\Baz", r"Foo\..\Microsoft", r"\Foo", r"Foo\", r"Foo\\Bar", "Clients"] {
    assert!(r.refuse_key(k).is_some(), "{k}");
  }
  for k in ["Foo", r"Acme\Foo", r"Google\Chrome", r"Classes\foo.document", r"Classes\Applications\foo.exe", r"Microsoft\Windows\CurrentVersion\Uninstall\Foo", r"Microsoft\Windows\CurrentVersion\App Paths\foo.exe"] {
    assert_eq!(r.refuse_key(k), None, "{k}");
  }
  assert_eq!(r.refuse_value(RUNS[0], "Foo"), None);
  for (k, v) in [(RUNS[0], ""), ("Foo", "x"), (r"Microsoft\Windows NT\CurrentVersion\Winlogon", "Shell")] {
    assert!(r.refuse_value(k, v).is_some());
  }
}

#[test]
fn unknown_data_counts_as_saved() {
  let w = World::new();
  let no = AtomicBool::new(false);
  let is = |dir: &str, here| may_hold_saves(Path::new(&w.at(dir)), here, &no);
  w.file(r"a\Cache\x.sqlite", "1");
  w.file(r"a\logs\run.log", "1");
  w.file(r"a\setup.ini", "1");
  assert!(!is("a", false) && !is("a", true));
  w.file(r"b\readme.txt", "1");
  assert!(is("b", false) && !is("b", true));
  for (i, f) in [r"saves\slot1.bin", "user.db", r"Profiles\x.log", "Login Data", "world.dat", "notes.docx", "key"].into_iter().enumerate() {
    w.file(&format!(r"c{i}\{f}"), "1");
    assert!(is(&format!("c{i}"), true), "{f}");
  }
  assert!(is("nowhere", true));
  assert!(may_hold_saves(Path::new(&w.at("a")), true, &AtomicBool::new(true)));
  std::fs::create_dir_all(w.at("d")).unwrap();
  junction(&w.at(r"d\in"), &w.at("a"));
  assert!(is("d", true));
}

#[test]
fn only_what_is_tied_to_the_app_is_sure() {
  let w = World::new();
  let foo = w.install(Hive::Machine, "Foo", "Foo 2.1", "Acme Inc.", r"%P\Acme\Foo", "foo.exe");
  let bar = w.install(Hive::Machine, "Bar", "Bar", "Acme Inc.", r"%P\Acme\Bar", "bar.exe");
  let menu = r"%R\Microsoft\Windows\Start Menu\Programs";
  w.link(&format!(r"{menu}\Acme\Foo.lnk"), &foo);
  w.link(&format!(r"{menu}\Acme\Bar.lnk"), &bar);
  w.link(&format!(r"{menu}\Foo\Foo.lnk"), &foo);
  w.link(r"Users\Me\Desktop\Foo.lnk", &foo);
  w.link(r"Users\Me\Desktop\Foo lookalike.lnk", &bar);
  w.set(Hive::User, RUNS[0], "Foo", &format!("\"{foo}\" --hidden"));
  w.set(Hive::User, RUNS[0], "Foo helper", &format!("\"{bar}\""));
  w.set(Hive::User, &format!(r"{APP_PATHS}\foo.exe"), "", &foo);
  w.set(Hive::User, r"Classes\foo.file\shell\open\command", "", &format!("\"{foo}\" \"%1\""));
  w.set(Hive::User, r"Classes\bar.file\shell\open\command", "", &format!("\"{bar}\" \"%1\""));
  w.set(Hive::User, r"Acme\Foo", "last", "42");
  w.set(Hive::Machine, r"Acme\Foo", "InstallPath", &w.at(r"%P\Acme\Foo"));
  w.set(Hive::Machine32, "Foo", "Version", "2");
  w.set(Hive::User, r"Acme\Bar", "last", "42");
  w.service("FooService", &foo);
  w.service("FooLike", &bar);
  w.file(r"%R\Foo\save1.dat", "x");
  w.file(r"%L\Foo\Cache\1", "x");
  w.file(r"%L\Foobar\Cache\1", "x");
  w.file(r"%L\Acme\Foo\logs\1.log", "x");
  w.file(r"%L\Acme\Bar\logs\1.log", "x");
  w.file(r"Users\Me\Documents\My Games\Foo\a.log", "x");
  w.file(r"Users\Other\AppData\Local\Foo\a.log", "x");
  let gone = Gone::from(&w.program("Foo"));
  assert!(w.after(std::slice::from_ref(&gone)).is_empty(), "nothing is a leftover while it is installed");
  w.drop_entry(Hive::Machine, "Foo");
  let items = w.after(&[gone]);
  let sure = of(&items, Group::Sure);
  for p in [w.at(r"%P\Acme\Foo"), w.at(&format!(r"{menu}\Acme\Foo.lnk")), w.at(&format!(r"{menu}\Foo")), w.at(r"Users\Me\Desktop\Foo.lnk"), format!(r"HKCU\Software\{}\Foo", RUNS[0]), format!(r"HKCU\Software\{APP_PATHS}\foo.exe"), r"HKCU\Software\Classes\foo.file".into(), r"HKLM\Software\Acme\Foo".into(), "FooService".into()] {
    assert!(has(&items, Group::Sure, &p), "{p} is missing from {sure:#?}");
  }
  assert_eq!(sure.len(), 9, "{sure:#?}");
  let (guess, saved) = (of(&items, Group::Guess), of(&items, Group::Saved));
  assert!(has(&items, Group::Guess, &w.at(r"%L\Foo")) && has(&items, Group::Guess, &w.at(r"%L\Acme\Foo")) && has(&items, Group::Guess, r"HKLM\Software\WOW6432Node\Foo") && guess.len() == 3, "{guess:#?}");
  assert!(has(&items, Group::Saved, &w.at(r"%R\Foo")) && has(&items, Group::Saved, r"HKCU\Software\Acme\Foo") && has(&items, Group::Saved, &w.at(r"Users\Me\Documents\My Games\Foo")) && saved.len() == 3, "{saved:#?}");
  assert!(items.iter().all(|i| !i.why.is_empty() && i.app == "Foo 2.1"));
}

#[test]
fn a_folder_that_other_things_share_is_never_sure() {
  let w = World::new();
  w.install(Hive::Machine, "Tool", "Handy Tool", "Acme", "Games", "handy.exe");
  w.file(r"Games\Other\other.exe", "MZ");
  w.install(Hive::Machine, "One", "Big Suite", "Acme", r"%P\Acme", "suite.exe");
  w.install(Hive::Machine, "Two", "Bar", "Acme", r"%P\Shared\Bar", "bar.exe");
  w.install(Hive::Machine, "Three", "Baz", "Acme", r"%P\Shared", "baz.exe");
  let gone: Vec<Gone> = ["Tool", "One", "Three"].map(|k| Gone::from(&w.program(k))).into();
  ["Tool", "One", "Three"].iter().for_each(|k| w.drop_entry(Hive::Machine, k));
  let items = w.after(&gone);
  assert!(of(&items, Group::Sure).is_empty(), "{items:#?}");
  assert!(has(&items, Group::Guess, &w.at("Games")) && has(&items, Group::Guess, &w.at(r"%P\Acme")));
  assert!(!items.iter().any(|i| i.thing.place().to_lowercase().contains("shared")), "Bar still lives there");
}

#[test]
fn a_look_alike_name_of_an_installed_app_is_left_out() {
  let w = World::new();
  w.install(Hive::Machine, "Foo", "Foo", "Acme", r"%P\Foo", "foo.exe");
  w.install(Hive::Machine, "FooPro", "Foo Pro", "Acme", r"%P\Foo Pro", "foopro.exe");
  w.file(r"%L\Foo Pro\Cache\1", "x");
  w.set(Hive::Machine, "Foo Pro", "Version", "1");
  let gone = Gone::from(&w.program("Foo"));
  w.drop_entry(Hive::Machine, "Foo");
  let items = w.after(&[gone]);
  assert!(!items.iter().any(|i| i.thing.place().to_lowercase().contains("pro") && !i.thing.place().to_lowercase().ends_with(r"program files\foo")), "{items:#?}");
}

#[test]
fn a_broken_entry_is_found_and_its_entry_can_go() {
  let w = World::new();
  w.install(Hive::User, "Foo", "Foo", "Acme", r"%P\Foo", "foo.exe");
  w.install(Hive::User, "Fine", "Fine", "Acme", r"%P\Fine", "fine.exe");
  assert!(!w.program("Foo").broken);
  std::fs::remove_file(w.at(r"%P\Foo\uninstall.exe")).unwrap();
  let p = w.program("Foo");
  assert!(p.broken && p.shown());
  let items = w.after(&[Gone::from(&p)]);
  let entry = Thing::Key { hive: Hive::User, path: format!(r"{UNINSTALL}\Foo") };
  assert!(items.iter().any(|i| i.thing == entry && i.group == Group::Sure));
  assert!(has(&items, Group::Sure, &w.at(r"%P\Foo")));
  let (list, leaving) = (w.list(), [p.id.clone()]);
  let look = Look { roots: &w.roots, programs: &list, leaving: &leaving };
  assert!(look.refuse(&Thing::Key { hive: Hive::User, path: format!(r"{UNINSTALL}\Fine") }).is_some());
  assert!(take(&entry, &look, &mut w.journal()).is_ok());
  assert!(!w.list().iter().any(|p| p.key == "Foo"));
}

#[test]
fn an_app_that_lived_in_documents_never_takes_them_along_unasked() {
  let w = World::new();
  w.install(Hive::User, "Foo", "Foo", "Acme", r"Users\Me\Documents\Foo", "foo.exe");
  let gone = Gone::from(&w.program("Foo"));
  w.drop_entry(Hive::User, "Foo");
  let items = w.after(&[gone]);
  let at = w.at(r"Users\Me\Documents\Foo");
  assert!(has(&items, Group::Saved, &at) && !has(&items, Group::Sure, &at));
}

#[test]
fn a_short_path_in_an_entry_still_guards_the_folder() {
  use windows::Win32::Storage::FileSystem::GetShortPathNameW;
  let w = World::new();
  w.install(Hive::User, "Foo", "Foo", "Acme", r"%P\Foo Long Name", "foo.exe");
  let at = w.at(r"%P\Foo Long Name");
  let mut b = vec![0u16; 1024];
  let n = unsafe { GetShortPathNameW(crate::canvas::pcw(&crate::canvas::wide(&at)), Some(&mut b)) } as usize;
  assert!(n > 0 && n < b.len());
  w.set(Hive::User, &format!(r"{UNINSTALL}\Foo"), "InstallLocation", &String::from_utf16_lossy(&b[..n]));
  assert_eq!(w.program("Foo").folder.map(|f| low(Path::new(&f))), Some(low(Path::new(&at))));
  assert!(claimed(&at, &w.list(), &[]));
}

#[test]
fn a_run_value_that_is_not_text_is_refused() {
  let w = World::new();
  let spot = w.roots.soft(Hive::User);
  spot.hive().create_subkey(spot.at(RUNS[0])).unwrap().0.set_value("Odd", &7u32).unwrap();
  let look = Look { roots: &w.roots, programs: &[], leaving: &[] };
  let value = |n: &str| Thing::Value { hive: Hive::User, path: RUNS[0].into(), name: n.into() };
  assert!(look.refuse(&value("Odd")).is_some() && look.refuse(&value("Missing")).is_none());
}

#[test]
fn installed_apps_runtimes_and_luna_are_guarded() {
  let w = World::new();
  let foo = w.install(Hive::Machine, "Foo", "Foo", "Acme", r"%P\Foo", "foo.exe");
  for (k, n, m) in [("vc", "Microsoft Visual C++ 2015-2022 Redistributable (x64)", "Microsoft Corporation"), ("net", "Microsoft .NET Runtime - 8.0.1 (x64)", "Microsoft Corporation"), ("wv", "Microsoft Edge WebView2 Runtime", "Microsoft Corporation"), ("gpu", "NVIDIA Graphics Driver 560.1", "NVIDIA Corporation"), ("rt", "Realtek Audio", "Realtek")] {
    w.install(Hive::Machine, k, n, m, &format!(r"%P\{k}"), "a.exe");
    assert!(!w.program(k).shown(), "{n}");
  }
  w.install(Hive::User, "Luna", "Luna", "Joe", r"%L\Luna", "luna.exe");
  assert!(!w.program("Luna").shown());
  assert!(w.program("Foo").shown());
  w.service("FooService", &foo);
  w.set(Hive::User, RUNS[0], "Foo", &foo);
  w.set(Hive::User, "Foo", "x", "1");
  w.set(Hive::User, "Friendly", "Path", &w.at(r"%P\Foo\plugins"));
  let link = w.link(r"Users\Me\Desktop\Foo.lnk", &foo);
  let list = w.list();
  let look = Look { roots: &w.roots, programs: &list, leaving: &["Machine:Foo".into()] };
  for t in [folder(&w.at(r"%P\Foo")), folder(&w.at(r"%P\Foo\plugins")), Thing::Service { name: "FooService".into() }, Thing::Value { hive: Hive::User, path: RUNS[0].into(), name: "Foo".into() }, Thing::Key { hive: Hive::User, path: "Foo".into() }, Thing::Key { hive: Hive::User, path: "Friendly".into() }, Thing::Key { hive: Hive::Machine, path: format!(r"{UNINSTALL}\Foo") }, Thing::Shortcut { path: link }, Thing::Shortcut { path: w.file(r"Users\Me\Desktop\notes.txt", "x") }, Thing::Shortcut { path: w.file(r"%L\x\a.lnk", "x") }, Thing::Task { path: r"\Foo".into() }] {
    assert!(look.refuse(&t).is_some(), "{t:?}");
  }
  let windows = w.file(r"Windows\System32\evil.exe", "MZ");
  let shared = w.file(r"ProgramData\Microsoft\Windows Defender\MsMpEng.exe", "MZ");
  w.service("WinDefend", &shared);
  w.service("Sys", &windows);
  for n in ["WinDefend", "Sys"] {
    assert!(look.refuse(&Thing::Service { name: n.into() }).is_some(), "{n}");
  }
}

#[test]
fn removed_things_come_back() {
  let w = World::new();
  w.file(r"%L\Foo\deep\a.txt", "hello");
  w.set(Hive::User, r"Acme\Foo\Sub", "x", "1");
  w.set(Hive::User, r"Acme\Foo", "", "default");
  let spot = w.roots.soft(Hive::User);
  let k = spot.hive().open_subkey_with_flags(spot.at(r"Acme\Foo"), KEY_ALL_ACCESS).unwrap();
  k.set_value("n", &7u32).unwrap();
  k.set_value("many", &vec!["a", "b"]).unwrap();
  w.set(Hive::User, RUNS[0], "Foo", r"C:\nowhere\foo.exe");
  w.service("Old", r"C:\nowhere\old.exe");
  let before = (tree_of(spot, r"Acme\Foo").unwrap(), tree_of(&w.roots.services, "Old").unwrap());
  let look = Look { roots: &w.roots, programs: &[], leaving: &[] };
  let mut j = w.journal();
  for t in [folder(&w.at(r"%L\Foo")), Thing::Key { hive: Hive::User, path: r"Acme\Foo".into() }, Thing::Value { hive: Hive::User, path: RUNS[0].into(), name: "Foo".into() }, Thing::Service { name: "Old".into() }] {
    assert_eq!(take(&t, &look, &mut j), Ok(()), "{t:?}");
  }
  assert!(!Path::new(&w.at(r"%L\Foo")).exists() && spot.open(r"Acme\Foo").is_err() && spot.open("Acme").is_ok() && w.roots.services.open("Old").is_err());
  let saved: super::remove::Record = serde_json::from_slice(&std::fs::read(&j.path).unwrap()).unwrap();
  let mut undo = saved.undo;
  assert_eq!(restore_all(&mut undo, &w.roots), (4, vec![]));
  assert!(undo.is_empty());
  assert_eq!(std::fs::read_to_string(w.at(r"%L\Foo\deep\a.txt")).unwrap(), "hello");
  assert_eq!((tree_of(spot, r"Acme\Foo").unwrap(), tree_of(&w.roots.services, "Old").unwrap()), before);
  assert_eq!(spot.open(RUNS[0]).unwrap().get_value::<String, _>("Foo").unwrap(), r"C:\nowhere\foo.exe");
}

#[test]
fn undo_never_overwrites_and_never_swaps_files() {
  let w = World::new();
  w.file(r"%L\Foo\a.txt", "old");
  w.set(Hive::User, r"Foo", "x", "old");
  let look = Look { roots: &w.roots, programs: &[], leaving: &[] };
  let mut j = w.journal();
  take(&folder(&w.at(r"%L\Foo")), &look, &mut j).unwrap();
  take(&Thing::Key { hive: Hive::User, path: "Foo".into() }, &look, &mut j).unwrap();
  w.file(r"%L\Foo\a.txt", "new");
  w.set(Hive::User, r"Foo", "x", "new");
  let mut undo = j.record.undo.clone();
  let (n, bad) = restore_all(&mut undo, &w.roots);
  assert_eq!((n, bad.len()), (0, 2));
  assert_eq!(std::fs::read_to_string(w.at(r"%L\Foo\a.txt")).unwrap(), "new");
  assert_eq!(w.roots.soft(Hive::User).open("Foo").unwrap().get_value::<String, _>("x").unwrap(), "new");
  std::fs::remove_dir_all(w.at(r"%L\Foo")).unwrap();
  let Undo::File { bin, .. } = &j.record.undo[0] else { panic!() };
  std::fs::rename(bin, w.at("elsewhere")).unwrap();
  std::fs::create_dir(bin).unwrap();
  assert_eq!(restore_all(&mut j.record.undo[..1].to_vec(), &w.roots).0, 0);
  assert!(!Path::new(&w.at(r"%L\Foo")).exists());
}

#[test]
fn links_and_running_apps_are_left_alone() {
  let w = World::new();
  let kept = w.file(r"Precious\a.txt", "keep");
  std::fs::create_dir_all(w.at(r"%L\Foo")).unwrap();
  junction(&w.at(r"%L\Link"), &w.at("Precious"));
  junction(&w.at(r"%L\Foo\way"), &w.at("."));
  let look = Look { roots: &w.roots, programs: &[], leaving: &[] };
  let mut j = w.journal();
  assert!(take(&folder(&w.at(r"%L\Link")), &look, &mut j).is_err());
  assert!(take(&folder(&w.at(r"%L\Foo\way\Precious")), &look, &mut j).is_err());
  std::fs::create_dir_all(w.at(r"%L\A long folder name\sub")).unwrap();
  assert!(take(&folder(&w.at(r"%L\ALONGF~1\sub")), &look, &mut j).is_err());
  assert!(j.record.undo.is_empty() && Path::new(&kept).exists());
  assert_eq!(take(&folder(&w.at(r"%L\Foo")), &look, &mut j), Ok(()));
  assert!(Path::new(&kept).exists());
  let exe = w.at(r"%L\Run\sleepy.exe");
  std::fs::create_dir_all(w.at(r"%L\Run")).unwrap();
  std::fs::copy(r"C:\Windows\System32\PING.EXE", &exe).unwrap();
  let mut child = std::process::Command::new(&exe).args(["-n", "60", "127.0.0.1"]).stdout(std::process::Stdio::null()).spawn().unwrap();
  let r = take(&folder(&w.at(r"%L\Run")), &look, &mut j);
  child.kill().unwrap();
  child.wait().unwrap();
  assert!(matches!(r, Err(Trouble::Said(s)) if s.contains("sleepy.exe")));
}

#[test]
fn a_registry_link_is_never_followed() {
  use windows::core::PCWSTR;
  use windows::Win32::Foundation::ERROR_SUCCESS;
  use windows::Win32::System::Registry::*;
  #[link(name = "ntdll")]
  extern "system" {
    fn NtDeleteKey(k: HKEY) -> i32;
  }
  let w = World::new();
  w.set(Hive::User, r"Target\Sub", "x", "keep");
  w.set(Hive::User, r"Foo", "x", "1");
  let spot = w.roots.soft(Hive::User);
  let wide = crate::canvas::wide;
  let to: Vec<u16> = format!(r"\Registry\User\{}\{}", elevated::user(), spot.at("Target")).encode_utf16().collect();
  let mut k = HKEY::default();
  unsafe {
    let at = wide(&spot.at(r"Foo\link"));
    assert_eq!(RegCreateKeyExW(HKEY_CURRENT_USER, PCWSTR(at.as_ptr()), None, None, REG_OPTION_CREATE_LINK, windows::Win32::System::Registry::KEY_ALL_ACCESS, None, &mut k, None), ERROR_SUCCESS);
    let name = wide("SymbolicLinkValue");
    let bytes = std::slice::from_raw_parts(to.as_ptr() as *const u8, to.len() * 2);
    assert_eq!(RegSetValueExW(k, PCWSTR(name.as_ptr()), None, REG_LINK, Some(bytes)), ERROR_SUCCESS);
  }
  assert!(spot.open(r"Foo\link\Sub").is_ok());
  let look = Look { roots: &w.roots, programs: &[], leaving: &[] };
  let mut j = w.journal();
  let tries = [take(&Thing::Key { hive: Hive::User, path: "Foo".into() }, &look, &mut j), take(&Thing::Key { hive: Hive::User, path: r"Foo\link".into() }, &look, &mut j)];
  unsafe { NtDeleteKey(k) };
  assert!(tries.iter().all(Result::is_err), "{tries:?}");
  assert!(spot.open(r"Target\Sub").is_ok() && j.record.undo.is_empty());
}

#[test]
fn what_removed_apps_left_is_only_ever_a_guess() {
  let w = World::new();
  let bar = w.install(Hive::Machine, "Bar", "Bar", "Acme", r"%P\Bar", "bar.exe");
  let old = w.at(r"%P\Oldie\oldie.exe");
  let menu = r"%R\Microsoft\Windows\Start Menu\Programs";
  w.link(&format!(r"{menu}\Bar.lnk"), &bar);
  let dead = w.link(&format!(r"{menu}\Oldie.lnk"), &old);
  w.set(Hive::User, RUNS[0], "Oldie", &format!("\"{old}\" -q"));
  w.set(Hive::User, RUNS[0], "Bar", &format!("\"{bar}\""));
  w.set(Hive::User, RUNS[0], "Share", r"\\server\x\a.exe");
  w.file(r"%P\Oldie\left.txt", "x");
  w.file(r"%P\Empty husk\a.log", "x");
  w.file(r"%P\Portable\tool.exe", "MZ");
  w.file(r"%P\Common Files\x\a.log", "x");
  w.file(r"%R\Oldie\saves\1.sav", "x");
  let items = orphans(&w.list(), &w.roots, &w.facts(), &AtomicBool::new(false)).unwrap();
  let guess = of(&items, Group::Guess);
  assert!(of(&items, Group::Sure).is_empty());
  for p in [dead, format!(r"HKCU\Software\{}\Oldie", RUNS[0]), w.at(r"%P\Oldie"), w.at(r"%P\Empty husk")] {
    assert!(has(&items, Group::Guess, &p), "{p}: {guess:#?}");
  }
  assert_eq!(guess.len(), 4, "{guess:#?}");
  assert_eq!(of(&items, Group::Saved), [w.at(r"%R\Oldie")]);
  assert!(orphans(&w.list(), &w.roots, &w.facts(), &AtomicBool::new(true)).is_none());
}

fn request(things: Vec<Thing>) -> Request {
  Request { id: "00112233445566aa".into(), user: elevated::user(), name: "Foo".into(), leaving: vec![], things }
}

#[test]
fn the_elevated_side_believes_only_the_exact_list_it_was_started_with() {
  let w = World::new();
  let q = request(vec![folder(r"C:\Foo")]);
  let bytes = serde_json::to_vec(&q).unwrap();
  let file = PathBuf::from(w.file("q.json", ""));
  std::fs::write(&file, &bytes).unwrap();
  let good = elevated::digest(&bytes);
  assert_eq!(good.len(), 64);
  assert_eq!(elevated::read_request(&file, &good), Some(q.clone()));
  assert_eq!(elevated::read_request(&file, &good.to_uppercase()), None);
  assert_eq!(elevated::read_request(&file, ""), None);
  assert_eq!(elevated::read_request(Path::new("nowhere"), &good), None);
  let text = String::from_utf8(bytes).unwrap();
  std::fs::write(&file, text.replace("Foo\"", "Bar\"")).unwrap();
  assert_eq!(elevated::read_request(&file, &good), None);
  let tries = [text.replace("00112233445566aa", r"..\\..\\evil"), text.replacen('{', "{\"extra\":1,", 1), text.replace("\"folder\"", "\"command\""), text.replace("\"path\"", "\"run\":\"x\",\"path\""), "[]".into(), String::new()];
  for t in tries {
    std::fs::write(&file, &t).unwrap();
    assert_eq!(elevated::read_request(&file, &elevated::digest(t.as_bytes())), None, "{t}");
  }
  let many = Request { things: vec![folder(r"C:\Foo"); 2001], ..q };
  let bytes = serde_json::to_vec(&many).unwrap();
  std::fs::write(&file, &bytes).unwrap();
  assert_eq!(elevated::read_request(&file, &elevated::digest(&bytes)), None);
  for id in ["", "00112233445566a", "00112233445566AA", "../../../../../x", "00112233445566aa\\"] {
    assert!(!elevated::good_id(id));
  }
  assert!(elevated::good_id(&elevated::new_id()));
  if !elevated::is_admin() {
    assert_eq!(elevated::main(false, &[file.to_string_lossy().into(), elevated::digest(&bytes)]), 5);
    assert_eq!(elevated::main(true, &["00112233445566aa".into()]), 5);
  }
}

#[test]
fn the_elevated_side_runs_every_refusal_again() {
  let w = World::new();
  let foo = w.install(Hive::Machine, "Foo", "Foo", "Acme", r"%P\Foo", "foo.exe");
  w.file(r"%P\Gone\x.dll", "x");
  w.file(r"Windows\System32\a.dll", "x");
  w.file(r"%L\Mine\a.txt", "x");
  w.file(r"Users\Other\AppData\Local\Foo\a.txt", "x");
  w.service("Foo", &foo);
  w.set(Hive::User, "Settings", "x", "1");
  junction(&w.at(r"%P\Trick"), &w.at("Windows"));
  let bad = vec![
    folder(&w.at(r"%P\Foo")), folder(&w.at("Windows")), folder(&w.at(r"Windows\System32")), folder(&w.at("%P")), folder(&w.at(r"%P\Trick")), folder(&w.at(r"%P\Trick\System32")), folder(&w.at(r"%P\Gone\..\Foo")), folder(&w.at(r"%L\Mine")), folder(&w.at(r"Users\Other\AppData\Local\Foo")),
    Thing::Shortcut { path: w.at(r"Windows\System32\a.dll") }, Thing::Service { name: "Foo".into() }, Thing::Service { name: r"..\Foo".into() }, Thing::Key { hive: Hive::User, path: "Settings".into() }, Thing::Key { hive: Hive::Machine, path: format!(r"{UNINSTALL}\Foo") }, Thing::Key { hive: Hive::Machine, path: "Microsoft".into() },
    Thing::Value { hive: Hive::Machine, path: r"Microsoft\Windows NT\CurrentVersion\Winlogon".into(), name: "Shell".into() }, Thing::Task { path: r"\Microsoft\Windows\Defrag\ScheduledDefrag".into() },
  ];
  let mut things = bad.clone();
  things.push(folder(&w.at(r"%P\Gone")));
  let q = Request { leaving: vec!["Machine:Foo".into()], ..request(things) };
  let list = w.list();
  let look = Look { roots: &w.roots, programs: &list, leaving: &q.leaving };
  let mut j = w.journal();
  elevated::carry_out(&q, &look, &mut j);
  assert_eq!(j.record.done, 1);
  assert_eq!(j.record.failed.iter().map(|f| f.0).collect::<Vec<_>>(), (0..bad.len()).collect::<Vec<_>>(), "{:#?}", j.record.failed);
  assert!(Path::new(&foo).exists() && Path::new(&w.at(r"Windows\System32\a.dll")).exists() && Path::new(&w.at(r"%L\Mine\a.txt")).exists());
}

#[test]
fn names_are_compared_whole() {
  assert_eq!(short("Foo (x64) 2.1.0"), "foo");
  assert_eq!(short("Notepad++ v8.6"), "notepad++");
  assert_eq!(short("7-Zip 24.01 (x64 edition)"), "7zip");
  assert_eq!(split(r#""C:\a b\u.exe" /S -x"#), (r"C:\a b\u.exe".into(), "/S -x".into()));
  let p = |id: &str, folder: &str| Program { id: id.into(), folder: Some(folder.into()), paths: vec![folder.to_lowercase()], ..Default::default() };
  let list = [p("a", r"C:\P\Acme\Foo"), p("b", r"C:\P\Acme\Foobar")];
  assert!(claimed(r"C:\P\Acme", &list, &[]) && claimed(r"c:\p\acme\foo\x", &list, &[]) && !claimed(r"C:\P\Acme\Fo", &list, &[]) && !claimed(r"C:\P\Acme\Foo2", &list, &[]));
  assert!(claimed(r"C:\P\Acme\Foo", &list, &["a".into()]), "only a broken app can be leaving");
}

#[test]
#[ignore]
fn the_real_recycle_bin_gives_a_folder_back() {
  let w = World::new();
  let mut roots = w.roots.clone();
  roots.live = true;
  w.file(r"%L\Luna uninstall test\sub\a.txt", "hello");
  let at = w.at(r"%L\Luna uninstall test");
  let look = Look { roots: &roots, programs: &[], leaving: &[] };
  let mut j = w.journal();
  take(&folder(&at), &look, &mut j).unwrap();
  assert!(!Path::new(&at).exists());
  let Undo::File { bin, .. } = j.record.undo[0].clone() else { panic!() };
  assert!(bin.contains("$R") && Path::new(&bin).exists(), "{bin}");
  assert_eq!(restore_all(&mut j.record.undo, &roots), (1, vec![]));
  assert_eq!(std::fs::read_to_string(format!(r"{at}\sub\a.txt")).unwrap(), "hello");
  assert!(!Path::new(&bin).exists() && !Path::new(&bin.replace("$R", "$I")).exists());
}

#[test]
#[ignore]
fn look_at_this_pc() {
  super::com_worker();
  let no = AtomicBool::new(false);
  let t = std::time::Instant::now();
  let took = |what: &str| println!("{what}: {} ms", t.elapsed().as_millis());
  let roots = Roots::here();
  let list = installed::all(&roots);
  took("list");
  let n = |f: &dyn Fn(&Program) -> bool| list.iter().filter(|p| f(p)).count();
  println!("all {} shown {} store shown {} part {} stays {} broken {} no folder {} no size {}", list.len(), n(&|p| p.shown()), n(&|p| p.shown() && p.store()), n(&|p| p.part), n(&|p| p.stays.is_some()), n(&|p| p.broken && p.shown()), n(&|p| p.shown() && !p.store() && p.folder.is_none()), n(&|p| p.shown() && !p.store() && p.size == 0));
  for p in list.iter().filter(|p| !p.part) {
    println!("{} | {} | {} | {}", p.name, p.maker, p.stays.unwrap_or(if p.broken { "BROKEN" } else { "" }), p.folder.is_some());
  }
  let facts = Facts::read(&roots, &no);
  took("facts");
  println!("links {} services {} tasks {} rules {}", facts.links.len(), facts.services.len(), facts.tasks.len(), facts.rules.len());
  let count = |items: &[Item]| [Group::Sure, Group::Guess, Group::Saved].map(|g| of(items, g).len());
  let mut sum = [0; 3];
  for p in list.iter().filter(|p| p.shown()) {
    let rest: Vec<Program> = list.iter().filter(|o| o.id != p.id).cloned().collect();
    let items = find(&[Gone::from(p)], &rest, &roots, &facts, &no).unwrap();
    let c = count(&items);
    (0..3).for_each(|i| sum[i] += c[i]);
    println!("{} {c:?}", p.name);
    for i in items.iter().filter(|i| i.group != Group::Saved) {
      println!("   {:?} {} | {}", i.group, i.thing.place(), i.why);
    }
  }
  took("if each were gone");
  println!("{sum:?}");
  let old = orphans(&list, &roots, &facts, &no).unwrap();
  took("orphans");
  println!("orphans {:?}", count(&old));
  for i in &old {
    println!("   {:?} {} | {} | {}", i.group, i.app, i.thing.place(), i.why);
  }
}
