use super::*;

impl Host {
  pub(super) fn on_move(&mut self, id: isize, px: (f32, f32)) {
    let Some((w, s)) = self.at(id) else { return };
    let k = self.sheets[s].scale;
    let at = (px.0 / k, px.1 / k);
    self.sheets[s].memory.mouse = Some(at);
    if self.a.wins[w].shift.is_some() {
      return self.shifting(w, s, at);
    }
    if self.a.wins[w].band.is_some() {
      return self.banding(w, s, at);
    }
    if let Some(p) = self.pressed.as_ref().filter(|p| p.id == id && p.button == Button::Left) {
      if (at.0 - p.from.0).abs().max((at.1 - p.from.1).abs()) > FAR && self.pulled(w, s, at) {
        return;
      }
    }
    let hit = self.sheets[s].under(at);
    let cursor = match hit.map(|h| (&h.act, h.role)) {
      Some((_, Role::Field)) => IDC_IBEAM,
      Some((Act::Files(Do::Grab(Shift::Divider | Shift::Side | Shift::Peek | Shift::Width(..))), _)) => IDC_SIZEWE,
      Some((Act::Files(Do::Grab(Shift::Pull(Pull::Text))), _)) => IDC_IBEAM,
      _ => IDC_ARROW,
    };
    window::cursor(cursor);
    let key = hit.map(|h| h.key.clone());
    self.sheets[s].hover(key);
  }

  fn pulled(&mut self, w: usize, s: usize, at: (f32, f32)) -> bool {
    let Some(p) = &self.pressed else { return false };
    let (id, from) = (p.id, p.from);
    match &p.act {
      Act::Files(Do::Row(pane, item)) => {
        let (pane, item) = (*pane, *item);
        if self.a.wins[w].book.by_id(pane).is_some_and(|p| p.place.archive().is_some()) {
          self.pressed = None;
          self.sheets[s].memory.down = None;
          self.a.cols_step(w, pane, Some(item));
          self.a.lend(w, crate::files::inside::Then::Drag);
          return true;
        }
        let side = self.a.is_side(w, pane);
        let files = self.a.wins[w].book.by_id(pane).filter(|p| p.place != Place::Bin).map(|p| if side { vec![p.path(item)] } else { p.paths() }).unwrap_or_default();
        self.pressed = None;
        self.sheets[s].memory.down = None;
        if !files.is_empty() {
          self.drag_out = Some((id, files));
        }
        true
      }
      Act::Files(Do::Go(path)) if p.key.starts_with("w/crumb") && p.key != "w/crumb-more" => {
        let Some(files) = self.a.pull_crumb(w, path) else { return false };
        self.pressed = None;
        self.sheets[s].memory.down = None;
        if !files.is_empty() {
          self.drag_out = Some((id, files));
        }
        true
      }
      Act::Files(Do::Tab(i)) => {
        let i = *i;
        self.a.act(w, Do::Tab(i), at);
        let x = self.sheets[s].memory.hits.iter().find(|h| h.key == p_key(&self.pressed)).map_or(0.0, |h| h.at.x);
        self.a.wins[w].shift = Some(Shift::Tab(x));
        if let Some(p) = &mut self.pressed {
          p.from.0 = from.0 - x;
        }
        true
      }
      Act::Files(Do::Sort(pane, by)) => {
        let (pane, by) = (*pane, *by);
        let x = self.sheets[s].memory.hits.iter().find(|h| h.key == p_key(&self.pressed)).map_or(0.0, |h| h.at.x);
        self.a.wins[w].shift = Some(Shift::Column(pane, by, x));
        if let Some(p) = &mut self.pressed {
          p.from.0 = from.0 - x;
        }
        true
      }
      _ => self.pull_text(w, s, at),
    }
  }

  fn pull_text(&mut self, w: usize, s: usize, at: (f32, f32)) -> bool {
    match self.pressed.as_ref().map(|p| p.act.clone()) {
      Some(Act::Edit(crate::act::Field::Files(f))) => {
        self.caret_at(w, s, f, at.0, true);
        true
      }
      _ => false,
    }
  }

