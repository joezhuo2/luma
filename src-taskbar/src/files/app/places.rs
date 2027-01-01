use super::*;

impl App {
  pub(super) fn pin(&mut self, w: usize, p: PathBuf) {
    let at = self.state.pins.iter().position(|x| paths::same(x, &p)).unwrap_or(self.state.pins.len());
    self.pin_at(w, &[p], at);
  }

  pub fn pin_at(&mut self, w: usize, folders: &[PathBuf], mut at: usize) {
    for p in folders {
      self.state.off.retain(|x| !paths::same(x, p));
      if self.known.iter().any(|k| paths::same(&k.path, p)) {
        continue;
      }
      if let Some(i) = self.state.pins.iter().position(|x| paths::same(x, p)) {
        self.state.pins.remove(i);
        at -= (i < at) as usize;
      }
      at = at.min(self.state.pins.len());
      self.state.pins.insert(at, p.clone());
      at += 1;
    }
    self.changed();
    let one = folders.len() == 1;
    self.wins[w].say(format!("{} {} in the sidebar", folders_name(folders), if one { "is" } else { "are" }), false, None);
  }

  pub fn new_tab(&mut self, w: usize, p: PathBuf) {
    self.leave_field(w);
    let pane = self.pane(self.place(p));
    self.wins[w].book.add(Tab::new(vec![pane]));
    self.changed();
  }

  pub(super) fn close_tab(&mut self, w: usize, i: usize) {
    self.leave_field(w);
    self.wins[w].book.close(i);
    if self.wins[w].book.tabs.is_empty() {
      let kept = self.wins[w].book.closed.pop();
      if let Some((_, t)) = kept {
        self.open_kept(w, &[t], 0);
      }
      self.wants.push(Want::Close(self.wins[w].id));
    }
    self.changed();
  }

  pub fn give_tab(&mut self, w: usize, id: u64, to: usize, at: usize) {
    let Some(i) = self.wins[w].book.tabs.iter().position(|t| t.id == id).filter(|_| w != to) else { return };
    self.leave_field(w);
    self.leave_field(to);
    if let Some(t) = self.wins[w].book.take(i) {
      self.wins[to].book.put(at, t);
    }
    if self.wins[w].book.tabs.is_empty() {
      let (old, new) = (self.wins[w].id, self.wins[to].id);
      self.jobs.iter_mut().filter(|j| j.window == old).for_each(|j| j.window = new);
    }
    self.changed();
  }

  pub(super) fn beside(&mut self, w: usize, p: PathBuf) {
    if self.wins[w].book.tab().panes.len() > 1 {
      let t = self.wins[w].book.tab();
      let other = t.panes[1 - t.on.min(1)].id;
      return self.go(w, other, self.place(p), None);
    }
    let pane = self.pane(self.place(p));
    let t = self.wins[w].book.tab_mut();
    t.panes.push(pane);
    t.on = 1;
    self.changed();
  }

  pub fn open(&mut self, w: usize) {
    let p = self.wins[w].book.pane();
    if p.place == Place::Bin {
      return self.refused(w, Cmd::Open);
    }
    let (id, picked, inside) = (p.id, p.picked_items(), p.place.archive().is_some());
    if picked.len() > MANY {
      return self.wins[w].say(format!("Open {MANY} items or fewer at a time"), false, None);
    }
    let (dirs, files): (Vec<u32>, Vec<u32>) = picked.into_iter().partition(|i| p.list.all[*i as usize].folder() || !inside && archive::kind(&p.list.name(*i as usize)).is_some());
    let (dirs, files): (Vec<PathBuf>, Vec<PathBuf>) = (dirs.into_iter().map(|i| p.path(i)).collect(), files.into_iter().map(|i| p.path(i)).collect());
    if inside && !files.is_empty() {
      if !dirs.is_empty() {
        return self.wins[w].say("Open files and folders one kind at a time inside an archive", false, None);
      }
      return self.lend(w, Then::Open);
    }
    if let Some(here) = files.first().and_then(|f| f.parent()).map(Path::to_path_buf) {
      work::open(&self.post, self.wins[w].id, id, files, here);
    }
    if let [one] = dirs.as_slice() {
      return self.go(w, id, self.place(one.clone()), None);
    }
    dirs.into_iter().for_each(|d| self.new_tab(w, d));
  }

