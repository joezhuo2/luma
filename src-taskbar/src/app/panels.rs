use super::*;

impl App {
  pub(super) fn open_panel(&mut self, p: Panel) {
    let screen = self.open.as_ref().map(|o| o.screen).unwrap_or_else(|| self.front_screen());
    let from = if self.clicked.is_empty() { "pill".into() } else { self.clicked.clone() };
    self.show(p, screen, &from, None);
  }

  pub(super) fn set_tab(&mut self, t: Tab) {
    self.tab = t;
    self.ending = None;
    if t != Tab::System {
      self.space.hide();
    }
    if t != Tab::Apps {
      self.uninstall.hide();
    }
    self.enter_tab();
    self.want_level();
  }

  pub(super) fn tray_move(&mut self, k: String) {
    self.shut();
    match self.cfg.tray_hidden.iter().position(|p| *p == k) {
      Some(i) => {
        self.cfg.tray_hidden.remove(i);
      }
      None => self.cfg.tray_hidden.push(k),
    }
    self.save_config();
  }

  fn left_panel(&mut self) {
    match self.open.as_ref().map(|o| o.panel) {
      Some(Panel::Quick) => {
        let _ = self.work.net.send(net::Ask::Full(false));
        (self.networks, self.saved.reveal) = (false, None);
        let _ = self.work.sound.send(audio::Ask::Apps(false));
      }
      Some(Panel::Home) => {
        self.save_state();
        self.space.hide();
        self.uninstall.hide();
      }
      Some(Panel::Start) => {
        let _ = self.work.find.send(String::new());
        self.found = Default::default();
      }
      Some(Panel::Switcher) => self.same = None,
      _ => {}
    }
    self.ending = None;
    self.preview = None;
    let drop: Vec<String> = self.pictures.keys().filter(|k| k.starts_with("file:") || k.starts_with("wall:")).cloned().collect();
    for k in drop {
      self.pictures.remove(&k);
      self.asked.borrow_mut().remove(&k);
    }
  }

  pub fn back(&mut self) {
    if self.over.take().is_none() {
      self.shut();
    }
  }

  pub fn top(&self) -> Option<Panel> {
    self.over.as_ref().or(self.open.as_ref()).map(|o| o.panel)
  }

  pub fn show(&mut self, panel: Panel, screen: isize, from: &str, at: Option<(f32, f32)>) {
    self.over = None;
    if panel == Panel::Menu && self.open.as_ref().is_some_and(|o| o.screen == screen && from.starts_with(&format!("{:?}/", o.panel))) {
      self.over = Some(Open { panel, screen, from: from.into(), at });
      return;
    }
    if self.open.as_ref().is_some_and(|o| o.panel == panel && o.from == from && o.screen == screen) && panel != Panel::Menu {
      return self.shut();
    }
    if self.open.is_some() {
      self.left_panel();
    }
    self.open = Some(Open { panel, screen, from: from.into(), at });
    self.moments.retain(|m| !m.key.starts_with("say:"));
    match panel {
      Panel::Start => {
        self.set_text(Field::Start, "");
        self.load_apps();
      }
      Panel::Clips => self.set_text(Field::Clips, ""),
      Panel::Quick => {
        let _ = self.work.net.send(net::Ask::Full(true));
        let _ = self.work.light.send(light::Ask::Refresh);
        let _ = self.work.sound.send(audio::Ask::Apps(true));
      }
      Panel::Calendar => {
        self.month = 0;
        self.day = self.today;
      }
      Panel::Wallpaper => self.look_at_walls(),
      Panel::Home => self.enter_tab(),
      _ => {}
    }
    self.pick = 0;
    self.want_level();
    if panel != Panel::Preview && panel != Panel::Switcher {
      self.wants.push(Want::Keyboard);
    }
  }

  fn enter_tab(&mut self) {
    if self.tab == Tab::Startup {
      self.load_startup(None);
    }
    if self.tab == Tab::Apps {
      self.enter_apps();
    }
    if self.tab == Tab::Stocks {
      self.refresh_quotes(true);
    }
    if self.tab == Tab::Notes {
      self.call_quietly("action", json!({ "action": { "type": "note-tags" } }));
    }
  }

  pub fn shut(&mut self) {
    self.over = None;
    if self.open.is_none() {
      return;
    }
    self.left_panel();
    let quiet = self.open.as_ref().is_some_and(|o| o.panel == Panel::Preview || o.panel == Panel::Switcher);
    self.open = None;
    self.want_level();
    if !quiet {
      self.wants.push(Want::LetGo);
    }
  }