  fn caret_at(&mut self, w: usize, s: usize, f: Field, x: f32, select: bool) {
    let key = key_of(f);
    let Some(at) = self.sheets[s].memory.hits.iter().find(|h| h.key == key).map(|h| h.at) else { return };
    let Some(gpu) = &self.gpu else { return };
    let start = at.x + S12 + if matches!(f, Field::Jump | Field::Search | Field::Filter) { 22.0 } else { 0.0 };
    let width = at.r() - S12 - start;
    let e = self.a.wins[w].edit(f);
    let (full, before) = (gpu.width(&e.text, BODY), gpu.width(&e.text[..e.caret], BODY));
    let shift = if full <= width { 0.0 } else { (before - width * 0.8).clamp(0.0, full - width + 2.0) };
    let n = gpu.hit_text(&e.text, BODY, x - start + shift);
    e.put(n, select);
    self.awake(s);
  }

  fn held_tab(&self, w: usize) -> Option<usize> {
    let p = self.pressed.as_ref()?;
    self.a.wins[w].book.tabs.iter().position(|t| p.key == format!("{PLACE}/tab{}", t.id))
  }

  fn landing(&self, w: usize, s: usize, at: (f32, f32), grab: f32) -> Option<(usize, Incoming)> {
    let k = self.sheets[s].scale;
    let mut p = POINT { x: (at.0 * k) as i32, y: (at.1 * k) as i32 };
    let under = unsafe {
      let _ = ClientToScreen(self.sheets[s].w, &mut p);
      WindowFromPoint(p)
    };
    let (to, sheet) = self.at(under.0 as isize).filter(|t| t.0 != w && [w, t.0].iter().all(|i| self.a.wins[*i].over.is_none()))?;
    let _ = unsafe { ScreenToClient(under, &mut p) };
    let k = self.sheets[sheet].scale;
    let title = views::areas(&self.a, to, self.sheets[sheet].area()).title;
    let win = &self.a.wins[to];
    let tab = self.a.wins[w].book.tabs[self.held_tab(w)?].id;
    let (x, at) = views::chrome::land(p.x as f32 / k, grab, title.w, win.book.tabs.len(), win.incoming.map_or(win.book.on, |c| c.at));
    title.has((p.x as f32 / k, p.y as f32 / k)).then_some((to, Incoming { tab, x, at }))
  }

  fn aim(&mut self, to: Option<(usize, Incoming)>) {
    for w in 0..self.a.wins.len() {
      let new = to.filter(|t| t.0 == w).map(|t| t.1);
      if self.a.wins[w].incoming != new {
        self.a.wins[w].incoming = new;
        self.dirty(self.a.wins[w].id);
      }
    }
  }

  fn land_tab(&mut self, w: usize) {
    let Some((to, c)) = self.a.wins.iter().enumerate().find_map(|(i, x)| Some((i, x.incoming?))) else { return };
    let (old, new) = (self.a.wins[w].id, self.a.wins[to].id);
    self.aim(None);
    self.a.give_tab(w, c.tab, to, c.at);
    let _ = unsafe { SetForegroundWindow(hwnd(new)) };
    if self.a.wins[w].book.tabs.is_empty() {
      self.shut(old);
    }
  }

  pub(super) fn drop_shift(&mut self, w: usize) {
    if let (Some(Shift::Tab(_)), Some(now)) = (self.a.wins[w].shift, self.held_tab(w)) {
      if let Some(Act::Files(Do::Tab(first))) = self.pressed.as_ref().map(|p| &p.act) {
        self.a.wins[w].book.move_tab(now, *first);
        self.a.changed();
      }
    }
    self.a.wins[w].shift = None;
    self.pressed = None;
    self.aim(None);
  }

