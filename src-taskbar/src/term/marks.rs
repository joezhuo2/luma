use alacritty_terminal::event::EventListener;
use alacritty_terminal::grid::Dimensions;
use alacritty_terminal::term::{Term, TermMode};
use alacritty_terminal::vte::ansi::{Processor, Timeout};
use std::time::Duration;

#[derive(Clone, Debug, PartialEq)]
pub enum Mark {
  Prompt,
  Command,
  Ran,
  Done(Option<i32>),
  Line(String),
  Dir(String),
}

fn unescape(text: &str) -> String {
  let (mut out, mut bytes) = (vec![], text.bytes());
  while let Some(b) = bytes.next() {
    if b != b'\\' {
      out.push(b);
      continue;
    }
    match bytes.next() {
      Some(b'x') => {
        let hex: Vec<u8> = bytes.by_ref().take(2).collect();
        out.extend(std::str::from_utf8(&hex).ok().and_then(|h| u8::from_str_radix(h, 16).ok()));
      }
      Some(other) => out.push(other),
      None => out.push(b),
    }
  }
  String::from_utf8_lossy(&out).into_owned()
}

fn parse(body: &[u8]) -> Option<Mark> {
  let rest = std::str::from_utf8(body).ok()?.strip_prefix("633;")?;
  let (kind, args) = rest.split_once(';').unwrap_or((rest, ""));
  let first = args.split(';').next().unwrap_or("");
  Some(match kind {
    "A" => Mark::Prompt,
    "B" => Mark::Command,
    "C" => Mark::Ran,
    "D" => Mark::Done(first.parse().ok()),
    "E" => Mark::Line(unescape(first)),
    "P" => match args.strip_prefix("Dir=") {
      Some(raw) => Mark::Dir(raw.into()),
      None => Mark::Dir(unescape(first.strip_prefix("Cwd=")?)),
    },
    _ => return None,
  })
}

#[derive(Default)]
struct Scanner {
  state: u8,
  body: Vec<u8>,
}

impl Scanner {
  fn feed(&mut self, bytes: &[u8], mut found: impl FnMut(usize, Mark)) {
    for (i, &b) in bytes.iter().enumerate() {
      match (self.state, b) {
        (_, 0x18 | 0x1a) => self.state = 0,
        (2, 0x07 | 0x1b) => {
          if let Some(mark) = parse(&self.body) {
            found(i + 1, mark);
          }
          self.state = (b == 0x1b) as u8;
        }
        (2, _) => {
          if self.body.len() < 1 << 16 {
            self.body.push(b);
          }
        }
        (_, 0x1b) => self.state = 1,
        (1, b']') => {
          self.state = 2;
          self.body.clear();
        }
        _ => self.state = 0,
      }
    }
  }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Record {
  pub line: String,
  pub prompt: i64,
  pub command: Option<(i64, usize)>,
  pub output: Option<i64>,
  pub end: Option<(i64, usize)>,
  pub code: Option<i32>,
}

impl Record {
  pub fn ran(&self) -> bool {
    !self.line.is_empty() || self.output.is_some() || self.end.is_some()
  }
}

#[derive(Default)]
pub struct Marks {
  pub list: Vec<Record>,
  pub dir: Option<String>,
  pub dropped: i64,
}

impl Marks {
  pub fn apply(&mut self, mark: Mark, at: (i64, usize)) {
    match mark {
      Mark::Prompt => {
        if self.list.last().is_some_and(|r| !r.ran()) {
          self.list.pop();
        }
        self.list.push(Record { prompt: at.0, ..Default::default() });
        if self.list.len() > 1000 {
          self.list.remove(0);
        }
        return;
      }
      Mark::Dir(d) => {
        self.dir = Some(d);
        return;
      }
      _ => {}
    }
    let Some(last) = self.list.last_mut() else { return };
    match mark {
      Mark::Command => last.command = Some(at),
      Mark::Ran => last.output = Some(at.0),
      Mark::Done(code) if last.end.is_none() && (last.output.is_some() || code.is_some()) => (last.end, last.code) = (Some(at), code),
      Mark::Line(text) => last.line = text,
      _ => {}
    }
  }

  pub fn running(&self) -> bool {
    self.list.last().is_some_and(|r| r.output.is_some() && r.end.is_none())
  }

  pub fn recent(&self) -> Vec<String> {
    let mut seen: Vec<String> = vec![];
    for line in self.list.iter().rev().map(|r| &r.line).filter(|l| !l.trim().is_empty()) {
      if !seen.contains(line) {
        seen.push(line.clone());
      }
    }
    seen
  }

