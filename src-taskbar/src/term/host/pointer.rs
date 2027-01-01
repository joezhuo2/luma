use super::*;

impl Host {
  pub(super) fn cell_of(&self, w: usize, s: usize, pane: u64) -> Option<(f32, f32)> {
    let win = &self.a.wins[w];
    let r = win.places.iter().find(|p| p.0 == pane)?.1;
    Some(win.cell?.2.at(r, self.sheets[s].memory.mouse?))
  }

  pub(super) fn place_of(&self, w: usize, pane: u64) -> Option<Rect> {
    self.a.wins[w].places.iter().find(|p| p.0 == pane).map(|p| p.1)
  }

  fn reports(&self, pane: u64) -> bool {
    !mods().1 && self.a.pane(pane).is_some_and(|p| p.left.is_none() && p.mode().intersects(TermMode::MOUSE_MODE))
  }

  fn report(&mut self, w: usize, s: usize, pane: u64, button: u8, down: bool) {
    let Some(c) = self.cell_of(w, s, pane) else { return };
    let (_, _, alt) = mods();
    let ctrl = mods().0;
    if let Some(p) = self.a.pane(pane) {
      let at = ((c.0.max(0.0) as usize).min(p.cells.0 - 1), (c.1.max(0.0) as usize).min(p.cells.1 - 1));
      p.write(keys::mouse(button + 8 * alt as u8 + 16 * ctrl as u8, down, at, p.mode().contains(TermMode::SGR_MOUSE)));
      self.spot = Some(at);
    }
  }

  pub(super) fn on_move(&mut self, id: isize, px: (f32, f32)) {
    let Some((w, s)) = self.at(id) else { return };
    let k = self.sheets[s].scale;
    let at = (px.0 / k, px.1 / k);
    if self.sheets[s].memory.mouse == Some(at) {
      return;
    }
    self.sheets[s].memory.mouse = Some(at);
    if let Some((_, g)) = self.grab.filter(|g| g.0 == id) {
      return self.pulled(w, s, g, at);
    }
    if let Some((tab, from)) = self.pressed.as_ref().filter(|p| p.id == id && p.button == Button::Left).and_then(|p| Some((p.tab?, p.from))) {
      if (at.0 - from.0).abs().max((at.1 - from.1).abs()) > FAR {
        let key = format!("w/tab{tab}");
        let x = self.sheets[s].memory.hits.iter().find(|h| h.key == key).map_or(from.0, |h| h.at.x);
        let before = self.a.wins[w].tab().map(|t| t.id).filter(|t| *t != tab);
        self.a.act(w, Do::Tab(tab), at);
        (self.pressed, self.sheets[s].memory.down) = (None, None);
        let g = Grab::Tab(tab, from.0 - x, before);
        self.grab = Some((id, g));
        return self.pulled(w, s, g, at);
      }
    }
    let hit = self.sheets[s].under(at).cloned();
    let mut link = None;
    let mut cursor = IDC_ARROW;
    match hit.as_ref().map(|h| (&h.act, h.role)) {
      Some((_, Role::Field)) => cursor = IDC_IBEAM,
      Some((Act::Term(Do::Divider(d)), _)) => cursor = if self.a.wins[w].dividers.iter().any(|x| x.id == *d && x.down) { IDC_SIZENS } else { IDC_SIZEWE },
      Some((Act::Term(Do::Pane(p)), _)) => {
        let p = *p;
        let reports = self.reports(p);
        cursor = if reports { IDC_ARROW } else { IDC_IBEAM };
        if mods().0 {
          link = self.cell_of(w, s, p).and_then(|c| self.a.pane(p).and_then(|x| x.link(x.point(c.0, c.1).0))).map(|l| (p, l));
        }
        if link.is_some() {
          cursor = IDC_HAND;
        } else if reports && self.a.pane(p).is_some_and(|x| x.mode().contains(TermMode::MOUSE_MOTION)) {
          let spot = self.cell_of(w, s, p).map(|c| (c.0.max(0.0) as usize, c.1.max(0.0) as usize));
          if spot != self.spot {
            self.report(w, s, p, 35, true);
            self.spot = spot;
          }
        }
      }
      _ => {}
    }
    window::cursor(cursor);
    if self.a.wins[w].link != link {
      self.a.wins[w].link = link;
      self.sheets[s].dirty = true;
    }
    self.sheets[s].hover(hit.map(|h| h.key));
  }