  fn shifting(&mut self, w: usize, s: usize, at: (f32, f32)) {
    let from = self.pressed.as_ref().map_or((0.0, 0.0), |p| p.from);
    if matches!(self.a.wins[w].shift, Some(Shift::Tab(_))) {
      let to = self.landing(w, s, at, from.0);
      self.aim(to);
      if to.is_some() {
        return;
      }
    }
    let area = views::areas(&self.a, w, self.sheets[s].area());
    let dirty = &mut self.sheets[s].dirty;
    *dirty = true;
    let win = &mut self.a.wins[w];
    match win.shift {
      Some(Shift::Tab(_)) => {
        let x = at.0 - from.0;
        win.shift = Some(Shift::Tab(x));
        let on = win.book.on;
        let to = views::chrome::slot_at(x, area.title.w, win.book.tabs.len(), on, views::chrome::KEEP);
        if to == on {
          return;
        }
        win.book.move_tab(on, to);
        self.a.changed();
      }
      Some(Shift::Divider) => {
        win.book.tab_mut().part = ((at.0 - area.body.x - S4) / (area.body.w - S8).max(1.0)).clamp(0.2, 0.8);
        self.a.changed();
      }
      Some(Shift::Side) => {
        self.a.state.side = at.0.clamp(160.0, 400.0);
        self.a.changed();
      }
      Some(Shift::Peek) => {
        self.a.state.peek = (self.sheets[s].area().0 - S8 - S4 - at.0).clamp(crate::files::peek::LEAST, crate::files::peek::MOST);
        self.a.changed();
      }
      Some(Shift::Pull(Pull::Text)) => {
        if let Some(g) = &self.gpu {
          win.peek.mark_to(g, at);
        }
      }
      Some(Shift::Pull(p)) => {
        let bar = win.peek.bars[(p == Pull::Volume) as usize];
        win.peek.pull(p, (at.0 - bar.x) / bar.w.max(1.0));
      }
      Some(Shift::Width(pane, by)) => {
        let Some(p) = win.book.by_id(pane) else { return };
        let left = p.body.x;
        let cells = p.look.cells(p.body.w - S8);
        let name = cells.iter().position(|c| c.0 == crate::files::list::By::Name).unwrap_or(0);
        let Some(i) = cells.iter().position(|c| c.0 == by) else { return };
        let to = if i > name { left + cells[i].1 + cells[i].2 - at.0 } else { at.0 - left - cells[i].1 };
        let others: f32 = cells.iter().filter(|c| c.0 != by && c.0 != crate::files::list::By::Name).map(|c| c.2).sum();
        let most = COLUMN_MOST.min(p.body.w - S8 - crate::files::look::NAME_LEAST - others).max(COLUMN_LEAST);
        if let Some(c) = p.look.columns.iter_mut().find(|c| c.0 == by) {
          c.1 = to.clamp(COLUMN_LEAST, most);
        }
      }
      Some(Shift::Column(pane, by, _)) => {
        let x = at.0 - from.0;
        win.shift = Some(Shift::Column(pane, by, x));
        let Some(p) = win.book.by_id(pane) else { return };
        let cells = p.look.cells(p.body.w - S8);
        let Some(i) = cells.iter().position(|c| c.0 == by) else { return };
        let mid = x - p.body.x + cells[i].2 / 2.0;
        let to = if i > 0 && mid < cells[i - 1].1 + cells[i - 1].2 / 2.0 { i - 1 } else if i + 1 < cells.len() && mid > cells[i + 1].1 + cells[i + 1].2 / 2.0 { i + 1 } else { return };
        let to = p.look.columns.iter().position(|c| c.0 == cells[to].0).unwrap_or(to);
        p.look.move_column(by, to);
      }
      Some(Shift::Bar(pane)) => {
        let Some(p) = win.book.by_id(pane) else { return };
        let (_, h) = views::list::thumb(p, p.body.h);
        let part = (at.1 - from.1 - p.body.y) as f64 / (p.body.h - h).max(1.0) as f64;
        p.scroll_to(part * (p.flow.full - p.body.h as f64));
        (p.shown, p.last) = (p.scroll, p.scroll);
      }
      None => {}
    }
  }

