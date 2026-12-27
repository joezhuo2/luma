use super::app::App;
use super::list::{Shared, Sorted};
use super::look::{Look, View};
use super::model::{Pane, Visit};
use super::place::Place;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

const REST: Duration = Duration::from_millis(90);
const ROOM: usize = 3;

type Want = (Place, usize, Option<PathBuf>);

#[derive(Default)]
pub struct Cols {
  pub before: Vec<Pane>,
  pub after: Option<Box<Pane>>,
  pub room: usize,
  pub first: bool,
  pub stepped: bool,
  want: Option<Want>,
  wait: Option<Instant>,
}

impl Cols {
  pub fn all(&self) -> impl Iterator<Item = &Pane> {
    self.before.iter().chain(self.after.as_deref())
  }

  pub fn all_mut(&mut self) -> impl Iterator<Item = &mut Pane> {
    self.before.iter_mut().chain(self.after.as_deref_mut())
  }
}

pub struct Ready {
  pane: u64,
  list: Shared,
  sorted: Arc<Sorted>,
}

fn folder_picked(p: &Pane) -> Option<PathBuf> {
  let i = p.picked.all().next().filter(|_| p.picked.len() == 1 && !p.fresh)?;
  p.list.all.get(i as usize)?.folder().then(|| p.path(i))
}

fn want(p: &Pane) -> Want {
  let room = if p.cols.room == 0 { ROOM } else { p.cols.room };
  (p.place.clone(), room, folder_picked(p).filter(|_| room > 1))
}

fn mark(p: &mut Pane, child: String) {
  match p.list.find(&child).filter(|_| !p.fresh) {
    Some(i) => {
      p.only(i as u32);
      p.show_focus();
    }
    None => p.reveal = vec![child],
  }
}

impl App {
  pub fn cols_stay(&self, p: &Pane, to: &Place) -> bool {
    if p.look.view != View::Columns {
      return false;
    }
    let near = p.place.up().as_ref() == Some(to) || to.up().as_ref() == Some(&p.place) || p.cols.all().any(|c| c.place == *to);
    near || self.state.look(to.folder()).is_none() && (super::paths::holds(to.folder(), p.place.folder()) || super::paths::holds(p.place.folder(), to.folder()))
  }

  pub fn cols_look(&self, place: &Place, look: &mut Look) {
    let above = place.folder().ancestors().skip(1).find_map(|a| self.state.look(a));
    if look.view == View::Details && above.is_some_and(|l| l.view == View::Columns) {
      look.view = View::Columns;
    }
  }

  pub fn cols_leave(&mut self, p: &mut Pane, to: &Place) {
    let look = Look { view: View::Columns, ..self.look_for(to).0 };
    if let Some(c) = p.cols.all().find(|c| c.place == *to && !c.fresh && c.look == look) {
      self.ready = Some(Ready { pane: p.id, list: c.list.clone(), sorted: c.sorted.clone() });
      let scroll = c.scroll;
      p.back_to.get_or_insert_with(|| Visit { place: to.clone(), scroll, name: None });
    }
    if !p.fresh {
      let mut old = Pane::new(p.place.clone(), p.look.clone(), false);
      (old.list, old.sorted, old.fresh) = (p.list.clone(), p.sorted.clone(), false);
      (old.scroll, old.shown, old.last) = (p.scroll, p.scroll, p.scroll);
      p.cols.before.push(old);
    }
  }

  pub fn cols_fill(&mut self) {
    let Some(r) = self.ready.take() else { return };
    let gen = self.wins.iter().flat_map(|w| w.book.panes()).find(|p| p.id == r.pane).map(|p| p.gen);
    if let Some(gen) = gen {
      self.listed(r.pane, gen, r.list, r.sorted, false);
    }
  }

