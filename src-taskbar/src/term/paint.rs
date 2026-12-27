use super::screen::{blank, matches, row_text, Link, Pane};
use super::shells::Shell;
use super::suggest;
use crate::canvas::{font, Canvas, Font, Gpu};
use crate::geom::{rect, Rect};
use crate::theme::{hex, Color, Theme};
use alacritty_terminal::grid::Dimensions;
use alacritty_terminal::index::{Column, Line, Point};
use alacritty_terminal::term::cell::Flags;
use alacritty_terminal::term::TermMode;
use alacritty_terminal::vte::ansi::{Color as Ansi, CursorShape, NamedColor};

pub const EDGE: f32 = 12.0;

pub struct Palette {
  pub ansi: [Color; 16],
  pub text: Color,
  pub ground: Color,
}

const NIGHT: Palette = Palette {
  ansi: [hex(0x3a3a46), hex(0xff8a80), hex(0x86d9a0), hex(0xf2cc7c), hex(0x9bb4e8), hex(0xc9a9f0), hex(0x8fd6d9), hex(0xd8d8e0), hex(0x80808f), hex(0xffaaa2), hex(0xa8edbd), hex(0xffe0a3), hex(0xbccdf7), hex(0xdec6fb), hex(0xb4ecee), hex(0xffffff)],
  text: hex(0xe9e9f0),
  ground: hex(0x141416),
};

const DAY: Palette = Palette {
  ansi: [hex(0x17171b), hex(0xb3261e), hex(0x14713a), hex(0x855000), hex(0x2f4fa8), hex(0x7a3bb0), hex(0x0f6a70), hex(0x5c5c66), hex(0x6c6c78), hex(0xc2362d), hex(0x1a7f44), hex(0x935a00), hex(0x3a5dc0), hex(0x8a4bc2), hex(0x14787f), hex(0x3a3a42)],
  text: hex(0x1f1f25),
  ground: hex(0xfbfbfc),
};

impl Palette {
  pub fn of(dark: bool) -> &'static Palette {
    if dark { &NIGHT } else { &DAY }
  }

  pub fn numbered(&self, i: usize) -> Color {
    match i {
      0..=15 => self.ansi[i],
      16..=231 => {
        let level = |v: usize| if v == 0 { 0 } else { 55 + 40 * v as u32 };
        let i = i - 16;
        hex(level(i / 36) << 16 | level(i / 6 % 6) << 8 | level(i % 6))
      }
      232..=255 => hex((8 + 10 * (i as u32 - 232)) * 0x010101),
      257 => self.ground,
      _ => self.text,
    }
  }

  fn ink(&self, c: Ansi) -> Color {
    match c {
      Ansi::Spec(c) => hex((c.r as u32) << 16 | (c.g as u32) << 8 | c.b as u32),
      Ansi::Indexed(i) => self.numbered(i as usize),
      Ansi::Named(n) => match n as usize {
        i @ 0..=15 => self.ansi[i],
        i @ 259..=266 => self.ansi[i - 259].toward(self.ground, 0.35),
        i if i == NamedColor::Background as usize => self.ground,
        i if i == NamedColor::DimForeground as usize => self.text.toward(self.ground, 0.35),
        _ => self.text,
      },
    }
  }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cell {
  pub w: f32,
  pub h: f32,
  pub font: Font,
}

impl Cell {
  pub fn new(g: &Gpu, size: f32, scale: f32) -> Cell {
    let wide = g.width(&"0".repeat(500), font(size, 400).mono()) / 500.0;
    let w = (wide * scale).round().max(1.0) / scale;
    let h = (size * 1.3 * scale).round() / scale;
    Cell { w, h, font: font(size * w / wide.max(0.1), 400).mono() }
  }

  pub fn fits(&self, r: Rect) -> (usize, usize) {
    (((r.w - EDGE * 2.0) / self.w).max(2.0) as usize, ((r.h - EDGE) / self.h).max(1.0) as usize)
  }

