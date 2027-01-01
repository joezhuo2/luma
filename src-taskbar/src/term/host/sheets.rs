use super::*;

impl Host {
  pub(super) fn open(&mut self, ask: Ask) -> bool {
    let dir = ask.dir.filter(|d| d.is_absolute() && d.is_dir());
    let run = ask.run.filter(|r| !self.a.admin && !r.contains(|c: char| c.is_control()));
    self.a.shells = shells::found(self.a.admin);
    let shell = ask.shell.filter(|s| self.a.shells.contains(s));
    let last = self.a.wins.iter().position(|w| w.front).or(self.a.wins.len().checked_sub(1));
    match last.filter(|_| !ask.window) {
      Some(w) => {
        self.a.new_tab(w, shell, dir, run);
        let id = self.a.wins[w].id;
        self.dirty(id);
        unsafe {
          if IsIconic(hwnd(id)).as_bool() {
            let _ = ShowWindow(hwnd(id), SW_RESTORE);
          }
        }
        window::front(hwnd(id));
        true
      }
      None => {
        let made = self.open_window(shell, dir, run);
        self.frame();
        made
      }
    }
  }

  pub(super) fn open_window(&mut self, shell: Option<Shell>, dir: Option<std::path::PathBuf>, run: Option<String>) -> bool {
    let Some(w) = window::make(SHEET, w!("Luna Terminal")) else { return false };
    let more = !self.a.wins.is_empty();
    let r = place(None, self.a.set.place, more);
    window::lay(w, r);
    dress(w, self.theme.dark);
    let id = w.0 as isize;
    drag::accept(w, move |h| {
      let how = with(|x| x.on_hover(id, h)).unwrap_or(How::No);
      turn();
      how
    });
    let mut win = Win::new(id);
    win.max = !more && self.a.set.max;
    self.a.wins.push(win);
    self.a.new_tab(self.a.wins.len() - 1, shell, dir, run);
    self.sheets.push(Sheet::new(w, window::scale(w)));
    self.typed = Instant::now();
    true
  }

  pub(super) fn show(&mut self, s: usize) {
    self.sheets[s].shown = true;
    let w = self.sheets[s].w;
    let max = self.a.win(w.0 as isize).is_some_and(|w| self.a.wins[w].max);
    let _ = unsafe { ShowWindow(w, if max { SW_SHOWMAXIMIZED } else { SW_SHOWNORMAL }) };
    window::front(w);
  }

  pub(super) fn resized(&mut self, id: isize) {
    let Some((w, s)) = self.at(id) else { return };
    if unsafe { IsIconic(hwnd(id)) }.as_bool() {
      return;
    }
    let sheet = &mut self.sheets[s];
    sheet.fit();
    if sheet.shown {
      self.a.wins[w].max = unsafe { IsZoomed(hwnd(id)) }.as_bool();
    }
    self.moved(id);
  }

  pub(super) fn moved(&mut self, id: isize) {
    let Some((w, _)) = self.at(id).filter(|x| self.sheets[x.1].shown) else { return };
    if let Some(r) = window::laid(hwnd(id)) {
      (self.a.set.place, self.a.set.max) = (Some(r), self.a.wins[w].max);
    }
  }

  pub(super) fn part(&self, id: isize, at: (f32, f32)) -> u32 {
    self.at(id).map_or(HTCLIENT, |(w, s)| self.sheets[s].part(at, self.a.wins[w].max))
  }
}
