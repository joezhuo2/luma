use super::*;

impl App {
  pub(super) fn app_reveal(&mut self, id: String) {
    self.shut();
    let exe = if apps::is_path(&id) { id } else { self.windows.iter().find(|w| w.app == id).map(|w| w.exe.clone()).unwrap_or_default() };
    if exe.is_empty() {
      later(|| {
        apps::open("shell:AppsFolder", "", None);
      });
    } else {
      later(move || {
        apps::reveal(&exe);
      });
    }
  }

  pub(super) fn app_close(&mut self, id: String) {
    self.shut();
    for w in self.slots.iter().find(|s| s.id == id).map(|s| s.windows.clone()).unwrap_or_default() {
      win::close(w);
    }
  }

  pub(super) fn pin(&mut self, id: String) {
    self.back();
    let mut p = self.pins();
    if !p.iter().any(|x| x.eq_ignore_ascii_case(&id)) {
      p.push(id);
    }
    self.set_pins(p);
  }

  pub(super) fn unpin(&mut self, id: String) {
    self.back();
    let p = self.pins().into_iter().filter(|x| !x.eq_ignore_ascii_case(&id)).collect();
    self.set_pins(p);
  }

  pub(super) fn switch_to(&mut self, i: usize) {
    let id = self.switcher().get(i).map(|w| w.id);
    self.shut();
    if let Some(id) = id {
      win::focus(id);
    }
  }

  pub fn known_app(&self, id: &str) -> Option<&str> {
    let starts = |a: &&apps::App| !apps::is_path(id) && id.get(..a.id.len()).is_some_and(|s| s.eq_ignore_ascii_case(&a.id)) && id[a.id.len()..].starts_with('.');
    let same = self.installed.iter().find(|a| a.id.eq_ignore_ascii_case(id));
    same.or_else(|| self.installed.iter().filter(starts).max_by_key(|a| a.id.len())).map(|a| a.id.as_str())
  }

  pub(super) fn name_apps(&self, list: &mut [win::Win]) {
    for w in list {
      if let Some(id) = self.known_app(&w.app).filter(|id| *id != w.app) {
        w.app = id.into();
      }
    }
  }

  pub fn name_of(&self, id: &str) -> String {
    let named = self.installed.iter().find(|a| a.id.eq_ignore_ascii_case(id)).map(|a| a.name.clone());
    named.or_else(|| self.windows.iter().find(|w| w.app.eq_ignore_ascii_case(id)).and_then(|w| self.installed.iter().find(|a| a.id.eq_ignore_ascii_case(&w.exe)).map(|a| a.name.clone()))).unwrap_or_else(|| {
      let n = file_name(self.windows.iter().find(|w| w.app.eq_ignore_ascii_case(id) && !w.exe.is_empty()).map_or(id, |w| &w.exe));
      let n = n.strip_suffix(".exe").or(n.strip_suffix(".lnk")).unwrap_or(&n).to_string();
      let n = n.split('!').next().unwrap_or(&n).split('_').next().unwrap_or(&n).to_string();
      let mut c = n.chars();
      c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or(n)
    })
  }

  pub fn pins(&self) -> Vec<String> {
    self.cfg.pins.clone().unwrap_or_default()
  }

  fn set_pins(&mut self, pins: Vec<String>) {
    self.cfg.pins = Some(pins);
    self.save_config();
    self.arrange_slots();
  }

  pub fn move_pin(&mut self, id: &str, to: usize) {
    let mut p = self.pins();
    if let Some(from) = p.iter().position(|x| x == id) {
      let one = p.remove(from);
      p.insert(to.min(p.len()), one);
      self.set_pins(p);
    }
  }