  pub fn open_kept(&mut self, w: usize, tabs: &[KeptTab], on: usize) {
    for t in tabs {
      let panes: Vec<Pane> = t.panes.iter().map(|p| self.pane(self.place(p.clone()))).collect();
      if panes.is_empty() {
        continue;
      }
      let mut tab = Tab::new(panes);
      (tab.on, tab.part) = (t.on.min(tab.panes.len() - 1), t.part);
      let b = &mut self.wins[w].book;
      b.tabs.push(tab);
    }
    let b = &mut self.wins[w].book;
    b.on = on.min(b.tabs.len().saturating_sub(1));
  }

  pub fn go(&mut self, w: usize, id: u64, to: Place, reveal: Option<String>) {
    self.leave_field(w);
    self.wins[w].into = None;
    self.with(w, id, |a, p| {
      if p.place == to && matches!(p.got, Got::Ready) {
        return p.reveal.extend(reveal);
      }
      a.push_back(p);
      a.turn(p, to, None);
      p.reveal = reveal.into_iter().collect();
    });
    self.cols_fill();
  }

  pub fn push_back(&self, p: &mut Pane) {
    p.back.push(p.visit());
    let extra = p.back.len().saturating_sub(BACK);
    p.back.drain(..extra);
    p.next.clear();
  }

  pub fn turn(&mut self, p: &mut Pane, to: Place, back: Option<Visit>) {
    let stay = self.cols_stay(p, &to);
    p.back_to = back;
    if stay {
      self.cols_leave(p, &to);
    }
    (p.look, p.guessed) = self.look_for(&to);
    if stay {
      p.look.view = View::Columns;
    }
    p.place = to;
    p.sift = None;
    p.reveal.clear();
    self.enter(p, None);
  }

  pub fn step(&mut self, w: usize, id: u64, forward: bool) {
    self.wins[w].into = None;
    self.with(w, id, |a, p| {
      let v = if forward { p.next.pop() } else { p.back.pop() };
      let Some(v) = v else { return };
      let now = p.visit();
      if forward { p.back.push(now) } else { p.next.push(now) }
      a.turn(p, v.place.clone(), Some(v));
    });
    self.cols_fill();
  }

  pub fn enter(&mut self, p: &mut Pane, as_admin: Option<isize>) {
    p.fresh = true;
    p.picked.clear();
    (p.focus, p.anchor, p.watch) = (None, None, None);
    p.git.entered(&p.place);
    p.got = Got::Loading(Instant::now());
    let known = self.known.iter().any(|k| p.place.is(&k.path)) || p.place.up().is_none();
    if !known && self.keep && p.place.real() {
      self.state.visited(p.place.folder());
    }
    self.changed();
    self.load(p, as_admin);
  }

  pub fn load(&mut self, p: &mut Pane, as_admin: Option<isize>) {
    p.stop.store(true, Ordering::Relaxed);
    p.stop = Default::default();
    p.gen += 1;
    p.stale = None;
    if !self.live {
      return;
    }
    p.reading = true;
    p.began = Instant::now();
    if p.watch.is_none() {
      self.watch(p);
    }
    if let Place::Tag { id, .. } = p.place {
      return self.load_tag(id, p.id, p.gen, self.how(p), p.stop.clone());
    }
    work::read(&self.post, p.id, p.gen, self.how(p), p.stop.clone(), as_admin);
  }

  pub(super) fn watch(&self, p: &mut Pane) {
    let (post, id, ago) = (self.post.clone(), p.id, p.began.elapsed());
    p.watch = p.place.watched().and_then(|at| Watch::new(&at, ago, self.post.wake, move || post.send(Msg::Changed(id))));
  }

