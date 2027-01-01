use super::*;

impl App {
  pub(super) fn film_gif(&mut self, path: String) {
    let preset = json!({ "name": "GIF", "wheel": "convert", "format": "gif", "fps": 15, "max_dim": 960 });
    self.moments.retain(|m| m.key != "film");
    if !self.call("converter_start", json!({ "paths": [path], "preset": preset }), Asked::Convert) {
      self.say('\u{E783}', "Luna is not open", "Open it to make a GIF", Mood::Warn);
    }
  }

  pub fn start_talking(&mut self, to: isize) {
    let turn = self.talk.0 + 1;
    let on = self.luna_action(json!({ "type": "dictate", "op": "start" }), Asked::Mic(turn));
    self.talk = (turn, on, to);
    if on {
      self.talk_pill("Turning the microphone on", "", Mood::Plain, 60);
    }
  }

  pub(super) fn stop_talking(&mut self, keep: bool) {
    let (turn, true, to) = self.talk else { return };
    self.talk.1 = false;
    self.moments.retain(|m| m.key != "talk");
    if !keep {
      self.luna_action(json!({ "type": "dictate", "op": "cancel" }), Asked::Quiet);
    } else if self.luna_action(json!({ "type": "dictate", "op": "stop" }), Asked::Written(turn, to)) {
      self.talk_pill("Writing", "", Mood::Plain, 150);
    }
  }

  pub(super) fn talk_pill(&mut self, text: &str, detail: &str, mood: Mood, seconds: u64) {
    self.moment(Moment { key: "talk".into(), icon: '\u{E720}', picture: None, text: text.into(), detail: detail.into(), act: Act::None, button: None, mood, until: Instant::now() + Duration::from_secs(seconds) });
  }

  pub fn written(&mut self, text: &str, there: bool) {
    let head = if there { "Typed" } else { "Not typed" };
    let detail = if !there { "Window changed" } else if self.cfg.private { "" } else { text };
    let mood = if there { Mood::Good } else { Mood::Warn };
    let copy = Act::CopyText(text.into());
    self.moment(Moment { key: "talk:done".into(), icon: '\u{E720}', picture: None, text: head.into(), detail: detail.into(), act: copy.clone(), button: Some(("Copy".into(), copy)), mood, until: Instant::now() + if there { SHORT } else { LONG } });
  }

  pub(super) fn read_screen(&self) {
    let post = self.work.post.clone();
    crate::sys::worker("text", move || {
      if let Some(r) = ocr::copy() {
        post.send(Msg::Read(r));
      }
    });
  }

  pub(super) fn on_read(&mut self, r: Result<String, ocr::Problem>) {
    match r {
      Err((what, detail)) => self.say('\u{E783}', what, detail, Mood::Bad),
      Ok(t) if t.is_empty() => self.say('\u{E783}', "No text found", "Drag over the text to copy", Mood::Warn),
      Ok(t) if clip::write_text(win::handle(self.work.post.wake), &t) => self.say('\u{E73E}', "Text copied", &copied(self.cfg.private, &t), Mood::Good),
      Ok(_) => self.say('\u{E783}', "Could not copy", "Another app is using the clipboard", Mood::Bad),
    }
  }

  pub(super) fn take_picture(&self) {
    let post = self.work.post.clone();
    crate::sys::worker("capture", move || {
      if let Some(r) = capture::picture(&shots_dir(), post.wake) {
        post.send(Msg::Captured(r));
      }
    });
  }

  pub(super) fn record(&mut self) {
    if self.film.take().is_some() {
      self.film_moment('\u{E74E}', "Stopping the recording", "", Act::None, None, Mood::Plain, FOREVER);
    } else if !self.filming {
      let post = self.work.post.clone();
      crate::sys::worker("film", move || {
        if let Some(r) = capture::area() {
          post.send(Msg::FilmArea(r));
        }
      });
    }
  }

