use super::suggest::Item;
use std::sync::mpsc::Sender;
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_APP};

pub enum Msg {
  Out(u64),
  Left(u64, u32),
  Bell(u64),
  Copy(u64, String),
  Found(u64, String, Vec<Item>),
  Shells(Vec<super::shells::Shell>),
}

#[derive(Clone)]
pub struct Post {
  pub tx: Sender<Msg>,
  pub wake: isize,
}

impl Post {
  pub fn send(&self, m: Msg) {
    if self.tx.send(m).is_ok() && self.wake != 0 {
      let _ = unsafe { PostMessageW(Some(HWND(self.wake as _)), WM_APP, WPARAM(0), LPARAM(0)) };
    }
  }

  #[cfg(test)]
  pub fn quiet() -> (Post, std::sync::mpsc::Receiver<Msg>) {
    let (tx, rx) = std::sync::mpsc::channel();
    (Post { tx, wake: 0 }, rx)
  }
}