  fn pulled(&mut self, w: usize, s: usize, g: Grab, at: (f32, f32)) {
    self.sheets[s].dirty = true;
    match g {
      Grab::Select(p) => {
        if let (Some(c), Some(x)) = (self.cell_of(w, s, p), self.a.pane_mut(p)) {
          let to = x.point(c.0, c.1);
          x.select_to(to);
        }
      }
      Grab::Report(p, b) => {
        let spot = self.cell_of(w, s, p).map(|c| (c.0.max(0.0) as usize, c.1.max(0.0) as usize));
        if spot != self.spot && self.a.pane(p).is_some_and(|x| x.mode().intersects(TermMode::MOUSE_DRAG | TermMode::MOUSE_MOTION)) {
          self.report(w, s, p, b + 32, true);
          self.spot = spot;
        }
      }
      Grab::Bar(p, on) => {
        let (Some(r), Some(x)) = (self.place_of(w, p), self.a.pane_mut(p)) else { return };
        let history = alacritty_terminal::grid::Dimensions::history_size(x.hold().term.grid());
        let t = view::thumb(r, x.cells.1, history, 0);
        x.scroll_part((at.1 - on - r.y) / (r.h - t.h).max(1.0));
      }
      Grab::Divider(d) => {
        let win = &mut self.a.wins[w];
        let Some(part) = win.dividers.iter().find(|x| x.id == d).map(|x| if x.down { (at.1 - x.whole.y) / x.whole.h.max(1.0) } else { (at.0 - x.whole.x) / x.whole.w.max(1.0) }) else { return };
        let on = win.on;
        win.tabs[on].root.pull(d, part);
      }
      Grab::Tab(tab, dx, before) => {
        let wide = self.sheets[s].area().0;
        let win = &mut self.a.wins[w];
        let Some(i) = win.tabs.iter().position(|t| t.id == tab) else { return };
        if at.1 <= TITLE_BAR + S16 || win.tabs.len() < 2 {
          (win.drop, win.on) = (None, i);
          let x = at.0 - dx;
          win.carried = Some((tab, x));
          let to = slot_at(x, wide, win.tabs.len(), i, view::KEEP);
          if to != i {
            let t = win.tabs.remove(i);
            win.tabs.insert(to, t);
            win.on = to;
          }
          return;
        }
        win.carried = None;
        win.on = before.and_then(|b| win.tabs.iter().position(|t| t.id == b)).unwrap_or(if i > 0 { i - 1 } else { 1 });
        let shown = win.tabs[win.on].root.panes();
        win.drop = win.places.iter().find(|p| p.1.has(at) && shown.contains(&p.0)).map(|p| (p.0, Zone::of(p.1, at)));
      }
    }
  }

