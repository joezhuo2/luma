use super::*;

impl Host {
  pub(super) fn on_move(&mut self, i: usize, x: f32, y: f32) {
    let k = self.panes[i].scale();
    let at = (x / k, y / k);
    let p = &mut self.panes[i];
    p.memory.mouse = Some(at);
    p.near = p.near || p.hidden;
    if let Some(s) = self.sliding {
      return self.slide(i, s);
    }
    if self.drawing {
      let to = self.on_shot(i, at);
      if let Some(l) = self.a.shot.as_mut().and_then(|s| s.marks.last_mut()) {
        l.drag(to);
        self.panes[i].dirty = true;
      }
      return;
    }
    if let Some((w, key, from, Button::Left)) = self.pressed.clone() {
      if w == self.panes[i].input.0 as isize && self.dragged(i, &key, from, at) {
        return;
      }
    }
    let p = &mut self.panes[i];
    let hot = p.under(at).cloned();
    let key = hot.as_ref().map(|h| h.key.clone());
    if p.memory.hot != key {
      p.memory.hot = key.clone();
      p.dirty = true;
      if let Some(h) = hot.as_ref().filter(|h| h.tip && !h.name.is_empty()) {
        let wait = if h.name.contains('\n') { Duration::from_millis(80) } else { crate::pane::TIP_AFTER };
        p.tip = Some(crate::pane::Tip { key: h.key.clone(), text: h.name.clone(), at: h.at, since: Instant::now().checked_sub(crate::pane::TIP_AFTER - wait).unwrap_or_else(Instant::now), left: None });
      } else {
        p.leave_tip();
      }
      let hand = hot.as_ref().is_some_and(|h| h.role == Role::Field);
      unsafe { SetCursor(LoadCursorW(None, if hand { IDC_IBEAM } else { IDC_ARROW }).ok()) };
    }
    self.preview_hover(i, key);
  }

  pub(super) fn preview_hover(&mut self, i: usize, key: Option<String>) {
    let peek = matches!(key.as_deref(), Some("bar/cpu" | "bar/ram" | "bar/igpu" | "bar/gpu" | "bar/disk"));
    if peek != self.a.peek {
      self.a.peek = peek;
      self.a.want_level();
    }
    let app = key.as_deref().and_then(|k| k.strip_prefix("bar/app:")).filter(|id| self.a.slots.iter().any(|s| s.id == **id && !s.windows.is_empty())).map(String::from);
    let open = self.a.open.as_ref().map(|o| o.panel);
    match (app, open) {
      (Some(id), Some(Panel::Preview)) => {
        self.leaving = None;
        if self.a.preview.as_ref() != Some(&id) {
          self.a.preview = Some(id.clone());
          if let Some(o) = &mut self.a.open {
            o.from = format!("app:{id}");
            o.screen = self.panes[i].screen.id;
          }
          self.panes[i].dirty = true;
        }
      }
      (Some(id), None) if self.pressed.is_none() => {
        if self.hover.as_ref().map(|h| &h.0) != Some(&id) {
          self.hover = Some((id, Instant::now()));
        }
      }
      (None, Some(Panel::Preview)) => {
        self.hover = None;
        let over = key.is_some_and(|k| k.starts_with("Preview/"));
        self.leaving = if over { None } else { self.leaving.or(Some(Instant::now())) };
      }
      _ => self.hover = None,
    }
  }

  fn pins_before(&self, i: usize, id: &str, x: f32) -> usize {
    let pins = self.a.pins();
    let cells = self.panes[i].memory.hits.iter().filter_map(|h| Some((h.key.strip_prefix("bar/app:")?, h.at.mid().0)));
    cells.filter(|(c, at)| *at < x && !c.eq_ignore_ascii_case(id) && pins.iter().any(|p| p.eq_ignore_ascii_case(c))).count()
  }

  fn dragged(&mut self, i: usize, key: &str, from: (f32, f32), at: (f32, f32)) -> bool {
    let far = (at.0 - from.0).abs().max((at.1 - from.1).abs()) > 6.0;
    let hit = self.panes[i].memory.hits.iter().find(|h| h.key == key).cloned();
    if let Some((id, _)) = self.a.drag_pin.clone() {
      self.a.drag_pin = Some((id.clone(), at.0));
      let to = self.pins_before(i, &id, at.0);
      if self.a.pins().iter().position(|p| *p == id).is_some_and(|n| n != to) {
        self.a.move_pin(&id, to);
      }
      self.panes[i].dirty = true;
      return true;
    }
    if let Some(mut c) = self.a.carried.take() {
      let bar = self.panes[i].pieces.first().copied().unwrap_or_default();
      c.at = at;
      c.to = (at.1 >= bar.y - S8 && at.1 <= bar.b() + S8).then(|| self.pins_before(i, &c.id, at.0));
      self.a.carried = Some(c);
      self.panes[i].dirty = true;
      return true;
    }
    match hit.and_then(|h| h.drag.map(|d| (d, h.role)).or(None)) {
      Some((Drag::Pin(id), _)) if far => {
        let on_bar = key.starts_with("bar/");
        if on_bar && self.a.pins().iter().any(|p| p.eq_ignore_ascii_case(&id)) {
          self.a.drag_pin = Some((id, at.0));
        } else if !on_bar || (at.0 - from.0).abs() > 24.0 {
          self.a.carried = Some(Carried { id, at, to: None, screen: self.panes[i].screen.id });
        }
        self.panes[i].dirty = true;
        true
      }
      Some((Drag::Files(f), _)) if far => {
        self.pressed = None;
        self.panes[i].memory.down = None;
        self.a.wants.push(Want::DragOut(f));
        true
      }
      _ => {
        if let Some(f) = self.field().filter(|f| key.ends_with(&format!("/{f:?}"))) {
          self.caret_at(i, f, key, at, true);
        }
        false
      }
    }
  }

