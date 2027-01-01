use super::*;

impl Host {
  pub(super) fn first_field(&mut self) {
    let Some(i) = self.open_pane() else { return };
    let m = &mut self.panes[i].memory;
    if m.focus.is_none() {
      m.focus = m.hits.iter().find(|h| h.role == Role::Field && h.on).map(|h| h.key.clone());
      if m.focus.is_some() {
        self.blink = Instant::now();
        m.caret_on = true;
        self.panes[i].dirty = true;
      }
    }
  }

  pub(super) fn field(&self) -> Option<Field> {
    if self.a.over.is_some() {
      return None;
    }
    let m = &self.panes[self.open_pane()?].memory;
    let k = m.focus.as_ref()?;
    m.hits.iter().find(|h| h.key == *k).and_then(|h| if let Act::Edit(f) = h.act { Some(f) } else { None })
  }

  fn enter(&mut self, f: Option<Field>) {
    let panel = self.a.top();
    let a = &mut self.a;
    let act = match (f, panel) {
      (Some(Field::Start), _) => Act::RunIndex(a.pick),
      (Some(Field::Clips), _) => a.clips_shown().get(a.pick).map(|c| Act::Clip(c.id)).unwrap_or(Act::None),
      (Some(Field::QuickAdd), _) => Act::QuickAdd,
      (Some(Field::ClaudeMessage), _) => Act::ClaudeSend,
      (Some(Field::NoteText | Field::NoteFile), _) => Act::NoteSave,
      (Some(Field::Ticker), _) => Act::StockAdd,
      (Some(Field::WifiKey), _) => a.saved.reveal.clone().map(Act::WifiJoin).unwrap_or(Act::None),
      (None, Some(Panel::Menu)) if a.menu_pick < a.menu.len() => a.menu[a.menu_pick].act.clone(),
      _ => Act::None,
    };
    if act != Act::None {
      return self.do_act(act, "");
    }
    if f.is_none() {
      if let Some(i) = self.open_pane() {
        let m = &self.panes[i].memory;
        let hit = m.focus.as_ref().and_then(|k| m.hits.iter().find(|h| h.key == *k)).cloned();
        if let Some(h) = hit {
          self.do_act(h.act, &h.key);
        }
      }
    }
  }

  fn step_pick(&mut self, by: i32) {
    let a = &mut self.a;
    let (n, key, tall) = match a.top() {
      Some(Panel::Start) => (a.hits.len(), "Start/found", 52.0),
      Some(Panel::Clips) => (a.clips_shown().len(), "Clips/list", 0.0),
      Some(Panel::Menu) => (a.menu.len(), "", 0.0),
      _ => return,
    };
    if n == 0 {
      return;
    }
    let next = |pick: usize| if pick >= n { if by > 0 { 0 } else { n - 1 } } else { (pick as i32 + by).rem_euclid(n as i32) as usize };
    if key.is_empty() {
      a.menu_pick = next(a.menu_pick);
      return;
    }
    a.pick = next(a.pick);
    let tops: Vec<f32> = if key.starts_with("Clips") { a.clips_shown().iter().map(|c| if matches!(c.what, clip::What::Picture { .. }) { 104.0 } else { 64.0 }).collect() } else { vec![tall; n] };
    let pick = a.pick;
    if let Some(i) = self.open_pane() {
      if let Some(s) = self.panes[i].memory.scrolls.get_mut(key) {
        let y: f32 = tops[..pick].iter().sum();
        s.to = s.to.max(y + tops[pick] - s.view).min(y).max(0.0);
      }
    }
  }

  fn tab_focus(&mut self, back: bool) {
    let Some(i) = self.open_pane() else { return };
    let menu = self.a.over.is_some();
    let m = &mut self.panes[i].memory;
    let list: Vec<&Hit> = m.hits.iter().filter(|h| h.role != Role::Still && (h.on || h.at.h <= 0.0)).filter(|h| h.key.contains('/') && !h.key.starts_with("bar/") && (!menu || h.key.starts_with("Menu/"))).collect();
    if list.is_empty() {
      return;
    }
    let now = m.focus.as_ref().and_then(|k| list.iter().position(|h| h.key == *k));
    let n = list.len() as i32;
    let to = match (now, back) {
      (Some(x), false) => (x as i32 + 1).rem_euclid(n),
      (Some(x), true) => (x as i32 - 1).rem_euclid(n),
      (None, false) => 0,
      (None, true) => n - 1,
    } as usize;
    let (key, at) = (list[to].key.clone(), list[to].at);
    let place = m.scrolls.iter().filter(|(_, s)| s.full > s.view + 1.0 && at.x >= s.at.x - 1.0 && at.x < s.at.r()).map(|(k, s)| (k.clone(), s.at)).next();
    m.focus = Some(key);
    m.show_focus = true;
    if let Some((k, r)) = place {
      let full = list_at(m, to_key(&m.focus));
      if let (Some(s), Some(f)) = (m.scrolls.get_mut(&k), full) {
        if f.b() > r.b() - S8 && f.y < r.b() + 200.0 {
          s.to = (s.to + f.b() - r.b() + S32 * 2.0).min(s.full - s.view);
        } else if f.y < r.y + S8 && f.b() > r.y - 200.0 {
          s.to = (s.to - (r.y - f.y) - S32 * 2.0).max(0.0);
        }
      }
    }
    self.panes[i].dirty = true;
    uia::focus_moved(self.panes[i].input);
  }

