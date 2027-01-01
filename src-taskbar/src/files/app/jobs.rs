use super::*;

impl App {
  pub(super) fn copy(&mut self, w: usize, cut: bool) {
    if self.wins[w].book.pane().place.archive().is_some() {
      return self.lend(w, Then::Copy);
    }
    let list: Vec<String> = self.wins[w].book.pane().paths().iter().map(|p| p.to_string_lossy().into_owned()).collect();
    let done = clip::write_moving(HWND(self.wins[w].id as _), &list, cut);
    self.cut.clear();
    if done && cut {
      self.cut = list.iter().map(|p| p.to_lowercase()).collect();
    }
    self.cut_at = unsafe { GetClipboardSequenceNumber() };
    if !done {
      self.wins[w].say("The clipboard is busy. Try again", true, None);
    }
  }

  pub fn clipboard_changed(&mut self) -> bool {
    let ours = self.cut.is_empty() || unsafe { GetClipboardSequenceNumber() } == self.cut_at;
    if !ours {
      self.cut.clear();
    }
    !ours
  }

  pub(super) fn paste(&mut self, w: usize, to: PathBuf) {
    if !clip::has_files() {
      return self.paste_new(w, to);
    }
    let Some((files, cut)) = clip::read_moving(HWND(self.wins[w].id as _)) else {
      return self.wins[w].say("The clipboard is busy. Try again", true, None);
    };
    let at = unsafe { GetClipboardSequenceNumber() };
    let list = files.into_iter().map(PathBuf::from).collect();
    self.start(w, Job::Put(if cut { Kind::Move } else { Kind::Copy }, list, to), false);
    if let Some(j) = self.jobs.last_mut() {
      j.cut = cut.then_some(at);
    }
  }

  pub fn put(&mut self, w: usize, kind: Option<Kind>, from: Vec<PathBuf>, to: PathBuf) -> Option<u64> {
    if from.is_empty() || kind == Some(Kind::Move) && from.iter().all(|f| f.parent().is_some_and(|u| paths::same(u, &to))) {
      return None;
    }
    if bin::is(&to) {
      self.start(w, Job::Bin(from), false);
      return self.jobs.last().map(|j| j.id);
    }
    match kind {
      Some(k) => self.start(w, Job::Put(k, from, to), false),
      None => {
        let id = self.begin(w, None, false);
        work::shortcuts(&self.post, id, from, to);
      }
    }
    self.jobs.last().map(|j| j.id)
  }

  fn begin(&mut self, w: usize, job: Option<Job>, admin: bool) -> u64 {
    let id = self.id();
    let post = self.post.clone();
    let hooks = Hooks { window: self.wins[w].id, admin, stop: Default::default(), tell: std::sync::Arc::new(move |p| post.send(Msg::Progress(id, p))) };
    let pane = self.wins[w].book.pane().id;
    self.jobs.push(Running { id, window: self.wins[w].id, pane, job, hooks, at: Progress::default(), since: Instant::now(), rename: false, cut: None });
    id
  }

  pub fn start(&mut self, w: usize, job: Job, admin: bool) {
    if matches!(&job, Job::Put(_, l, _) | Job::Bin(l) | Job::Erase(l) if l.is_empty()) || matches!(&job, Job::Names(l) | Job::Restore(l) | Job::Clear(l) if l.is_empty()) {
      return;
    }
    self.wins[w].note = None;
    let moving: Vec<PathBuf> = match &job {
      Job::Put(Kind::Move, l, _) | Job::Bin(l) | Job::Erase(l) => l.clone(),
      Job::Rename(p, _) => vec![p.clone()],
      Job::Names(l) => l.iter().map(|p| p.0.clone()).collect(),
      Job::Undo(r) | Job::Redo(r) => r.touches(),
      _ => vec![],
    };
    if !moving.is_empty() {
      self.let_go(&moving);
    }
    self.peek_let_go_for(&job);
    let new = matches!(&job, Job::NewFolder(..)) || matches!(&job, Job::NewFile(.., what) if *what != fresh::What::Clip);
    let id = self.begin(w, Some(job.clone()), admin);
    if let Some(j) = self.jobs.last_mut() {
      j.rename = new;
      if self.live {
        work::job(&self.post, id, job, j.hooks.clone());
      }
    }
  }