  pub fn with(&mut self, w: usize, id: u64, f: impl FnOnce(&mut App, &mut Pane)) {
    let blank = Pane::new(Place::Folder(PathBuf::new()), Look::default(), true);
    let hole = blank.id;
    let Some(mut p) = self.wins[w].book.by_id(id).map(|p| std::mem::replace(p, blank)) else { return };
    f(self, &mut p);
    if let Some(at) = self.wins[w].book.by_id(hole) {
      *at = p;
    }
  }

  pub fn listed(&mut self, pane: u64, gen: u64, list: crate::files::list::Shared, sorted: std::sync::Arc<crate::files::list::Sorted>, whole: bool) {
    let Some(w) = self.wins.iter().position(|w| w.book.every().any(|p| p.id == pane && p.gen == gen)) else { return };
    let Some(p) = self.wins[w].book.by_id(pane) else { return };
    let first = std::mem::take(&mut p.fresh);
    if first {
      p.picked.clear();
      (p.scroll, p.shown) = (0.0, 0.0);
      p.guessed_grid(&list);
    }
    let renamed = self.wins[w].rename.as_ref().filter(|r| r.0 == pane).map(|r| r.1);
    let p = self.wins[w].book.by_id(pane).unwrap();
    let old = renamed.filter(|i| (*i as usize) < p.list.len()).map(|i| p.list.mark(i as usize).into_owned());
    p.take(list, sorted);
    if whole {
      p.got = Got::Ready;
      if std::mem::take(&mut p.reading) {
        p.took = p.began.elapsed();
      }
      if p.place.real() {
        p.git.soon();
      }
    }
    if first {
      if let Some(v) = p.back_to.take() {
        p.back_scroll = Some(v.scroll);
        if let Some(i) = v.name.and_then(|n| p.list.find(&n)) {
          p.only(i as u32);
        }
      }
      if let Some(i) = p.sorted.rows.first().copied().filter(|_| std::mem::take(&mut p.cols.first)) {
        p.only(i);
        p.show_focus();
      }
    }
    let there = p.list.find_all(&p.reveal);
    let shown: HashSet<u32> = if there.is_empty() { HashSet::new() } else { p.sorted.rows.iter().copied().collect() };
    let found: Vec<u32> = there.iter().copied().filter(|i| shown.contains(i)).collect();
    let covered = whole && !there.is_empty() && found.is_empty() && p.sorted.sieve.is_some();
    let mut naming = None;
    if let Some(i) = found.first().copied() {
      p.only(i);
      found.iter().for_each(|i| p.picked.set(*i, true));
      p.show_focus();
      p.reveal.clear();
      naming = std::mem::take(&mut p.naming).then_some(i);
    } else if whole {
      p.reveal.clear();
      p.naming = false;
    }
    let unsifted = !crate::files::sieve::settled(p);
    let item = old.and_then(|n| p.list.find_mark(&n));
    if let Some(r) = self.wins[w].rename.as_mut().filter(|r| r.0 == pane) {
      match item {
        Some(i) => r.1 = i as u32,
        None => self.wins[w].stop_typing(),
      }
    }
    if let Some(i) = naming {
      self.rename_item(w, pane, i);
    }
    if covered {
      self.wins[w].say("It is there, but the filter hides it", false, Some(("Clear the filter", Do::Sift(pane, crate::files::sieve::Ask::Shut))));
    }
    if unsifted {
      self.sift_again(pane);
    }
  }

  pub fn find(&mut self, pane: u64) -> Option<&mut Pane> {
    self.wins.iter_mut().find_map(|w| w.book.by_id(pane))
  }

  pub fn resort(&mut self, w: usize, id: u64) {
    self.with(w, id, |a, p| {
      if !matches!(p.got, Got::Ready) || p.reading || !a.live {
        return if a.live { a.load(p, None) };
      }
      p.gen += 1;
      work::sort(&a.post, p.id, p.gen, p.list.clone(), a.how(p));
    });
  }

  pub(super) fn resort_all(&mut self) {
    for w in 0..self.wins.len() {
      let ids: Vec<u64> = self.wins[w].book.every().map(|p| p.id).collect();
      ids.into_iter().for_each(|id| self.resort(w, id));
    }
  }

