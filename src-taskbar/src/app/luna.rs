use super::*;

impl App {
  pub(super) fn open_luna(&mut self, tab: &'static str) {
    self.shut();
    if !self.luna_up || !self.call("open_tab", json!({ "tab": tab }), Asked::Quiet) {
      self.start_luna();
    }
  }

  pub(super) fn convert_start(&mut self) {
    let Some(c) = self.convert_pick.and_then(|i| self.inspection.as_ref().and_then(|n| n.choices.get(i))) else { return };
    let args = json!({ "paths": self.convert_files, "preset": c.preset });
    if !self.convert_busy {
      self.convert_busy = self.call("converter_start", args, Asked::Convert);
    }
  }

  pub(super) fn note_tag(&mut self, t: String) {
    let tags = &mut self.saved.drafts.tags;
    match tags.iter().position(|x| *x == t) {
      Some(i) => {
        tags.remove(i);
      }
      None => tags.push(t),
    }
  }

  pub(super) fn note_save(&mut self) {
    let (text, file) = (self.text(Field::NoteText).trim().to_string(), self.text(Field::NoteFile).trim().to_string());
    let d = &self.saved.drafts;
    if text.is_empty() && d.files.is_empty() {
      return self.say('\u{E783}', "The note is empty", "", Mood::Warn);
    }
    let v = json!({ "type": "note", "file": file, "tags": d.tags, "text": text, "attachments": d.files });
    self.luna_action(v, Asked::Clear(Field::NoteText));
  }

  pub(super) fn quick_add(&mut self) {
    let t = self.text(Field::QuickAdd).trim().to_string();
    if !t.is_empty() {
      let day = self.is_open(Panel::Calendar).then(|| self.day.key());
      self.luna_action(json!({ "type": "quick-add", "text": t, "day": day }), Asked::Clear(Field::QuickAdd));
    }
  }

  pub(super) fn task_done(&mut self, id: String) {
    let key = format!("task:{id}");
    if self.sending.insert(key.clone()) && !self.call("action", json!({ "action": { "type": "task-done", "id": id } }), Asked::Tell(String::new())) {
      self.sending.remove(&key);
    }
  }

  pub fn luna_app(&self) -> Option<&str> {
    self.installed.iter().find(|a| a.name.eq_ignore_ascii_case("Luna")).map(|a| a.id.as_str())
  }

  pub fn call(&mut self, cmd: &str, args: Value, then: Asked) -> bool {
    match self.work.luna.as_ref().and_then(|l| l.call(cmd, args)) {
      Some(id) => {
        self.calls.insert(id, then);
        true
      }
      None => {
        if then != Asked::Quiet && !matches!(then, Asked::Quote(..)) {
          self.say('\u{E783}', "Luna is not running", "Open Luna and try again", Mood::Bad);
        }
        false
      }
    }
  }

  pub(super) fn call_quietly(&mut self, cmd: &str, args: Value) {
    if self.luna_up {
      self.call(cmd, args, Asked::Quiet);
    }
  }

  pub fn luna_action(&mut self, action: Value, then: Asked) -> bool {
    self.call("action", json!({ "action": action }), then)
  }

  pub fn foresee(&mut self, v: &Value) {
    let (p, now, on) = (&mut self.luna.pomodoro, self.now, v["done"] == true);
    match v["type"].as_str().unwrap_or("") {
      "habit" => {
        let all = self.today_data.orbit.iter_mut().flat_map(|o| &mut o.habits);
        all.filter(|h| v["id"] == h.id).for_each(|h| h.done = on);
      }
      "mood" => {
        if let Some(o) = &mut self.today_data.orbit {
          o.mood = v["value"].as_i64();
        }
      }
      "pomodoro" if v["op"] == "start" && !p.running => (p.running, p.ends_at) = (true, (now + p.remaining) * 1000),
      "pomodoro" if v["op"] == "pause" && p.running => (p.running, p.remaining) = (false, (p.ends_at / 1000 - now).max(0)),
      "pomodoro-task" => p.task = read(&v["task"]),
      "pomodoro-duration" if !p.running => {
        p.work_duration = v["seconds"].as_i64().unwrap_or(p.work_duration);
        if p.phase == "focus" {
          p.remaining = p.work_duration;
        }
      }
      _ => {}
    }
  }

