macro_rules! idle {
  ($($name:ident($($t:ty),*)),* $(,)?) => {
    $(fn $name(&self, $(_: $t),*) -> windows::core::Result<()> {
      Ok(())
    })*
  };
}
pub(crate) use idle;

pub mod apps;
pub mod audio;
pub mod caches;
pub mod capture;
pub mod clean;
pub mod clip;
pub mod colour;
pub mod downloads;
pub mod drops;
pub mod elevated;
pub mod files;
pub mod film;
pub mod find;
pub mod installed;
pub mod journal;
pub mod leftovers;
pub mod light;
pub mod load;
pub mod media;
pub mod net;
pub mod notes;
pub mod ocr;
pub mod pictures;
#[cfg(test)]
pub mod removal_tests;
pub mod remove;
pub mod roots;
pub mod settings;
pub mod space;
pub mod startup;
pub mod stats;
pub mod system;
pub mod timing;
pub mod trash;
pub mod tray;
pub mod uninstaller;
pub mod wallpaper;
pub mod warnings;
pub mod watch;
pub mod windows;

use ::windows::core::PWSTR;
use ::windows::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, COINIT_APARTMENTTHREADED, COINIT_MULTITHREADED};

pub fn com_ui() {
  let _ = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
}

pub fn com_worker() {
  let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
}

pub fn take(p: PWSTR) -> String {
  if p.is_null() {
    return String::new();
  }
  unsafe {
    let s = p.to_string().unwrap_or_default();
    CoTaskMemFree(Some(p.0 as _));
    s
  }
}

pub fn text(buf: &[u16]) -> String {
  String::from_utf16_lossy(&buf[..buf.iter().position(|c| *c == 0).unwrap_or(buf.len())])
}

pub fn worker(name: &str, run: impl FnOnce() + Send + 'static) {
  let _ = std::thread::Builder::new().name(name.into()).stack_size(512 * 1024).spawn(move || {
    com_worker();
    run();
  });
}
