use super::*;

impl App {
  pub(super) fn claude_answer(&mut self, request: String, q: usize, choice: String) {
    let multi = self.claude.sessions.iter().filter_map(|s| s.pending.as_ref()).find(|p| p.id.to_string() == request).and_then(|p| p.questions.get(q)).is_some_and(|q| q.multi_select);
    self.choose(request, q, choice, multi);
  }

  pub(super) fn claude_submit(&mut self, request: String) {
    let Some(p) = self.claude.sessions.iter().filter_map(|s| s.pending.clone()).find(|p| p.id.to_string() == request) else { return };
    let answers: serde_json::Map<String, Value> = p.questions.iter().enumerate().map(|(i, q)| (q.question.clone(), json!(self.answers.get(&(request.clone(), i)).map(|a| a.join(", ")).unwrap_or_default()))).collect();
    if answers.values().any(|a| a == "") {
      return self.say('\u{E783}', "Answer every question first", "", Mood::Warn);
    }
    self.sending.insert(request);
    self.call("claude_decide", json!({ "request": p.id, "allow": true, "answers": answers }), Asked::Tell(String::new()));
  }

  pub(super) fn claude_send(&mut self) {
    let text = self.text(Field::ClaudeMessage).trim().to_string();
    let Some(id) = self.session().map(|s| s.id.clone()) else { return };
    if !text.is_empty() {
      self.call("claude_send", json!({ "session": id, "text": text }), Asked::Clear(Field::ClaudeMessage));
    }
  }

  pub(super) fn nova_answer(&mut self, request: String, q: usize, choice: String) {
    let multi = self.chats.iter().filter_map(|c| c.pending.as_ref()).find(|p| p.request == request).and_then(|p| p.questions.get(q)).is_some_and(|q| q.multi);
    self.choose(request, q, choice, multi);
  }

  pub(super) fn nova_submit(&mut self, request: String) {
    let Some((chat, n)) = self.chats.iter().find_map(|c| c.pending.as_ref().filter(|p| p.request == request).map(|p| (c.id.clone(), p.questions.len()))) else { return };
    let answers: Vec<Value> = (0..n).map(|i| json!({ "choices": self.answers.get(&(request.clone(), i)).cloned().unwrap_or_default(), "text": "" })).collect();
    if answers.iter().any(|a| a["choices"].as_array().is_none_or(|c| c.is_empty())) {
      return self.say('\u{E783}', "Answer every question first", "", Mood::Warn);
    }
    self.sending.insert(request.clone());
    self.to_nova(json!({ "type": "answer", "chat": chat, "request": request, "answers": answers }));
  }

  pub fn to_nova(&mut self, message: Value) {
    match self.work.nova.as_ref().and_then(|n| n.send(message)) {
      Some(_) => {}
      None => self.say('\u{E783}', "Nova is not running", "Open Nova and try again", Mood::Bad),
    }
  }

  pub fn session(&self) -> Option<&Session> {
    let picked = self.picked_session.as_deref();
    self.claude.sessions.iter().find(|s| Some(s.id.as_str()) == picked).or_else(|| self.claude.sessions.iter().find(|s| s.pending.is_some())).or(self.claude.sessions.first())
  }

  pub fn other_chats(&self) -> Vec<&Chat> {
    self.chats.iter().filter(|c| c.session.is_empty() || !self.claude.sessions.iter().any(|s| s.id == c.session)).collect()
  }

  pub fn shown_sessions(&self) -> Vec<&Session> {
    self.claude.sessions.iter().collect()
  }

  pub fn agents_busy(&self) -> usize {
    self.claude.sessions.iter().filter(|s| matches!(s.status.as_str(), "working" | "thinking")).count() + self.other_chats().iter().filter(|c| c.status == "working").count()
  }

  fn choose(&mut self, request: String, q: usize, choice: String, multi: bool) {
    let a = self.answers.entry((request, q)).or_default();
    match (a.iter().position(|c| *c == choice), multi) {
      (Some(i), true) => {
        a.remove(i);
      }
      (None, true) => a.push(choice),
      _ => *a = vec![choice],
    }
  }

  pub(super) fn give_session(&mut self, files: &[String]) {
    let list = files.iter().map(|f| format!("\"{f}\"")).collect::<Vec<_>>().join(" ");
    let old = self.text(Field::ClaudeMessage).to_string();
    let t = if old.is_empty() { list } else { format!("{old} {list}") };
    self.set_text(Field::ClaudeMessage, &t);
    self.tab = Tab::Agents;
    self.want_level();
  }

