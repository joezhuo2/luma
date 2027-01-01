use super::*;

impl App {
  pub(super) fn wifi(&mut self, ssid: String) {
    let known = self.net.networks.iter().find(|n| n.ssid == ssid);
    if known.is_some_and(|n| !n.known && !n.current && n.lock.free()) {
      let _ = self.work.net.send(net::Ask::Join(ssid, String::new()));
    } else {
      self.set_text(Field::WifiKey, "");
      self.saved.reveal = (self.saved.reveal.as_ref() != Some(&ssid)).then_some(ssid);
    }
  }

  pub(super) fn wifi_join(&mut self, ssid: String) {
    let key = self.text(Field::WifiKey).to_string();
    if self.net.joining == ssid {
    } else if key.len() < 8 {
      self.say('\u{E783}', "The Wi-Fi password is too short", "It has at least 8 characters", Mood::Bad);
    } else {
      let _ = self.work.net.send(net::Ask::Join(ssid, key));
    }
  }

  pub(super) fn set_startup(&mut self, id: String, on: bool) {
    let found = self.startup.as_mut().and_then(|s| s.as_mut().ok()).and_then(|l| l.iter_mut().find(|e| e.id() == id));
    if let Some(e) = found.filter(|_| !self.startup_busy.contains(&id)) {
      e.on = on;
      let e = e.clone();
      self.startup_busy.insert(id);
      self.load_startup(Some((e, on)));
    }
  }

  pub(super) fn wallpaper_step(&mut self, by: i32) {
    let (now, list) = &self.walls;
    if !list.is_empty() {
      let i = list.iter().position(|p| Some(p) == now.as_ref()).unwrap_or(0) as i32;
      let p = list[(i + by).rem_euclid(list.len() as i32) as usize].clone();
      self.act(Act::Wallpaper(p));
    }
  }

  pub(super) fn bin_empty(&mut self) {
    self.shut();
    let post = self.work.post.clone();
    crate::sys::worker("empty", move || {
      let done = crate::sys::trash::empty();
      post.send(Msg::Say(if done { "The Recycle Bin is empty" } else { "The Recycle Bin could not be emptied. A program may be using a file in it" }.into(), !done));
    });
  }

  pub(super) fn run_line(&mut self, line: String) {
    self.shut();
    let (exe, args) = match line.strip_prefix('"').and_then(|r| r.split_once('"')) {
      Some((e, a)) => (e.to_string(), a.trim().to_string()),
      None => line.split_once(' ').map(|(e, a)| (e.to_string(), a.trim().to_string())).unwrap_or((line.clone(), String::new())),
    };
    self.aside("run", format!("Could not run {exe}"), move || apps::open(&exe, &args, None));
  }

  pub fn want_level(&mut self) {
    let full = self.open.as_ref().is_some_and(|o| o.panel == Panel::Home) && self.tab == Tab::System || self.peek;
    let bar = self.cfg.items.iter().any(|i| ["cpu", "ram", "igpu", "gpu", "disk", "network"].contains(&i.as_str()));
    let level = if full { load::Level::Full } else if bar { load::Level::Bar } else { load::Level::Off };
    if level != self.level {
      self.level = level;
      let _ = self.work.load.send(level);
    }
  }

  pub(super) fn on_load(&mut self, l: load::Told) -> bool {
    match l {
      load::Told::Load(l) => {
        let rough = |l: load::Load| ((l.cpu * 100.0).round(), (l.ram * 100.0).round(), crate::ui::bytes(l.down), crate::ui::bytes(l.up));
        let same = rough(l) == rough(self.load);
        self.load = l;
        self.loads.push(l);
        if self.loads.len() > 60 {
          self.loads.remove(0);
        }
        return !same || self.is_open(Panel::Home);
      }
      load::Told::Full(s, p) => {
        let rough = |s: &stats::Stats| {
          let parts = [s.cpu, s.ram, s.cpu_temp.unwrap_or(-1.0), s.disk_active.unwrap_or(-1.0)].into_iter();
          parts.chain(s.gpus.iter().flat_map(|g| [g.usage, g.temp.unwrap_or(-1.0)])).map(|v| v.round() as i32).collect::<Vec<_>>()
        };
        let same = self.stats.as_ref().is_some_and(|o| rough(o) == rough(&s));
        self.net_peak = (self.net_peak * 0.98).max(s.net_down.max(s.net_up) as f32).max(NET_FLOOR);
        self.stats = Some(*s);
        if let Some(p) = p {
          self.processes = p;
          return true;
        }
        return !same;
      }
      load::Told::Health(h, b, d) => {
        self.disks = d;
        let new: Vec<warnings::Warning> = h.iter().filter(|w| !self.health.iter().any(|o| o.kind == w.kind)).cloned().collect();
        for w in new {
          self.moment(Moment { key: format!("health:{}", w.kind), icon: '\u{E7BA}', picture: None, text: w.message, detail: w.detail.unwrap_or_default(), act: Act::Many(vec![Act::Tab(Tab::System), Act::Open(Panel::Home)]), button: None, mood: Mood::Warn, until: Instant::now() + LONG });
        }
        (self.health, self.battery) = (h, b);
      }
    }
    true
  }

  pub(super) fn tile(&mut self, t: Tile) {
    match t {
      Tile::Wifi => {
        self.net.wifi = self.net.wifi.map(|on| !on);
        self.net.failed.clear();
        let _ = self.work.net.send(net::Ask::Wifi);
      }
      Tile::Bluetooth => {
        self.net.bluetooth = self.net.bluetooth.map(|on| !on);
        self.net.failed.clear();
        let _ = self.work.net.send(net::Ask::Bluetooth);
      }
      Tile::NightLight => self.act(Act::Url("ms-settings:nightlight".into())),
      Tile::Power => {
        self.light.power = self.light.power.map(|p| p.next());
        let _ = self.work.light.send(light::Ask::Power);
      }
      Tile::Colour => {
        self.shut();
        let post = self.work.post.clone();
        crate::sys::worker("colour", move || {
          if let Some(c) = crate::sys::colour::pick() {
            post.send(Msg::Colour(c));
          }
        });
      }
      Tile::Mute => {
        let _ = self.work.sound.send(audio::Ask::Mute);
      }
      Tile::MicMute => {
        let _ = self.work.sound.send(audio::Ask::MicMute);
      }
    }
  }

  pub(super) fn load_startup(&mut self, change: Option<(startup::Entry, bool)>) {
    static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let post = self.work.post.clone();
    crate::sys::worker("startup", move || {
      let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
      let problem = change.as_ref().and_then(|(e, on)| startup::set(e, *on).err());
      post.send(Msg::Startup(change.map(|c| c.0.id()), startup::list(), problem));
    });
  }

  pub(super) fn end(&mut self, name: String, run: impl FnOnce() -> Result<(), String> + Send + 'static) {
    self.ending = None;
    let post = self.work.post.clone();
    crate::sys::worker("end", move || {
      let (what, bad) = run().map_or_else(|e| (e, true), |_| (format!("Ended {name}"), false));
      post.send(Msg::Say(what, bad));
    });
  }

  pub(super) fn look_at_walls(&mut self) {
    let Some(area) = self.open.as_ref().and_then(|o| self.screens.iter().find(|s| s.id == o.screen)).map(|s| s.area) else { return };
    let post = self.work.post.clone();
    crate::sys::worker("walls", move || {
      let now = wallpaper::current(area);
      let near = now.as_deref().map(wallpaper::neighbours).unwrap_or_default();
      post.send(Msg::Walls(now, near));
    });
  }
}
