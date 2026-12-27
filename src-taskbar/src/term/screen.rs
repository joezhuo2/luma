use super::marks::{Mark, Marks, Pump};
use super::paint::Palette;
use super::pty::{Pty, Told};
use super::shells::Shell;
use super::suggest::{self, Item};
use super::work::{Msg, Post};
use alacritty_terminal::event::{Event, EventListener};
use alacritty_terminal::grid::{Dimensions, Scroll};
use alacritty_terminal::index::{Column, Line, Point, Side};
use alacritty_terminal::selection::{Selection, SelectionType};
use alacritty_terminal::term::cell::Flags;
use alacritty_terminal::term::{Config, Term, TermMode};
use alacritty_terminal::vte::ansi::Rgb;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

pub const HISTORY: usize = 10_000;
const SETTLES: Duration = Duration::from_secs(5);
pub static DARK: AtomicBool = AtomicBool::new(true);

pub struct Cells {
  pub cols: usize,
  pub rows: usize,
}

impl Dimensions for Cells {
  fn total_lines(&self) -> usize {
    self.rows
  }

  fn screen_lines(&self) -> usize {
    self.rows
  }

  fn columns(&self) -> usize {
    self.cols
  }
}

#[derive(Clone, Default)]
pub struct Proxy(Arc<Mutex<Vec<Event>>>);

impl EventListener for Proxy {
  fn send_event(&self, e: Event) {
    if matches!(e, Event::Title(_) | Event::ResetTitle | Event::PtyWrite(_) | Event::Bell | Event::ClipboardStore(..) | Event::ColorRequest(..)) {
      self.0.lock().unwrap().push(e);
    }
  }
}

pub struct Held {
  pub term: Term<Proxy>,
  pump: Pump,
  pub marks: Marks,
  pub title: String,
  settling: Option<(i32, Instant)>,
}

impl Held {
  fn cursor_cell(&self) -> i32 {
    let c = &self.term.grid().cursor;
    c.point.line.0 * self.term.columns() as i32 + c.point.column.0 as i32 + c.input_needs_wrap as i32
  }

  fn settle(&mut self) {
    let Some((typed, _)) = self.settling.filter(|s| s.1.elapsed() < SETTLES) else { return };
    if self.term.mode().contains(TermMode::ALT_SCREEN) {
      return;
    }
    let (wide, from) = (self.term.columns() as i32, self.cursor_cell() - typed);
    let line = self.marks.dropped + self.term.history_size() as i64 + from.div_euclid(wide) as i64;
    if let Some(last) = self.marks.list.last_mut().filter(|r| r.output.is_none() && r.end.is_none()) {
      (last.prompt, last.command) = (line, Some((line, from.rem_euclid(wide) as usize)));
    }
  }
}

pub struct Pick {
  pub items: Vec<Item>,
  pub on: Option<usize>,
}

pub struct Pane {
  pub id: u64,
  pub shell: Shell,
  pub start: PathBuf,
  pub cells: (usize, usize),
  pub left: Option<u32>,
  pub pick: Option<Pick>,
  pub asked: Option<String>,
  pub first: Option<String>,
  held: Arc<Mutex<Held>>,
  told: Arc<AtomicBool>,
  shut: Arc<AtomicBool>,
  pty: Pty,
}

impl Drop for Pane {
  fn drop(&mut self) {
    self.shut.store(true, Ordering::Release);
  }
}

fn plain(s: &str) -> String {
  s.chars().filter(|c| !c.is_control() || matches!(c, '\n' | '\r' | '\t')).collect()
}

fn local(dir: &str) -> Option<PathBuf> {
  let low = dir.to_lowercase();
  let drive = dir.as_bytes().get(1) == Some(&b':') && dir.as_bytes()[0].is_ascii_alphabetic();
  (drive || low.starts_with("\\\\wsl.localhost\\") || low.starts_with("\\\\wsl$\\")).then(|| PathBuf::from(dir.replace('/', "\\")))
}

pub fn blank(f: Flags) -> bool {
  f.intersects(Flags::WIDE_CHAR_SPACER | Flags::LEADING_WIDE_CHAR_SPACER)
}

