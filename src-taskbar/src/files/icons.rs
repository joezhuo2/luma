use super::work::{Msg, Post};
use crate::canvas::Image;
use crate::sys::pictures;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::{Arc, Condvar, Mutex};

const MOST_BYTES: usize = 24 << 20;
const OWN: [&str; 7] = ["exe", "lnk", "ico", "url", "cur", "ani", "appref-ms"];
const WORKERS: usize = 3;

#[derive(Clone, Debug, PartialEq)]
pub struct Ask {
  pub key: String,
  pub path: PathBuf,
  pub size: i32,
  pub thumb: bool,
  pub kind: Option<String>,
}

struct Slot {
  image: Option<Rc<Image>>,
  used: u64,
}

type Queue = Arc<(Mutex<Option<Vec<Ask>>>, Condvar)>;

#[derive(Default)]
pub struct Icons {
  slots: HashMap<String, Slot>,
  wanted: Vec<Ask>,
  asked: HashSet<String>,
  queue: Option<Queue>,
  bytes: usize,
  frame: u64,
}

pub fn ask_for(path: &Path, ext: &str, size: i32, thumb: bool, when: i64) -> Ask {
  let kind = (!thumb && !OWN.contains(&ext)).then(|| ext.to_string());
  let key = if thumb { format!("t{size}:{when}:{}", path.display()) } else if kind.is_none() { format!("p{size}:{when}:{}", path.display()) } else { format!("e{size}:{ext}") };
  Ask { key, path: path.into(), size, thumb, kind }
}

pub fn type_only(ext: &str, size: i32) -> Ask {
  Ask { key: format!("z{size}:{ext}"), path: PathBuf::new(), size, thumb: false, kind: Some(ext.into()) }
}

impl Icons {
  pub fn start(post: &Post) -> Icons {
    let queue: Queue = Arc::new((Mutex::new(Some(vec![])), Condvar::new()));
    for _ in 0..WORKERS {
      let (q, post) = (queue.clone(), post.clone());
      crate::sys::worker("icons", move || loop {
        let ask = {
          let Ok(mut l) = q.0.lock() else { return };
          loop {
            match l.as_mut().map(Vec::pop) {
              None => return,
              Some(Some(a)) => break a,
              Some(None) => match q.1.wait(l) {
                Ok(next) => l = next,
                Err(_) => return,
              },
            }
          }
        };
        let name = ask.path.to_string_lossy();
        let own = || pictures::from_shell(&name, ask.size, ask.thumb);
        let made = match &ask.kind {
          Some(k) if ask.size <= 48 || name.is_empty() => pictures::of_type(k, ask.size),
          Some(k) => own().or_else(|| pictures::of_type(k, 48)),
          None => own(),
        };
        let made = made.map(|i| smaller(i, ask.size as u32));
        post.send(Msg::Icon(ask.key, made));
      });
    }
    let mut me = Icons::default();
    me.queue = Some(queue);
    me
  }

  pub fn get(&mut self, ask: Ask) -> Option<Rc<Image>> {
    let frame = self.frame;
    if let Some(s) = self.slots.get_mut(&ask.key) {
      s.used = frame;
      return s.image.clone();
    }
    if !self.wanted.iter().any(|w| w.key == ask.key) {
      self.wanted.push(ask);
    }
    None
  }

  pub fn failed(&self, key: &str) -> bool {
    self.slots.get(key).is_some_and(|s| s.image.is_none())
  }

  pub fn put(&mut self, key: String, image: Option<Image>) {
    self.asked.remove(&key);
    let image = image.map(Rc::new);
    self.bytes += image.as_ref().map_or(0, |i| i.bgra.len());
    if let Some(old) = self.slots.insert(key, Slot { image, used: self.frame }) {
      self.bytes -= old.image.map_or(0, |i| i.bgra.len());
    }
  }

  pub fn end_frame(&mut self) {
    self.frame += 1;
    let mut wanted = std::mem::take(&mut self.wanted);
    wanted.reverse();
    if let Some(q) = &self.queue {
      if let Ok(mut l) = q.0.lock() {
        if let Some(l) = l.as_mut() {
          let left: HashSet<String> = l.iter().map(|a| a.key.clone()).collect();
          self.asked.retain(|k| !left.contains(k));
          wanted.retain(|w| !self.asked.contains(&w.key));
          self.asked.extend(wanted.iter().map(|w| w.key.clone()));
          *l = wanted;
          if !l.is_empty() {
            q.1.notify_all();
          }
        }
      }
    }
    if self.bytes > MOST_BYTES || self.slots.len() > 4000 {
      let mut by_age: Vec<(u64, String)> = self.slots.iter().filter(|s| s.1.used + 1 < self.frame).map(|(k, s)| (s.used, k.clone())).collect();
      by_age.sort_unstable();
      for (_, k) in by_age {
        if self.bytes <= MOST_BYTES * 3 / 4 && self.slots.len() <= 3000 {
          break;
        }
        if let Some(s) = self.slots.remove(&k) {
          self.bytes -= s.image.map_or(0, |i| i.bgra.len());
        }
      }
    }
  }

  pub fn forget(&mut self) {
    self.slots.clear();
    self.bytes = 0;
  }
}

impl Drop for Icons {
  fn drop(&mut self) {
    if let Some(q) = &self.queue {
      if let Ok(mut l) = q.0.lock() {
        *l = None;
      }
      q.1.notify_all();
    }
  }
}

fn smaller(i: Image, most: u32) -> Image {
  if i.w <= most && i.h <= most {
    return i;
  }
  let k = most as f32 / i.w.max(i.h) as f32;
  pictures::resized(&i, ((i.w as f32 * k) as u32).max(1), ((i.h as f32 * k) as u32).max(1)).unwrap_or(i)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn picture(n: u32) -> Option<Image> {
    Image::new(n, n, vec![0; (n * n * 4) as usize])
  }

  #[test]
  fn old_pictures_make_room_and_the_ones_on_screen_stay() {
    let mut i = Icons::default();
    for n in 0..40 {
      i.put(format!("t:{n}"), picture(512));
      i.end_frame();
      i.get(Ask { key: "t:0".into(), path: "x".into(), size: 1, thumb: true, kind: None });
    }
    assert!(i.bytes <= MOST_BYTES && i.slots.contains_key("t:0") && !i.slots.contains_key("t:1"));
    let sum: usize = i.slots.values().filter_map(|s| s.image.as_ref()).map(|p| p.bgra.len()).sum();
    assert_eq!(sum, i.bytes);
  }

  #[test]
  fn files_share_an_icon_but_programs_have_their_own() {
    let key = |p: &str, e: &str| ask_for(Path::new(p), e, 16, false, 0).key;
    assert_eq!(key("C:\\a.txt", "txt"), key("D:\\b.txt", "txt"));
    assert_ne!(key("C:\\a.exe", "exe"), key("C:\\b.exe", "exe"));
  }
}
