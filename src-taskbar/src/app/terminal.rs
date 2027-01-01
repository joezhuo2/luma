use super::*;

impl App {
  pub(super) fn terminal_admin(&mut self) {
    self.shut();
    let post = self.work.post.clone();
    crate::sys::worker("terminal", move || {
      if !crate::term::open_admin(&crate::files::paths::home()) {
        post.send(Msg::Say("The administrator terminal was not opened".into(), true));
      }
    });
  }

  pub(super) fn terminal_close(&mut self, all: bool) {
    self.shut();
    let mine: Vec<isize> = self.slots.iter().filter(|s| crate::term::is_us(&s.id)).flat_map(|s| s.windows.clone()).collect();
    let last = self.recent.iter().find(|r| mine.contains(r)).or(mine.first()).copied();
    mine.iter().filter(|w| all || Some(**w) == last).for_each(|w| win::close(*w));
  }

  pub(super) fn terminal(&mut self, ask: crate::term::Ask) {
    let post = self.work.post.clone();
    crate::sys::worker("terminal", move || {
      if !crate::term::open(&ask) {
        post.send(Msg::Say("Luna Terminal could not be opened. Install Luna again".into(), true));
      }
    });
  }

  pub(super) fn terminal_menu(&self) -> Vec<Item> {
    let n = self.slots.iter().filter(|s| crate::term::is_us(&s.id)).map(|s| s.windows.len()).sum::<usize>();
    let mut m = vec![item('\u{E756}', "Open", Act::TerminalOpen), item('\u{E8A7}', "Open a new window", Act::TerminalNew(None)), item('\u{E7EF}', "New window as administrator", Act::TerminalAdmin)];
    m.extend(crate::term::found(false).into_iter().map(|s| item(s.glyph(), &format!("New {} window", s.name()), Act::TerminalNew(Some(s)))));
    if n > 0 {
      m.push(Item { danger: true, ..item('\u{E711}', "Close", Act::TerminalClose(false)) });
    }
    if n > 1 {
      m.push(Item { danger: true, ..item('\u{E711}', "Close all windows", Act::TerminalClose(true)) });
    }
    m
  }
}
