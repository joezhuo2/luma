use super::act::{Cmd, Do, Seen};
use super::app::{App, Running, Want};
use super::model::Pane;
use super::ops::{Job, Record, Report};
use super::place::{tag_in, Place};
use super::{archive, hand, paths, work};
use crate::sys::clip;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use windows::Win32::Foundation::HWND;

const SEVERAL: usize = 5;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Then {
  Open,
  OpenWith,
  Copy,
  Drag,
}

#[derive(Default)]
pub struct Lent {
  then: HashMap<u64, Then>,
  last: Option<(u64, u64, Vec<String>, Vec<PathBuf>)>,
}

fn kind(p: &Path) -> Option<&'static str> {
  archive::kind(&paths::name(p))
}

fn insides(p: &Pane) -> Vec<String> {
  let Some(file) = p.place.archive() else { return vec![] };
  p.paths().iter().filter_map(|x| x.strip_prefix(file).ok()).map(|x| x.to_string_lossy().into_owned()).collect()
}

fn all_archives(p: &Pane) -> bool {
  p.picked.len() > 0 && p.picked_items().iter().all(|i| !p.list.all[*i as usize].folder() && archive::kind(&p.list.name(*i as usize)).is_some())
}

pub fn needs_a_folder(c: Cmd) -> bool {
  matches!(c, Cmd::Paste | Cmd::NewFolder | Cmd::Terminal | Cmd::Explorer | Cmd::Pin)
}

impl App {
  pub fn place(&self, p: PathBuf) -> Place {
    if let Some(id) = tag_in(&p) {
      return Place::tag(id, self.tags.name(id));
    }
    Place::at(p)
  }

  pub fn zip_name(&self, w: usize) -> &'static str {
    let p = self.wins[w].book.pane();
    match p.place.archive() {
      Some(_) if p.picked.len() > 0 => "Extract",
      Some(_) => "Extract all",
      None if all_archives(p) => "Extract all",
      None => "Compress to a ZIP",
    }
  }

  pub fn refused(&mut self, w: usize, c: Cmd, s: &Seen) -> bool {
    if s.place.archive().is_some() && (needs_a_folder(c) || matches!(c, Cmd::Cut | Cmd::Rename | Cmd::Bin | Cmd::Erase | Cmd::Properties)) {
      self.wins[w].say("An archive can only be read here. Extract it first, then change the files", false, Some(("Extract all", Do::ExtractAll)));
      return true;
    }
    if c == Cmd::Paste && self.lent.then.values().any(|t| *t == Then::Copy) {
      self.wins[w].say("The files are still coming out of the archive. Paste again in a moment", false, None);
      return true;
    }
    false
  }

  pub fn zip(&mut self, w: usize, all: bool) {
    let p = self.wins[w].book.pane();
    if let Some(file) = p.place.archive().map(Path::to_path_buf) {
      let picks = if all { vec![] } else { insides(p) };
      let Some(to) = file.parent().map(Path::to_path_buf) else { return };
      return self.start(w, Job::Unpack(file, picks, to), false);
    }
    let (list, archives) = (p.paths(), all_archives(p));
    let beside = |f: &Path| if p.place.real() { Some(p.place.folder().to_path_buf()) } else { f.parent().map(Path::to_path_buf) };
    if archives {
      if list.len() > SEVERAL {
        return self.wins[w].say(format!("Extract {SEVERAL} archives or fewer at a time"), false, None);
      }
      let jobs: Vec<Job> = list.into_iter().filter_map(|f| Some(Job::Unpack(f.clone(), vec![], beside(&f)?))).collect();
      return jobs.into_iter().for_each(|j| self.start(w, j, false));
    }
    if let Some(to) = list.first().and_then(|f| beside(f)) {
      self.start(w, Job::Pack(list, to), false);
    }
  }

  pub fn lend(&mut self, w: usize, then: Then) {
    let p = self.wins[w].book.pane();
    let (picks, key) = (insides(p), (p.id, p.gen));
    let Some(file) = p.place.archive().map(Path::to_path_buf).filter(|_| !picks.is_empty()) else { return };
    let nested = matches!(then, Then::Open) && picks.iter().any(|n| kind(Path::new(n)).is_some());
    if nested {
      return self.wins[w].say("This archive is inside another one. Extract it first, then open it", false, Some(("Extract", Do::Run(Cmd::Zip))));
    }
    if then == Then::Copy {
      clip::empty(HWND(self.wins[w].id as _));
      self.cut.clear();
    }
    let opens = matches!(then, Then::Open | Then::OpenWith);
    if let Some(made) = self.lent.last.as_ref().filter(|l| !opens && (l.0, l.1) == key && l.2 == picks && l.3.iter().all(|f| f.exists())).map(|l| l.3.clone()) {
      return self.hand_over(w, then, made);
    }
    self.start(w, Job::Lend(file, picks.clone(), opens), false);
    if let Some(j) = self.jobs.last() {
      self.lent.then.insert(j.id, then);
      if !opens {
        self.lent.last = Some((key.0, key.1, picks, vec![]));
      }
    }
  }

  fn hand_over(&mut self, w: usize, then: Then, made: Vec<PathBuf>) {
    let window = self.wins[w].id;
    match then {
      Then::Open => {
        let pane = self.wins[w].book.pane().id;
        let here = made[0].parent().map(Path::to_path_buf).unwrap_or_default();
        work::open(&self.post, window, pane, made, here);
      }
      Then::OpenWith => work::ask_shell(&self.post, window, move || hand::open_with(window, &made[0])),
      Then::Copy => {
        let list: Vec<String> = made.iter().map(|p| p.to_string_lossy().into_owned()).collect();
        if !clip::write_moving(HWND(window as _), &list, false) {
          self.wins[w].say("The clipboard is busy. Try again", true, None);
        }
      }
      Then::Drag => self.wants.push(Want::Drag(window, made)),
    }
  }

  pub fn lent_done(&mut self, w: Option<usize>, j: &Running, r: &Report) {
    let Some(then) = self.lent.then.remove(&j.id) else { return };
    let empty = self.lent.last.as_mut().filter(|l| l.3.is_empty() && matches!(&j.job, Some(Job::Lend(_, p, false)) if *p == l.2));
    if let Some(l) = empty {
      l.3 = r.made.clone();
    }
    if self.lent.last.as_ref().is_some_and(|l| l.3.is_empty()) && !matches!(then, Then::Open | Then::OpenWith) {
      self.lent.last = None;
    }
    if let Some(w) = w.filter(|_| !r.stopped && !r.made.is_empty()) {
      self.hand_over(w, then, r.made.clone());
    }
  }

  pub fn archive_said(&mut self, w: usize, j: &Running, r: &Report) -> bool {
    let (Some(job), Some(Record::Made(_, at))) = (&j.job, &r.record) else { return false };
    let words = match job {
      Job::Pack(..) => format!("{} is ready", paths::name(at)),
      Job::Unpack(..) => format!("Extracted to {}", paths::name(at)),
      _ => return false,
    };
    let here = at.parent().is_some_and(|u| self.wins[w].book.pane().place.is(u));
    let act = if here { ("Undo", Do::Run(Cmd::Undo)) } else { ("Show", Do::Reveal(at.clone())) };
    self.wins[w].say(words, false, Some(act));
    true
  }

  pub fn tidy_archives(&self) {
    let used: Vec<&Path> = self.wins.iter().flat_map(|w| w.book.panes()).filter_map(|p| p.place.archive()).collect();
    archive::forget_but(|f| used.iter().any(|u| paths::same(u, f)));
  }
}