  pub fn let_go(&mut self, moving: &[PathBuf]) {
    let gone: HashSet<String> = moving.iter().map(|m| store::key(m)).collect();
    self.wins.iter_mut().for_each(|w| w.book.every_mut(|p| {
      p.git.let_go(moving);
      if !matches!(p.place, Place::Search(_) | Place::Bin) && p.place.folder().ancestors().any(|a| gone.contains(&store::key(a))) {
        if let Some(x) = p.watch.take() {
          x.close();
        }
        p.stale = Some(Instant::now() + Duration::from_secs(3600));
      }
    }));
  }

  pub fn hold_again(&mut self) {
    if self.jobs.is_empty() {
      let soon = Instant::now() + SIDE;
      self.wins.iter_mut().for_each(|w| w.book.every_mut(|p| p.stale = p.stale.map(|s| s.min(soon))));
    }
  }

  pub fn pull_crumb(&mut self, w: usize, path: &Path) -> Option<Vec<PathBuf>> {
    let place = &self.wins[w].book.pane().place;
    let inner = place.archive().and_then(|f| path.strip_prefix(f).ok()).filter(|p| !p.as_os_str().is_empty());
    if let Some(inner) = inner.map(|p| p.to_string_lossy().into_owned()) {
      self.lend_these(w, Then::Drag, vec![inner]);
      return Some(vec![]);
    }
    if !matches!(place, Place::Folder(_) | Place::Archive { .. }) || path.parent().is_none() {
      return None;
    }
    let files = vec![path.to_path_buf()];
    self.let_go(&files);
    Some(files)
  }

  pub fn done(&mut self, id: u64, r: Report) {
    let Some(i) = self.jobs.iter().position(|j| j.id == id) else { return };
    let j = self.jobs.remove(i);
    let w = self.win(j.window).or(if self.wins.is_empty() { None } else { Some(0) });
    if let Some(job) = &j.job {
      self.history.done(job, &r);
    }
    self.lent_done(w, &j, &r);
    self.tags_follow(&j, &r);
    if j.cut.is_some_and(|n| n == unsafe { GetClipboardSequenceNumber() }) && r.misses.is_empty() && !r.stopped {
      clip::empty(HWND(j.window as _));
      self.cut.clear();
    }
    search::made(&r.made);
    let mut folders: Vec<PathBuf> = r.record.iter().flat_map(Record::folders).chain(r.made.iter().filter_map(|m| m.parent().map(Path::to_path_buf))).collect();
    if let Some(Job::Undo(x) | Job::Redo(x)) = &j.job {
      folders.extend(x.folders());
    }
    if let Some(Job::Erase(l)) = &j.job {
      folders.extend(l.iter().filter_map(|p| p.parent().map(Path::to_path_buf)));
    }
    folders.push(bin::MARKER.into());
    for x in 0..self.wins.len() {
      let ids: Vec<u64> = self.wins[x].book.every().filter(|p| p.watch.is_none() || p.stale.is_some() || folders.iter().any(|f| p.place.is(f))).map(|p| p.id).collect();
      for p in ids {
        let names: Vec<String> = r.made.iter().take(LISTED).filter(|m| p == j.pane && m.parent().is_some_and(|u| self.wins[x].book.panes().any(|q| q.id == p && (q.place.is(u) || matches!(q.place, Place::Tag { .. }))))).map(|m| paths::name(m)).collect();
        self.with(x, p, |a, p| {
          if !names.is_empty() {
            p.naming = j.rename;
            p.reveal = names;
          }
          a.load(p, None);
        });
      }
    }
    if let Some(w) = w {
      self.report(w, &j, &r);
    }
  }