  pub fn at(&self, r: Rect, p: (f32, f32)) -> (f32, f32) {
    ((p.0 - r.x - EDGE) / self.w, (p.1 - r.y - EDGE / 2.0) / self.h)
  }
}

#[derive(Clone, Debug, PartialEq)]
struct Look {
  c: char,
  more: String,
  ink: Color,
  ground: Option<Color>,
  bold: bool,
  under: bool,
  struck: bool,
  wide: bool,
  own: bool,
}

pub struct Extra<'e> {
  pub find: &'e str,
  pub hit: Option<(i64, usize)>,
  pub link: Option<&'e Link>,
  pub highlight: bool,
}

pub struct Frame {
  rows: Vec<Vec<Look>>,
  cursor: Option<(usize, usize, CursorShape)>,
  dots: Vec<(usize, Option<i32>)>,
  pub offset: usize,
  pub history: usize,
}

fn words(row: &mut [Look], p: &Palette) {
  let mut i = 0;
  while i < row.len() {
    if !row[i].c.is_ascii_alphabetic() {
      i += 1;
      continue;
    }
    let from = i;
    while i < row.len() && (row[i].c.is_alphanumeric() || row[i].c == '_') {
      i += 1;
    }
    if row[from..i].iter().any(|c| c.own) || i - from > 9 {
      continue;
    }
    let word: String = row[from..i].iter().map(|c| c.c.to_ascii_lowercase()).collect();
    let n = match word.as_str() {
      "error" | "errors" | "failed" | "failure" | "fatal" | "panic" | "panicked" | "denied" | "exception" => 1,
      "warning" | "warnings" | "warn" | "deprecated" => 3,
      "ok" | "passed" | "success" | "succeeded" => 2,
      _ => continue,
    };
    row[from..i].iter_mut().for_each(|c| c.ink = p.ansi[n]);
  }
}

pub fn typed_colours(line: &str) -> Vec<Option<usize>> {
  let chars: Vec<char> = line.chars().collect();
  let mut out = vec![None; chars.len()];
  let (mut i, mut first) = (0, true);
  while i < chars.len() {
    let c = chars[i];
    let from = i;
    if c.is_whitespace() || c == '\0' {
      i += 1;
    } else if c == '"' || c == '\'' {
      i += 1;
      while i < chars.len() && chars[i] != c {
        i += 1;
      }
      i = (i + 1).min(chars.len());
      out[from..i].fill(Some(6));
      first = false;
    } else if c == '#' && (from == 0 || chars[from - 1].is_whitespace()) {
      out[from..].fill(Some(8));
      break;
    } else if "|&;<>".contains(c) {
      first = !matches!(c, '<' | '>');
      out[from] = Some(5);
      i += 1;
    } else {
      while i < chars.len() && !chars[i].is_whitespace() && !"|&;<>\"'".contains(chars[i]) {
        i += 1;
      }
      let word: String = chars[from..i].iter().collect();
      let tone = if first { suggest::known(&word).then_some(2) } else if c == '-' || c == '/' && i - from == 2 { Some(3) } else if c == '$' || c == '%' { Some(5) } else { None };
      out[from..i].fill(tone);
      first = first && word.contains('=');
    }
  }
  out
}

