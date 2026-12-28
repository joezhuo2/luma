use super::drives::{self, Drive, Known};
use super::engine::{Hooks, Progress};
use super::list::{self, Fail, Order, Shared, Sorted};
use super::ops::{self, Choice, Clash, Job, Report};
use super::place::Place;
use super::sieve::{self, Sieve};
use super::sizes;
use super::{admin, hand, paths};
use crate::canvas::Image;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::Arc;
use windows::Win32::Foundation::HWND;
use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_APP};

pub enum Msg {
  Listed { pane: u64, gen: u64, list: Shared, sorted: Arc<Sorted>, whole: bool },
  Failed { pane: u64, gen: u64, why: Fail },
  Changed(u64),
  Placed(u64, u64, Place),
  Git(u64, u64, std::time::Duration, Option<super::git::State>),
  GitMoved(u64),
  Untag(isize, u32, Vec<PathBuf>),
  Icon(String, Option<Image>),
  Drives(Vec<Drive>),
  Known(Vec<Known>, Vec<Known>, Vec<Known>),
  Kids(PathBuf, Vec<String>),
  Progress(u64, Progress),
  Ask(u64, Clash, Sender<Option<(Choice, bool)>>),
  Done(u64, Report),
  Suggest(isize, String, Vec<PathBuf>),
  Found(isize, String, Vec<PathBuf>),
  Typed(isize, u64, String, PathBuf, paths::Typed),
  Enter(isize, u64, PathBuf),
  Say(isize, String),
  Settings,
  Open(Option<PathBuf>),
  LunaLeft,
  Told(isize, String),
  Kinds(Vec<super::fresh::Kind>),
  Topics(isize, Result<Vec<(String, String)>, String>),
  Holders(u64, Vec<super::holders::Holder>),
  Closed(u64, bool),
  Windows(u64, super::shellmenu::Told),
  Peek(u64, super::peek::load::Part),
  NewList,
  Sifted(u64, Shared, Arc<Sorted>),
  Weighed(u64, Vec<PathBuf>, u64),
  WeighedAll(u64),
  Named(isize, u64, Arc<super::names::Preview>),
}

#[derive(Clone)]
pub struct Post {
  pub tx: Sender<Msg>,
  pub wake: isize,
}

impl Post {
  pub fn send(&self, m: Msg) {
    if self.tx.send(m).is_ok() && self.wake != 0 {
      let _ = unsafe { PostMessageW(Some(HWND(self.wake as _)), WM_APP, Default::default(), Default::default()) };
    }
  }
}

const KIDS: usize = 500;
const SUGGESTED: usize = 8;

fn own(name: &str, run: impl FnOnce() + Send + 'static) {
  let _ = std::thread::Builder::new().name(name.into()).stack_size(1 << 20).spawn(move || {
    let _ = unsafe { windows::Win32::System::Ole::OleInitialize(None) };
    run();
  });
}

pub struct How {
  pub place: Place,
  pub order: Order,
  pub sieve: Option<Arc<Sieve>>,
  pub sizes: sizes::Shared,
}

pub fn read(post: &Post, pane: u64, gen: u64, how: How, stop: Arc<AtomicBool>, as_admin: Option<isize>) {
  let post = post.clone();
  crate::sys::worker("list", move || {
    let now = list::now();
    let place = &how.place;
    let send = |mut l: list::Listing, whole| {
      sizes::fill(&how.sizes, place.folder(), &mut l);
      let sorted = sieve::through(&how.sieve, &l, list::order(&l, &how.order, now), now);
      post.send(Msg::Listed { pane, gen, list: Arc::new(l), sorted, whole });
    };
    let place = match place.settled() {
      Some(p) => {
        post.send(Msg::Placed(pane, gen, p.clone()));
        p
      }
      None => place.clone(),
    };
    let got = match as_admin {
      Some(w) => admin::list(w, place.folder()),
      None => place.read(&stop, |l| send(l.clone(), false)),
    };
    if stop.load(Ordering::Relaxed) {
      return;
    }
    match got {
      Ok(l) => send(l, true),
      Err(why) => post.send(Msg::Failed { pane, gen, why }),
    }
  });
}

