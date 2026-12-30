use super::flow::Flow;
use super::list::{Fail, Listing, Shared, Sorted};
use super::look::Look;
use super::place::Place;
use super::sieve::Sieve;
use super::store::{KeptTab, KeptWindow};
use super::watch::Watch;
use crate::geom::Rect;
use std::borrow::Cow;
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Instant;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Picks {
  bits: Vec<u64>,
  n: usize,
}

impl Picks {
  pub fn has(&self, i: u32) -> bool {
    self.bits.get(i as usize / 64).is_some_and(|b| b & 1 << (i % 64) != 0)
  }

  pub fn set(&mut self, i: u32, on: bool) {
    if self.has(i) == on {
      return;
    }
    let at = i as usize / 64;
    if at >= self.bits.len() {
      self.bits.resize(at + 1, 0);
    }
    self.bits[at] ^= 1 << (i % 64);
    self.n = if on { self.n + 1 } else { self.n - 1 };
  }

  pub fn clear(&mut self) {
    self.bits.clear();
    self.n = 0;
  }

  pub fn len(&self) -> usize {
    self.n
  }

  pub fn all(&self) -> impl Iterator<Item = u32> + '_ {
    self.bits.iter().enumerate().flat_map(|(at, b)| (0..64).filter(move |i| b & 1 << i != 0).map(move |i| at as u32 * 64 + i))
  }
}

#[derive(Clone, Debug)]
pub struct Visit {
  pub place: Place,
  pub scroll: f64,
  pub name: Option<String>,
}

pub enum Got {
  Loading(Instant),
  Ready,
  Failed(Fail),
}

pub struct Pane {
  pub id: u64,
  pub place: Place,
  pub back: Vec<Visit>,
  pub next: Vec<Visit>,
  pub look: Look,
  pub guessed: bool,
  pub got: Got,
  pub gen: u64,
  pub list: Shared,
  pub sorted: Arc<Sorted>,
  pub flow: Flow,
  pub scroll: f64,
  pub shown: f64,
  pub last: f64,
  pub picked: Picks,
  pub focus: Option<u32>,
  pub anchor: Option<u32>,
  pub reveal: Vec<String>,
  pub back_to: Option<Visit>,
  pub stop: Arc<AtomicBool>,
  pub watch: Option<Watch>,
  pub stale: Option<Instant>,
  pub fresh: bool,
  pub reading: bool,
  pub resize: bool,
  pub sift: Option<Arc<Sieve>>,
  pub slow: bool,
  pub naming: bool,
  pub back_scroll: Option<f64>,
  pub show: bool,
  pub began: Instant,
  pub took: std::time::Duration,
  pub at: Rect,
  pub body: Rect,
  pub git: super::git::Held,
  pub cols: super::cols::Cols,
}

fn next_id() -> u64 {
  static NEXT: AtomicU64 = AtomicU64::new(1);
  NEXT.fetch_add(1, Ordering::Relaxed)
}

impl Pane {
  pub fn new(place: Place, look: Look, guessed: bool) -> Pane {
    Pane {
      id: next_id(), place, back: vec![], next: vec![], look, guessed, got: Got::Loading(Instant::now()), gen: 0, list: Default::default(), sorted: Default::default(), flow: Flow::default(), scroll: 0.0, shown: 0.0, last: 0.0,
      picked: Picks::default(), focus: None, anchor: None, reveal: vec![], back_to: None, stop: Default::default(), watch: None, stale: None, fresh: true, reading: false, resize: false, sift: None, slow: false, naming: false, back_scroll: None, show: false, began: Instant::now(), took: Default::default(), at: Rect::default(), body: Rect::default(), git: Default::default(), cols: Default::default(),
    }
  }

  pub fn holds(&self, id: u64) -> bool {
    self.id == id || self.cols.all().any(|c| c.id == id)
  }

  pub fn under(&mut self, at: (f32, f32)) -> Option<&mut Pane> {
    if self.cols.all().any(|c| c.at.has(at)) {
      return self.cols.all_mut().find(|c| c.at.has(at));
    }
    self.at.has(at).then_some(self)
  }

  pub fn scroll_to(&mut self, y: f64) {
    self.scroll = y.clamp(0.0, (self.flow.full - self.body.h as f64).max(0.0));
  }

