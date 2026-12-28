use crate::app::{App, Moment, Mood, Msg, LONG};
use crate::act::{Act, Panel, Tab};
use crate::sys::caches::{holds, Kind, Places};
use crate::sys::clean::{clean, Plan, Tally};
use crate::sys::space::{drives, inside, scan, Found};
use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Instant;

const FRESH: i64 = 3600;

#[derive(Clone, Debug, PartialEq)]
pub enum Do {
  Fold,
  Again,
  All,
  More,
  Ask(String),
  Clean(Plan),
  Pick(Plan),
  Clear,
  Sure(bool),
  CleanAll,
}

pub enum Told {
  Seen(u64, u64, u64),
  Done(u64, Option<Found>),
  Cleaned(String, Result<(String, Tally), String>),
}

#[derive(Default)]
pub struct Batch {
  pub all: usize,
  freed: u64,
  failed: Vec<String>,
}

#[derive(Default)]
pub struct Space {
  pub open: bool,
  pub more: bool,
  pub asking: Option<String>,
  pub busy: Option<String>,
  pub scan: Option<(u64, u64)>,
  pub found: Option<Found>,
  pub of: Option<String>,
  pub picked: Vec<Plan>,
  pub sure: bool,
  pub queue: VecDeque<Plan>,
  pub batch: Batch,
  stop: Arc<AtomicBool>,
  run: u64,
}

impl Space {
  pub fn hide(&mut self) {
    if self.scan.is_none() {
      return self.end();
    }
    (self.more, self.asking, self.sure) = (false, None, false);
    self.picked.clear();
  }

  fn end(&mut self) {
    self.stop.store(true, Ordering::Relaxed);
    (self.open, self.more, self.asking, self.scan, self.sure) = (false, false, None, None, false);
    self.picked.clear();
    if self.of.take().is_some() {
      self.found = None;
    }
  }

  fn cleaned(&mut self, path: &str, freed: u64, gone: bool) {
    let Some(f) = &mut self.found else { return };
    let under = |outer: &str, inner: &str| holds(&outer.to_lowercase(), &inner.to_lowercase());
    f.folders.retain(|x| !gone || !under(path, &x.path));
    f.caches.retain(|x| !(gone && under(path, &x.path)) && x.path != path);
    self.picked.retain(|x| !(gone && under(path, &x.path)) && x.path != path);
    f.folders.iter_mut().filter(|x| under(&x.path, path)).for_each(|x| x.size = x.size.saturating_sub(freed));
    f.folders.sort_by_key(|x| std::cmp::Reverse(x.size));
  }
}

fn once(mut l: Vec<Plan>) -> Vec<Plan> {
  let inside = |x: &Plan, of: &Plan| x.path.len() > of.path.len() && of.kind != Some(Kind::Temp) && holds(&of.path.to_lowercase(), &x.path.to_lowercase());
  let keep: Vec<bool> = l.iter().map(|x| !l.iter().any(|of| inside(x, of))).collect();
  let mut keep = keep.into_iter();
  l.retain(|_| keep.next() == Some(true));
  l.sort_by_key(|x| std::cmp::Reverse(x.path.len()));
  l
}

impl App {
  pub fn space_act(&mut self, d: Do) {
    match d {
      Do::Fold if self.space.open => self.space.end(),
      Do::Fold => {
        self.space.open = true;
        if self.space.found.as_ref().is_none_or(|f| self.now - f.at > FRESH) {
          self.scan_space();
        }
      }
      Do::Again => self.scan_space(),
      Do::All => {
        self.space.end();
        self.space.open = true;
        self.scan_space();
      }
      Do::More => self.space.more = !self.space.more,
      Do::Pick(p) => {
        let s = &mut self.space;
        (s.asking, s.sure) = (None, false);
        match s.picked.iter().position(|x| x.path == p.path) {
          Some(i) => _ = s.picked.remove(i),
          None => s.picked.push(p),
        }
      }
      Do::Clear => {
        self.space.picked.clear();
        self.space.sure = false;
      }
      Do::Sure(on) => (self.space.sure, self.space.asking) = (on && !self.space.picked.is_empty(), None),
      Do::CleanAll => {
        if self.space.busy.is_none() && std::mem::take(&mut self.space.sure) {
          let l = std::mem::take(&mut self.space.picked);
          self.clean_all(once(l));
        }
      }
      Do::Ask(p) => self.space.asking = (self.space.asking.as_ref() != Some(&p)).then_some(p),
      Do::Clean(plan) => {
        if self.space.busy.is_some() || self.space.asking.as_ref() != Some(&plan.path) {
          return;
        }
        self.space.asking = None;
        self.clean_all(vec![plan]);
      }
    }
  }