  pub(super) fn banding(&mut self, w: usize, s: usize, at: (f32, f32)) {
    let (ctrl, ..) = mods();
    let win = &mut self.a.wins[w];
    let Some(mut b) = win.band.take() else { return };
    if let Some(p) = win.book.by_id(b.pane) {
      if at.1 < p.body.y {
        p.scroll_to(p.scroll - ((p.body.y - at.1) as f64 / 4.0).min(24.0));
      } else if at.1 > p.body.b() {
        p.scroll_to(p.scroll + ((at.1 - p.body.b()) as f64 / 4.0).min(24.0));
      }
      let y = at.1.clamp(p.body.y, p.body.b());
      b.to = ((at.0 - p.body.x) as f64, (y - p.body.y) as f64 + p.shown);
      let rows: Vec<u32> = p.flow.within((b.from.0, b.to.0), (b.from.1, b.to.1)).into_iter().flat_map(|r| p.sorted.rows[r].to_vec()).collect();
      p.picked = b.before.clone();
      for r in &rows {
        p.picked.set(*r, !ctrl || !b.before.has(*r));
      }
      if let Some(l) = rows.last() {
        (p.focus, p.anchor) = (Some(*l), p.anchor.or(rows.first().copied()));
      }
    }
    win.band = Some(b);
    self.sheets[s].dirty = true;
  }

  pub(super) fn on_down(&mut self, id: isize, b: Button, clicks: u32) {
    let Some((w, s)) = self.at(id) else { return };
    let (ctrl, shift, _) = mods();
    let sheet = &mut self.sheets[s];
    sheet.drop_tip();
    (sheet.dirty, sheet.memory.show_focus) = (true, false);
    let Some(at) = sheet.memory.mouse else { return };
    let hit = sheet.under(at).cloned();
    let key = hit.as_ref().map(|h| h.key.clone()).unwrap_or_default();
    if matches!(self.a.wins[w].over, Some(Over::Menu { .. })) && !key.starts_with("w/menu") {
      self.a.back(w);
      if b == Button::Left {
        self.pressed = None;
        return;
      }
    }
    let own = self.a.wins[w].typing.map(key_of);
    if own.is_some() && self.a.wins[w].over.is_none() && own.as_ref() != Some(&key) && !key.starts_with("w/suggest") && !key.starts_with("w/note") {
      self.a.leave_field(w);
    }
    self.a.wins[w].peek.mark = None;
    let Some(h) = hit else { return };
    self.sheets[s].memory.down = Some(h.key.clone());
    self.sheets[s].memory.focus = None;
    self.pressed = Some(Press { id, key: h.key.clone(), act: h.act.clone(), from: at, button: b, only: None });
    if b == Button::Middle {
      return;
    }
    let again = std::mem::take(&mut self.a.wins[w].book.pane_mut().cols.stepped);
    if again && clicks == 2 && b == Button::Left && matches!(h.act, Act::Files(Do::Row(..) | Do::Ground(_))) {
      self.pressed = None;
      return self.a.open(w);
    }
    match h.act {
      Act::Files(Do::Row(pane, _) | Do::Ground(pane)) if self.a.is_side(w, pane) => self.a.wins[w].book.focus(pane),
      Act::Files(Do::Row(pane, item)) => {
        let win = &mut self.a.wins[w];
        win.book.focus(pane);
        let p = win.book.pane_mut();
        if b == Button::Right {
          return;
        }
        if clicks == 2 && !ctrl && !shift {
          p.only(item);
          self.pressed = None;
          return self.a.open(w);
        }
        if shift {
          p.reach(item, ctrl);
        } else if ctrl {
          let on = !p.picked.has(item);
          p.picked.set(item, on);
          (p.focus, p.anchor) = (Some(item), Some(item));
        } else if p.picked.has(item) {
          p.focus = Some(item);
          if let Some(x) = &mut self.pressed {
            x.only = Some((pane, item));
          }
        } else {
          p.only(item);
        }
      }
      Act::Files(Do::Ground(pane)) if b == Button::Left => {
        let win = &mut self.a.wins[w];
        win.book.focus(pane);
        let p = win.book.pane_mut();
        if !ctrl && !shift {
          p.picked.clear();
        }
        if !p.fresh && at.1 >= p.body.y {
          let from = ((at.0 - p.body.x) as f64, (at.1 - p.body.y) as f64 + p.shown);
          win.band = Some(Band { pane, from, to: from, before: p.picked.clone() });
        }
      }
      Act::Files(Do::Grab(g)) if b == Button::Left => {
        self.a.wins[w].shift = Some(g);
        if let (Shift::Bar(pane), Some(p)) = (g, self.pressed.as_mut()) {
          if let Some(x) = self.a.wins[w].book.by_id(pane) {
            let (y, tall) = views::list::thumb(x, x.body.h);
            let on = at.1 - x.body.y - y;
            p.from.1 = if (0.0..tall).contains(&on) { on } else { tall / 2.0 };
          }
          self.shifting(w, s, at);
        }
        if matches!(g, Shift::Pull(_)) {
          self.shifting(w, s, at);
        }
      }
      Act::Edit(crate::act::Field::Files(f)) if b == Button::Left => {
        self.a.wins[w].typing = Some(f);
        if clicks == 2 {
          self.a.wins[w].edit(f).all();
          return self.awake(s);
        }
        self.caret_at(w, s, f, at.0, shift);
      }
      _ => {}
    }
  }

