mod act;
mod anim;
mod app;
mod canvas;
mod config;
mod data;
mod dock;
mod edit;
mod files;
mod geom;
mod guard;
mod keys;
mod lens;
#[cfg(test)]
mod looks;
mod link;
mod marks;
mod pane;
mod pill;
mod run;
mod search;
mod store;
mod space;
mod tidy;
mod sums;
mod sys;
mod term;
mod theme;
mod ui;
mod uia;
mod uninstall;
mod views;
mod when;
mod window;

pub fn luna_files() {
  files::main();
}

pub fn luna_terminal() {
  term::main();
}

pub fn luna_bar() {
  let args: Vec<String> = std::env::args().skip(1).collect();
  let first = args.first().map(String::as_str).unwrap_or("");
  match first {
    "--restore" => {
      if !guard::restore() {
        guard::show_bars();
      }
    }
    "--guard" => {
      if let Some(pid) = args.get(1).and_then(|p| p.parse().ok()) {
        guard::watch(pid, "");
      }
    }
    "--quit" => quit(),
    sys::film::FLAG => std::process::exit(sys::film::main(&args[1..])),
    sys::elevated::REMOVE | sys::elevated::UNDO => std::process::exit(sys::elevated::main(first == sys::elevated::UNDO, &args[1..])),
    _ => bar(first == "--try"),
  }
}

fn quit() {
  use windows::Win32::Foundation::CloseHandle;
  use windows::Win32::System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE};
  use windows::Win32::UI::WindowsAndMessaging::{GetWindowThreadProcessId, PostMessageW, WM_CLOSE};
  let Some(w) = run::running() else { return };
  unsafe {
    let mut pid = 0;
    GetWindowThreadProcessId(w, Some(&mut pid));
    let bar = OpenProcess(PROCESS_SYNCHRONIZE, false, pid);
    let _ = PostMessageW(Some(w), WM_CLOSE, Default::default(), Default::default());
    if let Ok(bar) = bar {
      WaitForSingleObject(bar, 5_000);
      let _ = CloseHandle(bar);
    }
  }
}

fn bar(trial: bool) {
  let on = trial || config::Config::load(&config::dir()).enabled;
  if !guard::single("LunaBar") {
    return;
  }
  let _ = unsafe { windows::Win32::System::Ole::OleInitialize(None) };
  if !trial {
    guard::restore();
  }
  if !on {
    return;
  }
  match run::Host::new(trial) {
    Ok(h) => h.run(),
    Err(e) => {
      eprintln!("The bar could not start: {e}");
      std::process::exit(2);
    }
  }
}