  fn clean_all(&mut self, l: Vec<Plan>) {
    self.space.batch = Batch { all: l.len(), ..Default::default() };
    self.space.queue = l.into();
    self.clean_next();
  }

  fn clean_next(&mut self) -> bool {
    let Some(plan) = self.space.queue.pop_front() else { return false };
    self.space.busy = Some(plan.path.clone());
    let post = self.work.post.clone();
    crate::sys::worker("clean", move || {
      let done = std::thread::Builder::new().stack_size(16 << 20).spawn({
        let plan = plan.clone();
        move || clean(&plan, &Places::here())
      });
      let done = done.ok().and_then(|j| j.join().ok()).unwrap_or(Err("The cleanup stopped early".into()));
      post.send(Msg::Space(Told::Cleaned(plan.path, done)));
    });
    true
  }

  pub fn space_of(&mut self, path: String) {
    self.act(Act::Tab(Tab::System));
    self.space.end();
    (self.space.open, self.space.of, self.space.found) = (true, Some(path), None);
    self.show_home();
    self.scan_space();
  }

  fn scan_space(&mut self) {
    let s = &mut self.space;
    if s.scan.is_some() || s.busy.is_some() {
      return;
    }
    (s.scan, s.asking, s.stop) = (Some((0, 0)), None, Arc::default());
    s.run += 1;
    let (run, stop, post, of) = (s.run, s.stop.clone(), self.work.post.clone(), s.of.clone());
    crate::sys::worker("space", move || {
      let p = std::sync::Mutex::new(post.clone());
      let tell = |bytes, folders| {
        if let Ok(p) = p.lock() {
          p.send(Msg::Space(Told::Seen(run, bytes, folders)));
        }
      };
      let found = match of {
        Some(p) => inside(p.into(), &Places::here(), &stop, &tell),
        None => scan(&drives(), &Places::here(), &stop, &tell),
      };
      post.send(Msg::Space(Told::Done(run, found)));
    });
  }

  pub fn on_space(&mut self, t: Told) -> bool {
    match t {
      Told::Seen(run, bytes, folders) => {
        if run != self.space.run || self.space.scan.is_none() {
          return false;
        }
        self.space.scan = Some((bytes, folders));
        return self.space_seen();
      }
      Told::Done(run, found) => {
        if run != self.space.run || self.space.scan.is_none() {
          return false;
        }
        self.space.scan = None;
        match found {
          Some(f) => {
            self.space.found = Some(f);
            if !self.space_seen() {
              self.moment(Moment { key: "space".into(), icon: '\u{E73E}', picture: None, text: "Storage scan finished".into(), detail: String::new(), act: Act::Many(vec![Act::Tab(Tab::System), Act::Open(Panel::Home)]), button: None, mood: Mood::Good, until: Instant::now() + LONG });
            }
          }
          None => self.say('\u{E783}', if self.space.of.is_some() { "That folder could not be scanned" } else { "The disks could not be scanned" }, "", Mood::Bad),
        }
      }
      Told::Cleaned(path, done) => {
        self.space.busy = None;
        let (ok, said) = match done {
          Ok((said, t)) => {
            self.space.cleaned(&path, t.freed, t.left == 0);
            self.space.batch.freed += t.freed;
            (true, said)
          }
          Err(e) => {
            self.space.batch.failed.push(e.clone());
            (false, e)
          }
        };
        if self.clean_next() {
          return true;
        }
        let b = std::mem::take(&mut self.space.batch);
        match b.failed.first() {
          _ if b.all < 2 && ok => {
            let name = if self.cfg.private { String::new() } else { crate::store::file_name(&path) };
            self.say('\u{E73E}', &said, &name, Mood::Good);
          }
          _ if b.all < 2 => self.say('\u{E783}', &said, "", Mood::Bad),
          None => self.say('\u{E73E}', &format!("Deleted {} items", b.all), &crate::ui::bytes(b.freed), Mood::Good),
          Some(why) => self.say('\u{E783}', &format!("{} of {} not deleted", b.failed.len(), b.all), why, Mood::Bad),
        }
        if self.space_seen() && self.space.found.is_none() {
          self.scan_space();
        }
      }
    }
    true
  }

