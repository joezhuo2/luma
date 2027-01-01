use super::*;

impl Host {
  pub(super) fn take_over(&mut self) {
    let t = self.a.cfg.takeover.clone();
    if !self.trial && !self.took {
      if self.guard.is_none() {
        self.guard = guard::detached(&["--guard", &std::process::id().to_string()]).ok();
      }
      if self.guard.is_some() && guard::hide_windows_bar().is_ok() {
        self.took = true;
        self.watch_explorer();
        tray::start(self.a.work.post.with(Msg::Tray));
        self.tray_on = true;
      } else {
        self.a.say('\u{E783}', "The Windows taskbar was kept", "Luna could not start its safety check", app::Mood::Bad);
      }
    }
    if self.took && self.a.cfg.bin {
      guard::hide_desktop_bin();
    } else if self.took {
      guard::show_desktop_bin();
    }
    let chord = |key: &str| if t.capture { keys::chord(key) } else { 0 };
    keys::take(Taken { print: t.capture, shot: chord(&self.a.cfg.capture_key), film: chord(&self.a.cfg.record_key), start: t.start, slots: self.took, clipboard: t.clipboard, quick: t.quick, switcher: t.switcher, same_app: t.same_app, copy_text: t.copy_text, files: false, terminal: self.a.cfg.terminal, talk: self.a.cfg.dictation.key() });
  }

  pub(super) fn watch_explorer(&mut self) {
    unsafe {
      if !self.shown_hook.is_invalid() {
        let _ = UnhookWinEvent(self.shown_hook);
      }
      let pid = guard::bars().first().map(|w| win::process_of(*w)).unwrap_or(0);
      self.shown_hook = if pid == 0 { HWINEVENTHOOK::default() } else { SetWinEventHook(EVENT_OBJECT_SHOW, EVENT_OBJECT_SHOW, None, Some(on_shown), pid, 0, WINEVENT_OUTOFCONTEXT) };
    }
  }

  pub(super) fn give_back(&mut self) {
    if self.tray_on {
      tray::stop();
      self.tray_on = false;
      self.a.tray.clear();
    }
    if self.took {
      dock::free(&self.dock);
      guard::restore();
      self.took = false;
    }
  }

  pub(super) fn arrange(&mut self) {
    for p in &mut self.panes {
      p.drop_thumbs();
      p.surface = None;
      drops::refuse(p.input);
      unsafe {
        let _ = DestroyWindow(p.show);
        let _ = DestroyWindow(p.input);
      }
    }
    self.panes.clear();
    let screens = win::screens();
    self.a.screens = screens.clone();
    self.a.shut();
    let mut strips = vec![];
    for s in screens.into_iter().filter(|s| self.a.cfg.all_screens || s.main) {
      let area = s.area;
      let bar = (BAR * s.scale).round() as i32;
      let top = self.a.cfg.edge == Edge::Top;
      let input = window(INPUT, WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW, area);
      let mut edge = if top { area.top } else { area.bottom };
      let keep = self.a.cfg.hide == Hide::Never;
      if !self.took {
        edge = if top { s.work.top } else { s.work.bottom };
      } else if keep {
        let at = if top { RECT { bottom: area.top + bar, ..area } } else { RECT { top: area.bottom - bar, ..area } };
        strips.push(dock::Strip { window: input.0 as isize, at, top });
      }
      let tall = ((TALL * s.scale) as i32).min(if top { area.bottom - edge } else { edge - area.top });
      let place = if top { RECT { top: edge, bottom: edge + tall, ..area } } else { RECT { top: edge - tall, bottom: edge, ..area } };
      let show = window(SHOW, WS_EX_NOREDIRECTIONBITMAP | WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, place);
      unsafe {
        no_region(input);
        let _ = SetLayeredWindowAttributes(input, COLORREF(0), 1, LWA_ALPHA);
        let _ = SetWindowPos(input, Some(HWND_TOPMOST), place.left, place.top, place.right - place.left, place.bottom - place.top, SWP_NOACTIVATE);
        let _ = SetLayeredWindowAttributes(show, COLORREF(0), 255, LWA_ALPHA);
      }
      let mut p = Pane::new(s, show, input, place);
      p.surface = self.gpu.surface(show, (place.right - place.left) as u32, tall as u32).ok();
      let id = input.0 as isize;
      drops::accept(input, move |d| {
        push(Ev::Drop(id, d));
        true
      });
      p.look_covered(&self.a);
      self.panes.push(p);
    }
    let _ = self.dock.send(dock::Ask::Hold(strips));
    self.scenes();
    self.fullscreen(true);
  }

  fn scenes(&mut self) {
    self.gen += 1;
    for p in &self.panes {
      let (id, area, gen, post) = (p.screen.id, p.screen.area, self.gen, self.a.work.post.clone());
      sys::worker("wallpaper", move || {
        let s = wallpaper::scene(area);
        post.send(Msg::Scene(id, gen, s));
      });
    }
  }

  pub(super) fn fullscreen(&mut self, all: bool) {
    let front = win::front();
    for p in &mut self.panes {
      let full = win::covers(front, p.screen.area) && self.a.open.is_none();
      unsafe {
        let shown = IsWindowVisible(p.show).as_bool();
        if shown == full || all {
          let how = if full { SW_HIDE } else { SW_SHOWNOACTIVATE };
          let _ = ShowWindow(p.show, how);
          let _ = ShowWindow(p.input, how);
          p.dirty = !full;
        }
      }
    }
  }

  pub(super) fn check_screens(&mut self) {
    let now = win::screens();
    let same = now.len() == self.a.screens.len() && now.iter().zip(&self.a.screens).all(|(x, y)| x.id == y.id && x.area == y.area && x.scale == y.scale && (self.took || x.work == y.work || self.a.cfg.hide == Hide::Never));
    if !same {
      return self.arrange();
    }
    if std::mem::take(&mut self.repaper) {
      self.scenes();
    }
  }
}