impl Pane {
  pub fn open(id: u64, shell: Shell, admin: bool, dir: &Path, cells: (usize, usize), post: &Post) -> Result<Pane, String> {
    let program = shell.program(admin).ok_or_else(|| format!("{} is not on this PC", shell.name()))?;
    let made = shell.start(&program);
    let proxy = Proxy::default();
    let term = Term::new(Config { scrolling_history: HISTORY, ..Default::default() }, &Cells { cols: cells.0, rows: cells.1 }, proxy.clone());
    let held = Arc::new(Mutex::new(Held { term, pump: Pump::default(), marks: Marks::default(), title: String::new(), settling: None }));
    let told = Arc::new(AtomicBool::new(false));
    let shut = Arc::new(AtomicBool::new(false));
    let (h, t, gone, post) = (held.clone(), told.clone(), shut.clone(), post.clone());
    let answer: Arc<Mutex<Option<std::sync::mpsc::Sender<Vec<u8>>>>> = Arc::default();
    let reply = answer.clone();
    let hear = move |what: Told| match what {
      _ if gone.load(Ordering::Acquire) => {}
      Told::Left(code) => post.send(Msg::Left(id, code)),
      Told::Bytes(b) => {
        let mut h = h.lock().unwrap();
        let Held { term, pump, marks, .. } = &mut *h;
        pump.feed(term, marks, b);
        h.settle();
        let events = std::mem::take(&mut *proxy.0.lock().unwrap());
        for e in events {
          let text = match e {
            Event::Title(t) => {
              h.title = plain(&t);
              continue;
            }
            Event::ResetTitle => {
              h.title.clear();
              continue;
            }
            Event::Bell => {
              post.send(Msg::Bell(id));
              continue;
            }
            Event::ClipboardStore(_, t) => {
              post.send(Msg::Copy(id, t));
              continue;
            }
            Event::ColorRequest(i, say) => {
              let p = Palette::of(DARK.load(Ordering::Relaxed));
              let c = p.numbered(i);
              let part = |v: f32| (v * 255.0).round() as u8;
              say(Rgb { r: part(c.r), g: part(c.g), b: part(c.b) })
            }
            Event::PtyWrite(t) => t,
            _ => continue,
          };
          if let Some(k) = reply.lock().unwrap().as_ref() {
            let _ = k.send(text.into_bytes());
          }
        }
        drop(h);
        if !t.swap(true, Ordering::AcqRel) {
          post.send(Msg::Out(id));
        }
      }
    };
    let dir = if dir.is_dir() { dir.to_path_buf() } else { crate::files::paths::home() };
    let pty = Pty::start(&made.line, &dir, &made.env, cells, hear).map_err(|e| format!("{} could not start. {}", shell.name(), e.message()))?;
    *answer.lock().unwrap() = Some(pty.keys());
    Ok(Pane { id, shell, start: dir, cells, left: None, pick: None, asked: None, first: None, held, told, shut, pty })
  }