  fn space_seen(&self) -> bool {
    self.space.open && self.is_open(Panel::Home) && self.tab == Tab::System
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::app::{Open, Work};
  use crate::sys::space::Folder;
  use crate::views::space::{question, question_all};

  fn app(dir: &std::path::Path) -> App {
    let mut a = App::new(Work::quiet(), dir.join("c"), dir.join("d"));
    a.tab = Tab::System;
    a.open = Some(Open { panel: Panel::Home, screen: 0, from: "pill".into(), at: None });
    let folder = |p: &str, size| Folder { path: p.into(), size, git: false, stays: None };
    a.space.found = Some(Found { at: a.now, folders: vec![folder("C:\\a", 50), folder("C:\\b\\c", 40)], caches: vec![] });
    a
  }

  #[test]
  fn a_scan_goes_on_behind_a_closed_card_and_nothing_is_cleaned_unasked() {
    let dir = tempfile::tempdir().unwrap();
    let mut a = app(dir.path());
    a.act(Act::Space(Do::Fold));
    assert!(a.space.open && a.space.scan.is_none());
    let plan = Plan { path: dir.path().join("x").to_string_lossy().into(), size: 1, kind: None, git: false };
    a.act(Act::Space(Do::Clean(plan.clone())));
    assert!(a.space.busy.is_none());
    a.act(Act::Space(Do::Ask(plan.path.clone())));
    assert_eq!(a.space.asking.as_ref(), Some(&plan.path));
    (a.space.scan, a.space.run) = (Some((1, 1)), 5);
    assert!(!a.on_space(Told::Seen(4, 9, 9)));
    assert!(a.on_space(Told::Seen(5, 9, 9)));
    assert_eq!(a.space.scan, Some((9, 9)));
    a.act(Act::Tab(Tab::Now));
    assert!(a.space.open && a.space.scan.is_some() && a.space.asking.is_none() && !a.space.stop.load(Ordering::Relaxed));
    a.shut();
    assert!(!a.on_space(Told::Seen(5, 12, 12)), "nothing is drawn for a closed card");
    assert_eq!(a.space.scan, Some((12, 12)));
    a.on_space(Told::Done(5, Some(Found::default())));
    assert!(a.space.scan.is_none() && a.space.found == Some(Found::default()));
    assert_eq!(a.moments[0].text, "Storage scan finished");
    a.act(a.moments[0].act.clone());
    assert!(a.space_seen());
    (a.space.scan, a.space.run) = (Some((1, 1)), 6);
    a.act(Act::Space(Do::Fold));
    assert!(!a.space.open && a.space.scan.is_none() && a.space.stop.load(Ordering::Relaxed));
    assert!(!a.on_space(Told::Done(6, None)));
  }

  #[test]
  fn a_folder_from_luna_files_is_scanned_alone_and_leaves_no_wrong_list() {
    let dir = tempfile::tempdir().unwrap();
    let mut a = app(dir.path());
    a.tab = Tab::Now;
    a.on_state("space-of", &serde_json::json!({ "path": "C:\\Work" }));
    assert!(a.space_seen() && a.space.of.as_deref() == Some("C:\\Work") && a.space.scan.is_some() && a.space.found.is_none());
    let run = a.space.run;
    a.on_space(Told::Done(run, Some(Found::default())));
    assert!(a.space.found.is_some());
    a.act(Act::Space(Do::All));
    assert!(a.space.open && a.space.of.is_none() && a.space.found.is_none() && a.space.run == run + 1);
    assert!(!a.on_space(Told::Done(run, Some(Found::default()))));
    a.on_state("space-of", &serde_json::json!({ "path": "C:\\Work" }));
    a.on_space(Told::Done(a.space.run, Some(Found::default())));
    a.act(Act::Tab(Tab::Now));
    assert!(a.space.found.is_none() && a.space.of.is_none());
  }

  #[test]
  fn a_cleaned_folder_leaves_the_list_only_when_it_is_gone() {
    let dir = tempfile::tempdir().unwrap();
    let mut a = app(dir.path());
    a.on_space(Told::Cleaned("C:\\a".into(), Ok(("Freed 10 B, 1 file in use".into(), Tally { freed: 10, left: 1 }))));
    let left = |a: &App| a.space.found.as_ref().unwrap().folders.iter().map(|f| (f.path.clone(), f.size)).collect::<Vec<_>>();
    assert_eq!(left(&a), [("C:\\a".to_string(), 40), ("C:\\b\\c".to_string(), 40)]);
    a.on_space(Told::Cleaned("C:\\b".into(), Ok(("Freed".into(), Tally { freed: 40, left: 0 }))));
    assert_eq!(left(&a), [("C:\\a".to_string(), 40)]);
    a.on_space(Told::Cleaned("C:\\a".into(), Err("Nothing was removed".into())));
    assert_eq!(left(&a).len(), 1);
  }

  #[test]
  fn the_question_says_where_things_go() {
    let plan = |kind, git| Plan { path: "C:\\x".into(), size: 3 << 30, kind, git };
    let (title, more, yes) = question(&plan(None, true));
    assert!(title.contains("Recycle Bin") && yes.contains("Recycle Bin") && more.contains("3.0 GB") && more.contains("Git repository"));
    for kind in [Kind::Rust, Kind::Temp] {
      let (title, more, yes) = question(&plan(Some(kind), false));
      assert!(title.contains("for good") && yes.contains("for good") && more.contains("cannot be undone") && more.contains("3.0 GB"));
    }
  }

  #[test]
  fn several_picks_go_one_after_another_even_with_the_card_closed() {
    let dir = tempfile::tempdir().unwrap();
    let mut a = app(dir.path());
    let plan = |p: &str, kind| Plan { path: p.into(), size: 1 << 30, kind, git: false };
    let gone = |freed| Ok(("Freed".to_string(), Tally { freed, left: 0 }));
    a.space.open = true;
    for p in ["Z:\\none\\a", "Z:\\none\\a\\target", "Z:\\none\\bb", "Z:\\none\\x", "Z:\\none\\x"] {
      a.act(Act::Space(Do::Pick(plan(p, None))));
    }
    assert_eq!(a.space.picked.len(), 3);
    a.act(Act::Space(Do::CleanAll));
    assert!(a.space.busy.is_none() && a.space.picked.len() == 3, "nothing starts without the question");
    a.act(Act::Space(Do::Sure(true)));
    a.act(Act::Space(Do::CleanAll));
    assert_eq!((a.space.busy.as_deref(), a.space.queue.len(), a.space.batch.all), (Some("Z:\\none\\bb"), 1, 2));
    a.space.hide();
    a.on_space(Told::Cleaned("Z:\\none\\bb".into(), gone(5)));
    assert_eq!((a.space.busy.as_deref(), a.space.queue.len()), (Some("Z:\\none\\a"), 0));
    assert!(a.moments.is_empty());
    a.on_space(Told::Cleaned("Z:\\none\\a".into(), Err("In use".into())));
    assert!(a.space.busy.is_none() && a.moments[0].text == "1 of 2 not deleted" && a.moments[0].detail == "In use");
    let (_, more, yes) = question_all(&[plan("C:\\a", None), plan("C:\\b", Some(Kind::Rust))]);
    assert!(more.contains("Recycle Bin") && more.contains("cannot be undone") && yes == "Delete");
  }
}
