use super::*;

impl Host {
  pub(super) fn open_from(&mut self, path: &str) -> bool {
    self.a.on(Msg::Open((!path.is_empty()).then(|| path.into())));
    let had = self.sheets.len();
    self.wants();
    self.frame();
    self.sheets.len() > had
  }

  pub(super) fn show_from(&mut self, file: &str) -> bool {
    let file = Path::new(file);
    let (Some(dir), Some(name)) = (file.parent(), file.file_name()) else { return false };
    if !self.open_from(&dir.to_string_lossy()) {
      return false;
    }
    if let Some(w) = self.a.wins.last_mut() {
      w.book.pane_mut().reveal = vec![name.to_string_lossy().into_owned()];
    }
    true
  }

  pub(super) fn open_window(&mut self, k: KeptWindow) -> bool {
    let Some(w) = window::make(SHEET, w!("Luna Files")) else { return false };
    let last = self.a.wins.last().and_then(|w| w.place).or_else(|| self.a.state.windows.last().and_then(|w| w.place));
    let r = place(k.place, last, k.place.is_none() && !self.a.wins.is_empty());
    let max = k.max || k.place.is_none() && self.a.wins.is_empty() && self.a.state.windows.last().is_some_and(|w| w.max);
    window::lay(w, r);
    dress(w, self.theme.dark);
    let id = w.0 as isize;
    drag::accept(w, move |h| hovered(id, h));
    let mut win = Win::new(id);
    (win.max, win.place) = (max, k.place);
    self.a.wins.push(win);
    let i = self.a.wins.len() - 1;
    self.a.open_kept(i, &k.tabs, k.on);
    if self.a.wins[i].book.tabs.is_empty() {
      self.a.new_tab(i, paths::home());
    }
    self.sheets.push(Sheet::new(w, window::scale(w)));
    self.a.changed();
    self.rested = false;
    self.waiting = None;
    true
  }

  pub(super) fn show(&mut self, s: usize) {
    let w = self.sheets[s].w;
    self.sheets[s].shown = true;
    let id = w.0 as isize;
    let max = self.a.win(id).is_some_and(|w| self.a.wins[w].max);
    let fade = |off: bool| {
      let off = windows::core::BOOL::from(off);
      let _ = unsafe { DwmSetWindowAttribute(w, DWMWA_TRANSITIONS_FORCEDISABLED, &off as *const _ as _, size_of_val(&off) as u32) };
    };
    fade(true);
    unsafe {
      let _ = ShowWindow(w, if max { SW_SHOWMAXIMIZED } else { SW_SHOWNORMAL });
      fade(false);
    }
    window::front(w);
  }

  pub(super) fn resized(&mut self, id: isize) {
    let Some((w, s)) = self.at(id) else { return };
    let sheet = &mut self.sheets[s];
    let small = unsafe { IsIconic(hwnd(id)) }.as_bool();
    self.a.wins[w].low = small;
    if !small {
      sheet.fit();
      if sheet.shown {
        self.a.wins[w].max = unsafe { IsZoomed(hwnd(id)) }.as_bool();
      }
    }
    self.moved(id);
  }

  pub(super) fn moved(&mut self, id: isize) {
    let Some((w, s)) = self.at(id) else { return };
    if !self.sheets[s].shown {
      return;
    }
    let to = window::laid(hwnd(id));
    if to.is_some() && self.a.wins[w].place != to {
      self.a.wins[w].place = to;
      self.a.changed();
    }
  }

  pub(super) fn part(&self, id: isize, at: (f32, f32)) -> u32 {
    self.at(id).map_or(HTCLIENT, |(w, s)| self.sheets[s].part(at, self.a.wins[w].max))
  }

  pub(super) fn shut(&mut self, id: isize) {
    let Some((w, s)) = self.at(id) else { return };
    if self.pressed.as_ref().is_some_and(|p| p.id == id) {
      self.drop_shift(w);
    }
    self.a.close(w);
    let sheet = self.sheets.remove(s);
    if self.sheets.is_empty() && archive::anything_lent() {
      crate::sys::worker("sweep", || archive::sweep(archive::OLD, false));
    }
    self.rested = false;
    sheet.close();
  }
}

fn hovered(id: isize, h: Hover) -> How {
  let temp = std::env::temp_dir();
  let foreign = !drag::ours() && matches!(&h, Hover::Drop(_, f, _) if f.iter().any(|f| paths::holds(&temp, f)));
  let before = with(|h| h.a.jobs.last().map(|j| j.id));
  let how = with(|x| x.on_hover(id, h)).unwrap_or(How::No);
  turn();
  let job = with(|h| h.a.jobs.last().map(|j| j.id)).flatten();
  if foreign && job.is_some() && Some(job) != before {
    while with(|h| h.a.jobs.iter().any(|j| Some(j.id) == job)).unwrap_or(false) {
      pump(100);
      turn();
    }
  }
  how
}