  pub fn show_focus(&mut self) {
    self.show = true;
  }

  pub fn guessed_grid(&mut self, l: &Listing) {
    if self.guessed && self.look == Look::default() && super::list::mostly_pictures(l) {
      self.look.view = super::look::View::Grid;
    }
  }

  pub fn row_of(&self, item: u32) -> Option<usize> {
    self.sorted.rows.iter().position(|r| *r == item)
  }

  pub fn path(&self, item: u32) -> PathBuf {
    self.list.path(item as usize).unwrap_or_else(|| self.place.item(&self.list.os(item as usize)))
  }

  pub fn picked_items(&self) -> Vec<u32> {
    if self.picked.len() == 0 {
      return vec![];
    }
    self.sorted.rows.iter().copied().filter(|r| self.picked.has(*r)).collect()
  }

  pub fn paths(&self) -> Vec<PathBuf> {
    self.picked_items().into_iter().map(|i| self.path(i)).collect()
  }

  pub fn only(&mut self, item: u32) {
    self.picked.clear();
    self.picked.set(item, true);
    (self.focus, self.anchor) = (Some(item), Some(item));
  }

  pub fn reach(&mut self, item: u32, keep: bool) {
    let from = self.anchor.and_then(|a| self.row_of(a)).unwrap_or(0);
    let Some(to) = self.row_of(item) else { return };
    if !keep {
      self.picked.clear();
    }
    for r in from.min(to)..=from.max(to) {
      self.picked.set(self.sorted.rows[r], true);
    }
    self.focus = Some(item);
    if self.anchor.is_none() {
      self.anchor = self.sorted.rows.first().copied();
    }
  }

  pub fn invert(&mut self) {
    let rows = self.sorted.rows.clone();
    rows.iter().for_each(|r| self.picked.set(*r, !self.picked.has(*r)));
  }

  pub fn take(&mut self, list: Shared, sorted: Arc<Sorted>) {
    let same = Arc::ptr_eq(&self.list, &list);
    if !same {
      let old = std::mem::replace(&mut self.list, list);
      let name = |i: Option<u32>| i.filter(|i| (*i as usize) < old.len()).map(|i| old.mark(i as usize));
      let (focus, anchor) = (name(self.focus), name(self.anchor));
      let picked: HashSet<Cow<[u16]>> = self.picked.all().filter(|i| (*i as usize) < old.len()).map(|i| old.mark(i as usize)).collect();
      self.picked.clear();
      (self.focus, self.anchor) = (None, None);
      if !picked.is_empty() || focus.is_some() || anchor.is_some() {
        for i in 0..self.list.len() {
          let n = self.list.mark(i);
          if picked.contains(&n) {
            self.picked.set(i as u32, true);
          }
          if focus.as_ref() == Some(&n) {
            self.focus = Some(i as u32);
          }
          if anchor.as_ref() == Some(&n) {
            self.anchor = Some(i as u32);
          }
        }
      }
    }
    self.sorted = sorted;
    if self.picked.len() > 0 {
      let shown: HashSet<u32> = self.sorted.rows.iter().copied().filter(|r| self.picked.has(*r)).collect();
      if shown.len() < self.picked.len() {
        let gone: Vec<u32> = self.picked.all().filter(|i| !shown.contains(i)).collect();
        gone.into_iter().for_each(|i| self.picked.set(i, false));
      }
    }
  }

  pub fn sizes(&self) -> (usize, u64) {
    self.picked.all().filter_map(|i| self.list.all.get(i as usize)).fold((0, 0), |(f, s), e| (f + e.folder() as usize, s + e.known_size().unwrap_or(0)))
  }

  pub fn visit(&self) -> Visit {
    Visit { place: self.place.clone(), scroll: self.scroll, name: self.focus.filter(|i| (*i as usize) < self.list.len()).map(|i| self.list.name(i as usize)) }
  }