  pub fn how(&self, p: &Pane) -> work::How {
    work::How { place: p.place.clone(), order: p.look.order(self.set.hidden), sieve: p.sift.clone(), sizes: self.sizes.clone() }
  }

  pub fn keep_look(&mut self, w: usize) {
    let p = self.wins[w].book.pane_mut();
    p.guessed = false;
    let (folder, look) = (p.place.key().to_path_buf(), p.look.clone());
    self.state.set_look(&folder, &look);
    self.changed();
  }

  pub fn seen(&self, w: usize) -> Seen {
    let p = self.wins[w].book.pane();
    let can_paste = self.live && (clip::has_files() || clip::has_text() || clip::has_picture());
    let pdf = p.picked.len() == 1 && p.paths().first().and_then(|p| p.extension()).is_some_and(|e| e.eq_ignore_ascii_case("pdf"));
    Seen { picked: p.picked.len(), folders: p.sizes().0, can_paste, place: p.place.clone(), pdf, luna: luna::here(self.live) }
  }

  pub(super) fn views(&self, w: usize) -> Vec<Line> {
    use list::{By, COLUMNS};
    let place = &self.wins[w].book.pane().place;
    let l = &self.wins[w].book.pane().look;
    let id = self.wins[w].book.pane().id;
    let on = |line: Line, on: bool| Line { on: Some(on), ..line };
    let keyed = |c: Cmd, is: bool| on(Line { keys: action(c).keys.first().map(|k| k.words()).unwrap_or_default(), ..line(action(c).icon, action(c).name, Do::Run(c)) }, is);
    let mut out = vec![keyed(Cmd::Details, l.view == View::Details), keyed(Cmd::Grid, l.view == View::Grid), keyed(Cmd::Columns, l.view == View::Columns)];
    let more: &[By] = match place {
      Place::Folder(_) | Place::Archive { .. } => &[],
      Place::Search(_) => &[By::Where, By::Best],
      Place::Bin | Place::Tag { .. } => &[By::Where],
    };
    for (i, by) in COLUMNS.iter().chain(more).copied().enumerate() {
      let way = match (l.by == by, by, l.down) {
        (false, ..) | (_, By::Best, _) => "",
        (_, By::Date, true) => ", newest first",
        (_, By::Date, false) => ", oldest first",
        (_, By::Size, true) => ", largest first",
        (_, By::Size, false) => ", smallest first",
        (_, _, true) => ", Z to A",
        (_, _, false) => ", A to Z",
      };
      let name = format!("Sort by {}{way}", place.title(by).to_lowercase());
      out.push(Line { gap: i == 0, ..on(line('\u{E8CB}', &name, Do::Sort(id, by)), l.by == by) });
    }
    for (i, g) in [None, Some(By::Date), Some(By::Type), Some(By::Size), Some(By::Name)].into_iter().enumerate() {
      let name = g.map_or("No groups".into(), |g| format!("Group by {}", place.title(g).to_lowercase()));
      out.push(Line { gap: i == 0, ..on(line('\u{F168}', &name, Do::Group(g)), l.group == g) });
    }
    out.push(Line { gap: true, ..keyed(Cmd::Hidden, self.set.hidden) });
    out.push(keyed(Cmd::Extensions, self.set.extensions));
    out
  }

  pub(super) fn sets(&self) -> Vec<Line> {
    let mut out = vec![];
    for (i, s) in self.state.sets.iter().enumerate() {
      out.push(line('\u{E8A9}', &format!("Open {}", s.name), Do::OpenSet(i)));
    }
    out.push(Line { gap: !out.is_empty(), keys: "Ctrl+S".into(), ..line('\u{E74E}', "Save these tabs", Do::Run(Cmd::SaveTabs)) });
    for (i, s) in self.state.sets.iter().enumerate() {
      out.push(Line { gap: i == 0, ..line('\u{E74D}', &format!("Forget {}", s.name), Do::DropSet(i)) });
    }
    out
  }
}