  pub fn arrange_slots(&mut self) {
    let mut out: Vec<Slot> = self.pins().into_iter().map(|id| Slot { name: self.name_of(&id), id, windows: vec![], pinned: true }).collect();
    for w in &self.windows {
      let at = out.iter().position(|s| s.id.eq_ignore_ascii_case(&w.app) || s.id.eq_ignore_ascii_case(&w.exe));
      match at {
        Some(i) => out[i].windows.push(w.id),
        None => out.push(Slot { id: w.app.clone(), name: self.name_of(&w.app), windows: vec![w.id], pinned: false }),
      }
    }
    for s in &mut out {
      let old = self.slots.iter().find(|o| o.id == s.id);
      if let Some(old) = old {
        s.windows.sort_by_key(|w| old.windows.iter().position(|o| o == w).unwrap_or(usize::MAX));
      }
    }
    let order = |s: &Slot| self.slots.iter().position(|o| o.id == s.id).unwrap_or(usize::MAX);
    let pins = out.iter().filter(|s| s.pinned).count();
    out[pins..].sort_by_key(order);
    self.slots = out;
  }

  pub fn slots_on(&self, screen: isize) -> Vec<Slot> {
    let mut list = self.slots_here(screen);
    if let Some((c, n)) = self.carried.as_ref().filter(|c| c.screen == screen).and_then(|c| Some((c, c.to?))) {
      let old = list.iter().position(|s| s.id.eq_ignore_ascii_case(&c.id)).map(|i| list.remove(i));
      let s = old.unwrap_or_else(|| Slot { id: c.id.clone(), name: self.name_of(&c.id), ..Default::default() });
      list.insert(n.min(list.len()), Slot { pinned: true, ..s });
    }
    list
  }

  pub fn held(&self, id: &str) -> Option<f32> {
    let pinned = self.drag_pin.as_ref().filter(|d| d.0 == id).map(|d| d.1);
    pinned.or_else(|| self.carried.as_ref().filter(|c| c.to.is_some() && c.id.eq_ignore_ascii_case(id)).map(|c| c.at.0))
  }

  pub fn put_down(&mut self) {
    let Some(c) = self.carried.take() else { return };
    let Some(to) = c.to else { return };
    let mut p: Vec<String> = self.pins().into_iter().filter(|x| !x.eq_ignore_ascii_case(&c.id)).collect();
    p.insert(to.min(p.len()), c.id);
    self.set_pins(p);
  }

  fn slots_here(&self, screen: isize) -> Vec<Slot> {
    if !self.cfg.own_screen_apps {
      return self.slots.clone();
    }
    let here = |w: &isize| self.windows.iter().any(|i| i.id == *w && i.screen == screen);
    self.slots.iter().filter_map(|s| {
      let windows: Vec<isize> = s.windows.iter().copied().filter(here).collect();
      (s.pinned || !windows.is_empty()).then(|| Slot { windows, ..s.clone() })
    }).collect()
  }

  pub fn look_at_windows(&mut self) -> bool {
    let mut list = win::list();
    self.name_apps(&mut list);
    let front = win::front();
    let changed = list != self.windows || front != self.front;
    if !changed {
      return false;
    }
    if self.windows.iter().any(|w| w.id == front) || list.iter().any(|w| w.id == front) {
      self.recent.retain(|w| *w != front);
      self.recent.insert(0, front);
    }
    self.recent.retain(|w| list.iter().any(|l| l.id == *w));
    self.loud.retain(|w| *w != front && list.iter().any(|l| l.id == *w));
    self.renew_windows(list);
    self.front = front;
    self.time_front();
    self.arrange_slots();
    true
  }

  pub fn renew_windows(&mut self, list: Vec<win::Win>) {
    let picked = self.is_open(Panel::Switcher).then(|| self.switcher().get(self.pick).map(|w| w.id)).flatten();
    self.windows = list;
    if let Some(id) = picked {
      let now = self.switcher();
      self.pick = now.iter().position(|w| w.id == id).unwrap_or(self.pick.min(now.len().saturating_sub(1)));
    }
  }

  pub fn time_front(&mut self) {
    let app = self.cfg.screen_time.then(|| self.windows.iter().find(|w| w.id == self.front && !w.minimized).map(|w| w.app.clone())).flatten();
    let now = when::now();
    self.clock.front(app, now, &when::local(now).day.key(), idle_seconds());
  }

  pub fn window(&self, id: isize) -> Option<&win::Win> {
    self.windows.iter().find(|w| w.id == id)
  }