  pub fn hold(&self) -> MutexGuard<'_, Held> {
    self.held.lock().unwrap_or_else(|e| e.into_inner())
  }

  pub fn heard(&mut self) {
    self.told.store(false, Ordering::Release);
    if self.first.is_some() && self.typed().is_some() {
      let line = self.first.take().unwrap_or_default();
      self.write(format!("{line}\r"));
    }
  }

  pub fn write(&self, bytes: impl Into<Vec<u8>>) {
    self.hold().settling = None;
    let _ = self.pty.keys().send(bytes.into());
  }

  pub fn press(&mut self, bytes: impl Into<Vec<u8>>) {
    {
      let mut h = self.hold();
      h.term.selection = None;
      h.term.scroll_display(Scroll::Bottom);
    }
    self.write(bytes);
  }

  pub fn enter(&mut self) {
    if self.shell == Shell::Cmd {
      if let Some(line) = self.typed().filter(|t| !t.trim().is_empty()) {
        let mut h = self.hold();
        let at = h.marks.dropped + h.term.history_size() as i64 + h.term.grid().cursor.point.line.0 as i64 + 1;
        h.marks.apply(Mark::Line(line), (at, 0));
        h.marks.apply(Mark::Ran, (at, 0));
      }
    }
    self.press("\r");
  }

  pub fn resize(&mut self, cells: (usize, usize)) {
    if cells == self.cells || cells.0 < 2 || cells.1 < 1 {
      return;
    }
    {
      let mut h = self.hold();
      let typed = self.input_start(&h).map(|s| h.cursor_cell() - s.line.0 * self.cells.0 as i32 - s.column.0 as i32);
      let past = h.term.history_size();
      h.term.resize(Cells { cols: self.cells.0, rows: cells.1 });
      let pulled = past.saturating_sub(h.term.history_size());
      if pulled > 0 && !h.term.mode().contains(TermMode::ALT_SCREEN) {
        let grid = h.term.grid_mut();
        grid.scroll_up(&(Line(0)..Line(cells.1 as i32)), pulled);
        grid.cursor.point.line -= pulled as i32;
        grid.saved_cursor.point.line = (grid.saved_cursor.point.line - pulled as i32).max(Line(0));
      }
      h.term.resize(Cells { cols: cells.0, rows: cells.1 });
      if cells.0 != self.cells.0 {
        h.marks.lose_places();
        h.settling = typed.map(|n| (n, Instant::now()));
        h.settle();
      }
    }
    self.cells = cells;
    self.pty.resize(cells);
  }

  pub fn mode(&self) -> TermMode {
    *self.hold().term.mode()
  }

  pub fn paste_asks(&self, text: &str) -> bool {
    text.trim_end().contains(['\n', '\r']) && !self.mode().contains(TermMode::BRACKETED_PASTE)
  }

  pub fn paste(&mut self, text: &str) {
    let text = plain(text).replace("\r\n", "\r").replace('\n', "\r");
    let whole = if self.mode().contains(TermMode::BRACKETED_PASTE) { format!("\x1b[200~{text}\x1b[201~") } else { text };
    self.press(whole);
  }

  pub fn dir(&self) -> PathBuf {
    self.hold().marks.dir.as_deref().and_then(local).unwrap_or_else(|| self.start.clone())
  }

  pub fn busy(&self) -> bool {
    let h = self.hold();
    self.left.is_none() && (h.marks.running() || h.term.mode().contains(TermMode::ALT_SCREEN))
  }

  pub fn name(&self) -> String {
    let h = self.hold();
    if h.marks.running() || h.term.mode().contains(TermMode::ALT_SCREEN) {
      let title = h.title.trim();
      if !title.is_empty() && !title.to_lowercase().contains(".exe") && !title.contains(":\\") && !title.starts_with("MINGW") && !title.contains('@') {
        return title.into();
      }
      if let Some(r) = h.marks.list.last().filter(|r| !r.line.is_empty()) {
        return r.line.split_whitespace().take(3).collect::<Vec<_>>().join(" ");
      }
    }
    drop(h);
    let dir = self.dir();
    dir.file_name().map_or_else(|| dir.to_string_lossy().into_owned(), |n| n.to_string_lossy().into_owned())
  }

  fn input_start(&self, h: &Held) -> Option<Point> {
    if h.term.mode().contains(TermMode::ALT_SCREEN) || self.left.is_some() {
      return None;
    }
    let (line, col) = h.marks.list.last().filter(|r| r.output.is_none() && r.end.is_none())?.command?;
    let start = Point::new(Line((line - h.marks.dropped - h.term.history_size() as i64) as i32), Column(col));
    let cursor = h.term.grid().cursor.point;
    (cursor >= start && start.line >= h.term.topmost_line() && cursor.line.0 - start.line.0 <= 20).then_some(start)
  }

  pub fn typing_from(&self, h: &Held) -> Option<(i32, usize)> {
    self.input_start(h).map(|p| (p.line.0, p.column.0))
  }

  pub fn typed(&self) -> Option<String> {
    let h = self.hold();
    if h.term.grid().display_offset() != 0 {
      return None;
    }
    let (start, end) = (self.input_start(&h)?, h.term.grid().cursor.point);
    let mut text = String::new();
    for line in start.line.0..=end.line.0 {
      let from = if line == start.line.0 { start.column.0 } else { 0 };
      let to = if line == end.line.0 { end.column.0 } else { h.term.columns() };
      let row = &h.term.grid()[Line(line)];
      text.extend((from.min(to)..to).map(|c| &row[Column(c)]).filter(|c| !blank(c.flags)).map(|c| c.c));
    }
    Some(text)
  }

  pub fn found(&mut self, typed: String, items: Vec<Item>) {
    if self.asked.as_ref() == Some(&typed) && self.typed().as_ref() == Some(&typed) {
      self.pick = (!items.is_empty()).then_some(Pick { items, on: None });
    }
  }

  pub fn accept(&mut self, i: usize) {
    if let Some(item) = self.pick.take().and_then(|p| p.items.into_iter().nth(i)) {
      self.asked = None;
      self.press(format!("{}{}", "\x7f".repeat(item.replace), item.insert));
    }
  }

  pub fn recent(&self) -> Vec<String> {
    let mut own = self.hold().marks.recent();
    own.extend(suggest::history(self.shell));
    own
  }

  pub fn point(&self, col: f32, row: f32) -> (Point, Side) {
    let h = self.hold();
    let offset = h.term.grid().display_offset() as i32;
    let c = (col.max(0.0) as usize).min(self.cells.0 - 1);
    let r = (row.max(0.0) as usize).min(self.cells.1 - 1);
    (Point::new(Line(r as i32 - offset), Column(c)), if col.max(0.0).fract() < 0.5 && (col as usize) < self.cells.0 { Side::Left } else { Side::Right })
  }

  pub fn select(&mut self, how: SelectionType, (at, side): (Point, Side)) {
    self.hold().term.selection = Some(Selection::new(how, at, side));
  }

  pub fn select_to(&mut self, (at, side): (Point, Side)) {
    if let Some(s) = &mut self.hold().term.selection {
      s.update(at, side);
    }
  }

  pub fn select_all(&mut self) {
    let mut h = self.hold();
    let mut s = Selection::new(SelectionType::Simple, Point::new(h.term.topmost_line(), Column(0)), Side::Left);
    s.update(Point::new(h.term.bottommost_line(), h.term.last_column()), Side::Right);
    h.term.selection = Some(s);
  }

  pub fn selected(&self) -> Option<String> {
    self.hold().term.selection_to_string().filter(|s| !s.trim_matches(['\n', '\r']).is_empty())
  }

  pub fn unselect(&mut self) {
    self.hold().term.selection = None;
  }

  pub fn scroll(&mut self, s: Scroll) {
    self.hold().term.scroll_display(s);
    self.pick = None;
  }

  pub fn scroll_part(&mut self, part: f32) {
    let mut h = self.hold();
    let (now, all) = (h.term.grid().display_offset() as i32, h.term.history_size() as f32);
    let to = ((1.0 - part.clamp(0.0, 1.0)) * all).round() as i32;
    h.term.scroll_display(Scroll::Delta(to - now));
  }

  pub fn show(&mut self, line: i32) {
    let mut h = self.hold();
    let (rows, offset) = (h.term.screen_lines() as i32, h.term.grid().display_offset() as i32);
    if !(0..rows).contains(&(line + offset)) {
      let to = (rows / 2 - line).clamp(0, h.term.history_size() as i32);
      h.term.scroll_display(Scroll::Delta(to - offset));
    }
  }

  pub fn jump(&mut self, next: bool) -> bool {
    let mut h = self.hold();
    let (offset, history) = (h.term.grid().display_offset() as i64, h.term.history_size() as i64);
    let base = h.marks.dropped + history;
    let lines: Vec<i64> = h.marks.list.iter().filter(|r| r.ran() && r.prompt > i64::MIN / 4).map(|r| r.prompt - base).collect();
    if lines.is_empty() {
      return false;
    }
    let to = if next { lines.into_iter().filter(|l| *l > -offset).min() } else { lines.into_iter().filter(|l| *l < -offset).max() };
    match to {
      Some(l) => h.term.scroll_display(Scroll::Delta(((-l).clamp(0, history) - offset) as i32)),
      None if next => h.term.scroll_display(Scroll::Bottom),
      None => {}
    }
    true
  }

  pub fn last_output(&self) -> Option<String> {
    let h = self.hold();
    let r = h.marks.list.iter().rev().find(|r| r.output.is_some() && r.end.is_some())?;
    let base = h.marks.dropped + h.term.history_size() as i64;
    let (top, bottom) = (h.term.topmost_line().0 as i64, h.term.bottommost_line().0 as i64);
    let (from, (end, col)) = ((r.output? - base).max(top), r.end?);
    let end = end - base;
    let to = match col {
      _ if end < top || end > bottom => return None,
      0 if end <= from => return None,
      0 => Point::new(Line(end as i32 - 1), h.term.last_column()),
      _ => Point::new(Line(end as i32), Column(col - 1)),
    };
    let text = h.term.bounds_to_string(Point::new(Line(from as i32), Column(0)), to).trim_end().to_string();
    (!text.is_empty()).then_some(text)
  }

  pub fn clear(&mut self) {
    self.hold().term.grid_mut().clear_history();
    self.hold().marks.lose_places();
    self.asked = None;
    self.press("\x0c");
  }

  pub fn find(&mut self, what: &str, from: Option<(i64, usize)>, back: bool) -> Option<(i64, usize)> {
    let what: Vec<char> = what.to_lowercase().chars().collect();
    if what.is_empty() {
      return None;
    }
    let h = self.hold();
    let base = h.marks.dropped + h.term.history_size() as i64;
    let (top, bottom) = (h.term.topmost_line().0, h.term.bottommost_line().0);
    let n = (bottom - top + 1) as i64;
    let start = from.map_or(bottom as i64, |f| f.0 - base).clamp(top as i64, bottom as i64) - top as i64;
    let mut hit = None;
    for step in 0..=n {
      let i = if back { (start - step).rem_euclid(n) } else { (start + step).rem_euclid(n) };
      let line = top + i as i32;
      let cols = matches(&row_text(&h.term, line), &what);
      let here = from.filter(|f| f.0 - base == line as i64).map(|f| f.1);
      let one = match (here, step) {
        (Some(c), 0) if back => cols.into_iter().rev().find(|x| *x < c),
        (Some(c), 0) => cols.into_iter().find(|x| *x > c),
        _ if back => cols.last().copied(),
        _ => cols.first().copied(),
      };
      if let Some(c) = one {
        hit = Some((line, c));
        break;
      }
    }
    drop(h);
    let (line, col) = hit?;
    self.show(line);
    Some((line as i64 + base, col))
  }

  pub fn link(&self, at: Point) -> Option<Link> {
    let (chars, col) = (row_text(&self.hold().term, at.line.0), at.column.0);
    let stop = |c: &char| c.is_whitespace() || "\"'`<>|()[]{}\0".contains(*c);
    if chars.get(col).is_none_or(stop) {
      return None;
    }
    let from = chars[..col].iter().rposition(stop).map_or(0, |i| i + 1);
    let to = chars[col..].iter().position(stop).map_or(chars.len(), |i| col + i);
    let word: String = chars[from..to].iter().collect();
    let word = word.trim_end_matches(['.', ',', ';', ':', '!', '?']);
    let end = from + word.chars().count();
    let what = if word.starts_with("https://") || word.starts_with("http://") {
      To::Web(word.into())
    } else {
      let bare = word.trim_end_matches(|c: char| c.is_ascii_digit() || c == ':');
      let path = |w: &str| Some(self.dir().join(w)).filter(|p| w.contains(['.', '/', '\\']) && !w.starts_with("\\\\") && !w.starts_with("//") && !p.to_string_lossy().starts_with("\\\\") && p.exists());
      To::File(path(word).or_else(|| path(bare).filter(|_| bare.len() > 2))?)
    };
    (col < end).then_some(Link { line: at.line.0, from, to: end, what })
  }
}

