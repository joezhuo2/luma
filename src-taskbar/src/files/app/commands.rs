use super::*;

impl App {
  pub fn act(&mut self, w: usize, d: Do, at: (f32, f32)) {
    if !matches!(d, Do::Run(_) | Do::Menu(menu::Do::Wait)) {
      self.wins[w].into = None;
    }
    let was = if let Some(Over::Menu { at, .. }) = &self.wins[w].over { Some(*at) } else { None };
    if was.is_some() && !matches!(d, Do::Menu(menu::Do::Wait)) {
      self.wins[w].over = None;
    }
    if matches!(d, Do::Run(_) | Do::Admin) && matches!(self.wins[w].over, Some(Over::Missed { .. })) {
      self.wins[w].over = None;
    }
    let active = self.wins[w].book.pane().id;
    match d {
      Do::Run(Cmd::Tags) => self.tag_menu(w, at),
      d @ (Do::TagIt(_) | Do::TagMenu(_) | Do::TagName(_) | Do::TagSave(_) | Do::TagClean(_)) => self.tag_act(w, d, at),
      Do::Run(c) => return self.run(w, c),
      Do::Peek(t) => self.wins[w].peek.tap(t),
      Do::Tab(i) => {
        self.leave_field(w);
        let b = &mut self.wins[w].book;
        b.on = i.min(b.tabs.len() - 1);
        self.changed();
      }
      Do::CloseTab(i) => self.close_tab(w, i),
      Do::TabMenu(i) => {
        let lines = vec![line('\u{E711}', "Close tab", Do::CloseTab(i)), line('\u{E8A9}', "Close the other tabs", Do::OnlyTab(i)), line('\u{E7A7}', "Open the closed tab again", Do::Run(Cmd::ReopenTab)), Line { gap: true, ..line('\u{E74E}', "Save these tabs", Do::Run(Cmd::SaveTabs)) }];
        self.wins[w].over = Some(Over::Menu { at, lines, pick: None });
      }
      Do::OnlyTab(i) => {
        for n in (0..self.wins[w].book.tabs.len()).rev().filter(|n| *n != i) {
          self.wins[w].book.close(n);
        }
        self.changed();
      }
      Do::Go(p) => self.go(w, active, self.place(p), None),
      Do::GoNew(p) => self.new_tab(w, p),
      Do::Reveal(p) => {
        if let Some(up) = p.parent() {
          self.go(w, active, self.place(up.into()), Some(paths::name(&p)));
        }
      }
      Do::Other(p) => {
        let window = self.wins[w].id;
        work::ask_shell(&self.post, window, move || hand::open_with(window, &p));
      }
      Do::ExtractAll => self.zip(w, true),
      Do::Pane(id) => self.wins[w].book.focus(id),
      Do::Row(id, _) | Do::Ground(id) => self.wins[w].book.focus(id),
      Do::RowMenu(id, item) => {
        let id = self.cols_step(w, id, Some(item));
        let b = &mut self.wins[w].book;
        b.focus(id);
        let p = b.pane_mut();
        if !p.picked.has(item) {
          p.only(item);
        }
        self.wins[w].into = Some(self.wins[w].book.pane().path(item)).filter(|_| self.seen(w).folders == 1);
        self.menu(w, at);
      }
      Do::GroundMenu(id) => {
        let id = self.cols_step(w, id, None);
        let b = &mut self.wins[w].book;
        b.focus(id);
        b.pane_mut().picked.clear();
        self.menu(w, at);
      }
      Do::Sort(id, by) => {
        self.wins[w].book.focus(id);
        self.wins[w].book.pane_mut().look.sort(by);
        self.keep_look(w);
        self.resort(w, id);
      }
      Do::Group(g) => {
        self.wins[w].book.pane_mut().look.group = g;
        self.keep_look(w);
        self.resort(w, active);
      }
      Do::View(v) => {
        self.wins[w].book.pane_mut().look.view = v;
        self.keep_look(w);
      }
      Do::Menu(m) => self.menu_act(w, m, was.unwrap_or(at)),
      Do::Held(d) => self.held_act(w, d),
      Do::Views => self.wins[w].over = Some(Over::Menu { at: was.unwrap_or(at), lines: self.views(w), pick: None }),
      Do::Sets => self.wins[w].over = Some(Over::Menu { at, lines: self.sets(), pick: None }),
      Do::OpenSet(i) => {
        if let Some(s) = self.state.sets.get(i) {
          self.wants.push(Want::Window(KeptWindow { tabs: s.tabs.clone(), ..Default::default() }));
        }
      }
      Do::DropSet(i) => {
        if i < self.state.sets.len() {
          self.state.sets.remove(i);
          self.changed();
        }
      }
      Do::SaveSet => {
        let name = self.wins[w].text(Field::Name).trim().to_string();
        if name.is_empty() {
          return self.wins[w].say("Give the tabs a name first", true, None);
        }
        let tabs = self.wins[w].book.kept().tabs;
        self.state.sets.retain(|s| s.name.to_lowercase() != name.to_lowercase());
        self.state.sets.push(store::Set { name: name.clone(), tabs });
        self.changed();
        self.wins[w].stop_typing();
        self.wins[w].say(format!("Saved as {name}. Open it again from the arrow beside the tabs"), false, None);
      }
      Do::SideMenu(p, pinned) => {
        let mut lines = vec![line('\u{E8E5}', "Open", Do::Go(p.clone())), line('\u{E8A7}', "Open in a new tab", Do::GoNew(p.clone()))];
        if bin::is(&p) {
          self.wins[w].over = Some(Over::Menu { at, lines, pick: None });
          return;
        }
        if luna::here(self.live).bar {
          lines.push(line(action(Cmd::Space).icon, action(Cmd::Space).name, Do::Menu(menu::Do::Space(p.clone()))));
        }
        lines.push(Line { gap: true, ..if pinned { line('\u{E77A}', "Unpin from the sidebar", Do::Unpin(p)) } else { line('\u{E718}', "Pin to the sidebar", Do::PinIt(p)) } });
        self.wins[w].over = Some(Over::Menu { at, lines, pick: None });
      }
      Do::Unfold(p) => {
        let k = store::key(&p);
        if !self.wins[w].open.remove(&k) {
          if self.live {
            work::kids(&self.post, p);
          }
          self.wins[w].open.insert(k);
        }
      }
      Do::PinIt(p) => self.pin(w, p),
      Do::Unpin(p) => {
        self.state.pins.retain(|x| !paths::same(x, &p));
        if self.known.iter().any(|k| paths::same(&k.path, &p)) && !self.state.off.iter().any(|x| paths::same(x, &p)) {
          self.state.off.push(p);
        }
        self.changed();
      }
      Do::Eject(root) => {
        self.peek_let_go_drive(&root);
        for x in 0..self.wins.len() {
          let on: Vec<u64> = self.wins[x].book.panes().filter(|p| crate::files::drives::drive_of(p.place.folder()).as_deref() == Some(root.as_str())).map(|p| p.id).collect();
          let home = Place::Folder(paths::home());
          on.into_iter().for_each(|id| self.go(x, id, home.clone(), None));
        }
        let say = format!("{} is still in use. Close what uses it and try again", root.trim_end_matches('\\'));
        work::ask_shell(&self.post, self.wins[w].id, move || if crate::files::drives::eject(&root) { Ok(()) } else { Err(say) });
      }
      Do::Suggest(i) => {
        if let Some(p) = self.wins[w].found.list.get(i).cloned() {
          self.go(w, active, self.place(p), None);
        }
      }
      Do::Found(i) => {
        if let Some(p) = self.wins[w].found.list.get(i).cloned() {
          self.go(w, active, self.place(p), None);
        }
      }
      Do::Every => {
        if let Some(Over::Clash { every, .. }) = &mut self.wins[w].over {
          *every = !*every;
        }
      }
      Do::Answer(c) => {
        if let Some(Over::Clash { every, tell, .. }) = self.wins[w].over.take() {
          let _ = tell.send(Some((c, every)));
        }
      }
      Do::EraseNow => {
        if let Some(Over::Erase(l)) = self.wins[w].over.take() {
          self.start(w, Job::Erase(l), false);
        }
      }
      Do::ClearNow => self.clear_now(w),
      Do::Sift(id, a) => self.sift(w, id, a, at),
      Do::Search(a) => self.search_act(w, a),
      Do::Names(a) => self.names_act(w, a),
      Do::StopWeighing(id) => self.stop_weighing(|x| x.id == id),
      Do::Shut => self.back(w),
      Do::Stop(id) => {
        if let Some(j) = self.jobs.iter().find(|j| j.id == id) {
          j.hooks.stop.store(true, Ordering::Relaxed);
        }
      }
      Do::Admin => {
        self.wins[w].note = None;
        if let Some(j) = self.again.take() {
          self.start(w, j, true);
        }
      }
      Do::ForGood => {
        self.wins[w].note = None;
        if let Some(Job::Bin(l)) = self.again.take() {
          self.wins[w].over = Some(Over::Erase(l));
        }
      }
      Do::LookAsAdmin(id) => {
        let window = self.wins[w].id;
        self.with(w, id, |a, p| a.enter(p, Some(window)));
      }
      Do::Grab(s) => self.wins[w].shift = Some(s),
      Do::Quiet => self.wins[w].note = None,
      Do::Minimize => self.wants.push(Want::Minimize(self.wins[w].id)),
      Do::Maximize => self.wants.push(Want::Maximize(self.wins[w].id)),
      Do::Close => self.wants.push(Want::Close(self.wins[w].id)),
    }
  }