  fn report(&mut self, w: usize, j: &Running, r: &Report) {
    let mut bad: Vec<_> = r.misses.iter().filter(|m| seen_as_bad(m.why)).collect();
    if self.in_use(w, j, r) {
      bad.retain(|m| m.why != Why::InUse);
      if bad.is_empty() {
        return;
      }
    }
    if let Some(first) = bad.first() {
      let verb = j.job.as_ref().map_or("made", Job::failed);
      let words = if bad.len() == 1 { format!("{} could not be {verb}. {}", paths::name(&first.path), first.why.words()) } else { format!("{} could not be {verb}. {}: {}", items(bad.len()), paths::name(&first.path), first.why.words()) };
      let act = if r.again.is_some() {
        self.again = r.again.clone();
        Some(("Try as administrator", Do::Admin))
      } else if matches!(j.job, Some(Job::Bin(_))) && first.why == Why::NoBin {
        self.again = Some(Job::Bin(bad.iter().filter(|m| m.why == Why::NoBin).map(|m| m.path.clone()).collect()));
        Some(("Delete for good", Do::ForGood))
      } else if first.why == Why::InUse && self.held.is_some() {
        Some(("Show what uses it", Do::Held(holders::Do::Show)))
      } else {
        None
      };
      if bad.len() > 1 && self.wins[w].over.is_none() && matches!(j.job, Some(Job::Names(_) | Job::Restore(_) | Job::Clear(_) | Job::Undo(Record::Names(_)))) {
        let list = bad.iter().take(LISTED).map(|m| (paths::name(&m.path), m.why.words())).collect();
        self.wins[w].over = Some(Over::Missed { title: format!("{} could not be {verb}", items(bad.len())), list, admin: r.again.is_some(), undo: r.record.is_some() && !matches!(j.job, Some(Job::Undo(_))) });
        return;
      }
      return self.wins[w].say(words, true, act);
    }
    if !r.stopped && self.archive_said(w, j, r) {
      return;
    }
    let undo = Some(("Undo", Do::Run(Cmd::Undo)));
    match (&j.job, &r.record) {
      (_, _) if r.stopped => self.wins[w].say("Stopped", false, r.record.as_ref().and(undo)),
      (Some(Job::Bin(l)), Some(_)) => self.wins[w].say(format!("{} moved to the Recycle Bin", if l.len() == 1 { paths::name(&l[0]) } else { items(l.len()) }), false, undo),
      (Some(Job::Names(_)), Some(Record::Names(g))) => self.wins[w].say(format!("{} renamed", items(names::count(g))), false, undo),
      (Some(Job::Restore(_)), Some(Record::Back(l, _))) => self.wins[w].say(format!("{} restored", if let [(p, _)] = l.as_slice() { paths::name(p) } else { items(l.len()) }), false, undo),
      (Some(Job::Clear(l)), _) => self.wins[w].say(format!("{} deleted for good", items(l.len())), false, None),
      (Some(Job::Undo(x @ Record::Back(..))), _) => self.wins[w].say(format!("Undone: {}", x.words()), false, None),
      (Some(Job::Undo(x)), _) => self.wins[w].say(format!("Undone: {}", x.words()), false, Some(("Do it again", Do::Run(Cmd::Redo)))),
      (Some(Job::Redo(x)), _) => self.wins[w].say(format!("Done again: {}", x.words()), false, undo),
      (Some(Job::NewFile(.., fresh::What::Clip)), _) if !r.made.is_empty() => self.pasted(w, &r.made[0]),
      (Some(Job::Erase(l)), _) => self.wins[w].say(format!("{} deleted for good", items(l.len())), false, None),
      _ => {}
    }
  }

  pub(super) fn ask_next(&mut self) -> bool {
    let mut any = false;
    for (job, clash, tell) in std::mem::take(&mut self.asks) {
      let w = self.jobs.iter().find(|j| j.id == job).map(|j| j.window).and_then(|id| self.win(id));
      let Some(w) = w else {
        let _ = tell.send(None);
        continue;
      };
      if matches!(self.wins[w].over, Some(Over::Clash { .. } | Over::Names(_) | Over::Clear { .. })) {
        self.asks.push((job, clash, tell));
        continue;
      }
      self.leave_field(w);
      self.wins[w].over = Some(Over::Clash { clash, every: false, tell });
      self.wants.push(Want::Front(self.wins[w].id));
      any = true;
    }
    any
  }
}