  fn caret_at(&mut self, i: usize, f: Field, key: &str, (x, y): (f32, f32), select: bool) {
    let Some(at) = self.panes[i].memory.hits.iter().find(|h| h.key == key).map(|h| h.at) else { return };
    if f == Field::NoteText {
      let inner = at.pad(S12);
      if let Some(e) = self.a.fields.get_mut(&f) {
        let shift = crate::ui::area_shift(self.gpu.spot(&e.text, BODY, inner.w, e.caret), inner.h);
        e.put(self.gpu.hit_page(&e.text, BODY, inner.w, (x - inner.x, y - inner.y + shift)), select);
      }
      return self.show_caret(i);
    }
    let icon = f != Field::ClaudeMessage;
    let start = at.x + S12 + if icon { 22.0 } else { 0.0 };
    let width = at.r() - S12 - start;
    if let Some(e) = self.a.fields.get_mut(&f) {
      let full = self.gpu.width(&e.text, BODY);
      let before = self.gpu.width(&e.text[..e.caret], BODY);
      let shift = if full <= width { 0.0 } else { (before - width * 0.8).clamp(0.0, full - width + 2.0) };
      let n = self.gpu.hit_text(&e.text, BODY, x - start + shift);
      e.put(n, select);
      self.show_caret(i);
    }
  }

  fn show_caret(&mut self, i: usize) {
    self.blink = Instant::now();
    self.panes[i].memory.caret_on = true;
    self.panes[i].dirty = true;
  }

  pub(super) fn line_up(&mut self, by: f32) {
    let Some(i) = self.open_pane() else { return };
    let Some(w) = self.panes[i].memory.hits.iter().find(|h| h.act == Act::Edit(Field::NoteText)).map(|h| h.at.w - S24) else { return };
    if let Some(e) = self.a.fields.get_mut(&Field::NoteText) {
      let at = self.gpu.spot(&e.text, BODY, w, e.caret);
      let y = at.mid().1 + by * at.h;
      let n = if y < 0.0 { 0 } else { self.gpu.hit_page(&e.text, BODY, w, (at.x, y)) };
      e.put(n, shift());
    }
  }

  fn on_shot(&self, i: usize, at: (f32, f32)) -> (f32, f32) {
    let (Some(s), Some(h)) = (&self.a.shot, self.panes[i].memory.hits.iter().find(|h| h.key == "Shot/canvas")) else { return at };
    let r = views::over::fit(s, h.at);
    let k = s.image.w as f32 / r.w.max(1.0);
    ((at.0 - r.x) * k, (at.1 - r.y) * k)
  }

  pub(super) fn slide(&mut self, i: usize, s: Slide) {
    let Some((_, key, ..)) = &self.pressed else { return };
    let m = &self.panes[i].memory;
    let (Some(r), Some(x)) = (m.hits.iter().find(|h| h.key == *key).map(|h| h.at), m.mouse.map(|m| m.0)) else { return };
    self.set_slide(s, ((x - r.x) / r.w.max(1.0)).clamp(0.0, 1.0));
  }

  pub(super) fn set_slide(&mut self, s: Slide, v: f32) {
    let a = &mut self.a;
    match s {
      Slide::Seek => {
        if let Some(p) = &mut a.playing {
          (p.at, p.taken) = (p.length * v as f64, Instant::now());
        }
      }
      Slide::Volume => {
        a.sound.volume = v;
        let _ = a.work.sound.send(audio::Ask::Volume(v));
      }
      Slide::AppVolume(pid) => {
        if let Some(x) = a.sound.apps.iter_mut().find(|x| x.pid == pid) {
          x.volume = v;
        }
        let _ = a.work.sound.send(audio::Ask::AppVolume(pid, v));
      }
      Slide::Brightness(n) => {
        if let Some(x) = a.light.screens.get_mut(n) {
          x.1 = v;
        }
        let _ = a.work.light.send(light::Ask::Set(n, v));
      }
      Slide::Zoom => {
        if let Some(s) = &mut a.shot {
          s.zoom = 1.0 + v * 4.0;
          if v == 0.0 {
            s.pan = (0.0, 0.0);
          }
        }
      }
      Slide::Mood => {
        if let Some(o) = a.today_data.orbit.as_mut().filter(|_| a.luna_up) {
          o.mood = Some(views::luna::mood_at(v));
        }
      }
    }
    self.all_dirty();
  }

