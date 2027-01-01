use super::*;

impl Host {
  pub(super) fn on_drop(&mut self, i: usize, d: drops::Drop) {
    let k = self.panes[i].scale();
    match d {
      drops::Drop::Over(x, y, files) => {
        let at = (x / k, y / k);
        let on = self.drop_on(i, at);
        if self.a.dropping != Some(files) || self.a.drop_on != on {
          self.a.dropping = Some(files);
          self.a.drop_on = on;
          self.all_dirty();
        }
        let p = &mut self.panes[i];
        p.memory.mouse = Some(at);
        p.dirty = true;
        let hit = p.under(at).map(|h| (h.key.clone(), h.act.clone()));
        p.memory.hot = hit.as_ref().map(|h| h.0.clone());
        let over = match hit {
          Some((k, _)) if k == "bar/pill" && self.a.open.is_none() => Some(Act::Many(vec![Act::Tab(Tab::Stash), Act::Open(Panel::Home)])),
          Some((k, a)) if k == "bar/convert" && (self.a.tab != Tab::Convert || !self.a.is_open(Panel::Home)) => Some(if self.a.is_open(Panel::Home) { Act::Tab(Tab::Convert) } else { a }),
          Some((_, Act::Tab(t))) if t != self.a.tab => Some(Act::Tab(t)),
          _ => None,
        };
        self.drop_over = match (over, self.drop_over.take()) {
          (Some(a), Some((b, t))) if a == b => Some((b, t)),
          (Some(a), _) => Some((a, Instant::now())),
          (None, _) => None,
        };
      }
      drops::Drop::Gone => {
        self.a.dropping = None;
        self.drop_over = None;
        if self.a.open.is_some() {
          self.a.wants.push(Want::Keyboard);
        }
        self.all_dirty();
      }
      drops::Drop::Files(x, y, f) => self.dropped((x / k, y / k), i, f, String::new()),
      drops::Drop::Text(x, y, t) => self.dropped((x / k, y / k), i, vec![], t),
    }
  }

  fn dropped(&mut self, at: (f32, f32), i: usize, files: Vec<String>, text: String) {
    let on = self.drop_on(i, at);
    if let Some((k, a)) = self.panes[i].under(at).map(|h| (h.key.clone(), h.act.clone())) {
      if k == "bar/convert" && !files.is_empty() && !self.a.is_open(Panel::Home) {
        self.do_act(a, &k);
      }
    }
    self.a.dropped(on, files, text);
    self.all_dirty();
  }

  fn drop_on(&self, i: usize, at: (f32, f32)) -> Option<Act> {
    let home = self.a.is_open(Panel::Home);
    match self.panes[i].under(at).map(|h| (h.key.clone(), h.act.clone())) {
      Some((k, a @ Act::App(_))) if k.starts_with("bar/app:") => Some(a),
      Some((_, a @ (Act::BinOpen | Act::TerminalOpen))) => Some(a),
      Some((k, _)) if k == "bar/convert" => Some(Act::Tab(Tab::Convert)),
      Some((_, a @ Act::Tab(_))) if home => Some(a),
      Some((k, _)) if home && !k.starts_with("bar/") => match self.a.tab {
        Tab::Convert => Some(Act::Tab(Tab::Convert)),
        Tab::Agents => Some(Act::Tab(Tab::Agents)),
        Tab::Notes => Some(Act::NoteAttach),
        _ => None,
      },
      _ => None,
    }
  }
}