  pub(super) fn on_key(&mut self, vk: u16) {
    let f = self.field();
    let ctrl = down(VK_CONTROL);
    let key = VIRTUAL_KEY(vk);
    self.all_dirty();
    self.blink = Instant::now();
    for p in &mut self.panes {
      p.memory.caret_on = true;
    }
    match key {
      VK_ESCAPE => return self.a.back(),
      VK_TAB if ctrl => {
        if self.a.is_open(Panel::Home) {
          let i = TABS.iter().position(|t| t.0 == self.a.tab).unwrap_or(0) as i32;
          let to = (i + if shift() { -1 } else { 1 }).rem_euclid(TABS.len() as i32) as usize;
          self.a.act(Act::Tab(TABS[to].0));
        }
        return;
      }
      VK_TAB => return self.tab_focus(shift()),
      VK_RETURN if f == Some(Field::NoteText) && !ctrl => {
        if let Some(e) = self.a.fields.get_mut(&Field::NoteText) {
          e.insert("\n");
        }
        return self.a.typed(Field::NoteText);
      }
      VK_RETURN => return self.enter(f),
      VK_UP | VK_DOWN if f == Some(Field::NoteText) => return self.line_up(if key == VK_UP { -1.0 } else { 1.0 }),
      VK_UP | VK_DOWN => return self.step_pick(if key == VK_UP { -1 } else { 1 }),
      VK_SPACE if f.is_none() => return self.enter(None),
      _ => {}
    }
    let Some(f) = f else {
      if let (VK_LEFT | VK_RIGHT, Some(i)) = (key, self.open_pane()) {
        let m = &self.panes[i].memory;
        let hit = m.focus.as_ref().and_then(|k| m.hits.iter().find(|h| h.key == *k)).and_then(|h| h.slide.map(|s| (s, h.role)));
        if let Some((s, Role::Slider(v))) = hit {
          let by = if s == Slide::Mood { 0.1 } else { 0.05 };
          self.set_slide(s, (v as f32 / 100.0 + if key == VK_LEFT { -by } else { by }).clamp(0.0, 1.0));
          self.slid(s);
        }
      }
      return;
    };
    if key == VK_DELETE && f == Field::Clips && self.a.text(f).is_empty() {
      if let Some(id) = self.a.clips_shown().get(self.a.pick).map(|c| c.id) {
        self.a.act(Act::ClipDelete(id));
      }
      return;
    }
    let window = win::handle(self.a.work.post.wake);
    if key == VK_V && ctrl && f == Field::NoteText {
      if let Some((clip::Got::Files(l), _)) = clip::read(window) {
        return self.a.saved.drafts.files.extend(l);
      }
    }
    let Some(e) = self.a.fields.get_mut(&f) else { return };
    let changed = edit_key(window, e, key, ctrl, shift());
    if changed {
      self.a.typed(f);
    }
  }

  pub(super) fn on_char(&mut self, c: char) {
    if c.is_control() || down(VK_CONTROL) && !down(VK_MENU) {
      return;
    }
    if self.field().is_none() {
      let words = self.a.is_open(Panel::Shot) && self.a.shot.as_ref().is_some_and(|s| s.drawing && s.tool == Tool::Text);
      if self.a.over.is_some() || c == ' ' || !words && !matches!(self.a.open.as_ref().map(|o| o.panel), Some(Panel::Start | Panel::Clips)) {
        return;
      }
      if let Some(i) = self.open_pane() {
        self.panes[i].memory.focus = None;
      }
      self.first_field();
    }
    if let Some(f) = self.field() {
      if let Some(e) = self.a.fields.get_mut(&f) {
        e.insert(&c.to_string());
      }
      self.a.typed(f);
      self.all_dirty();
    }
  }
}

fn to_key(k: &Option<String>) -> String {
  k.clone().unwrap_or_default()
}

fn list_at(m: &Memory, key: String) -> Option<crate::geom::Rect> {
  m.hits.iter().find(|h| h.key == key).map(|h| h.at)
}