  pub fn find(&self, start: &str) -> Option<u32> {
    let rows = &self.sorted.rows;
    if rows.is_empty() || start.is_empty() {
      return None;
    }
    let low = start.to_lowercase();
    let first = low.chars().next();
    let same = low.chars().count() > 1 && low.chars().all(|c| Some(c) == first);
    let here = self.focus.and_then(|f| self.row_of(f));
    let from = here.map_or(0, |h| if low.chars().count() == 1 || same { h + 1 } else { h });
    let fits = |r: &u32, s: &str| self.list.name(*r as usize).to_lowercase().starts_with(s);
    let look = |s: &str| (0..rows.len()).map(|i| rows[(from + i) % rows.len()]).find(|r| fits(r, s));
    look(&low).or_else(|| same.then(|| look(&low[..first?.len_utf8()])).flatten())
  }
}

impl Drop for Pane {
  fn drop(&mut self) {
    self.stop.store(true, Ordering::Relaxed);
  }
}

pub struct Tab {
  pub id: u64,
  pub panes: Vec<Pane>,
  pub on: usize,
  pub part: f32,
}

impl Tab {
  pub fn new(panes: Vec<Pane>) -> Tab {
    Tab { id: next_id(), panes, on: 0, part: 0.5 }
  }

  pub fn kept(&self) -> KeptTab {
    KeptTab { panes: self.panes.iter().map(|p| p.place.folder().to_path_buf()).collect(), on: self.on, part: self.part }
  }

  pub fn name(&self) -> String {
    self.panes.iter().map(|p| p.place.name()).collect::<Vec<_>>().join(" | ")
  }
}

#[derive(Default)]
pub struct Book {
  pub tabs: Vec<Tab>,
  pub on: usize,
  pub closed: Vec<(usize, KeptTab)>,
}

const CLOSED: usize = 25;

impl Book {
  pub fn tab(&self) -> &Tab {
    &self.tabs[self.on]
  }

  pub fn tab_mut(&mut self) -> &mut Tab {
    &mut self.tabs[self.on]
  }

  pub fn pane(&self) -> &Pane {
    let t = self.tab();
    &t.panes[t.on]
  }

  pub fn pane_mut(&mut self) -> &mut Pane {
    let t = self.tab_mut();
    &mut t.panes[t.on]
  }

  pub fn panes(&self) -> impl Iterator<Item = &Pane> {
    self.tabs.iter().flat_map(|t| &t.panes)
  }

  pub fn panes_mut(&mut self) -> impl Iterator<Item = &mut Pane> {
    self.tabs.iter_mut().flat_map(|t| &mut t.panes)
  }

  pub fn every(&self) -> impl Iterator<Item = &Pane> {
    self.panes().flat_map(|p| std::iter::once(p).chain(p.cols.all()))
  }

  pub fn every_mut(&mut self, mut f: impl FnMut(&mut Pane)) {
    for p in self.panes_mut() {
      p.cols.all_mut().for_each(&mut f);
      f(p);
    }
  }

  pub fn by_id(&mut self, id: u64) -> Option<&mut Pane> {
    let p = self.panes_mut().find(|p| p.holds(id))?;
    if p.id == id { Some(p) } else { p.cols.all_mut().find(|c| c.id == id) }
  }

  pub fn focus(&mut self, id: u64) {
    let t = self.tab_mut();
    if let Some(i) = t.panes.iter().position(|p| p.holds(id)) {
      t.on = i;
    }
  }

  pub fn add(&mut self, t: Tab) {
    self.put(self.on + 1, t);
  }

  pub fn put(&mut self, at: usize, t: Tab) {
    self.on = at.min(self.tabs.len());
    self.tabs.insert(self.on, t);
  }

  pub fn take(&mut self, i: usize) -> Option<Tab> {
    let t = (i < self.tabs.len()).then(|| self.tabs.remove(i))?;
    if self.on > i || self.on >= self.tabs.len() {
      self.on = self.on.saturating_sub(1);
    }
    Some(t)
  }

  pub fn close(&mut self, i: usize) {
    let Some(t) = self.take(i) else { return };
    self.closed.push((i, t.kept()));
    let extra = self.closed.len().saturating_sub(CLOSED);
    self.closed.drain(..extra);
  }

  pub fn move_tab(&mut self, from: usize, to: usize) {
    if from >= self.tabs.len() || to >= self.tabs.len() || from == to {
      return;
    }
    let id = self.tab().id;
    let t = self.tabs.remove(from);
    self.tabs.insert(to, t);
    self.on = self.tabs.iter().position(|t| t.id == id).unwrap_or(0);
  }