  pub fn run(&mut self, w: usize, c: Cmd) {
    let into = self.wins[w].into.take();
    let id = self.wins[w].book.pane().id;
    let here = self.wins[w].book.pane().place.folder().to_path_buf();
    let window = self.wins[w].id;
    let seen = self.seen(w);
    if self.closed(w, c, &seen) || self.no_folder(w, c, seen.picked == 1 && seen.folders == 1, into.is_some()) {
      return;
    }
    let onto = c == Cmd::Paste && into.is_some() && matches!(seen.place, Place::Tag { .. });
    if !onto && !seen.place.allows(c, seen.picked) {
      return self.refused(w, c);
    }
    if !(action(c).fits)(&seen) && !matches!(c, Cmd::Terminal | Cmd::Pin | Cmd::Explorer | Cmd::NewFolder) {
      if c == Cmd::Paste && !seen.can_paste {
        self.wins[w].say("There is nothing to paste. Copy files, text or a picture first", false, None);
      } else if c == Cmd::Paste {
        self.paste(w, here);
      }
      return;
    }
    let live = !self.wins[w].book.pane().fresh;
    match c {
      Cmd::Open => self.open(w),
      Cmd::NewTabHere => {
        let p = self.target(w);
        self.new_tab(w, p);
      }
      Cmd::NewWindowHere => {
        let p = self.target(w);
        self.wants.push(Want::Window(one(p)));
      }
      Cmd::OtherSide => {
        let p = self.target(w);
        self.beside(w, p);
      }
      Cmd::OpenWith if seen.place.archive().is_some() => self.lend(w, Then::OpenWith),
      Cmd::Zip => self.zip(w, false),
      Cmd::Tags => {
        let b = self.wins[w].book.pane().body;
        self.tag_menu(w, (b.x + 24.0, b.y + 24.0));
        self.pick(w, 1);
      }
      Cmd::OpenWith => {
        if let Some(p) = self.wins[w].book.pane().paths().pop() {
          work::ask_shell(&self.post, window, move || hand::open_with(window, &p));
        }
      }
      Cmd::Cut | Cmd::Copy => self.copy(w, c == Cmd::Cut),
      Cmd::Paste => self.paste(w, into.unwrap_or(here)),
      Cmd::CopyPath => {
        let l = self.wins[w].book.pane().paths();
        let l = if l.is_empty() { vec![here] } else { l };
        let text = l.iter().map(|p| p.to_string_lossy()).collect::<Vec<_>>().join("\r\n");
        let done = clip::write_text(HWND(window as _), &text);
        self.wins[w].say(if done { if l.len() == 1 { "Path copied" } else { "Paths copied" } } else { "The clipboard is busy. Try again" }, !done, None);
      }
      Cmd::Rename if seen.picked > 1 => self.rename_many(w),
      Cmd::Rename => self.rename(w),
      Cmd::Find => self.find_files(w),
      Cmd::Filter => self.filter(w),
      Cmd::ShowIn => self.show_in(w),
      Cmd::Weigh => self.weigh(w),
      Cmd::Restore => self.restore(w),
      Cmd::Empty => self.ask_clear(w, true),
      Cmd::Bin | Cmd::Erase if seen.place == Place::Bin => self.ask_clear(w, false),
      Cmd::Bin => {
        let l = self.wins[w].book.pane().paths();
        self.start(w, Job::Bin(l), false);
      }
      Cmd::Erase => {
        let l = self.wins[w].book.pane().paths();
        self.wins[w].over = Some(Over::Erase(l));
      }
      Cmd::NewFolder => self.start(w, Job::NewFolder(here, "New folder".into()), false),
      Cmd::New => self.act(w, Do::Menu(menu::Do::New), (0.0, 0.0)),
      Cmd::More => self.act(w, Do::Menu(menu::Do::Windows), (0.0, 0.0)),
      Cmd::Observatory => self.act(w, Do::Menu(menu::Do::Topics), (0.0, 0.0)),
      Cmd::Views => self.act(w, Do::Views, (0.0, 0.0)),
      Cmd::Convert | Cmd::Stash | Cmd::Vault | Cmd::Claude => luna::give(&self.post, window, c, self.wins[w].book.pane().paths()),
      Cmd::Space => {
        let p = into.unwrap_or_else(|| self.target(w));
        luna::give(&self.post, window, c, vec![p]);
      }
      Cmd::Terminal => {
        let p = into.unwrap_or_else(|| self.target(w));
        work::ask_shell(&self.post, window, move || hand::terminal(window, &p));
      }
      Cmd::Explorer => {
        let p = into.unwrap_or_else(|| self.target(w));
        work::ask_shell(&self.post, window, move || if hand::explorer(&p.to_string_lossy()) { Ok(()) } else { Err("File Explorer did not open".into()) });
      }
      Cmd::Pin => {
        let p = self.target(w);
        self.pin(w, p);
      }
      Cmd::Properties => {
        let l = self.wins[w].book.pane().paths();
        for p in if l.is_empty() { vec![here] } else { l }.into_iter().take(MANY) {
          work::properties(window, p);
        }
      }
      Cmd::Undo => match self.history.undo.pop() {
        Some(r) => self.start(w, Job::Undo(r), false),
        None => self.wins[w].say("There is nothing to undo", false, None),
      },
      Cmd::Redo => match self.history.redo.pop() {
        Some(r) => self.start(w, Job::Redo(r), false),
        None => self.wins[w].say("There is nothing to do again", false, None),
      },
      Cmd::SelectAll if live => {
        let p = self.wins[w].book.pane_mut();
        let rows = p.sorted.rows.clone();
        rows.iter().for_each(|r| p.picked.set(*r, true));
        p.focus = p.focus.or(rows.first().copied());
      }
      Cmd::Invert if live => self.wins[w].book.pane_mut().invert(),
      Cmd::SelectAll | Cmd::Invert => {}
      Cmd::SelectNone => self.wins[w].book.pane_mut().picked.clear(),
      Cmd::Refresh => {
        self.with(w, id, |a, p| {
          if matches!(p.got, Got::Failed(_)) {
            p.got = Got::Loading(Instant::now());
          }
          a.load(p, None);
          p.cols.all_mut().for_each(|c| a.load(c, None));
        });
        self.search_again(w);
        if self.live {
          work::drives_again(&self.post);
        }
      }
      Cmd::Back | Cmd::Forward => {
        self.leave_field(w);
        self.step(w, id, c == Cmd::Forward);
      }
      Cmd::Up => {
        let p = self.wins[w].book.pane();
        if let Some(up) = p.place.up() {
          let name = p.place.name();
          self.go(w, id, up, Some(name));
        }
      }
      Cmd::NewTab => self.new_tab(w, paths::home()),
      Cmd::CloseTab => self.close_tab(w, self.wins[w].book.on),
      Cmd::ReopenTab => match self.wins[w].book.closed.pop() {
        Some((i, t)) => {
          self.open_kept(w, &[t], usize::MAX);
          let b = &mut self.wins[w].book;
          let last = b.tabs.len() - 1;
          b.on = last;
          b.move_tab(last, i.min(last));
          b.on = i.min(last);
        }
        None => self.wins[w].say("No tab was closed in this window", false, None),
      },
      Cmd::NextTab | Cmd::PrevTab => {
        let b = &self.wins[w].book;
        let n = b.tabs.len();
        let to = (b.on + if c == Cmd::NextTab { 1 } else { n - 1 }) % n;
        self.act(w, Do::Tab(to), (0.0, 0.0));
      }
      Cmd::NewWindow => self.wants.push(Want::Window(one(here))),
      Cmd::CloseWindow => self.wants.push(Want::Close(window)),
      Cmd::Split => {
        let t = self.wins[w].book.tab_mut();
        if t.panes.len() > 1 {
          t.panes.remove(1 - t.on.min(1));
          t.on = 0;
          self.changed();
        } else {
          self.beside(w, here);
        }
      }
      Cmd::SwapSide => {
        let t = self.wins[w].book.tab_mut();
        t.on = (t.on + 1) % t.panes.len();
      }
      Cmd::Address => {
        self.leave_field(w);
        let text = if matches!(seen.place, Place::Tag { .. }) { String::new() } else { here.to_string_lossy().into_owned() };
        self.wins[w].start_typing(Field::Address, &text, true);
      }
      Cmd::Jump => {
        self.leave_field(w);
        self.wins[w].over = Some(Over::Jump);
        self.wins[w].start_typing(Field::Jump, "", false);
        self.typed(w, Field::Jump);
        if self.live {
          crate::sys::files::keep_fresh(&crate::config::cache_dir().join("files.list"));
        }
      }
      Cmd::Details => self.act(w, Do::View(View::Details), (0.0, 0.0)),
      Cmd::Grid => self.act(w, Do::View(View::Grid), (0.0, 0.0)),
      Cmd::Columns => self.act(w, Do::View(View::Columns), (0.0, 0.0)),
      Cmd::Hidden | Cmd::Extensions => {
        let (key, to) = if c == Cmd::Hidden { ("hidden", !self.set.hidden) } else { ("extensions", !self.set.extensions) };
        if c == Cmd::Hidden { self.set.hidden = to } else { self.set.extensions = to }
        if self.live && store::set(&self.dir, key, to).is_err() {
          self.wins[w].say("The setting could not be saved. Is the disk full?", true, None);
        }
        if c == Cmd::Hidden {
          self.resort_all();
        }
      }
      Cmd::SaveTabs => {
        self.leave_field(w);
        self.wins[w].over = Some(Over::Name);
        self.wins[w].start_typing(Field::Name, "", false);
      }
      Cmd::Side => {
        self.state.side_shown = !self.state.side_shown;
        self.changed();
      }
      Cmd::Peek => self.peek_over(w),
      Cmd::PeekPane => self.peek_pane(w),
    }
  }

  fn target(&mut self, w: usize) -> PathBuf {
    let s = self.seen(w);
    let p = self.wins[w].book.pane();
    if s.picked == 1 && s.folders == 1 { p.paths().pop().unwrap_or_default() } else { p.place.folder().into() }
  }
}