  pub(super) fn slid(&mut self, s: Slide) {
    if let (Slide::Seek, Some(p)) = (s, &self.a.playing) {
      let _ = self.a.work.media.send(media::Ask::Seek(p.at));
    }
    if let (Slide::Mood, true, Some(mood)) = (s, self.a.luna_up, self.a.today_data.orbit.as_ref().and_then(|o| o.mood)) {
      self.a.act(Act::Luna(serde_json::json!({ "type": "mood", "value": mood })));
    }
  }

  pub(super) fn on_down(&mut self, i: usize, b: Button) {
    let p = &mut self.panes[i];
    if p.memory.hot.as_deref() != Some("bar/limits") {
      p.tip = None;
      p.tip_shown = false;
    }
    p.memory.show_focus = false;
    let Some(at) = p.memory.mouse else { return };
    let hit = p.under(at).cloned();
    if !hit.as_ref().is_some_and(|h| h.key.starts_with("Menu/")) && self.a.over.take().is_some() {
      p.dirty = true;
      if b == Button::Left && !hit.as_ref().is_some_and(|h| h.key.starts_with("bar/")) {
        self.pressed = None;
        return;
      }
    }
    p.memory.down = hit.as_ref().map(|h| h.key.clone());
    p.dirty = true;
    self.hover = None;
    self.pressed = hit.as_ref().map(|h| (self.panes[i].input.0 as isize, h.key.clone(), at, b));
    let Some(h) = hit.filter(|_| b == Button::Left) else { return };
    if let Some(s) = h.slide {
      self.sliding = Some(s);
      self.slide(i, s);
    } else if let Act::Edit(f) = h.act {
      self.panes[i].memory.focus = Some(h.key.clone());
      self.caret_at(i, f, &h.key, at, shift());
    } else if h.key == "Shot/canvas" && self.a.shot.as_ref().is_some_and(|s| s.drawing) {
      let from = self.on_shot(i, at);
      if let Some(s) = &mut self.a.shot {
        let text = self.a.fields.get(&Field::ShotText).map(|e| e.text.trim().to_string()).unwrap_or_default();
        if s.tool != Tool::Text || !text.is_empty() {
          s.marks.push(Mark::new(s.tool, from, s.colour, &text));
          self.drawing = true;
        }
      }
    }
  }

  pub(super) fn on_up(&mut self, i: usize, b: Button) {
    let p = &mut self.panes[i];
    p.memory.down = None;
    p.dirty = true;
    if std::mem::take(&mut self.drawing) {
      if let Some(s) = &mut self.a.shot {
        if s.marks.last_mut().is_some_and(|m| !m.done(&s.image)) {
          s.marks.pop();
        }
        if s.marks.last().is_some_and(Mark::is_text) {
          self.a.set_text(Field::ShotText, "");
        }
      }
    }
    let pressed = self.pressed.take();
    if let Some(s) = self.sliding.take() {
      return self.slid(s);
    }
    if self.a.drag_pin.take().is_some() {
      return;
    }
    if self.a.carried.is_some() {
      return self.a.put_down();
    }
    let Some((_, key, _, _)) = pressed.filter(|p| p.3 == b) else { return };
    let p = &self.panes[i];
    let Some(at) = p.memory.mouse else { return };
    let Some(h) = p.under(at).filter(|h| h.key == key).cloned() else { return };
    match b {
      Button::Left if matches!(h.act, Act::Edit(_)) => {}
      Button::Left => self.do_act(h.act, &h.key),
      Button::Middle => {
        if let Some(m) = h.middle {
          self.do_act(m, &h.key);
        }
      }
      Button::Right => match h.menu {
        Some(m) => self.do_act(m, &h.key),
        None if key.starts_with("bar/") => self.do_act(Act::BarMenu, &h.key),
        None => {}
      },
    }
  }

  pub(super) fn on_wheel(&mut self, i: usize, by: f32, at: (f32, f32)) {
    let p = &mut self.panes[i];
    let at = (at.0 / p.scale(), at.1 / p.scale());
    let key = p.under(at).map(|h| h.key.clone()).unwrap_or_default();
    if key == "bar/quick" || key == "Quick/volume" {
      let v = (self.a.sound.volume + by * 0.04).clamp(0.0, 1.0);
      return self.set_slide(Slide::Volume, v);
    }
    if key == "Shot/canvas" {
      if let Some(s) = &mut self.a.shot {
        let old = s.zoom;
        s.zoom = (s.zoom * (1.0 + by * 0.15)).clamp(1.0, 5.0);
        if let Some(h) = p.memory.hits.iter().find(|h| h.key == key) {
          let m = (at.0 - h.at.mid().0, at.1 - h.at.mid().1);
          let k = s.zoom / old;
          s.pan = if s.zoom <= 1.0 { (0.0, 0.0) } else { (m.0 - (m.0 - s.pan.0) * k, m.1 - (m.1 - s.pan.1) * k) };
        }
        p.dirty = true;
      }
      return;
    }
    p.scroll_by(at, by * 96.0);
  }
}