  pub(super) fn shut_for(&mut self, panels: &[Panel]) {
    if self.open.as_ref().is_some_and(|o| panels.contains(&o.panel)) {
      self.shut();
    }
  }

  pub fn is_open(&self, p: Panel) -> bool {
    self.open.as_ref().is_some_and(|o| o.panel == p)
  }

  pub fn toggle(&mut self, panel: Panel, from: &str) {
    let screen = self.front_screen();
    let screen = if self.cfg.all_screens { screen } else { self.screens.first().map(|s| s.id).unwrap_or(screen) };
    self.show(panel, screen, from, None);
  }

  pub fn front_screen(&self) -> isize {
    let mut p = Default::default();
    let _ = unsafe { windows::Win32::UI::WindowsAndMessaging::GetCursorPos(&mut p) };
    self.screens.iter().find(|s| p.x >= s.area.left && p.x < s.area.right && p.y >= s.area.top && p.y < s.area.bottom).or(self.screens.first()).map(|s| s.id).unwrap_or(0)
  }

  pub(super) fn page(&mut self, p: &'static str) {
    self.shut();
    let post = self.work.post.clone();
    later(move || {
      let run = |exe: &str, args: &str| apps::open(exe, args, None);
      match p {
        "lock" => run("rundll32.exe", "user32.dll,LockWorkStation"),
        "sleep" => {
          let slept = unsafe { windows::Win32::System::Power::SetSuspendState(false, false, false) };
          if !slept {
            post.send(Msg::Say("Windows did not go to sleep. Try it from the Windows Start menu".into(), true));
          }
          slept
        }
        "restart" => run("shutdown.exe", "/r /t 0"),
        "shutdown" => run("shutdown.exe", "/s /t 0"),
        page => run(&format!("ms-settings:{page}"), ""),
      };
    });
  }

  pub(super) fn flip(&mut self, what: &str) {
    let c = &mut self.cfg;
    match what {
      "floating" => c.floating = !c.floating,
      "calm" => c.calm = !c.calm,
      "private" => c.private = !c.private,
      "sounds" => c.sounds = !c.sounds,
      "ownScreen" => c.own_screen_apps = !c.own_screen_apps,
      "middle" => c.middle_closes = !c.middle_closes,
      "top" => c.edge = if c.edge == Edge::Top { Edge::Bottom } else { Edge::Top },
      "hide" => c.hide = if c.hide == Hide::Always { Hide::Never } else { Hide::Always },
      _ => return,
    }
    self.save_config();
    self.wants.push(Want::Settings);
  }

  pub(super) fn open_menu(&mut self, menu: Vec<Item>) {
    self.menu = menu;
    self.menu_pick = usize::MAX;
  }

  pub fn app_menu(&mut self, id: &str) {
    let s = self.slots.iter().find(|s| s.id == id).cloned();
    let (pinned, windows) = s.map(|s| (s.pinned, s.windows)).unwrap_or((self.pins().iter().any(|p| p == id), vec![]));
    let id = id.to_string();
    if crate::term::is_us(&id) {
      let mut m = self.terminal_menu();
      m.insert(1, if pinned { item('\u{E77A}', "Unpin from the bar", Act::Unpin(id)) } else { item('\u{E718}', "Pin to the bar", Act::Pin(id)) });
      return self.open_menu(m);
    }
    let mut m = vec![item('\u{E8A7}', if windows.is_empty() { "Open" } else { "Open a new window" }, Act::AppNew(id.clone()))];
    m.push(if pinned { item('\u{E77A}', "Unpin from the bar", Act::Unpin(id.clone())) } else { item('\u{E718}', "Pin to the bar", Act::Pin(id.clone())) });
    m.push(item('\u{E7EF}', "Run as administrator", Act::AppAdmin(id.clone())));
    m.push(item('\u{E838}', "Show the file", Act::AppReveal(id.clone())));
    m.push(item('\u{E74D}', "Uninstall…", Act::AppUninstall(id.clone())));
    if !windows.is_empty() {
      let label = if windows.len() > 1 { format!("Close {} windows", windows.len()) } else { "Close".into() };
      m.push(Item { danger: true, ..item('\u{E711}', &label, Act::AppClose(id)) });
    }
    self.open_menu(m);
  }

