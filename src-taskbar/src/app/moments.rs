use super::*;

impl App {
  pub(super) fn note_open(&mut self, id: u32) {
    if let Some(n) = self.notes.iter().find(|n| n.id == id).cloned() {
      self.act(Act::Dismiss(id));
      self.shut();
      if !n.app.is_empty() {
        self.slot(&n.app, false);
      }
    }
  }

  pub fn say(&mut self, icon: char, text: &str, detail: &str, mood: Mood) {
    self.moment(Moment { key: format!("say:{text}"), icon, picture: None, text: text.into(), detail: detail.into(), act: Act::Open(Panel::Home), button: None, mood, until: Instant::now() + SHORT });
  }

  pub fn moment(&mut self, m: Moment) {
    self.moments.retain(|o| o.key != m.key);
    self.moments.push(m);
    if self.moments.len() > 8 {
      self.moments.remove(0);
    }
  }

  pub(super) fn ring(&self, chime: Chime) {
    if self.cfg.sounds {
      crate::sys::audio::chime(chime);
    }
  }

  pub(super) fn on_notes(&mut self, n: notes::Told) {
    match n {
      notes::Told::Denied => self.notes_denied = true,
      notes::Told::Icon(app, i) => {
        self.pictures.insert(format!("note:{app}"), Some(Rc::new(i)));
      }
      notes::Told::All(list) => {
        self.notes_denied = false;
        let first = self.seen.insert("notes".into());
        let new: Vec<notes::Note> = list.iter().filter(|n| !self.notes.iter().any(|o| o.id == n.id)).cloned().collect();
        self.notes = list;
        for n in new.into_iter().rev().filter(|_| !first).take(3) {
          let code = notes::login_code(&format!("{} {}", n.title, n.body)).filter(|_| self.cfg.pill.codes);
          if let Some(c) = code {
            self.moment(Moment { key: format!("code:{c}"), icon: '\u{E8D7}', picture: Some(format!("note:{}", n.app)), text: format!("Code {c}"), detail: n.app_name, act: Act::CopyText(c.clone()), button: Some(("Copy".into(), Act::CopyText(c))), mood: Mood::Plain, until: Instant::now() + Duration::from_secs(45) });
          } else if self.cfg.pill.notifications && !self.quiet() {
            self.moment(Moment { key: format!("note:{}", n.id), icon: '\u{E7E7}', picture: Some(format!("note:{}", n.app)), text: if n.title.is_empty() { n.app_name.clone() } else { n.title }, detail: n.body, act: Act::NoteOpen(n.id), button: None, mood: Mood::Plain, until: Instant::now() + SHORT });
          }
        }
      }
    }
  }

  pub fn quiet(&self) -> bool {
    self.cfg.pill.focus && self.luna.pomodoro.running && self.luna.pomodoro.phase == "focus"
  }
}
