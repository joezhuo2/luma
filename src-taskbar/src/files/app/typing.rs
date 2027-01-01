use super::*;

impl App {
  pub(super) fn rename(&mut self, w: usize) {
    let p = self.wins[w].book.pane();
    let Some(item) = p.picked_items().pop() else { return };
    self.rename_item(w, p.id, item);
  }

  pub(super) fn rename_item(&mut self, w: usize, id: u64, item: u32) {
    let extensions = self.set.extensions;
    let p = self.wins[w].book.pane();
    if p.id != id || item as usize >= p.list.len() {
      return;
    }
    let (name, folder) = (p.list.name(item as usize), p.list.all[item as usize].folder());
    let (stem, end) = paths::split(&name, folder);
    let (text, hidden) = if extensions { (name.as_str(), "") } else { (stem, end) };
    self.wins[w].start_typing(Field::Rename, text, false);
    let e = self.wins[w].edit(Field::Rename);
    (e.anchor, e.caret) = (0, stem.len());
    self.wins[w].rename = Some((id, item, hidden.into()));
  }

  pub fn finish_rename(&mut self, w: usize) -> bool {
    let Some((id, item, end)) = self.wins[w].rename.clone() else { return true };
    let name = format!("{}{end}", self.wins[w].text(Field::Rename).trim());
    let Some(p) = self.wins[w].book.panes().find(|p| p.id == id && (item as usize) < p.list.len()) else {
      self.wins[w].stop_typing();
      return true;
    };
    let old = p.list.name(item as usize);
    let path = p.path(item);
    if name == old {
      self.wins[w].stop_typing();
      return true;
    }
    if let Some(why) = paths::bad_name(&name) {
      self.wins[w].say(why, true, None);
      return false;
    }
    self.wins[w].stop_typing();
    self.start(w, Job::Rename(path, name), false);
    true
  }

  pub fn leave_field(&mut self, w: usize) {
    if self.wins[w].rename.is_some() && !self.finish_rename(w) {
      self.wins[w].note = None;
    }
    self.wins[w].stop_typing();
  }

  pub fn typed(&mut self, w: usize, f: Field) {
    let window = self.wins[w].id;
    let text = self.wins[w].text(f).to_string();
    match f {
      Field::Search => self.search_typed(w),
      Field::Filter => self.filter_typed(w),
      Field::Find | Field::Swap | Field::Before | Field::After | Field::Start => self.names_typed(w),
      Field::Address => {
        self.wins[w].found.pick = None;
        let here = self.wins[w].book.pane().place.here();
        if self.live {
          work::suggest(&self.post, window, text, here);
        }
      }
      Field::Jump if text.trim().chars().count() < 2 => {
        let low = text.trim().to_lowercase();
        let known = self.known.iter().chain(&self.clouds).map(|k| &k.path);
        let mut list: Vec<PathBuf> = vec![];
        for p in self.state.pins.iter().chain(&self.state.recent).chain(known) {
          if paths::name(p).to_lowercase().starts_with(&low) && !list.iter().any(|l| paths::same(l, p)) {
            list.push(p.clone());
          }
        }
        self.wins[w].found = Found { pick: (!list.is_empty()).then_some(0), text, list };
      }
      Field::Jump if self.live => work::find(&self.post, window, text),
      _ => {}
    }
  }

  fn typed_address(&mut self, w: usize, id: u64, text: &str) {
    if bin::is(Path::new(text.trim())) {
      return self.go(w, id, Place::Bin, None);
    }
    let here = self.wins[w].book.pane().place.here();
    work::typed(&self.post, self.wins[w].id, id, text.into(), here);
  }

  pub(super) fn typed_came(&mut self, w: usize, id: u64, here: PathBuf, what: Typed) {
    let window = self.wins[w].id;
    match what {
      Typed::Nothing => self.wins[w].stop_typing(),
      Typed::Folder(p) => self.go(w, id, self.place(p), None),
      Typed::File(p) if archive::kind(&paths::name(&p)).is_some() => self.go(w, id, self.place(p), None),
      Typed::File(p) => {
        self.wins[w].stop_typing();
        work::open(&self.post, window, id, vec![p], here);
      }
      Typed::Shell(s) => {
        self.wins[w].stop_typing();
        work::ask_shell(&self.post, window, move || if hand::explorer(&s) || hand::open(window, Path::new(&s), &here).is_ok() { Ok(()) } else { Err(format!("Windows does not know {s}")) });
      }
      Typed::Command(c) => {
        self.wins[w].stop_typing();
        work::ask_shell(&self.post, window, move || hand::run(window, &c, &here));
      }
    }
  }

