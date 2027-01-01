use super::*;

impl Host {
  pub(super) fn on_key(&mut self, id: isize, c: Chord) {
    let Some((w, s)) = self.at(id) else { return };
    self.awake(s);
    let key = VIRTUAL_KEY(c.key);
    if key == VK_ESCAPE && matches!(self.a.wins[w].shift, Some(Shift::Tab(_))) {
      self.drop_shift(w);
      let _ = unsafe { ReleaseCapture() };
      return;
    }
    let typing = self.a.wins[w].typing;
    let over = self.a.wins[w].over.is_some();
    if typing.is_none() && self.peek_key(w, s, c) {
      return;
    }
    match key {
      VK_ESCAPE => {
        self.sheets[s].memory.show_focus = false;
        self.sheets[s].memory.focus = None;
        return self.a.back(w);
      }
      VK_TAB if !c.ctrl => {
        if typing == Some(Field::Address) && !self.a.wins[w].found.list.is_empty() {
          return self.a.complete(w);
        }
        if typing == Some(Field::Rename) {
          self.a.finish_rename(w);
          return;
        }
        return self.tab_focus(w, s, c.shift);
      }
      VK_RETURN if !c.ctrl && !c.alt => {
        let m = &self.sheets[s].memory;
        let on = m.focus.as_ref().filter(|_| m.show_focus && typing.is_none()).and_then(|k| m.hits.iter().find(|h| h.key == *k)).map(|h| (h.act.clone(), h.key.clone()));
        if let Some((act, key)) = on {
          return self.do_act(id, act, &key);
        }
        if typing.is_some() || over {
          return self.a.enter_key(w);
        }
      }
      VK_SPACE if typing.is_none() && !c.ctrl => {
        let m = &self.sheets[s].memory;
        let on = m.focus.as_ref().filter(|_| m.show_focus).and_then(|k| m.hits.iter().find(|h| h.key == *k)).map(|h| (h.act.clone(), h.key.clone()));
        if let Some((act, key)) = on {
          return self.do_act(id, act, &key);
        }
      }
      VK_DOWN if !over && matches!(typing, Some(Field::Search | Field::Filter)) => return self.a.into_list(w),
      VK_UP | VK_DOWN if over || matches!(typing, Some(Field::Address | Field::Jump)) => {
        self.a.pick(w, if key == VK_UP { -1 } else { 1 });
        if let Some((list, y, tall)) = views::over::picked(&self.a.wins[w]) {
          if let Some(x) = self.sheets[s].memory.scrolls.get_mut(list) {
            x.to = x.to.min(y).max(y + tall - x.view);
          }
        }
        return;
      }
      _ => {}
    }
    if let Some(f) = typing {
      let app = c.ctrl && matches!(key, VK_T | VK_W | VK_TAB | VK_N | VK_L | VK_P | VK_F) || c.alt || matches!(key, VK_F3 | VK_F5 | VK_F6);
      if !app {
        if edit_key(self.sheets[s].w, self.a.wins[w].edit(f), key, c.ctrl, c.shift) {
          self.a.typed(w, f);
        }
        return;
      }
    }
    if over && !matches!(self.a.wins[w].over, Some(Over::Jump)) {
      return;
    }
    if typing.is_none() && self.steer(w, c) {
      let m = &mut self.sheets[s].memory;
      (m.focus, m.show_focus) = (None, false);
      return uia::focus_moved(self.sheets[s].w);
    }
    if key == VK_APPS || key == VK_F10 && c.shift {
      return self.menu_by_key(w, s);
    }
    if key == VK_OEM_2 && !c.ctrl && !c.alt {
      return;
    }
    if c.ctrl && !c.alt && !c.shift && (VK_1.0..=VK_9.0).contains(&c.key) {
      let i = (c.key - VK_1.0) as usize;
      let n = self.a.wins[w].book.tabs.len();
      return self.a.act(w, Do::Tab(if i == 8 { n - 1 } else { i.min(n - 1) }), (0.0, 0.0));
    }
    if let Some(cmd) = act::pressed(c) {
      self.a.run(w, cmd);
    }
  }

  fn peek_key(&mut self, w: usize, s: usize, c: Chord) -> bool {
    let key = VIRTUAL_KEY(c.key);
    let m = &mut self.sheets[s].memory;
    let on = m.focus.as_ref().filter(|_| m.show_focus).and_then(|k| m.hits.iter().find(|h| h.key == *k)).map(|h| h.act.clone());
    let win = &mut self.a.wins[w];
    if let (Some(Act::Files(Do::Grab(Shift::Pull(p)))), VK_LEFT | VK_RIGHT) = (&on, key) {
      win.peek.nudge(*p, if key == VK_LEFT { -1.0 } else { 1.0 });
      return true;
    }
    if c.ctrl && key == VK_C && !c.shift && !c.alt {
      if let Some(t) = win.peek.marked() {
        if !crate::sys::clip::write_text(hwnd(win.id), &t) {
          win.say("The clipboard is busy. Try again", true, None);
        }
        return true;
      }
    }
    if key == VK_SPACE && win.over.is_none() && !c.ctrl && win.typing_ahead() {
      return true;
    }
    if !matches!(win.over, Some(Over::Peek)) || matches!(key, VK_ESCAPE | VK_TAB | VK_RETURN) || on.is_some() && key == VK_SPACE {
      return false;
    }
    let grid = win.book.pane().look.view == crate::files::look::View::Grid;
    match key {
      VK_SPACE => self.a.back(w),
      _ if win.peek.page_key(m, key) => {}
      VK_LEFT if !grid => _ = self.steer(w, Chord { key: VK_UP.0, ctrl: false, shift: false, alt: false }),
      VK_RIGHT if !grid => _ = self.steer(w, Chord { key: VK_DOWN.0, ctrl: false, shift: false, alt: false }),
      VK_UP | VK_DOWN | VK_LEFT | VK_RIGHT | VK_PRIOR | VK_NEXT | VK_HOME | VK_END => _ = self.steer(w, Chord { ctrl: false, shift: false, alt: false, ..c }),
      _ => {}
    }
    true
  }

