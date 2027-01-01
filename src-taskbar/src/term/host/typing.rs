use super::*;

impl Host {
  fn menu_by_key(&mut self, w: usize, s: usize) {
    let on = self.a.wins[w].pane();
    let Some(r) = self.place_of(w, on) else { return };
    self.a.act(w, Do::PaneMenu(on), (r.x + S24, r.y + S24));
    self.a.pick(w, 1);
    self.sheets[s].dirty = true;
  }

  fn shortcut(&mut self, w: usize, c: Chord) -> bool {
    let key = VIRTUAL_KEY(c.key);
    let on = self.a.wins[w].pane();
    let alt = self.a.pane(on).is_some_and(|p| p.mode().contains(TermMode::ALT_SCREEN));
    if key == VK_C && (c.ctrl, c.shift, c.alt) == (true, false, false) && self.a.copy(w) {
      if let Some(p) = self.a.pane_mut(on) {
        p.unselect();
      }
      return true;
    }
    let mut go = |d: Do| {
      self.a.act(w, d, (0.0, 0.0));
      true
    };
    match (c.ctrl, c.shift, c.alt) {
      (true, true, false) => match key {
        VK_T => go(Do::New(None)),
        VK_N => go(Do::Window(None)),
        VK_W => go(Do::ClosePane(on)),
        VK_F => go(Do::Find),
        VK_C => go(Do::Copy),
        VK_V => go(Do::Paste),
        VK_A => go(Do::All),
        VK_TAB => {
          self.a.step(w, true);
          true
        }
        VK_OEM_PLUS | VK_ADD => go(Do::Zoom(1)),
        _ => false,
      },
      (true, false, false) => match key {
        VK_TAB => {
          self.a.step(w, false);
          true
        }
        VK_V => go(Do::Paste),
        VK_OEM_PLUS | VK_ADD => go(Do::Zoom(1)),
        VK_OEM_MINUS | VK_SUBTRACT => go(Do::Zoom(-1)),
        VK_0 | VK_NUMPAD0 => go(Do::Zoom(0)),
        VK_UP | VK_DOWN if !alt => self.a.pane_mut(on).is_some_and(|p| p.jump(key == VK_DOWN)),
        VK_SPACE if self.a.pane(on).is_some_and(|p| p.typed().is_some()) => {
          self.a.suggest(on, true);
          true
        }
        _ if (VK_1.0..=VK_9.0).contains(&c.key) => {
          self.a.nth(w, (c.key - VK_1.0) as usize);
          true
        }
        _ => false,
      },
      (false, true, false) => {
        let roll = match key {
          VK_INSERT => return go(Do::Paste),
          VK_PRIOR => Roll::PageUp,
          VK_NEXT => Roll::PageDown,
          VK_HOME => Roll::Top,
          VK_END => Roll::Bottom,
          _ => return false,
        };
        if alt {
          return false;
        }
        if let Some(p) = self.a.pane_mut(on) {
          p.scroll(roll);
        }
        true
      }
      (false, true, true) => match key {
        VK_OEM_PLUS | VK_ADD => go(Do::Split(false)),
        VK_OEM_MINUS | VK_SUBTRACT => go(Do::Split(true)),
        _ => false,
      },
      (false, false, true) if self.a.wins[w].places.len() > 1 => {
        let z = match key {
          VK_LEFT => Zone::Left,
          VK_RIGHT => Zone::Right,
          VK_UP => Zone::Up,
          VK_DOWN => Zone::Down,
          _ => return false,
        };
        self.a.toward(w, z);
        true
      }
      _ => false,
    }
  }