pub fn sort(post: &Post, pane: u64, gen: u64, mut list: Shared, how: How) {
  let post = post.clone();
  crate::sys::worker("sort", move || {
    let now = list::now();
    let mut with_sizes = (*list).clone();
    if sizes::fill(&how.sizes, how.place.folder(), &mut with_sizes) {
      list = Arc::new(with_sizes);
    }
    let sorted = sieve::through(&how.sieve, &list, list::order(&list, &how.order, now), now);
    post.send(Msg::Listed { pane, gen, list, sorted, whole: true });
  });
}

pub fn places(post: &Post) {
  let post = post.clone();
  crate::sys::worker("places", move || {
    post.send(Msg::Known(drives::known(), drives::clouds(), drives::linux()));
    let quick = drives::list(false);
    let net = quick.iter().any(|d| d.kind == drives::Kind::Net);
    post.send(Msg::Drives(quick));
    if net {
      post.send(Msg::Drives(drives::list(true)));
    }
  });
}

pub fn drives_again(post: &Post) {
  let post = post.clone();
  crate::sys::worker("drives", move || post.send(Msg::Drives(drives::list(true))));
}

pub fn kids(post: &Post, of: PathBuf) {
  let post = post.clone();
  crate::sys::worker("tree", move || {
    let names = list::read(&of, &AtomicBool::new(false), |_| ()).map(|l| list::order(&l, &Order::default(), 0).rows.iter().filter(|r| l.all[**r as usize].folder()).take(KIDS).map(|r| l.name(*r as usize)).collect());
    post.send(Msg::Kids(of, names.unwrap_or_default()));
  });
}

pub fn job(post: &Post, id: u64, job: Job, hooks: Hooks) {
  let post = post.clone();
  own("job", move || {
    let mut ask = |c: &Clash| {
      let (tx, rx) = channel();
      post.send(Msg::Ask(id, c.clone(), tx));
      rx.recv().unwrap_or(None)
    };
    let r = ops::run(&job, &mut ask, &hooks);
    post.send(Msg::Done(id, r));
  });
}

pub fn shortcuts(post: &Post, id: u64, from: Vec<PathBuf>, to: PathBuf) {
  let post = post.clone();
  own("shortcuts", move || {
    let mut r = Report::default();
    for f in from {
      match hand::shortcut(&f, &to) {
        Ok(p) => r.made.push(p),
        Err(why) => r.misses.push(ops::Miss { path: f, why }),
      }
    }
    post.send(Msg::Done(id, r));
  });
}

pub fn open(post: &Post, window: isize, pane: u64, list: Vec<PathBuf>, here: PathBuf) {
  let post = post.clone();
  own("open", move || {
    for p in list {
      if let Some(to) = hand::link_target(&p) {
        post.send(Msg::Enter(window, pane, to));
      } else if let Err(say) = hand::open(window, &p, &here) {
        post.send(Msg::Say(window, say));
      }
    }
  });
}

pub fn ask_shell(post: &Post, window: isize, what: impl FnOnce() -> Result<(), String> + Send + 'static) {
  let post = post.clone();
  own("shell", move || {
    if let Err(say) = what() {
      post.send(Msg::Say(window, say));
    }
  });
}

pub fn kinds(post: &Post) {
  let post = post.clone();
  crate::sys::worker("kinds", move || post.send(Msg::Kinds(super::fresh::kinds())));
}

pub fn holders(post: &Post, id: u64, paths: Vec<PathBuf>) {
  let post = post.clone();
  crate::sys::worker("holders", move || post.send(Msg::Holders(id, super::holders::who(&paths))));
}

