pub mod act;
mod admin;
mod app;
mod bin;
mod archive;
mod child;
mod cols;
pub mod drag;
mod drives;
mod engine;
#[cfg(test)]
mod film;
mod flow;
mod fresh;
mod git;
pub mod hand;
mod holders;
pub mod host;
mod icons;
mod inside;
pub mod ipc;
mod list;
mod look;
#[cfg(test)]
mod looks;
mod luna;
mod menu;
mod model;
mod names;
mod ops;
mod pack;
pub mod paths;
mod peek;
mod place;
mod safe;
mod search;
pub mod sheet;
mod shellmenu;
mod sieve;
mod sizes;
mod store;
mod tags;
mod takeover;
#[cfg(test)]
mod tries;
pub mod views;
mod watch;
mod work;

const APP: windows::core::PCWSTR = windows::core::w!("com.luna.files");

fn single() -> bool {
  crate::guard::single(if ipc::testing() { "LunaFilesTry" } else { "LunaFiles" })
}

pub fn show(path: &str) -> bool {
  ipc::host().is_some_and(|w| ipc::send(w, ipc::OPEN, path))
}

pub fn is_us(id: &str) -> bool {
  let id = id.to_lowercase();
  id == "com.luna.files" || id.ends_with("\\luna-files.exe")
}

pub fn show_bin() -> bool {
  let start = || {
    let exe = std::env::current_exe().ok()?.with_file_name("luna-files.exe");
    exe.is_file().then(|| crate::sys::apps::open(&exe.to_string_lossy(), &format!("--open {}", bin::MARKER), None))
  };
  show(bin::MARKER) || start() == Some(true) || crate::sys::apps::open(bin::MARKER, "", None)
}

pub fn fixed_bins() -> Vec<std::path::PathBuf> {
  drives::list(false).iter().filter(|d| d.kind == drives::Kind::Fixed && d.all > 0).map(|d| bin::of_drive(&d.root)).collect()
}

pub fn recycle(list: Vec<std::path::PathBuf>) -> Vec<&'static str> {
  crate::sys::com_ui();
  let hooks = engine::Hooks { window: 0, admin: false, stop: Default::default(), tell: std::sync::Arc::new(|_| ()) };
  let (list, roots): (Vec<_>, Vec<_>) = list.into_iter().partition(|p| p.parent().is_some());
  let missed = ops::to_bin(&list, &hooks).into_iter().filter_map(|r| r.err()).map(|w| w.words());
  missed.chain(roots.iter().map(|_| engine::Why::NoBin.words())).collect()
}

fn give_back() -> i32 {
  ipc::takeover().is_some_and(|t| t.give_back().is_err()) as i32
}

fn ready(luna: Option<u32>) -> i32 {
  let Some(luna) = luna else { return 2 };
  let enabled = store::Settings::load(&crate::config::dir()).enabled;
  if !enabled {
    return give_back();
  }
  for _ in 0..50 {
    if single() {
      let _ = give_back();
      return host::run(Some(luna));
    }
    if let Some(code) = ipc::adopt(luna) {
      return code as i32;
    }
    std::thread::sleep(std::time::Duration::from_millis(200));
  }
  3
}

pub fn main() {
  let _ = unsafe { windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID(APP) };
  let args: Vec<String> = std::env::args().skip(1).collect();
  let first = args.first().map(String::as_str).unwrap_or("");
  let code = match first {
    "--ready" => ready(args.get(1).and_then(|p| p.parse().ok())),
    "--host" if single() => host::run(None),
    "--host" => 0,
    "--quit" => {
      ipc::quit();
      0
    }
    "--restore" => give_back(),
    "--menu" => shellmenu::serve(),
    "--list" => {
      let name = args.get(1).cloned().unwrap_or_default();
      let path = ipc::rest_of(&ipc::line(), &format!("--list {name}"));
      admin::answer(&name, path.as_ref()).is_err() as i32
    }
    "--pack" => pack::child(),
    "" | "--open" => ipc::open(&ipc::rest_of(&ipc::line(), "--open")) as i32,
    _ => {
      eprintln!("Use --open <folder>, --restore or --quit");
      2
    }
  };
  std::process::exit(code);
}