  fn over_key(&mut self, id: isize, w: usize, s: usize, c: Chord) {
    let m = &self.sheets[s].memory;
    let on = m.focus.as_ref().filter(|_| m.show_focus).and_then(|k| m.hits.iter().find(|h| h.key == *k)).cloned();
    match VIRTUAL_KEY(c.key) {
      VK_ESCAPE => self.do_act(id, Do::Shut, ""),
      VK_TAB => {
        step_focus(&mut self.sheets[s].memory, true, c.shift);
        uia::focus_moved(self.sheets[s].w);
      }
      VK_UP | VK_DOWN => {
        self.a.pick(w, if c.key == VK_UP.0 { -1 } else { 1 });
        if let Some(Over::Menu { lines, pick: Some(p), .. }) = &self.a.wins[w].over {
          let y = view::picked(lines, *p);
          if let Some(x) = self.sheets[s].memory.scrolls.get_mut("w/menu-list") {
            x.to = x.to.min(y).max(y + BUTTON - x.view);
          }
        }
      }
      VK_RETURN | VK_SPACE => match on {
        Some(Hit { act: Act::Term(d), key, .. }) => self.do_act(id, d, &key),
        _ => {
          if let Some(d) = self.a.enter(w) {
            self.do_act(id, d, "");
          }
        }
      },
      _ => {}
    }
  }

  pub(super) fn on_key(&mut self, id: isize, c: Chord) -> bool {
    let Some((w, s)) = self.at(id) else { return true };
    self.awake(s);
    let key = VIRTUAL_KEY(c.key);
    if self.a.wins[w].over.is_some() {
      self.over_key(id, w, s, c);
      return true;
    }
    if self.a.wins[w].find.as_ref().is_some_and(|f| f.typing) {
      match key {
        VK_ESCAPE => self.a.wins[w].find = None,
        VK_RETURN => self.a.look_for(w, !c.shift, false),
        _ if c.ctrl && c.shift || c.ctrl && key == VK_TAB => return self.shortcut(w, c),
        _ => {
          let window = self.sheets[s].w;
          let Some(f) = self.a.wins[w].find.as_mut() else { return true };
          if edit_key(window, &mut f.edit, key, c.ctrl, c.shift) {
            self.a.look_for(w, true, true);
          }
          return c.ctrl && !c.alt;
        }
      }
      return true;
    }
    if key == VK_APPS || key == VK_F10 && c.shift {
      self.menu_by_key(w, s);
      return true;
    }
    let on = self.a.wins[w].pane();
    let bare = !c.ctrl && !c.alt && !c.shift;
    if let Some(p) = self.a.pane_mut(on).filter(|p| bare && p.pick.is_some()) {
      let k = p.pick.as_mut().unwrap();
      match key {
        VK_TAB => {
          let i = k.on.unwrap_or(0);
          p.accept(i);
          return true;
        }
        VK_RETURN if k.on.is_some() => {
          let i = k.on.unwrap();
          p.accept(i);
          return true;
        }
        VK_DOWN => {
          k.on = Some(k.on.map_or(0, |i| (i + 1) % k.items.len()));
          return true;
        }
        VK_UP if k.on.is_some() => {
          k.on = k.on.and_then(|i| i.checked_sub(1));
          return true;
        }
        VK_ESCAPE => {
          p.pick = None;
          return true;
        }
        _ => {}
      }
    }
    if self.shortcut(w, c) {
      self.all_dirty();
      return true;
    }
    if key == VK_ESCAPE && self.a.wins[w].find.take().is_some() {
      return true;
    }
    let Some(p) = self.a.pane_mut(on) else { return true };
    if p.left.is_some() {
      if key == VK_RETURN {
        self.a.act(w, Do::Again(on), (0.0, 0.0));
      }
      return true;
    }
    if key == VK_RETURN && bare {
      p.enter();
      return true;
    }
    match keys::encode(c, p.mode().contains(TermMode::APP_CURSOR), !p.shell.unix()) {
      Some(t) => {
        p.press(t);
        true
      }
      None => false,
    }
  }

  pub(super) fn on_char(&mut self, id: isize, c: char, alt: bool) {
    if std::mem::take(&mut self.eat) {
      return;
    }
    let Some((w, s)) = self.at(id) else { return };
    if self.a.wins[w].over.is_some() {
      return;
    }
    self.awake(s);
    if let Some(f) = self.a.wins[w].find.as_mut().filter(|f| f.typing) {
      if !c.is_control() && !alt {
        f.edit.insert(&c.to_string());
        self.a.look_for(w, true, true);
      }
      return;
    }
    let on = self.a.wins[w].pane();
    if let Some(p) = self.a.pane_mut(on).filter(|p| p.left.is_none()) {
      p.press(if alt { format!("\x1b{c}") } else { c.to_string() });
    }
  }
}