  fn foresee_again(&mut self) {
    let mut open: Vec<_> = self.calls.iter().filter_map(|(id, a)| if let Asked::Seen(v) = a { Some((*id, v.clone())) } else { None }).collect();
    open.sort_by_key(|o| o.0);
    open.iter().for_each(|(_, v)| self.foresee(v));
  }

  fn start_luna(&mut self) {
    let near = std::env::current_exe().ok().and_then(|e| e.parent().map(|d| d.join("luna.exe"))).filter(|p| p.exists());
    match near {
      Some(p) => later(move || {
        apps::open(&p.to_string_lossy(), "", None);
      }),
      None => match self.luna_app().map(String::from) {
        Some(id) => self.launch(&id),
        None => self.say('\u{E783}', "Luna was not found", "Open it from its folder", Mood::Bad),
      },
    }
  }

  pub fn show_home(&mut self) {
    if !self.is_open(Panel::Home) {
      self.toggle(Panel::Home, "pill");
    }
  }

  pub fn left(&self) -> i64 {
    let p = &self.luna.pomodoro;
    if p.running && p.ends_at > 0 { (p.ends_at / 1000 - self.now).max(0) } else { p.remaining }
  }

  pub fn inspect(&mut self) {
    self.inspection = None;
    self.convert_pick = None;
    if self.convert_files.is_empty() {
      return;
    }
    let paths = self.convert_files.clone();
    self.call("converter_inspect", json!({ "paths": paths }), Asked::Inspect);
  }

  pub fn choices(&self) -> Vec<(usize, &Choice)> {
    let kind = if self.convert_kind { "convert" } else { "modify" };
    self.inspection.iter().flat_map(|i| i.choices.iter().enumerate()).filter(|(_, c)| c.kind == kind).collect()
  }

  pub fn give_converter(&mut self, files: Vec<String>) {
    self.convert_files = files;
    self.tab = Tab::Convert;
    self.inspect();
    self.want_level();
  }

  pub(super) fn on_luna(&mut self, e: Event) {
    match e {
      Event::Up => {
        self.luna_up = true;
        self.refresh_quotes(false);
        if !self.convert_files.is_empty() {
          self.inspect();
        }
      }
      Event::Down => {
        self.luna_up = false;
        if self.calls.values().any(|a| matches!(a, Asked::Seen(_))) {
          self.today_data = self.told.1.clone();
        }
        self.claude = Default::default();
        self.converter = Default::default();
        self.luna.pomodoro.running = false;
        self.talk.1 = false;
        self.moments.retain(|m| m.key != "talk");
        self.calls.clear();
        self.sending.clear();
        self.convert_busy = false;
      }
      Event::Line(v) if v["type"] == "state" => self.on_state(v["key"].as_str().unwrap_or(""), &v["value"]),
      Event::Line(_) => {}
      Event::Reply(id, r) => self.on_reply(id, r),
    }
  }