  pub fn complete(&mut self, w: usize) {
    let win = &mut self.wins[w];
    if let Some(p) = win.found.list.get(win.found.pick.unwrap_or(0)).cloned() {
      win.edit(Field::Address).set(&format!("{}\\", p.to_string_lossy().trim_end_matches('\\')));
      self.typed(w, Field::Address);
    }
  }

  pub fn pick(&mut self, w: usize, by: i32) {
    let win = &mut self.wins[w];
    let (n, pick) = match &mut win.over {
      Some(Over::Menu { lines, pick, .. }) => (lines.len(), pick),
      _ => (win.found.list.len(), &mut win.found.pick),
    };
    if n > 0 {
      *pick = Some(match *pick {
        Some(p) => (p as i32 + by).rem_euclid(n as i32) as usize,
        None if by > 0 => 0,
        None => n - 1,
      });
    }
  }

  pub fn enter_key(&mut self, w: usize) {
    let id = self.wins[w].book.pane().id;
    let win = &self.wins[w];
    match (&win.over, win.typing) {
      (Some(Over::Menu { lines, pick, at }), _) => {
        if let Some(l) = pick.and_then(|p| lines.get(p)) {
          let (act, at) = (l.act.clone(), *at);
          self.act(w, act, at);
        }
      }
      (Some(Over::Erase(_)), _) => self.act(w, Do::EraseNow, (0.0, 0.0)),
      (Some(Over::Held(_)), _) => self.act(w, Do::Held(holders::Do::Again), (0.0, 0.0)),
      (Some(Over::Clash { .. }), _) => {}
      (Some(Over::Peek), _) => {
        self.back(w);
        self.open(w);
      }
      (Some(Over::Clear { .. }), _) => self.clear_now(w),
      (Some(Over::Names(_)), _) => self.names_act(w, names::Ask::Go),
      (Some(Over::Missed { .. }), _) => self.back(w),
      (_, Some(Field::Search | Field::Filter)) => self.into_list(w),
      (_, Some(Field::Rename)) => _ = self.finish_rename(w),
      (_, Some(Field::Name)) => self.act(w, Do::SaveSet, (0.0, 0.0)),
      (Some(Over::Tag(id)), _) => self.act(w, Do::TagSave(*id), (0.0, 0.0)),
      (_, Some(Field::Jump | Field::Address)) if win.found.pick.is_some() => {
        let p = win.found.pick.unwrap_or(0);
        self.act(w, Do::Found(p), (0.0, 0.0));
      }
      (_, Some(Field::Address)) => {
        let text = win.text(Field::Address).to_string();
        self.typed_address(w, id, &text);
      }
      _ => {}
    }
  }

  pub fn back(&mut self, w: usize) {
    self.wins[w].into = None;
    match self.wins[w].over.take() {
      Some(Over::Clash { tell, .. }) => _ = tell.send(None),
      Some(_) => {}
      None if self.escape_field(w) => return,
      None if self.wins[w].typing.is_some() => {}
      None if self.wins[w].note.is_some() => return self.wins[w].note = None,
      None if self.wins[w].book.pane().picked.len() > 0 => return self.wins[w].book.pane_mut().picked.clear(),
      None => return self.step_out(w),
    }
    self.wins[w].stop_typing();
  }

  pub fn letters(&mut self, w: usize, c: char) {
    let win = &mut self.wins[w];
    if let Some(Over::Menu { lines, at, .. }) = &win.over {
      let hit = lines.iter().find(|l| l.keys.chars().count() == 1 && l.keys.chars().next().is_some_and(|k| k.eq_ignore_ascii_case(&c)));
      if let Some((act, at)) = hit.map(|l| (l.act.clone(), *at)) {
        self.act(w, act, at);
      }
      return;
    }
    if win.over.is_some() || win.book.pane().fresh {
      return;
    }
    let old = win.letters.1.is_none_or(|t| t.elapsed() > Duration::from_millis(1000));
    if old {
      win.letters.0.clear();
    }
    if c == ' ' && win.letters.0.is_empty() {
      return;
    }
    win.letters.0.push(c);
    win.letters.1 = Some(Instant::now());
    let text = win.letters.0.clone();
    let p = win.book.pane_mut();
    if let Some(i) = p.find(&text) {
      p.only(i);
      p.show_focus();
    }
  }
}
