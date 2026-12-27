use super::list::Group;
use super::look::View;
use std::ops::Range;

pub const ROW: f64 = 32.0;
pub const HEAD: f64 = 40.0;
pub const CELL: (f64, f64) = (120.0, 144.0);

#[derive(Clone, Debug, PartialEq)]
pub struct Block {
  pub y: f64,
  pub from: usize,
  pub len: usize,
  pub named: bool,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Flow {
  pub view: View,
  pub width: f64,
  pub cols: usize,
  pub cell: (f64, f64),
  pub blocks: Vec<Block>,
  pub full: f64,
  pub len: usize,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot {
  pub x: f64,
  pub y: f64,
  pub w: f64,
  pub h: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
  Up,
  Down,
  Left,
  Right,
  PageUp,
  PageDown,
  First,
  Last,
}

impl Flow {
  pub fn new(view: View, width: f64, len: usize, groups: &[Group]) -> Flow {
    let (cols, cell) = match view {
      View::Details | View::Columns => (1, (width, ROW)),
      View::Grid => {
        let n = (width / CELL.0).floor().max(1.0);
        (n as usize, ((width / n).floor(), CELL.1))
      }
    };
    let mut y = 0.0;
    let mut blocks = vec![];
    let all = [Group { name: String::new(), from: 0, len }];
    for g in if groups.is_empty() { &all[..] } else { groups } {
      let named = !groups.is_empty();
      y += if named { HEAD } else { 0.0 };
      blocks.push(Block { y, from: g.from, len: g.len, named });
      y += g.len.div_ceil(cols) as f64 * cell.1;
    }
    Flow { view, width, cols, cell, blocks, full: y, len }
  }

  fn block(&self, row: usize) -> &Block {
    let i = self.blocks.partition_point(|b| b.from <= row).max(1) - 1;
    &self.blocks[i]
  }

  pub fn spot(&self, row: usize) -> Spot {
    let b = self.block(row);
    let n = row - b.from;
    Spot { x: (n % self.cols) as f64 * self.cell.0, y: b.y + (n / self.cols) as f64 * self.cell.1, w: self.cell.0, h: self.cell.1 }
  }

  pub fn at(&self, x: f64, y: f64) -> Option<usize> {
    let i = self.blocks.partition_point(|b| b.y <= y).checked_sub(1)?;
    let b = &self.blocks[i];
    let (c, r) = ((x / self.cell.0).floor(), ((y - b.y) / self.cell.1).floor());
    if x < 0.0 || c as usize >= self.cols {
      return None;
    }
    let n = r as usize * self.cols + c as usize;
    (n < b.len).then_some(b.from + n)
  }

  pub fn seen(&self, top: f64, bottom: f64) -> Range<usize> {
    let mut out: Option<Range<usize>> = None;
    let first = self.blocks.partition_point(|b| b.y + (b.len.div_ceil(self.cols)) as f64 * self.cell.1 <= top);
    for b in &self.blocks[first.min(self.blocks.len())..] {
      if b.y >= bottom {
        break;
      }
      let a = ((top - b.y) / self.cell.1).floor().max(0.0) as usize * self.cols;
      let z = ((bottom - b.y) / self.cell.1).ceil().max(0.0) as usize * self.cols;
      let r = b.from + a.min(b.len)..b.from + z.min(b.len);
      out = Some(match out {
        Some(o) => o.start.min(r.start)..o.end.max(r.end),
        None => r,
      });
    }
    out.unwrap_or(0..0)
  }

  pub fn within(&self, x: (f64, f64), y: (f64, f64)) -> Vec<Range<usize>> {
    let (l, r) = (x.0.min(x.1), x.0.max(x.1));
    let (t, u) = (y.0.min(y.1), y.0.max(y.1));
    let mut out = vec![];
    if self.view != View::Grid && (r < 0.0 || l > self.width) {
      return out;
    }
    let (c0, c1) = ((l / self.cell.0).floor().max(0.0) as usize, ((r / self.cell.0).floor().max(-1.0) + 1.0) as usize);
    let c1 = c1.min(self.cols);
    for b in &self.blocks {
      let lines = b.len.div_ceil(self.cols);
      let a = ((t - b.y) / self.cell.1).floor().clamp(0.0, lines as f64) as usize;
      let z = (((u - b.y) / self.cell.1).floor() + 1.0).clamp(0.0, lines as f64) as usize;
      if self.cols == 1 {
        if a < z {
          out.push(b.from + a..b.from + z);
        }
        continue;
      }
      for line in a..z {
        let (p, q) = (line * self.cols + c0, (line * self.cols + c1).min(b.len));
        if p < q {
          out.push(b.from + p..b.from + q);
        }
      }
    }
    out
  }

  pub fn go(&self, from: usize, step: Step, view: f64) -> usize {
    let last = self.len.saturating_sub(1);
    let from = from.min(last);
    let s = self.spot(from);
    let near = |y: f64| -> usize {
      let y = y.clamp(0.0, (self.full - 1.0).max(0.0));
      self.at(s.x + 1.0, y).unwrap_or_else(|| {
        let i = self.blocks.partition_point(|b| b.y <= y);
        match i.checked_sub(1).map(|i| &self.blocks[i]) {
          Some(b) if y < b.y + b.len.div_ceil(self.cols) as f64 * self.cell.1 => b.from + b.len.max(1) - 1,
          _ => self.blocks.get(i).map_or(last, |b| b.from),
        }
      })
    };
    match step {
      Step::First => 0,
      Step::Last => last,
      Step::Left => from.saturating_sub(1),
      Step::Right => (from + 1).min(last),
      Step::Up | Step::Down => {
        let b = self.block(from);
        let n = from - b.from;
        let (line, lines) = (n / self.cols, b.len.div_ceil(self.cols));
        let i = self.blocks.iter().position(|x| x.from == b.from && x.len == b.len).unwrap_or(0);
        if step == Step::Down {
          if line + 1 < lines {
            return (from + self.cols).min(b.from + b.len - 1);
          }
          self.blocks[i + 1..].iter().find(|b| b.len > 0).map_or(from, |x| x.from + (n % self.cols).min(x.len - 1))
        } else {
          if line > 0 {
            return from - self.cols;
          }
          self.blocks[..i].iter().rev().find(|b| b.len > 0).map_or(from, |x| {
            let start = (x.len - 1) / self.cols * self.cols;
            x.from + (start + n % self.cols).min(x.len - 1)
          })
        }
      }
      Step::PageUp => near(s.y - (view - self.cell.1).max(self.cell.1)).min(from),
      Step::PageDown => near(s.y + (view - self.cell.1).max(self.cell.1)).max(from),
    }
  }

  pub fn show(&self, row: usize, scroll: f64, view: f64) -> f64 {
    let s = self.spot(row);
    let b = self.block(row);
    let top = if b.named && row - b.from < self.cols { s.y - HEAD } else { s.y };
    let most = (self.full - view).max(0.0);
    scroll.max(s.y + s.h - view).min(top).clamp(0.0, most)
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn groups(lens: &[usize]) -> Vec<Group> {
    let mut from = 0;
    lens.iter().map(|l| { from += l; Group { name: "g".into(), from: from - l, len: *l } }).collect()
  }

  #[test]
  fn every_row_is_found_where_it_is_drawn() {
    for (view, g) in [(View::Details, vec![]), (View::Columns, vec![]), (View::Grid, vec![]), (View::Grid, groups(&[1, 5, 12])), (View::Details, groups(&[4, 14]))] {
      let f = Flow::new(view, 500.0, 18, &g);
      for i in 0..18 {
        let s = f.spot(i);
        assert_eq!(f.at(s.x + 1.0, s.y + 1.0), Some(i));
        assert!(f.seen(s.y + 1.0, s.y + 2.0).contains(&i));
        assert!(f.within((s.x + 1.0, s.x + 2.0), (s.y + 1.0, s.y + 2.0)).iter().any(|r| r.contains(&i)));
        assert!(s.y + s.h <= f.full);
      }
      assert_eq!(f.at(499.5, f.full + 1.0), None);
    }
  }

  #[test]
  fn arrows_stay_in_their_column_across_groups() {
    let f = Flow::new(View::Grid, 480.0, 18, &groups(&[1, 5, 12]));
    assert_eq!(f.cols, 4);
    assert_eq!(f.go(0, Step::Down, 400.0), 1);
    assert_eq!(f.go(3, Step::Down, 400.0), 5);
    assert_eq!(f.go(5, Step::Down, 400.0), 6);
    assert_eq!(f.go(9, Step::Up, 400.0), 5);
    assert_eq!(f.go(1, Step::Up, 400.0), 0);
    assert_eq!(f.go(17, Step::Down, 400.0), 17);
    assert_eq!((f.go(9, Step::First, 0.0), f.go(9, Step::Last, 0.0)), (0, 17));
  }

  #[test]
  fn a_hundred_thousand_rows_keep_their_places() {
    let f = Flow::new(View::Details, 800.0, 100_000, &[]);
    assert_eq!(f.at(5.0, f.spot(99_999).y + 31.0), Some(99_999));
    assert_eq!(f.seen(f.full - 640.0, f.full), 99_980..100_000);
    assert_eq!(f.go(50_000, Step::PageDown, 640.0), 50_019);
    assert_eq!(f.go(99_999, Step::PageDown, 640.0), 99_999);
    assert_eq!(f.show(99_999, 0.0, 640.0), f.full - 640.0);
    assert_eq!(f.show(10, 0.0, 640.0), 0.0);
  }

  #[test]
  fn an_empty_folder_has_nowhere_to_go() {
    let f = Flow::new(View::Grid, 300.0, 0, &[]);
    assert_eq!((f.at(1.0, 1.0), f.seen(0.0, 500.0), f.full), (None, 0..0, 0.0));
    assert!(f.within((0.0, 300.0), (0.0, 300.0)).is_empty());
    assert_eq!(f.go(0, Step::Down, 100.0), 0);
  }
}