#[derive(Clone, Debug, PartialEq)]
pub enum To {
  Web(String),
  File(PathBuf),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Link {
  pub line: i32,
  pub from: usize,
  pub to: usize,
  pub what: To,
}

pub fn row_text(term: &Term<Proxy>, line: i32) -> Vec<char> {
  let row = &term.grid()[Line(line)];
  (0..term.columns()).map(|c| &row[Column(c)]).map(|c| if blank(c.flags) { '\0' } else { c.c }).collect()
}

pub fn matches(text: &[char], what: &[char]) -> Vec<usize> {
  if what.is_empty() || text.len() < what.len() {
    return vec![];
  }
  let same = |a: char, b: char| a == b || a.to_lowercase().eq(b.to_lowercase());
  let (mut out, mut i) = (vec![], 0);
  while i + what.len() <= text.len() {
    if text[i..i + what.len()].iter().zip(what).all(|(a, b)| same(*a, *b)) {
      out.push(i);
      i += what.len();
    } else {
      i += 1;
    }
  }
  out
}

#[cfg(test)]
mod tests {
  use super::*;

  fn wait(p: &mut Pane, what: &str, ok: impl Fn(&Pane) -> bool) {
    let until = Instant::now() + Duration::from_secs(30);
    while !ok(p) {
      assert!(Instant::now() < until, "{what}: {:?} {:?}", p.typed(), p.hold().marks.list);
      std::thread::sleep(Duration::from_millis(20));
      p.heard();
    }
  }