pub fn frame(pane: &Pane, t: &Theme, x: &Extra) -> Frame {
  let p = Palette::of(t.dark);
  let h = pane.hold();
  let term = &h.term;
  let (offset, history) = (term.grid().display_offset(), term.history_size());
  let base = h.marks.dropped + history as i64;
  let picked = term.selection.as_ref().and_then(|s| s.to_range(term));
  let over = |line: i32, col: usize| picked.as_ref().is_some_and(|r| r.contains(Point::new(Line(line), Column(col))));
  let alt = term.mode().contains(TermMode::ALT_SCREEN);
  let what: Vec<char> = x.find.to_lowercase().chars().collect();
  let typing = pane.typing_from(&h);
  let mut rows: Vec<Vec<Look>> = vec![];
  for r in 0..term.screen_lines() {
    let line = r as i32 - offset as i32;
    let own = &term.grid()[Line(line)];
    let mut row: Vec<Look> = (0..term.columns())
      .map(|c| {
        let cell = &own[Column(c)];
        let f = cell.flags;
        let bold = f.contains(Flags::BOLD);
        let fg = match cell.fg {
          Ansi::Named(n) if bold && (n as usize) < 8 => Ansi::Indexed(n as u8 + 8),
          c => c,
        };
        let (mut ink, mut ground) = (p.ink(fg), (cell.bg != Ansi::Named(NamedColor::Background)).then(|| p.ink(cell.bg)));
        if f.contains(Flags::DIM) {
          ink = ink.toward(p.ground, 0.4);
        }
        if f.contains(Flags::INVERSE) {
          (ink, ground) = (ground.unwrap_or(p.ground), Some(ink));
        }
        if f.contains(Flags::HIDDEN) {
          ink = ink.fade(0.0);
        }
        if t.high_contrast {
          ink = if ground.is_some() { ink } else { t.text };
        }
        let c = if blank(f) || cell.c == '\t' { ' ' } else { cell.c };
        let more = cell.zerowidth().map(|z| z.iter().collect()).unwrap_or_default();
        Look { c, more, ink, ground, bold, under: f.intersects(Flags::ALL_UNDERLINES), struck: f.contains(Flags::STRIKEOUT), wide: f.contains(Flags::WIDE_CHAR), own: fg != Ansi::Named(NamedColor::Foreground) || ground.is_some() }
      })
      .collect();
    if x.highlight && !alt && !t.high_contrast && typing.is_none_or(|t| line < t.0) {
      words(&mut row, p);
    }
    for c in matches(&row_text(term, line), &what) {
      let on = x.hit == Some((line as i64 + base, c));
      let (ink, ground) = if on { (t.on_accent, t.accent) } else { (p.text, p.ansi[3].fade(0.32)) };
      row[c..c + what.len()].iter_mut().for_each(|l| (l.ink, l.ground) = (ink, Some(ground)));
    }
    if let Some(l) = x.link.filter(|l| l.line == line) {
      row[l.from..l.to].iter_mut().for_each(|c| c.under = true);
    }
    for (c, l) in row.iter_mut().enumerate().filter(|c| over(line, c.0)) {
      let _ = c;
      l.ground = Some(p.ground.toward(p.text, 0.28));
    }
    rows.push(row);
  }
  if let Some((line, col)) = typing.filter(|_| x.highlight && !matches!(pane.shell, Shell::PowerShell) && offset == 0 && !t.high_contrast) {
    let cols = term.columns();
    let end = term.grid().cursor.point.line.0;
    if (0..rows.len() as i32).contains(&line) && end >= line {
      let spots: Vec<(usize, usize)> = (line..=end).flat_map(|l| (if l == line { col } else { 0 }..cols).map(move |c| (l as usize, c))).collect();
      let text: String = spots.iter().map(|s| rows[s.0][s.1].c).collect();
      for (tone, (r, c)) in typed_colours(&text).into_iter().zip(spots) {
        if let (Some(n), false) = (tone, rows[r][c].own) {
          rows[r][c].ink = p.ansi[n];
        }
      }
    }
  }
  let at = term.grid().cursor.point;
  let shape = term.cursor_style().shape;
  let shown = term.mode().contains(TermMode::SHOW_CURSOR) && pane.left.is_none() && shape != CursorShape::Hidden;
  let row = at.line.0 + offset as i32;
  let cursor = (shown && row < rows.len() as i32).then_some((row.max(0) as usize, at.column.0, shape));
  let dots = if alt { vec![] } else { h.marks.list.iter().filter(|r| r.end.is_some() && r.ran()).filter_map(|r| Some((r.prompt - base + offset as i64, r.code))).filter(|r| (0..rows.len() as i64).contains(&r.0)).map(|r| (r.0 as usize, r.1)).collect() };
  Frame { rows, cursor, dots, offset, history }
}

