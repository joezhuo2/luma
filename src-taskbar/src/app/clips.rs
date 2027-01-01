use super::*;

impl App {
  pub(super) fn copy_text(&mut self, s: String) {
    let done = clip::write_text(win::handle(self.work.post.wake), &s);
    self.moments.retain(|m| !m.key.starts_with("code:"));
    if done { self.say('\u{E73E}', "Copied", "", Mood::Good) } else { self.say('\u{E783}', "Could not copy", "Another app is using the clipboard", Mood::Bad) }
  }

  pub(super) fn clip_keep(&mut self, id: u64) {
    if let Some(i) = self.clip_index(id) {
      self.clips.clips[i].kept = !self.clips.clips[i].kept;
      self.clips.save();
    }
  }

  pub(super) fn clip_delete(&mut self, id: u64) {
    self.clips.remove(id);
    self.clips.save();
    self.pick = self.pick.min(self.clips_shown().len().saturating_sub(1));
  }

  pub(super) fn stash_open(&mut self, id: u64) {
    if let Some(s) = self.saved.stash.iter().find(|s| s.id == id).cloned() {
      match s.files.first() {
        Some(f) => self.act(Act::Url(f.clone())),
        None => self.act(Act::CopyText(s.text)),
      }
    }
  }

  pub(super) fn stash_send(&mut self, id: u64, to: &'static str) {
    let Some(s) = self.saved.stash.iter().find(|s| s.id == id).cloned() else { return };
    match to {
      "convert" => self.give_converter(s.files),
      "claude" if s.files.is_empty() => {
        self.set_text(Field::ClaudeMessage, &s.text);
        self.act(Act::Tab(Tab::Agents));
      }
      "claude" => self.give_session(&s.files),
      "vault" => {
        self.luna_action(json!({ "type": "note", "file": "", "tags": ["stash"], "text": s.text, "attachments": s.files }), Asked::Tell("Saved to your vault".into()));
      }
      _ => {
        let title = if s.text.is_empty() { s.name() } else { s.text.lines().next().unwrap_or_default().to_string() };
        self.luna_action(json!({ "type": "task", "title": title, "notes": s.files.join("\n") }), Asked::Tell("Task added".into()));
      }
    }
  }

  pub fn clips_shown(&self) -> Vec<&clip::Clip> {
    let find = self.text(Field::Clips);
    let mut list: Vec<&clip::Clip> = self.clips.clips.iter().filter(|c| c.matches(find, self.clip_filter)).collect();
    list.sort_by_key(|c| !c.kept);
    list
  }

  fn clip_index(&self, id: u64) -> Option<usize> {
    self.clips.clips.iter().position(|c| c.id == id)
  }

  pub(super) fn copy_clip(&mut self, id: u64) -> bool {
    let Some(i) = self.clip_index(id) else { return false };
    let w = win::handle(self.work.post.wake);
    let done = match &self.clips.clips[i].what {
      clip::What::Text { text } => clip::write_text(w, text),
      clip::What::Files { files } => clip::write_files(w, files),
      clip::What::Picture { file, .. } => clip::write_picture(w, &self.clips.path(file)),
    };
    if !done {
      self.say('\u{E783}', "Could not copy", "Another app is using the clipboard", Mood::Bad);
    }
    done
  }

  pub(super) fn on_clip(&mut self, what: clip::What, from: String) {
    let ours = clip::is_ours(&from);
    if let clip::What::Files { files } = &what {
      if !ours {
        self.take_files(files.clone(), String::new());
      }
    }
    if !self.cfg.clipboard_history {
      return;
    }
    let id = self.clips.new_id();
    self.clips.add(id, when::now(), if ours { String::new() } else { from }, what);
    self.clips.save();
  }
}