  pub fn kept(&self) -> KeptWindow {
    KeptWindow { tabs: self.tabs.iter().map(Tab::kept).collect(), on: self.on, ..Default::default() }
  }
}

pub fn empty_list() -> Shared {
  Arc::new(Listing::default())
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::files::list::{order, tests::made, Order};

  pub fn pane(names: &[&str]) -> Pane {
    let mut p = Pane::new(Place::Folder("C:\\t".into()), Look::default(), false);
    fill(&mut p, names);
    p
  }

  fn fill(p: &mut Pane, names: &[&str]) {
    let l = Arc::new(made(&names.iter().map(|n| (*n, false, 0, 0)).collect::<Vec<_>>()));
    let s = order(&l, &Order { hidden: true, ..Order::default() }, 0);
    p.take(l, Arc::new(s));
    p.fresh = false;
  }

  fn names(p: &Pane) -> Vec<String> {
    p.picked_items().iter().map(|i| p.list.name(*i as usize)).collect()
  }

  #[test]
  fn a_selection_is_kept_by_name_when_the_folder_changes() {
    let mut p = pane(&["b", "a", "c"]);
    p.only(p.find("b").unwrap());
    p.picked.set(p.find("c").unwrap(), true);
    fill(&mut p, &["zz", "c", "aa", "b"]);
    assert_eq!(names(&p), ["b", "c"]);
    assert_eq!(p.list.name(p.focus.unwrap() as usize), "b");
    fill(&mut p, &["c"]);
    assert_eq!((names(&p), p.focus), (vec!["c".to_string()], None));
  }

  #[test]
  fn reaching_picks_everything_between() {
    let mut p = pane(&["a", "b", "c", "d"]);
    let at = |p: &Pane, n: &str| p.list.find(n).unwrap() as u32;
    p.only(at(&p, "c"));
    p.reach(at(&p, "a"), false);
    assert_eq!(names(&p), ["a", "b", "c"]);
    p.reach(at(&p, "d"), false);
    assert_eq!(names(&p), ["c", "d"]);
    p.invert();
    assert_eq!(names(&p), ["a", "b"]);
  }

  #[test]
  fn typing_finds_the_next_match_and_wraps() {
    let mut p = pane(&["alpha", "alto", "beta"]);
    let a = p.find("a").unwrap();
    p.only(a);
    assert_eq!(p.list.name(a as usize), "alpha");
    assert_eq!(p.list.name(p.find("a").unwrap() as usize), "alto");
    assert_eq!(p.list.name(p.find("alp").unwrap() as usize), "alpha");
    assert_eq!(p.find("x"), None);
    p.only(p.find("alt").unwrap());
    assert_eq!(p.list.name(p.find("aa").unwrap() as usize), "alpha");
  }

  #[test]
  fn tabs_close_move_and_come_back() {
    let mut b = Book::default();
    for n in ["a", "b", "c"] {
      b.add(Tab::new(vec![Pane::new(Place::Folder(format!("C:\\{n}").into()), Look::default(), false)]));
    }
    let all = |b: &Book| b.tabs.iter().map(Tab::name).collect::<Vec<_>>().join("");
    assert_eq!((all(&b), b.on), ("abc".into(), 2));
    b.move_tab(2, 0);
    assert_eq!((all(&b), b.on), ("cab".into(), 0));
    b.close(0);
    assert_eq!((all(&b), b.on, b.closed[0].0), ("ab".into(), 0, 0));
    b.on = 1;
    b.close(1);
    assert_eq!((all(&b), b.on), ("a".into(), 0));
    let t = b.take(0).unwrap();
    assert!(b.tabs.is_empty() && b.take(0).is_none() && b.closed.len() == 2);
    b.put(9, t);
    assert_eq!((all(&b), b.on), ("a".into(), 0));
  }

  #[test]
  fn picks_count_themselves() {
    let mut p = Picks::default();
    p.set(200, true);
    p.set(200, true);
    p.set(3, true);
    assert_eq!((p.len(), p.all().collect::<Vec<_>>()), (2, vec![3, 200]));
    p.set(200, false);
    assert_eq!((p.len(), p.has(200), p.has(9999)), (1, false, false));
  }
}