fn arms(c: char) -> Option<(bool, bool, bool, bool)> {
  Some(match c {
    '─' | '━' => (false, false, true, true),
    '│' | '┃' => (true, true, false, false),
    '┌' | '╭' | '┏' => (false, true, false, true),
    '┐' | '╮' | '┓' => (false, true, true, false),
    '└' | '╰' | '┗' => (true, false, false, true),
    '┘' | '╯' | '┛' => (true, false, true, false),
    '├' | '┣' => (true, true, false, true),
    '┤' | '┫' => (true, true, true, false),
    '┬' | '┳' => (false, true, true, true),
    '┴' | '┻' => (true, false, true, true),
    '┼' | '╋' => (true, true, true, true),
    _ => return None,
  })
}

fn block(c: char, r: Rect) -> Option<Rect> {
  let n = c as u32;
  Some(match n {
    0x2580 => rect(r.x, r.y, r.w, r.h / 2.0),
    0x2581..=0x2588 => {
      let h = r.h * (n - 0x2580) as f32 / 8.0;
      rect(r.x, r.b() - h, r.w, h)
    }
    0x2589..=0x258f => rect(r.x, r.y, r.w * (0x2590 - n) as f32 / 8.0, r.h),
    0x2590 => rect(r.x + r.w / 2.0, r.y, r.w / 2.0, r.h),
    _ => return None,
  })
}

fn drawn(c: &Canvas, r: Rect, look: &Look) -> bool {
  if let Some(b) = block(look.c, r) {
    c.fill(b, 0.0, look.ink);
    return true;
  }
  let Some((up, down, left, right)) = arms(look.c) else { return false };
  let px = 1.0 / c.scale;
  let snap = |v: f32| (v * c.scale).round() / c.scale;
  let thick = snap(r.w / 8.0).max(px) * if "━┃┏┓┗┛┣┫┳┻╋".contains(look.c) { 2.0 } else { 1.0 };
  let (x, y) = (snap(r.mid().0 - thick / 2.0), snap(r.mid().1 - thick / 2.0));
  let across = (if left { r.x } else { x }, if right { r.r() } else { x + thick });
  let tall = (if up { r.y } else { y }, if down { r.b() } else { y + thick });
  if left || right {
    c.fill(rect(across.0, y, across.1 - across.0, thick), 0.0, look.ink);
  }
  if up || down {
    c.fill(rect(x, tall.0, thick, tall.1 - tall.0), 0.0, look.ink);
  }
  true
}