  pub fn on_reply(&mut self, id: u64, r: Result<Value, String>) {
    let Some(asked) = self.calls.remove(&id) else { return };
    match (asked, r) {
      (Asked::Quiet, _) | (Asked::Seen(_), Ok(_)) => {}
      (Asked::Seen(_), Err(e)) => {
        (self.luna, self.today_data) = self.told.clone();
        self.foresee_again();
        self.say('\u{E783}', &capital(&e), "", Mood::Bad);
      }
      (Asked::Folder(id), r) => self.folder_picked(id, r.ok()),
      (Asked::Tell(s), Ok(_)) => {
        if !s.is_empty() && !s.contains("not") {
          self.say('\u{E73E}', &s, "", Mood::Good);
        }
      }
      (Asked::Quote(s, _), Ok(v)) => {
        let mut q: Quote = read(&v);
        q.at = self.now;
        self.quote_failed.remove(&s);
        let r = if q.range.is_empty() { self.range().to_string() } else { q.range.clone() };
        self.quotes.insert((s, r), q);
        let all: Vec<Value> = self.quotes.values().map(|q| json!({ "symbol": q.symbol, "range": q.range, "price": q.price, "changePct": q.change_pct, "currency": q.currency, "points": q.points, "at": q.at })).collect();
        self.remember("quotes", all.into());
      }
      (Asked::Quote(s, _), Err(e)) => {
        self.quote_failed.insert(s, e);
      }
      (Asked::Inspect, Ok(v)) => {
        let i: Inspection = read(&v);
        self.convert_kind = i.choices.iter().any(|c| c.kind == "convert") || i.choices.is_empty();
        self.inspection = Some(i);
      }
      (Asked::Inspect, Err(e)) => {
        self.convert_files.clear();
        self.say('\u{E783}', &e, "", Mood::Bad);
      }
      (Asked::Convert, r) => {
        self.convert_busy = false;
        match r {
          Ok(_) => self.act(Act::ConvertClear),
          Err(e) => self.say('\u{E783}', &e, "", Mood::Bad),
        }
      }
      (Asked::Files, Ok(v)) => {
        let f: Vec<String> = list(&v);
        if !f.is_empty() {
          self.give_converter(f);
          if !self.is_open(Panel::Home) {
            self.toggle(Panel::Home, "pill");
          }
        }
      }
      (Asked::Mic(turn), Ok(_)) => {
        if self.talk.0 == turn && self.talk.1 {
          self.talk_pill("Listening", "Let go to type it", Mood::Good, 300);
        }
      }
      (Asked::Mic(turn), Err(e)) => {
        if self.talk.0 == turn {
          self.talk.1 = false;
          self.moments.retain(|m| m.key != "talk");
        }
        self.say('\u{E720}', &capital(&e), "", Mood::Bad);
      }
      (Asked::Written(turn, to), r) => {
        if self.talk.0 == turn {
          self.moments.retain(|m| m.key != "talk");
        }
        match r.map(|v| v.as_str().unwrap_or_default().trim().to_string()) {
          Ok(t) if t.is_empty() => self.say('\u{E720}', "Nothing was heard", "", Mood::Plain),
          Ok(t) => self.wants.push(Want::Type(t, to)),
          Err(e) => self.say('\u{E720}', &capital(&e), "", Mood::Bad),
        }
      }
      (Asked::Clear(f), Ok(_)) => {
        self.set_text(f, "");
        let done = match f {
          Field::NoteText => {
            self.set_text(Field::NoteFile, "");
            self.saved.drafts = Default::default();
            "Note saved"
          }
          Field::QuickAdd => "Added",
          _ => "Sent",
        };
        self.save_state();
        self.say('\u{E73E}', done, "", Mood::Good);
      }
      (_, Err(e)) => {
        self.sending.clear();
        self.say('\u{E783}', &capital(&e), "", Mood::Bad);
      }
    }
  }

  pub fn on_state(&mut self, key: &str, v: &Value) {
    match key {
      "snapshot" => {
        let was = self.luna.pomodoro.clone();
        self.luna = read(v);
        self.told.0 = self.luna.clone();
        self.foresee_again();
        let p = &self.luna.pomodoro;
        if self.cfg.pill.focus && !was.phase.is_empty() && was.phase != p.phase && was.running {
          let done = was.phase == "focus";
          let text = if done { "Focus done" } else { "Break over" };
          self.moment(Moment { key: "timer".into(), icon: '\u{E916}', picture: None, text: text.into(), detail: if done { "Time for a break".into() } else { "Back to work".into() }, act: Act::Many(vec![Act::Tab(Tab::Focus), Act::Open(Panel::Home)]), button: None, mood: Mood::Good, until: Instant::now() + LONG });
        }
      }
      "claude" => self.on_claude(read(v)),
      "converter" => {
        let was = std::mem::replace(&mut self.converter, read(v));
        if was.phase == "running" && self.converter.phase != "running" && self.cfg.pill.converter {
          if let Some(r) = self.converter.result.clone() {
            let bad = r.error.is_some() || !r.failed.is_empty();
            self.moment(Moment { key: "converted".into(), icon: if bad { '\u{E783}' } else { '\u{E73E}' }, picture: None, text: r.message, detail: r.error.unwrap_or_default(), act: Act::Many(vec![Act::Tab(Tab::Convert), Act::Open(Panel::Home)]), button: r.outputs.first().map(|o| ("Show".into(), Act::Call("converter_reveal", json!({ "path": o })))), mood: if bad { Mood::Bad } else { Mood::Good }, until: Instant::now() + LONG });
          }
        }
      }
      "converter-files" => {
        let f: Vec<String> = list(&v["paths"]);
        if !f.is_empty() {
          self.give_converter(f);
          if !self.is_open(Panel::Home) {
            self.toggle(Panel::Home, "pill");
          }
        }
      }
      "stash-files" => {
        let f: Vec<String> = list(&v["paths"]);
        self.dropped(None, f, String::new());
      }
      "claude-files" => {
        let f: Vec<String> = list(&v["paths"]);
        self.give_session(&f);
        self.show_home();
      }
      "space-of" => {
        if let Some(p) = v["path"].as_str().filter(|p| !p.is_empty()) {
          self.space_of(p.into());
        }
      }
      "stocks" => {
        if !v.is_null() {
          self.stocks = read(v);
          self.remember("stocks", v.clone());
          self.refresh_quotes(false);
        }
      }
      "today" => {
        self.today_data = read(v);
        self.told.1 = self.today_data.clone();
        self.foresee_again();
        self.sending.retain(|s| !s.starts_with("task:"));
        self.remember("today", v.clone());
        self.on_today();
        self.search();
      }
      _ => {}
    }
  }