  pub fn cols_due(&mut self, next: &mut Vec<Duration>) -> bool {
    let now = Instant::now();
    let mut ids = vec![];
    for (w, win) in self.wins.iter_mut().enumerate().filter(|w| !w.1.book.tabs.is_empty()) {
      for p in &mut win.book.tab_mut().panes {
        if p.look.view != View::Columns {
          if p.cols.want.is_some() {
            p.cols = Cols::default();
          }
          continue;
        }
        let want = want(p);
        if p.cols.want.as_ref() != Some(&want) {
          (p.cols.want, p.cols.wait) = (Some(want), None);
          ids.push((w, p.id));
        } else if p.cols.wait.is_some_and(|t| t <= now) {
          ids.push((w, p.id));
        }
      }
    }
    for (w, id) in &ids {
      self.with(*w, *id, |a, p| a.cols_arrange(p));
    }
    let waits = self.wins.iter().filter(|w| !w.book.tabs.is_empty()).flat_map(|w| &w.book.tab().panes).filter_map(|p| p.cols.wait);
    next.extend(waits.map(|t| t.saturating_duration_since(now)));
    !ids.is_empty()
  }

  fn cols_arrange(&mut self, p: &mut Pane) {
    let Some((place, room, after)) = p.cols.want.clone() else { return };
    let mut pool: Vec<Pane> = std::mem::take(&mut p.cols.before);
    pool.extend(p.cols.after.take().map(|c| *c));
    let mut take = |a: &mut App, at: &Place, make: bool| {
      let i = pool.iter().rposition(|c| c.place == *at);
      let mut c = match i {
        Some(i) => pool.remove(i),
        None if make => Pane::new(at.clone(), Look { view: View::Columns, ..a.look_for(at).0 }, false),
        None => return None,
      };
      if c.gen == 0 {
        a.load(&mut c, None);
      }
      Some(c)
    };
    let (mut at, mut child) = (place.up(), place.name());
    while let Some(up) = at.filter(|_| p.cols.before.len() + 2 < room) {
      let Some(mut c) = take(self, &up, true) else { break };
      mark(&mut c, std::mem::replace(&mut child, up.name()));
      p.cols.before.insert(0, c);
      at = up.up();
    }
    let due = p.cols.wait.take().is_some();
    if let Some(at) = after.map(|a| self.place(a)) {
      p.cols.after = take(self, &at, due).map(Box::new);
      if let Some(c) = &mut p.cols.after {
        c.picked.clear();
        (c.focus, c.anchor) = (None, None);
        c.reveal.clear();
      } else {
        p.cols.wait = Some(Instant::now() + REST);
      }
    }
  }

  pub fn is_side(&self, w: usize, id: u64) -> bool {
    self.wins[w].book.panes().any(|p| p.cols.all().any(|c| c.id == id))
  }

  pub fn cols_step(&mut self, w: usize, id: u64, item: Option<u32>) -> u64 {
    self.wins[w].book.focus(id);
    let main = self.wins[w].book.pane().id;
    let to = self.wins[w].book.by_id(id).filter(|_| main != id).map(|c| (c.place.clone(), item.filter(|i| (*i as usize) < c.list.len()).map(|i| c.list.name(i as usize))));
    if let Some((place, name)) = to {
      self.go(w, main, place, name);
      self.wins[w].book.pane_mut().cols.stepped = true;
    }
    main
  }

  pub fn cols_in(&mut self, w: usize) {
    let p = self.wins[w].book.pane();
    let one = p.picked.all().next().filter(|_| p.picked.len() == 1 && !p.fresh);
    let Some(e) = one.and_then(|i| p.list.all.get(i as usize).map(|e| (*e, p.list.name(i as usize)))) else { return };
    if !e.0.folder() && (super::archive::kind(&e.1).is_none() || p.place.archive().is_some()) {
      return;
    }
    self.wins[w].book.pane_mut().cols.first = true;
    self.open(w);
    let p = self.wins[w].book.pane_mut();
    p.cols.first &= p.fresh;
  }
}