  fn talks(shell: Shell) {
    if shell.program(false).is_none() {
      return;
    }
    std::thread::scope(|s| [50, 51, 59, 63, 72].into_iter().for_each(|n| _ = s.spawn(move || talks_in(shell, n))));
  }

  fn talks_in(shell: Shell, long: usize) {
    let base = tempfile::tempdir().unwrap();
    let root = base.path().canonicalize().unwrap().to_string_lossy().trim_start_matches("\\\\?\\").len();
    let dir = base.path().join("d".repeat(long.saturating_sub(root + 1).max(1)));
    std::fs::create_dir(&dir).unwrap();
    let here = dir.canonicalize().unwrap().to_string_lossy().trim_start_matches("\\\\?\\").to_string();
    let (post, _rx) = Post::quiet();
    let mut p = Pane::open(1, shell, false, Path::new(&here), (100, 30), &post).unwrap();
    wait(&mut p, "prompt", |p| p.typed().is_some());
    assert_eq!(p.typed().unwrap(), "");
    assert_eq!(p.dir().to_string_lossy().to_lowercase(), here.to_lowercase());
    p.write("echo moon");
    wait(&mut p, "typed", |p| p.typed().is_some_and(|t| t == "echo moon"));
    for (wide, tall) in [(60, 30), (130, 45), (130, 20), (100, 30)] {
      p.resize((wide, tall));
      std::thread::sleep(Duration::from_millis(400));
      wait(&mut p, &format!("{shell:?} {wide}x{tall} {}", here.len()), |p| p.typed().is_some_and(|t| t == "echo moon"));
    }
    if shell.unix() {
      p.write("\x05");
      std::thread::sleep(Duration::from_millis(200));
    }
    p.enter();
    wait(&mut p, "done", |p| p.hold().marks.list.iter().any(|r| r.line == "echo moon" && r.end.is_some()) && p.typed().is_some());
    assert_eq!(p.last_output().as_deref(), Some("moon"));
    assert!(!p.busy());
    let hit = p.find("MOON", None, true).unwrap();
    assert!(p.find("moon", Some(hit), true).is_some_and(|h| h != hit));
    p.write("exit");
    p.enter();
  }

  #[test]
  fn command_prompt_marks_its_commands() {
    talks(Shell::Cmd);
  }

  #[test]
  fn powershell_marks_its_commands() {
    talks(Shell::PowerShell);
  }

  #[test]
  fn git_bash_marks_its_commands() {
    talks(Shell::Bash);
  }

  #[test]
  #[ignore = "starts the WSL machine"]
  fn wsl_marks_its_commands() {
    talks(Shell::Wsl);
  }

  #[test]
  fn only_folders_on_this_pc_are_taken_from_programs() {
    assert!(local("\\\\evil\\share").is_none() && local("//evil/share").is_none() && local("/home/x").is_none());
    assert_eq!(local("C:/a/b"), Some("C:\\a\\b".into()));
    assert!(local("\\\\wsl.localhost\\Ubuntu\\home").is_some());
  }

  #[test]
  fn pasted_control_codes_are_dropped() {
    assert_eq!(plain("a\x1b[201~b\x03\tc\n"), "a[201~b\tc\n");
    assert_eq!(matches(&"Ab ab xAB".chars().collect::<Vec<_>>(), &['a', 'b']), [0, 3, 7]);
  }
}