  fn menu_by_key(&mut self, w: usize, s: usize) {
    let p = self.a.wins[w].book.pane();
    let k = p.focus.filter(|f| p.picked.has(*f)).map(|f| format!("w/r{}:{f}", p.id));
    let at = k.and_then(|k| self.sheets[s].memory.hits.iter().find(|h| h.key == k)).map_or((p.body.x + S24, p.body.y + S24), |h| (h.at.x + S32, h.at.b()));
    self.a.menu(w, at);
    self.a.pick(w, 1);
  }

  fn steer(&mut self, w: usize, c: Chord) -> bool {
    if c.alt {
      return false;
    }
    let p = self.a.wins[w].book.pane_mut();
    let grid = p.look.view == crate::files::look::View::Grid;
    let cols = p.look.view == crate::files::look::View::Columns && !c.ctrl && !c.shift;
    let step = match VIRTUAL_KEY(c.key) {
      VK_LEFT if cols => {
        self.a.run(w, Cmd::Up);
        return true;
      }
      VK_RIGHT if cols && p.picked.len() > 0 => {
        self.a.cols_in(w);
        return true;
      }
      VK_RIGHT if cols => Step::Down,
      VK_UP => Step::Up,
      VK_DOWN => Step::Down,
      VK_LEFT if grid => Step::Left,
      VK_RIGHT if grid => Step::Right,
      VK_PRIOR if !c.ctrl => Step::PageUp,
      VK_NEXT if !c.ctrl => Step::PageDown,
      VK_HOME => Step::First,
      VK_END => Step::Last,
      VK_SPACE if c.ctrl => {
        if let Some(f) = p.focus.filter(|_| !p.fresh) {
          let on = !p.picked.has(f);
          p.picked.set(f, on);
          p.anchor = Some(f);
        }
        return true;
      }
      _ => return false,
    };
    if p.fresh || p.sorted.rows.is_empty() {
      return true;
    }
    let now = p.focus.and_then(|f| p.row_of(f));
    let to = match now {
      Some(n) => p.flow.go(n, step, p.body.h as f64),
      None => if step == Step::Last { p.sorted.rows.len() - 1 } else { 0 },
    };
    let item = p.sorted.rows[to];
    match (c.shift, c.ctrl) {
      (true, _) => p.reach(item, c.ctrl),
      (_, true) => p.focus = Some(item),
      _ => p.only(item),
    }
    p.show_focus();
    true
  }

  fn tab_focus(&mut self, w: usize, s: usize, back: bool) {
    let over = self.a.wins[w].over.is_some();
    self.a.wins[w].typing = match step_focus(&mut self.sheets[s].memory, over, back) {
      Some(Act::Edit(crate::act::Field::Files(f))) => Some(f),
      _ => None,
    };
    uia::focus_moved(self.sheets[s].w);
  }

  pub(super) fn on_char(&mut self, id: isize, c: char) {
    let Some((w, s)) = self.at(id) else { return };
    let (ctrl, _, alt) = mods();
    if ctrl != alt {
      return;
    }
    self.awake(s);
    if let Some(f) = self.a.wins[w].typing {
      self.a.wins[w].edit(f).insert(&c.to_string());
      return self.a.typed(w, f);
    }
    if c == '/' && self.a.wins[w].over.is_none() {
      return self.a.run(w, Cmd::Jump);
    }
    self.a.letters(w, c);
  }

  pub(super) fn on_side(&mut self, w: usize, s: usize, at: (f32, f32), files: &[PathBuf], hit: Option<&crate::ui::Hit>, drop: bool) -> Option<How> {
    let m = &mut self.sheets[s].memory;
    let bar = m.hits.iter().find(|h| h.on && h.key == "w/side-edge").map(|h| h.at).filter(|r| at.0 < r.r() && (r.y..r.b()).contains(&at.1));
    if let Some((r, side)) = bar.zip(m.scrolls.get_mut("w/side")) {
      let by = if at.1 < r.y + S16 { -10.0 } else if at.1 > r.b() - S16 { 10.0 } else { 0.0 };
      if by != 0.0 {
        side.to += by;
        self.sheets[s].dirty = true;
      }
    }
    if self.carried.as_ref().is_none_or(|c| c.0 != files) {
      let binned = |f: &Path| f.components().any(|c| c.as_os_str().eq_ignore_ascii_case("$RECYCLE.BIN"));
      self.carried = Some((files.to_vec(), !files.is_empty() && files.iter().all(|f| !archive::is_lent(f) && !binned(f) && f.is_dir())));
    }
    let folders = self.carried.as_ref().is_some_and(|c| c.1);
    let spot = bar.filter(|_| folders).and_then(|_| super::views::side::pin_spot(&self.a.state.pins, hit, at.1));
    let new = spot.filter(|_| !drop).map(|i| crate::files::app::Pinning { name: crate::files::app::folders_name(files), at: i });
    if self.a.wins[w].pinning != new {
      self.a.wins[w].pinning = new;
      self.sheets[s].dirty = true;
    }
    let i = spot?;
    self.a.wins[w].drop = None;
    self.hover_tab = None;
    self.sheets[s].hover(None);
    if drop {
      self.sheets[s].memory.anims.jump(&format!("w/{}", super::views::side::gap_key(i)), 0.0);
      self.a.pin_at(w, files, i);
      self.sheets[s].dirty = true;
    }
    Some(How::Link)
  }
}
