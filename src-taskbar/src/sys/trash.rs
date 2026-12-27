use std::sync::mpsc::channel;
use std::time::Duration;
use windows::core::PCWSTR;
use windows::Win32::UI::Shell::{SHEmptyRecycleBinW, SHQueryRecycleBinW, SHERB_NOCONFIRMATION, SHERB_NOPROGRESSUI, SHERB_NOSOUND, SHQUERYRBINFO};

const SETTLES: Duration = Duration::from_millis(300);

fn held() -> Option<(u64, u64)> {
  let mut i = SHQUERYRBINFO { cbSize: size_of::<SHQUERYRBINFO>() as u32, ..Default::default() };
  unsafe { SHQueryRecycleBinW(PCWSTR::null(), &mut i) }.ok()?;
  Some((i.i64NumItems.max(0) as u64, i.i64Size.max(0) as u64))
}

pub fn empty() -> bool {
  super::com_ui();
  unsafe { SHEmptyRecycleBinW(None, PCWSTR::null(), SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND) }.is_ok() || held().is_some_and(|h| h.0 == 0)
}

pub fn watch(tell: impl Fn((u64, u64)) + Send + 'static) {
  super::worker("bin", move || {
    super::com_ui();
    let (tx, rx) = channel();
    for d in crate::files::fixed_bins() {
      let tx = tx.clone();
      super::watch::changes(&d, move |_| tx.send(()).is_ok());
    }
    drop(tx);
    loop {
      if let Some(h) = held() {
        tell(h);
      }
      if rx.recv().is_err() {
        return;
      }
      std::thread::sleep(SETTLES);
      while rx.try_recv().is_ok() {}
    }
  });
}