  pub fn lose_places(&mut self) {
    self.list.iter_mut().for_each(|r| (r.prompt, r.command, r.output, r.end) = (i64::MIN / 2, None, r.output.map(|_| i64::MIN / 2), r.end.map(|_| (i64::MIN / 2, 0))));
  }
}

#[derive(Default)]
pub struct NoSync;

impl Timeout for NoSync {
  fn set_timeout(&mut self, _: Duration) {}

  fn clear_timeout(&mut self) {}

  fn pending_timeout(&self) -> bool {
    false
  }
}

#[derive(Default)]
pub struct Pump {
  parser: Processor<NoSync>,
  scanner: Scanner,
}

impl Pump {
  fn advance<T: EventListener>(&mut self, term: &mut Term<T>, marks: &mut Marks, mut bytes: &[u8]) {
    while !bytes.is_empty() {
      let (room, cols) = (term.screen_lines().saturating_sub(1).max(1), term.columns().max(1));
      let (mut lines, mut run, mut cut) = (0, 0, bytes.len());
      for (i, &b) in bytes.iter().enumerate() {
        run += 1;
        if b == b'\n' || run >= cols {
          (lines, run) = (lines + 1, 0);
        }
        if lines >= room {
          cut = i + 1;
          break;
        }
      }
      let main = !term.mode().contains(TermMode::ALT_SCREEN);
      let before = term.grid().history_size();
      term.vi_mode_cursor.point.line = term.bottommost_line();
      self.parser.advance(term, &bytes[..cut]);
      let after = term.grid().history_size();
      if main && !term.mode().contains(TermMode::ALT_SCREEN) {
        let scrolled = (term.bottommost_line().0 - term.vi_mode_cursor.point.line.0) as i64;
        marks.dropped += if after < before { (before - after) as i64 } else { (scrolled - (after - before) as i64).max(0) };
      }
      bytes = &bytes[cut..];
    }
  }

  pub fn feed<T: EventListener>(&mut self, term: &mut Term<T>, marks: &mut Marks, bytes: &[u8]) {
    let (mut found, mut from) = (vec![], 0);
    self.scanner.feed(bytes, |at, mark| found.push((at, mark)));
    for (to, mark) in found {
      self.advance(term, marks, &bytes[from..to]);
      from = to;
      let at = term.grid().cursor.point;
      let line = marks.dropped + term.grid().history_size() as i64 + at.line.0 as i64;
      marks.apply(mark, (line, at.column.0));
    }
    self.advance(term, marks, &bytes[from..]);
  }
}

#[cfg(test)]
mod tests {
  use super::super::screen::Cells;
  use super::*;
  use alacritty_terminal::event::VoidListener;
  use alacritty_terminal::term::Config;

  fn marks(chunks: &[&[u8]]) -> Vec<Mark> {
    let (mut s, mut out) = (Scanner::default(), vec![]);
    chunks.iter().for_each(|c| s.feed(c, |_, m| out.push(m)));
    out
  }

  #[test]
  fn reads_marks_split_across_reads() {
    let found = marks(&[b"\x1b]0;t\x07\x1b]633;A\x07$ \x1b]63", b"3;B\x1b\\ls\x1b]633;E;ls -la\\x3b echo \\\\x\x07", b"\x1b]633;C\x07\x1b[31mred\x1b]633;D;2\x07\x1b]633;P;Cwd=C:\\\\work\x07\x1b]633;P;Dir=C:\\Users\x1b\\"]);
    assert_eq!(found, [Mark::Prompt, Mark::Command, Mark::Line(r"ls -la; echo \x".into()), Mark::Ran, Mark::Done(Some(2)), Mark::Dir(r"C:\work".into()), Mark::Dir(r"C:\Users".into())]);
  }

  #[test]
  fn marks_stay_on_their_rows_once_the_history_is_full() {
    let mut term = Term::new(Config { scrolling_history: 3, ..Default::default() }, &Cells { cols: 10, rows: 5 }, VoidListener);
    let (mut p, mut m) = (Pump::default(), Marks::default());
    p.feed(&mut term, &mut m, b"a\r\nb\r\n\x1b]633;A\x07$ cmd\x1b]633;E;cmd\x07\r\n\x1b]633;C\x07");
    p.feed(&mut term, &mut m, b"1\r\n2\r\n3\r\n4\r\n5\r\n6\r\n7\r\na long line that wraps over rows\r\n\x1b]633;D;0\x07");
    assert_eq!(m.dropped, 7);
    let base = m.dropped + term.history_size() as i64;
    assert_eq!((m.list[0].prompt - base, m.list[0].end.unwrap().0 - base), (-8, term.grid().cursor.point.line.0 as i64));
    assert_eq!(m.recent(), ["cmd"]);
    assert!(!m.running());
  }
}