  pub(super) fn on_claude(&mut self, new: Claude) {
    let mut told = vec![];
    let mut rings = vec![];
    for s in &new.sessions {
      let Some(was) = self.claude.sessions.iter().find(|o| o.id == s.id) else { continue };
      if was.status == s.status || !self.cfg.pill.claude {
        continue;
      }
      let name = if s.title.is_empty() { s.project.clone() } else { s.title.clone() };
      match s.status.as_str() {
        "done" => told.push((s.id.clone(), '\u{E73E}', name, "Claude finished".to_string(), Mood::Good)),
        "error" => told.push((s.id.clone(), '\u{E783}', name, s.error.clone().unwrap_or("Claude stopped with an error".into()), Mood::Bad)),
        "approval" => rings.push(Chime::Asks),
        _ => {}
      }
    }
    let open: HashSet<String> = new.sessions.iter().filter_map(|s| s.pending.as_ref().map(|p| p.id.to_string())).collect();
    self.answers.retain(|(r, _), _| r.parse::<u64>().is_err() || open.contains(r));
    self.sending.retain(|r| r.parse::<u64>().is_err() || open.contains(r));
    self.claude = new;
    rings.extend(told.iter().map(|t| if t.4 == Mood::Bad { Chime::Error } else { Chime::Done }));
    if let Some(chime) = rings.into_iter().max() {
      self.ring(chime);
    }
    for (id, icon, text, detail, mood) in told {
      self.moment(Moment { key: format!("claude:{id}"), icon, picture: None, text, detail, act: Act::Many(vec![Act::ClaudePick(id), Act::Tab(Tab::Agents), Act::Open(Panel::Home)]), button: None, mood, until: Instant::now() + LONG });
    }
  }

  pub(super) fn on_nova(&mut self, e: Event) {
    match e {
      Event::Up => self.nova_up = true,
      Event::Down => {
        self.nova_up = false;
        self.chats.clear();
      }
      Event::Reply(_, Err(e)) => {
        self.sending.clear();
        let text = match e.as_str() {
          "stale" => "That was already answered",
          "unknown_chat" => "That chat is closed",
          _ => "Nova could not do that",
        };
        self.say('\u{E783}', text, "", Mood::Bad);
      }
      Event::Reply(..) => {}
      Event::Line(v) => match v["type"].as_str().unwrap_or("") {
        "snapshot" => {
          self.chats = list(&v["chats"]);
          self.set_nova_limits(&v["limits"]);
        }
        "chat" => self.on_chat(read(&v["chat"])),
        "gone" => self.chats.retain(|c| Some(c.id.as_str()) != v["chat"].as_str().or(v["id"].as_str())),
        "limits" => self.set_nova_limits(&v["limits"]),
        _ => {}
      },
    }
  }

  fn on_chat(&mut self, c: Chat) {
    if c.id.is_empty() {
      return;
    }
    let both = self.cfg.pill.claude && !c.session.is_empty() && self.claude.sessions.iter().any(|s| s.id == c.session);
    let was = self.chats.iter().position(|o| o.id == c.id);
    let old = was.map(|i| self.chats[i].status.clone()).unwrap_or_default();
    if self.cfg.pill.nova && !both && old != c.status {
      let told = match c.status.as_str() {
        "done" if old == "working" || old == "needs_permission" => Some(('\u{E73E}', "Finished in Nova", Mood::Good)),
        "error" => Some(('\u{E783}', "Stopped with an error", Mood::Bad)),
        _ => None,
      };
      if c.status == "needs_permission" {
        self.ring(Chime::Asks);
      }
      if let Some((icon, detail, mood)) = told {
        self.ring(if mood == Mood::Bad { Chime::Error } else { Chime::Done });
        self.moment(Moment { key: format!("nova:{}", c.id), icon, picture: None, text: c.title.clone(), detail: detail.into(), act: Act::NovaOpen(c.id.clone()), button: None, mood, until: Instant::now() + LONG });
      }
    }
    if let Some(p) = &c.pending {
      self.answers.retain(|(r, _), _| r.parse::<u64>().is_ok() || *r == p.request || self.chats.iter().any(|o| o.id != c.id && o.pending.as_ref().is_some_and(|q| q.request == *r)));
    }
    match was {
      Some(i) => self.chats[i] = c,
      None => self.chats.push(c),
    }
    self.chats.sort_by_key(|c| -c.changed_at);
  }

  pub fn read_limits(&mut self) {
    let path = self.cfg.limits_file.trim();
    self.own_limits = if path.is_empty() {
      Ok(vec![])
    } else {
      match std::fs::read_to_string(path) {
        Err(_) => Err(format!("Could not open {}", file_name(path))),
        Ok(t) => custom_limits(&t).ok_or(format!("{} is not a list of limits", file_name(path))),
      }
    };
  }

  pub fn limit_shown(&self) -> Option<(&Limit, bool)> {
    let all = || self.nova_limits.iter().chain(self.own_limits.iter().flatten()).filter(|l| !l.windows.is_empty());
    let l = all().find(|l| Some(limit_key(l)) == self.saved.limit).or(all().next())?;
    Some((l, all().count() > 1))
  }

  pub(super) fn next_limit(&mut self) {
    let keys: Vec<String> = self.limits().iter().filter(|l| !l.windows.is_empty()).map(limit_key).collect();
    let at = keys.iter().position(|k| Some(k) == self.saved.limit.as_ref()).unwrap_or(0);
    self.saved.limit = keys.get((at + 1) % keys.len().max(1)).cloned();
    self.save_state();
  }

  pub fn limits(&self) -> Vec<Limit> {
    self.nova_limits.iter().chain(self.own_limits.iter().flatten()).cloned().collect()
  }

  fn set_nova_limits(&mut self, v: &Value) {
    self.nova_limits = list(v);
    self.remember("limits", v.clone());
  }
}

fn limit_key(l: &Limit) -> String {
  format!("{}:{}", l.provider, l.login)
}