  pub(super) fn on_up(&mut self, id: isize, b: Button) {
    let Some((w, s)) = self.at(id) else { return };
    self.sheets[s].memory.down = None;
    self.sheets[s].dirty = true;
    let pressed = self.pressed.take();
    if let Some(g) = self.a.wins[w].shift.take() {
      if matches!(g, Shift::Width(..) | Shift::Column(..)) {
        self.a.keep_look(w);
      }
      return self.land_tab(w);
    }
    if self.a.wins[w].band.take().is_some() {
      return;
    }
    let Some(p) = pressed.filter(|p| p.button == b && p.id == id) else { return };
    let Some(at) = self.sheets[s].memory.mouse else { return };
    let Some(h) = self.sheets[s].under(at).filter(|h| h.key == p.key).cloned() else { return };
    match b {
      Button::Left => match h.act {
        Act::Edit(_) | Act::None => {}
        Act::Files(Do::Row(pane, item)) if self.a.is_side(w, pane) => _ = self.a.cols_step(w, pane, Some(item)),
        Act::Files(Do::Ground(pane)) if self.a.is_side(w, pane) => _ = self.a.cols_step(w, pane, None),
        Act::Files(Do::Row(..)) => {
          if let Some(x) = p.only.and_then(|(pane, i)| Some((self.a.wins[w].book.by_id(pane)?, i))) {
            x.0.only(x.1);
          }
        }
        Act::Files(Do::Ground(_) | Do::Grab(_)) => {}
        act => self.do_act(id, act, &h.key),
      },
      Button::Middle => {
        if let Some(m) = h.middle {
          self.do_act(id, m, &h.key);
        }
      }
      Button::Right => {
        if let Some(m) = h.menu {
          self.do_act(id, m, &h.key);
        }
      }
    }
  }

  pub(super) fn on_wheel(&mut self, id: isize, by: f32) {
    let Some((w, s)) = self.at(id) else { return };
    let Some(at) = self.sheets[s].memory.mouse else { return };
    if matches!(self.a.wins[w].over, None | Some(Over::Peek)) && self.a.wins[w].peek.wheel(at, by) {
      self.sheets[s].dirty = true;
      return;
    }
    let lines = window::wheel_lines();
    let by = by * lines as f32 * BUTTON;
    if self.a.wins[w].over.is_none() {
      let tab = self.a.wins[w].book.tab_mut();
      if let Some(p) = tab.panes.iter_mut().find_map(|p| p.under(at)) {
        p.scroll_to(p.scroll - by as f64);
        self.sheets[s].dirty = true;
        return;
      }
    }
    self.sheets[s].scroll_by(at, by);
  }