  fn on_today(&mut self) {
    let mut new = vec![];
    if let Some(l) = &self.today_data.ledger {
      for f in l.fills.iter().filter(|f| !self.seen.contains(&f.id) && self.cfg.pill.money) {
        let text = if self.cfg.private { "Order filled".to_string() } else { f.text.clone() };
        new.push((f.id.clone(), '\u{E9D9}', text, "Order filled".to_string(), "trades"));
      }
    }
    for m in self.today_data.mail.iter().filter(|m| !self.seen.contains(&m.id) && self.cfg.pill.mail) {
      let icon = match m.kind.as_str() {
        "interview" => '\u{E77B}',
        "offer" => '\u{E735}',
        "delivery" => '\u{E7B8}',
        _ => '\u{E715}',
      };
      let (title, detail) = if self.cfg.private { ("New mail".to_string(), String::new()) } else { (m.title.clone(), m.detail.clone()) };
      new.push((m.id.clone(), icon, title, detail, "mail"));
    }
    if let Some(m) = self.today_data.money.as_ref().filter(|_| self.cfg.pill.money && !self.cfg.private) {
      let month = self.today.month(0).key();
      for b in &m.budgets {
        for step in [100, 80] {
          let id = format!("budget:{month}:{}:{step}", b.name);
          if b.used * 100.0 >= step as f64 {
            if !self.seen.contains(&id) {
              new.push((id, '\u{E8C7}', format!("{} budget at {:.0}%", b.name, b.used * 100.0), if step == 100 { "Over budget".into() } else { "Close to the limit".into() }, "financials"));
            }
            break;
          }
        }
      }
    }
    let first = self.seen.insert("today".into());
    for (id, icon, text, detail, tab) in new.into_iter().take(4) {
      self.seen.insert(id.clone());
      if !first || tab != "mail" {
        self.moment(Moment { key: format!("today:{id}"), icon, picture: None, text, detail, act: Act::OpenLuna(tab), button: None, mood: Mood::Good, until: Instant::now() + LONG });
      }
    }
    for m in &self.today_data.mail {
      self.seen.insert(m.id.clone());
    }
    self.on_rules();
  }

  fn on_rules(&mut self) {
    let alerts = self.today_data.ledger.iter().flat_map(|l| &l.rules).flat_map(|r| &r.alerts);
    let new: Vec<Alert> = alerts.filter(|x| self.cfg.pill.money && !self.saved.told.contains(&x.id)).take(4).cloned().collect();
    if new.is_empty() {
      return;
    }
    for (i, x) in new.into_iter().enumerate().rev() {
      let text = rule_text(self.cfg.private, &x.text).to_string();
      self.moment(Moment { key: format!("rule:{}", x.id), icon: '\u{E7BA}', picture: None, text, detail: "Trading rules".into(), act: Act::Open(Panel::Trades), button: None, mood: Mood::Warn, until: Instant::now() + LONG * (i as u32 + 1) });
      self.saved.told.push(x.id);
    }
    let old = self.saved.told.len().saturating_sub(100);
    self.saved.told.drain(..old);
    self.save_state();
  }
}