  pub fn bin_menu(&mut self, sure: bool) {
    self.shut();
    let n = self.bin.map_or(0, |b| b.0);
    let mut m = if sure {
      let label = if n == 1 { "Delete 1 item for good".into() } else { format!("Delete {n} items for good") };
      vec![Item { danger: true, ..item('\u{E74D}', &label, Act::BinEmpty) }, item('\u{E7A7}', "Keep", Act::Close)]
    } else {
      let mut m = vec![item('\u{E838}', "Open", Act::BinOpen), item('\u{E713}', "Taskbar settings", Act::OpenLuna("settings:taskbar"))];
      if n > 0 {
        m.insert(0, Item { danger: true, ..item('\u{E74D}', "Empty the Recycle Bin…", Act::BinMenu(true)) });
      }
      m
    };
    if sure && self.cfg.edge == Edge::Top {
      m.reverse();
    }
    self.open_menu(m);
  }

  pub fn bar_menu(&mut self) {
    let c = &self.cfg;
    let sw = |label: &str, on: bool, what: &'static str| Item { on: Some(on), ..item('\u{E73E}', label, Act::Toggle(what)) };
    let mut m = vec![
      sw("Privacy mode", c.private, "private"),
      sw("Hide while apps are open", c.hide == Hide::Always, "hide"),
      sw("Bar at the top", c.edge == Edge::Top, "top"),
      sw("Panels float above the bar", c.floating, "floating"),
      item('\u{E9D9}', "Task Manager", Act::TaskManager),
      item('\u{E713}', "Taskbar settings", Act::OpenLuna("settings:taskbar")),
    ];
    m.push(Item { danger: true, ..item('\u{E711}', "Turn the bar off", Act::Many(vec![Act::Close, Act::Quit])) });
    self.open_menu(m);
  }

  pub fn typed(&mut self, f: Field) {
    match f {
      Field::Start => {
        let find = self.text(Field::Start).trim().to_string();
        if self.found.0 != find {
          if find.is_empty() {
            self.found = Default::default();
          }
          let _ = self.work.find.send(if find.chars().count() > 1 { find.clone() } else { String::new() });
        }
        self.pick = 0;
        self.search();
      }
      Field::Clips | Field::Switcher => self.pick = 0,
      _ => {}
    }
  }

  pub(super) fn search(&mut self) {
    let find = self.text(Field::Start).to_string();
    let files = if self.found.0 == find.trim() { &self.found.1[..] } else { &[] };
    self.hits = search::look(&find, &search::Shelf { apps: &self.installed, games: &self.games, used: &self.saved.used, files, settings: &self.settings, pages: &self.today_data.pages, repos: &self.today_data.repos, luna: self.luna_up });
  }

  pub fn take_files(&mut self, files: Vec<String>, text: String) {
    self.saved.put(self.now, files, text);
    self.save_state();
  }

  pub fn dropped(&mut self, on: Option<Act>, files: Vec<String>, text: String) {
    self.dropping = None;
    match (on, files.is_empty()) {
      (Some(Act::Tab(Tab::Convert)), false) => self.give_converter(files),
      (Some(Act::Tab(Tab::Agents)), false) => self.give_session(&files),
      (Some(Act::NoteAttach), false) => {
        for f in files {
          if !self.saved.drafts.files.contains(&f) {
            self.saved.drafts.files.push(f);
          }
        }
        self.save_state();
      }
      (Some(Act::BinOpen), true) => {}
      (Some(Act::BinOpen), false) => {
        let post = self.work.post.clone();
        crate::sys::worker("recycle", move || {
          let all = files.len();
          let missed = crate::files::recycle(files.into_iter().map(PathBuf::from).collect());
          post.send(match missed.first() {
            None => Msg::Say(format!("Moved {all} item{} to the Recycle Bin", if all == 1 { "" } else { "s" }), false),
            Some(why) => Msg::Say(format!("{} of {all} not deleted. {why}", missed.len()), true),
          });
        });
      }
      (Some(Act::TerminalOpen), true) => {}
      (Some(Act::TerminalOpen), false) => {
        let mut dirs: Vec<PathBuf> = files.iter().map(PathBuf::from).filter_map(|p| if p.is_dir() { Some(p) } else { p.parent().map(|d| d.to_path_buf()) }).collect();
        dirs.sort();
        dirs.dedup();
        dirs.truncate(8);
        for dir in dirs {
          self.terminal(crate::term::Ask { dir: Some(dir), ..Default::default() });
        }
      }
      (Some(Act::App(id)), false) => {
        for f in files {
          let id = id.clone();
          later(move || {
            apps::open(&if apps::is_path(&id) { id } else { apps::shell_name(&id) }, &format!("\"{f}\""), None);
          });
        }
      }
      _ => {
        let n = files.len();
        self.take_files(files, text);
        self.say('\u{E7B8}', "Added to Stash", &if n > 1 { format!("{n} files") } else { String::new() }, Mood::Good);
      }
    }
  }
}