  pub(super) fn on_hover(&mut self, id: isize, h: Hover) -> How {
    let Some((w, s)) = self.at(id) else { return How::No };
    let (at, files, keys, drop) = match h {
      Hover::Over(at, f, k) => (at, f, k, false),
      Hover::Drop(at, f, k) => (at, f, k, true),
      Hover::Gone => {
        self.a.wins[w].drop = None;
        self.a.wins[w].pinning = None;
        self.carried = None;
        self.hover_tab = None;
        self.sheets[s].hover(None);
        self.sheets[s].dirty = true;
        return How::No;
      }
    };
    let k = self.sheets[s].scale;
    let at = (at.0 / k, at.1 / k);
    self.sheets[s].memory.mouse = Some(at);
    let hit = self.sheets[s].memory.hits.iter().rev().find(|h| h.on && h.at.has(at) && !matches!(h.act, Act::Files(Do::Unfold(_) | Do::Eject(_)))).cloned();
    if let Some(how) = self.on_side(w, s, at, files, hit.as_ref(), drop) {
      return how;
    }
    let b = &mut self.a.wins[w].book;
    if let Some((id, h)) = hit.as_ref().and_then(|h| if let Act::Files(Do::Go(p)) = &h.act { Some((crate::files::place::tag_in(p)?, h)) } else { None }) {
      self.a.wins[w].drop = None;
      self.sheets[s].hover(Some(h.key.clone()));
      if files.is_empty() || files.iter().any(|f| archive::is_lent(f)) {
        return How::No;
      }
      if drop {
        self.a.tag(files, id, Some(true));
        self.sheets[s].dirty = true;
      }
      return How::Link;
    }
    let to = match hit.as_ref().map(|h| &h.act) {
      Some(Act::Files(Do::Row(p, i))) => b.by_id(*p).filter(|p| p.place.archive().is_none()).and_then(|p| if p.place != Place::Bin && p.list.all[*i as usize].folder() { Some((p.path(*i), true)) } else { Some((p.place.takes_files()?, false)) }),
      Some(Act::Files(Do::Ground(p) | Do::Pane(p))) => b.by_id(*p).and_then(|p| Some((p.place.takes_files()?, false))),
      Some(Act::Files(Do::Go(p))) => Some((p.clone(), true)).filter(|_| archive::first_in(p).is_none() && crate::files::place::tag_in(p).is_none()),
      Some(Act::Files(Do::Tab(i))) => b.tabs.get(*i).and_then(|t| Some((t.panes[t.on].place.takes_files()?, true))),
      _ => None,
    };
    if let Some(Act::Files(Do::Tab(i))) = hit.as_ref().map(|h| &h.act) {
      if self.hover_tab.is_none_or(|h| h.0 != *i) {
        self.hover_tab = Some((*i, Instant::now()));
      } else if self.hover_tab.is_some_and(|h| h.1.elapsed() >= TAB_OPENS) && self.a.wins[w].book.on != *i {
        self.a.act(w, Do::Tab(*i), at);
        self.sheets[s].dirty = true;
      }
    } else {
      self.hover_tab = None;
    }
    if let Some(p) = self.a.wins[w].book.tab_mut().panes.iter_mut().find_map(|p| p.under(at)).filter(|p| p.body.has(at)) {
      let by = if at.1 < p.body.y + S24 { -10.0 } else if at.1 > p.body.b() - S24 { 10.0 } else { 0.0 };
      if by != 0.0 {
        p.scroll_to(p.scroll + by);
        self.sheets[s].dirty = true;
      }
    }
    let (Some((to, own)), Some(h)) = (to, hit) else {
      self.sheets[s].dirty |= self.a.wins[w].drop.take().is_some();
      return How::No;
    };
    let how = drag::how(files, &to, keys);
    let key = match &h.act {
      Act::Files(Do::Row(p, _)) if !own => format!("w/g{p}"),
      _ => h.key.clone(),
    };
    let mark = (how != How::No).then(|| (Do::Go(to.clone()), key.clone()));
    if self.a.wins[w].drop != mark {
      self.a.wins[w].drop = mark;
      self.sheets[s].dirty = true;
    }
    self.sheets[s].hover((how != How::No && own).then_some(key));
    if drop && how != How::No {
      let kind = match how {
        How::Put(k) => Some(k),
        _ => None,
      };
      if let Act::Files(Do::Row(p, _) | Do::Ground(p)) = h.act {
        self.a.wins[w].book.focus(p);
      }
      self.a.put(w, kind, files.to_vec(), to);
    }
    how
  }
}