pub fn close_holders(post: &Post, id: u64, list: Vec<super::holders::Holder>, force: bool) {
  let post = post.clone();
  crate::sys::worker("closing", move || post.send(Msg::Closed(id, super::holders::close(&list, force))));
}

pub fn properties(window: isize, path: PathBuf) {
  own("properties", move || {
    use windows::Win32::UI::WindowsAndMessaging::*;
    if !hand::properties(window, &path) {
      return;
    }
    let me = unsafe { windows::Win32::System::Threading::GetCurrentThreadId() };
    unsafe extern "system" fn any(_: HWND, l: windows::Win32::Foundation::LPARAM) -> windows::core::BOOL {
      *(l.0 as *mut bool) = true;
      false.into()
    }
    let mut m = MSG::default();
    let shown = || {
      let mut n = false;
      let _ = unsafe { EnumThreadWindows(me, Some(any), windows::Win32::Foundation::LPARAM(&mut n as *mut bool as isize)) };
      n
    };
    while shown() && unsafe { GetMessageW(&mut m, None, 0, 0) }.as_bool() {
      unsafe {
        let _ = TranslateMessage(&m);
        DispatchMessageW(&m);
      }
    }
  });
}

pub fn complete(text: &str, here: &Path) -> Vec<PathBuf> {
  let slashed = text.trim().trim_matches('"').replace('/', "\\");
  let cut = slashed.rfind('\\').map_or(0, |i| i + 1);
  let (head, tail) = slashed.split_at(cut);
  let dir = match paths::read(if head.is_empty() { "." } else { head }, here) {
    paths::Typed::Folder(p) => p,
    _ => return vec![],
  };
  if head.is_empty() && (tail.is_empty() || tail.contains(char::is_whitespace)) {
    return vec![];
  }
  let low = tail.to_lowercase();
  let Ok(l) = list::read(&dir, &AtomicBool::new(false), |_| ()) else { return vec![] };
  let fits = |r: &&u32| {
    let e = &l.all[**r as usize];
    e.folder() && (!e.hidden() || !low.is_empty()) && l.name(**r as usize).to_lowercase().starts_with(&low)
  };
  list::order(&l, &Order { hidden: true, ..Order::default() }, 0).rows.iter().filter(fits).take(SUGGESTED).map(|r| dir.join(l.os(*r as usize))).collect()
}

pub fn suggest(post: &Post, window: isize, text: String, here: PathBuf) {
  let post = post.clone();
  crate::sys::worker("complete", move || {
    let list = complete(&text, &here);
    post.send(Msg::Suggest(window, text, list));
  });
}

pub fn typed(post: &Post, window: isize, pane: u64, text: String, here: PathBuf) {
  let post = post.clone();
  crate::sys::worker("typed", move || {
    let what = paths::read(&text, &here);
    post.send(Msg::Typed(window, pane, text, here, what));
  });
}

pub fn find(post: &Post, window: isize, text: String) {
  let post = post.clone();
  crate::sys::worker("jump", move || {
    let at = crate::config::cache_dir().join("files.list");
    let list = crate::sys::files::folders(&at, &text, 40).into_iter().map(|f| PathBuf::from(f.path)).collect();
    post.send(Msg::Found(window, text, list));
  });
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn an_address_is_completed_with_folders_only() {
    let dir = tempfile::tempdir().unwrap();
    for d in ["Music", "music videos", "other"] {
      std::fs::create_dir(dir.path().join(d)).unwrap();
    }
    std::fs::write(dir.path().join("mus.txt"), "").unwrap();
    let here = paths::real(dir.path()).unwrap();
    let names = |t: &str| complete(t, &here).iter().map(|p| paths::name(p)).collect::<Vec<_>>();
    assert_eq!(names("mus"), ["Music", "music videos"]);
    assert_eq!(names(&format!("{}\\o", here.display())), ["other"]);
    assert_eq!(names(&format!("{}\\", here.display())).len(), 3);
    assert!(names("").is_empty() && names("code .").is_empty() && names("nope\\x").is_empty());
  }
}