  pub(super) fn slot(&mut self, id: &str, new: bool) {
    let Some(s) = self.slots.iter().find(|s| s.id == id).cloned() else { return self.launch(id) };
    if new || s.windows.is_empty() {
      return self.launch(id);
    }
    if let Some(i) = s.windows.iter().position(|w| *w == self.front) {
      if s.windows.len() == 1 {
        return later(move || win::minimize(s.windows[0]));
      }
      let next = s.windows[(i + 1) % s.windows.len()];
      return win::focus(next);
    }
    let last = self.recent.iter().find(|r| s.windows.contains(r)).copied().unwrap_or(s.windows[0]);
    win::focus(last);
  }

  pub(super) fn launch(&mut self, id: &str) {
    *self.saved.used.entry(id.into()).or_default() += 1;
    if crate::term::is_us(id) {
      return self.terminal(crate::term::Ask { window: true, ..Default::default() });
    }
    let (id, name, post) = (id.to_string(), self.name_of(id), self.work.post.clone());
    crate::sys::worker("launch", move || {
      let files = crate::files::is_us(&id);
      if !(files && crate::files::show("")) && !apps::launch(&id) {
        post.send(Msg::Say(if files { crate::files::why_not().into() } else { format!("Could not open {name}") }, true));
      }
    });
  }

  pub(super) fn load_apps(&mut self) {
    if self.installed.is_empty() {
      self.reload_apps();
    }
    if self.settings.is_empty() {
      let post = self.work.post.clone();
      crate::sys::worker("settings", move || post.send(Msg::Settings(settings::all())));
    }
    self.typed(Field::Start);
  }

  pub fn reload_apps(&self) {
    let post = self.work.post.clone();
    crate::sys::worker("apps", move || post.send(Msg::Installed(apps::installed(), apps::steam_games())));
  }

  pub fn switcher(&self) -> Vec<&win::Win> {
    let find = self.text(Field::Switcher).to_lowercase();
    let same = self.same.as_ref().map(|id| self.slots.iter().find(|s| s.id == *id).map(|s| &s.windows[..]).unwrap_or_default());
    let here = self.windows.iter().filter(|w| same.is_none_or(|s| s.contains(&w.id)));
    let mut list: Vec<&win::Win> = here.filter(|w| find.is_empty() || w.title.to_lowercase().contains(&find) || self.name_of(&w.app).to_lowercase().contains(&find)).collect();
    list.sort_by_key(|w| self.recent.iter().position(|r| *r == w.id).unwrap_or(usize::MAX));
    list
  }

  pub fn switch_same(&mut self, by: i32) {
    let Some(id) = self.slots.iter().find(|s| s.windows.len() > 1 && s.windows.contains(&self.front)).map(|s| s.id.clone()) else { return };
    self.set_text(Field::Switcher, "");
    self.toggle(Panel::Switcher, "pill");
    self.same = Some(id);
    self.step(by);
  }

  pub(super) fn step(&mut self, by: i32) {
    let n = self.switcher().len() as i32;
    if n > 0 {
      self.pick = (self.pick as i32 + by).rem_euclid(n) as usize;
    }
  }

  pub(super) fn switch_key(&mut self, vk: u16, c: Option<char>) {
    match vk {
      0x1B => self.shut(),
      0x25 | 0x26 => self.step(-1),
      0x27 | 0x28 => self.step(1),
      0x0D => self.act(Act::SwitchTo(self.pick)),
      0x2E => {
        if let Some(w) = self.switcher().get(self.pick).map(|w| w.id) {
          win::close(w);
        }
      }
      0x08 => {
        let mut t = self.text(Field::Switcher).to_string();
        t.pop();
        self.set_text(Field::Switcher, &t);
      }
      _ => {
        if let Some(d) = c.filter(|_| self.text(Field::Switcher).is_empty()).and_then(|c| c.to_digit(10)).filter(|d| *d > 0) {
          if (d as usize) <= self.switcher().len() {
            self.act(Act::SwitchTo(d as usize - 1));
          }
        } else if let Some(c) = c.filter(|c| !c.is_control()) {
          let t = format!("{}{c}", self.text(Field::Switcher));
          self.set_text(Field::Switcher, &t);
        }
      }
    }
  }
}