pub fn draw(c: &Canvas, r: Rect, f: &Frame, cell: Cell, t: &Theme, on: bool, lit: bool) {
  let (left, top) = (r.x + EDGE, r.y + EDGE / 2.0);
  let spot = |row: usize, col: usize, n: usize| rect(left + col as f32 * cell.w, top + row as f32 * cell.h, cell.w * n as f32, cell.h);
  for (y, row) in f.rows.iter().enumerate() {
    let mut i = 0;
    while i < row.len() {
      let n = row[i..].iter().take_while(|l| l.ground == row[i].ground).count();
      if let Some(g) = row[i].ground {
        c.fill(spot(y, i, n), 0.0, g);
      }
      i += n;
    }
    let mut i = 0;
    while i < row.len() {
      let a = &row[i];
      let same = |l: &Look| l.c.is_ascii() && l.more.is_empty() && (l.ink, l.bold, l.under, l.struck) == (a.ink, a.bold, a.under, a.struck);
      let n = if same(a) { row[i..].iter().take_while(|l| same(l)).count() } else { 1 + a.wide as usize };
      let at = spot(y, i, n);
      if same(a) || !drawn(c, at, a) {
        let text: String = if same(a) { row[i..i + n].iter().map(|l| l.c).collect() } else { format!("{}{}", a.c, a.more) };
        let face = if a.bold { Font { weight: 700, ..cell.font } } else { cell.font };
        if !text.trim().is_empty() {
          c.text(text.trim_end(), rect(at.x, at.y, at.w + cell.w, at.h), face, a.ink);
        }
      }
      if a.under {
        c.fill(rect(at.x, at.b() - 2.0, at.w, 1.0), 0.0, a.ink);
      }
      if a.struck {
        c.fill(rect(at.x, at.mid().1, at.w, 1.0), 0.0, a.ink);
      }
      i += n;
    }
  }
  for (row, code) in &f.dots {
    let ink = match code {
      Some(0) => t.good,
      Some(_) => t.bad,
      None => t.quiet,
    };
    c.dot((r.x + EDGE / 2.0, top + (*row as f32 + 0.5) * cell.h), 2.0, ink);
  }
  let Some((row, col, shape)) = f.cursor else { return };
  let under = f.rows.get(row).and_then(|r| r.get(col));
  let at = spot(row, col, 1 + under.is_some_and(|l| l.wide) as usize);
  if !on {
    c.outline(at, 1.0, 1.0, t.soft);
  } else if lit {
    match shape {
      CursorShape::Beam => c.fill(rect(at.x, at.y, 2.0, at.h), 0.0, t.accent),
      CursorShape::Underline => c.fill(rect(at.x, at.b() - 2.0, at.w, 2.0), 0.0, t.accent),
      CursorShape::HollowBlock => c.outline(at, 1.0, 1.0, t.accent),
      _ => {
        c.fill(at, 1.0, t.accent);
        if let Some(l) = under.filter(|l| l.c != ' ') {
          c.text(&l.c.to_string(), rect(at.x, at.y, at.w + cell.w, at.h), cell.font, t.on_accent);
        }
      }
    }
  }
}

pub fn cursor_at(r: Rect, f: &Frame, cell: Cell) -> Option<Rect> {
  f.cursor.map(|(row, col, _)| rect(r.x + EDGE + col as f32 * cell.w, r.y + EDGE / 2.0 + row as f32 * cell.h, cell.w, cell.h))
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::theme::contrast;

  #[test]
  fn every_colour_reads_on_its_ground() {
    for p in [&NIGHT, &DAY] {
      assert!(contrast(p.text, p.ground) > 10.0);
      for (i, c) in p.ansi.iter().enumerate().filter(|c| c.0 > 0) {
        assert!(contrast(*c, p.ground) >= 4.5, "{i} {}", contrast(*c, p.ground));
      }
    }
    assert_eq!((NIGHT.numbered(16), NIGHT.numbered(231), NIGHT.numbered(255)), (hex(0), hex(0xffffff), hex(0xeeeeee)));
  }

  #[test]
  fn typed_commands_are_coloured_by_part() {
    let c = typed_colours("git push -u \"a b\" | nosuchthing $x # note");
    let at = |s: &str| c["git push -u \"a b\" | nosuchthing $x # note".find(s).unwrap()];
    assert_eq!([at("git"), at("push"), at("-u"), at("\"a"), at("|"), at("nosuch"), at("$x"), at("# n")], [Some(2), None, Some(3), Some(6), Some(5), None, Some(5), Some(8)]);
    assert_eq!(typed_colours("\"open"), [Some(6); 5]);
  }

  #[test]
  fn letters_land_in_their_columns() {
    let g = Gpu::new().unwrap();
    for (size, scale) in [(14.0, 1.0), (14.0, 1.5), (17.0, 2.0)] {
      let cell = Cell::new(&g, size, scale);
      let wide = g.width(&"M".repeat(400), cell.font);
      assert!((wide - cell.w * 400.0).abs() < cell.w / 2.0, "{size} {scale}: {wide} {}", cell.w * 400.0);
      assert!(((cell.w * scale).fract()).abs() < 0.01 || (cell.w * scale).fract() > 0.99);
    }
  }
}