  pub(super) fn on_down(&mut self, id: isize, b: Button, clicks: u32) {
    let Some((w, s)) = self.at(id) else { return };
    self.awake(s);
    let sheet = &mut self.sheets[s];
    sheet.drop_tip();
    sheet.memory.show_focus = false;
    let Some(at) = sheet.memory.mouse else { return };
    let hit = sheet.under(at).cloned();
    let key = hit.as_ref().map(|h| h.key.clone()).unwrap_or_default();
    if matches!(self.a.wins[w].over, Some(Over::Menu { .. })) && !key.starts_with("w/menu") {
      self.a.wins[w].over = None;
      if b == Button::Left {
        self.pressed = None;
        return;
      }
    }
    let field = matches!(hit.as_ref().map(|h| &h.act), Some(Act::Edit(Field::Term)));
    if let Some(f) = self.a.wins[w].find.as_mut().filter(|_| !key.starts_with("w/find")) {
      f.typing = field;
    }
    let Some(h) = hit else { return };
    self.sheets[s].memory.down = Some(h.key.clone());
    let tab = if let Act::Term(Do::Tab(t)) = h.act { Some(t) } else { None };
    self.pressed = Some(Press { id, key: h.key.clone(), from: at, button: b, tab });
    match h.act {
      Act::Term(Do::Pane(p)) => {
        self.a.focus(w, p);
        if let Some((_, l)) = self.a.wins[w].link.clone().filter(|l| b == Button::Left && l.0 == p && mods().0) {
          return self.a.open(w, &l);
        }
        if self.reports(p) {
          let n = b as u8;
          self.report(w, s, p, n, true);
          self.pressed = None;
          self.grab = Some((id, Grab::Report(p, n)));
          return;
        }
        if b != Button::Left {
          return;
        }
        let again = self.click.as_ref().filter(|c| (c.at.0 - at.0).abs() < 4.0 && (c.at.1 - at.1).abs() < 4.0 && c.when.elapsed() < Duration::from_millis(500)).map_or(0, |c| c.n);
        let n = if clicks == 2 { 2 } else { again % 3 + 1 };
        self.click = Some(Click { at, when: Instant::now(), n });
        let shift = mods().1;
        if let (Some(c), Some(x)) = (self.cell_of(w, s, p), self.a.pane_mut(p)) {
          let spot = x.point(c.0, c.1);
          if shift && x.selected().is_some() {
            x.select_to(spot);
          } else {
            x.select([SelectionType::Simple, SelectionType::Semantic, SelectionType::Lines][n as usize - 1], spot);
          }
        }
        self.pressed = None;
        self.grab = Some((id, Grab::Select(p)));
      }
      Act::Term(Do::Bar(p)) if b == Button::Left => {
        let Some((r, x)) = self.place_of(w, p).zip(self.a.pane(p)) else { return };
        let (offset, history) = {
          let h = x.hold();
          (h.term.grid().display_offset(), alacritty_terminal::grid::Dimensions::history_size(h.term.grid()))
        };
        let t = view::thumb(r, x.cells.1, history, offset);
        let on = if t.has((t.x, at.1)) { at.1 - t.y } else { t.h / 2.0 };
        let g = Grab::Bar(p, on);
        self.grab = Some((id, g));
        self.pulled(w, s, g, at);
      }
      Act::Term(Do::Divider(d)) if b == Button::Left => self.grab = Some((id, Grab::Divider(d))),
      Act::Edit(Field::Term) if b == Button::Left => {
        let (Some(gpu), Some(f)) = (&self.gpu, self.a.wins[w].find.as_mut()) else { return };
        f.typing = true;
        if clicks == 2 {
          return f.edit.all();
        }
        let start = h.at.x + S12 + 22.0;
        let width = h.at.r() - S12 - start;
        let (full, before) = (gpu.width(&f.edit.text, BODY), gpu.width(&f.edit.text[..f.edit.caret], BODY));
        let shift = if full <= width { 0.0 } else { (before - width * 0.8).clamp(0.0, full - width + 2.0) };
        let n = gpu.hit_text(&f.edit.text, BODY, at.0 - start + shift);
        f.edit.put(n, mods().1);
      }
      _ => {}
    }
  }