  pub(super) fn start_film(&mut self, area: windows::Win32::Foundation::RECT) {
    if self.filming {
      return;
    }
    let order = film::Order { area, sound: self.cfg.record_sound, mic: self.cfg.record_mic };
    match film::start(order, &films_dir(), self.work.post.with(Msg::Film)) {
      Ok(f) => {
        (self.film, self.filming) = (Some(f), true);
        self.film_moment('\u{E7C8}', "Getting ready to record", "", Act::None, Some(("Cancel".into(), Act::Record)), Mood::Plain, FOREVER);
      }
      Err(_) => self.say('\u{E783}', "The recording did not start", "Try again", Mood::Bad),
    }
  }

  pub fn on_film(&mut self, t: film::Told) {
    match t {
      film::Told::Time(s) if self.film.is_some() => {
        let text = format!("Recording {}", film::clock(s));
        match self.moments.iter_mut().find(|m| m.key == "film" && m.mood == Mood::Bad) {
          Some(m) => m.text = text,
          None => self.film_moment('\u{E7C8}', &text, "", Act::None, Some(("Stop".into(), Act::Record)), Mood::Bad, FOREVER),
        }
      }
      film::Told::Time(_) => {}
      film::Told::Done(path) => {
        (self.film, self.filming) = (None, false);
        let name = file_name(&path);
        self.film_moment('\u{E714}', "Recording saved", &name, Act::AppReveal(path.clone()), Some(("Make GIF".into(), Act::FilmGif(path))), Mood::Good, Duration::from_secs(20));
      }
      film::Told::Failed(why) => {
        (self.film, self.filming) = (None, false);
        if why == film::CANCELLED {
          return self.moments.retain(|m| m.key != "film");
        }
        self.film_moment('\u{E783}', "The recording failed", why, Act::None, None, Mood::Bad, LONG);
      }
    }
  }

  #[allow(clippy::too_many_arguments)]
  fn film_moment(&mut self, icon: char, text: &str, detail: &str, act: Act, button: Option<(String, Act)>, mood: Mood, lasts: Duration) {
    self.moment(Moment { key: "film".into(), icon, picture: None, text: text.into(), detail: detail.into(), act, button, mood, until: Instant::now() + lasts });
  }

  pub(super) fn on_files(&mut self, names: &[String]) -> bool {
    let has = |n: &str| names.is_empty() || names.iter().any(|x| x.eq_ignore_ascii_case(n));
    let mut changed = false;
    if has("taskbar-link.json") {
      if let Some(l) = &self.work.luna {
        l.look_again();
      }
    }
    if has("taskbar.json") {
      let new = self.cfg.again(&self.dir);
      if new != self.cfg {
        let pins = new.pins != self.cfg.pins;
        self.cfg = new;
        self.read_limits();
        if pins {
          self.arrange_slots();
        }
        self.want_level();
        self.tidy_watch();
        self.wants.push(Want::Settings);
        changed = true;
      }
    }
    changed
  }

  pub(super) fn on_shot(&mut self, names: &[String]) -> bool {
    let Some(name) = names.iter().rfind(|n| n.to_lowercase().ends_with(".png")) else { return false };
    let path = shots_dir().join(name);
    if !self.cfg.screenshots || self.shot.as_ref().is_some_and(|s| s.path == path.to_string_lossy()) {
      return false;
    }
    let Ok(image) = pictures::from_file(&path.to_string_lossy(), 4096) else { return false };
    let path = path.to_string_lossy().into_owned();
    self.shot = Some(Shot { path, image: Rc::new(image), marks: vec![], tool: Tool::Pen, drawing: false, zoom: 1.0, pan: (0.0, 0.0), colour: 0 });
    self.moment(Moment { key: "shot".into(), icon: '\u{E722}', picture: None, text: "Screenshot".into(), detail: "Drag it out, or click to draw".into(), act: Act::ShotOpen, button: None, mood: Mood::Plain, until: Instant::now() + Duration::from_secs(12) });
    true
  }
}

fn films_dir() -> PathBuf {
  use windows::Win32::UI::Shell::{FOLDERID_Videos, SHGetKnownFolderPath, KF_FLAG_DEFAULT};
  PathBuf::from(unsafe { SHGetKnownFolderPath(&FOLDERID_Videos, KF_FLAG_DEFAULT, None) }.map(crate::sys::take).unwrap_or_default()).join("Screen Recordings")
}