  pub(super) fn on_up(&mut self, id: isize, b: Button) {
    let Some((w, s)) = self.at(id) else { return };
    self.sheets[s].memory.down = None;
    self.sheets[s].dirty = true;
    let pressed = self.pressed.take();
    if let Some((_, g)) = self.grab.take_if(|g| g.0 == id) {
      let win = &mut self.a.wins[w];
      win.carried = None;
      let drop = win.drop.take();
      match g {
        Grab::Tab(tab, ..) => match drop {
          Some((p, z)) => self.a.merge(w, tab, p, z),
          None => self.a.act(w, Do::Tab(tab), (0.0, 0.0)),
        },
        Grab::Report(p, n) => self.report(w, s, p, n, false),
        Grab::Select(p) if self.a.set.copy_on_select && self.a.pane(p).is_some_and(|p| p.selected().is_some()) => _ = self.a.copy(w),
        _ => {}
      }
      return;
    }
    let Some(p) = pressed.filter(|p| p.button == b && p.id == id) else { return };
    let Some(at) = self.sheets[s].memory.mouse else { return };
    let Some(h) = self.sheets[s].under(at).filter(|h| h.key == p.key).cloned() else { return };
    let act = match b {
      Button::Left => Some(h.act),
      Button::Middle => h.middle,
      Button::Right => h.menu,
    };
    if let Some(Act::Term(d)) = act {
      self.do_act(id, d, &h.key);
    }
  }

  pub(super) fn on_wheel(&mut self, id: isize, by: f32) {
    let Some((w, s)) = self.at(id) else { return };
    let Some(at) = self.sheets[s].memory.mouse else { return };
    self.sheets[s].dirty = true;
    if self.a.wins[w].over.is_some() {
      self.sheets[s].scroll_by(at, by * BUTTON * 3.0);
      return;
    }
    let Some(p) = self.a.wins[w].places.iter().find(|p| p.1.has(at)).map(|p| p.0) else { return };
    if mods().0 {
      return self.a.act(w, Do::Zoom(if by > 0.0 { 1 } else { -1 }), at);
    }
    let lines = window::wheel_lines();
    self.wheel += by * lines as f32;
    let n = self.wheel.trunc() as i32;
    self.wheel -= n as f32;
    if n == 0 {
      return;
    }
    if self.reports(p) {
      for _ in 0..(n.unsigned_abs().div_ceil(lines)) {
        self.report(w, s, p, if n > 0 { 64 } else { 65 }, true);
      }
      return;
    }
    let Some(x) = self.a.pane_mut(p) else { return };
    let mode = x.mode();
    if mode.contains(TermMode::ALT_SCREEN | TermMode::ALTERNATE_SCROLL) {
      let one = match (n > 0, mode.contains(TermMode::APP_CURSOR)) {
        (true, true) => "\x1bOA",
        (true, false) => "\x1b[A",
        (false, true) => "\x1bOB",
        (false, false) => "\x1b[B",
      };
      x.write(one.repeat(n.unsigned_abs() as usize));
    } else {
      x.scroll(Roll::Delta(n));
    }
  }

  pub(super) fn on_hover(&mut self, id: isize, h: Hover) -> How {
    let Some((w, s)) = self.at(id) else { return How::No };
    let (at, files, drop) = match h {
      Hover::Over(at, f, _) => (at, f, false),
      Hover::Drop(at, f, _) => (at, f, true),
      Hover::Gone => {
        self.a.wins[w].files = None;
        self.sheets[s].dirty = true;
        return How::No;
      }
    };
    let k = self.sheets[s].scale;
    let at = (at.0 / k, at.1 / k);
    let win = &mut self.a.wins[w];
    let to = win.places.iter().find(|p| p.1.has(at)).map(|p| p.0).filter(|_| win.over.is_none() && !files.is_empty());
    if win.files != to {
      win.files = to;
      self.sheets[s].dirty = true;
    }
    let Some(p) = to else { return How::No };
    if drop {
      self.a.wins[w].files = None;
      self.a.focus(w, p);
      if let Some(p) = self.a.pane_mut(p).filter(|p| p.left.is_none()) {
        let text: Vec<String> = files.iter().map(|f| shells::quote_path(&f.to_string_lossy(), p.shell)).collect();
        p.paste(&(text.join(" ") + " "));
      }
      window::front(hwnd(id));
      self.sheets[s].dirty = true;
    }
    How::Link
  }
}
