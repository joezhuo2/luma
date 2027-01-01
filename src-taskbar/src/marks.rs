use crate::canvas::{font, Canvas, Image};
use crate::geom::{rect, Rect};
use crate::theme::{hex, Color};
use std::rc::Rc;

pub const PENS: [Color; 5] = [hex(0xff453a), hex(0xffcc00), hex(0x32d74b), hex(0x0a84ff), hex(0xffffff)];
const LEAST: f32 = 6.0;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Tool {
  #[default]
  Pen,
  Arrow,
  Box,
  Text,
  Blur,
  Crop,
}

pub const TOOLS: [(Tool, char, &str); 6] = [
  (Tool::Pen, '\u{E76D}', "Pen"),
  (Tool::Arrow, '\u{E72A}', "Arrow"),
  (Tool::Box, '\u{E739}', "Box"),
  (Tool::Text, '\u{E8D2}', "Text"),
  (Tool::Blur, '\u{ED1A}', "Blur"),
  (Tool::Crop, '\u{E7A8}', "Crop"),
];

impl Tool {
  pub fn coloured(self) -> bool {
    !matches!(self, Tool::Blur | Tool::Crop)
  }
}

pub struct Mark {
  tool: Tool,
  points: Vec<(f32, f32)>,
  pen: usize,
  text: String,
  patch: Option<Rc<Image>>,
}

impl Mark {
  pub fn new(tool: Tool, at: (f32, f32), pen: usize, text: &str) -> Mark {
    Mark { tool, points: if matches!(tool, Tool::Pen | Tool::Text) { vec![at] } else { vec![at, at] }, pen: pen % PENS.len(), text: text.into(), patch: None }
  }

  pub fn is_text(&self) -> bool {
    self.tool == Tool::Text
  }

  pub fn drag(&mut self, to: (f32, f32)) {
    match self.tool {
      Tool::Pen => self.points.push(to),
      _ => *self.points.last_mut().unwrap() = to,
    }
  }

  pub fn done(&mut self, image: &Image) -> bool {
    let (a, b) = (self.points[0], self.points[self.points.len() - 1]);
    let (w, h) = ((a.0 - b.0).abs(), (a.1 - b.1).abs());
    match self.tool {
      Tool::Pen | Tool::Text => true,
      Tool::Arrow => w.max(h) >= LEAST,
      Tool::Box => w.min(h) >= LEAST,
      Tool::Blur => {
        self.patch = self.part(image.w, image.h).and_then(|p| smudge(image, p)).map(Rc::new);
        self.patch.is_some()
      }
      Tool::Crop => self.part(image.w, image.h).is_some(),
    }
  }

  fn part(&self, w: u32, h: u32) -> Option<Part> {
    let (a, b) = (self.points[0], self.points[self.points.len() - 1]);
    let side = |a: f32, b: f32, most: u32| (a.min(b).floor().clamp(0.0, most as f32) as u32, a.max(b).ceil().clamp(0.0, most as f32) as u32);
    let ((left, right), (top, bottom)) = (side(a.0, b.0, w), side(a.1, b.1, h));
    ((right - left).min(bottom - top) as f32 >= LEAST).then_some(Part { left, top, right, bottom })
  }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Part {
  pub left: u32,
  pub top: u32,
  pub right: u32,
  pub bottom: u32,
}

impl Part {
  fn rect(self, at: (f32, f32), k: f32) -> Rect {
    rect(at.0 + self.left as f32 * k, at.1 + self.top as f32 * k, (self.right - self.left) as f32 * k, (self.bottom - self.top) as f32 * k)
  }
}

pub fn kept(marks: &[Mark], image: &Image) -> Part {
  marks.iter().rev().find(|m| m.tool == Tool::Crop).and_then(|m| m.part(image.w, image.h)).unwrap_or(Part { left: 0, top: 0, right: image.w, bottom: image.h })
}

fn smudge(image: &Image, p: Part) -> Option<Image> {
  let (w, h) = (p.right - p.left, p.bottom - p.top);
  let block = (w.min(h) / 2).clamp(20, 80);
  let (across, down) = ((w / block).max(1), (h / block).max(1));
  let mut out = Vec::with_capacity((across * down * 4) as usize);
  for y in 0..down {
    for x in 0..across {
      let (mut sum, mut n) = ([0u64; 3], 0u64);
      for row in p.top + h * y / down..p.top + h * (y + 1) / down {
        let from = ((row * image.w + p.left + w * x / across) * 4) as usize;
        let to = ((row * image.w + p.left + w * (x + 1) / across) * 4) as usize;
        for px in image.bgra[from..to].chunks_exact(4) {
          (0..3).for_each(|i| sum[i] += px[i] as u64);
          n += 1;
        }
      }
      out.extend(sum.map(|s| (s / n.max(1)) as u8));
      out.push(255);
    }
  }
  Image::new(across, down, out)
}

pub fn draw(c: &mut Canvas, marks: &[Mark], image: &Image, at: (f32, f32), k: f32, editing: bool) {
  let w = (image.w as f32 / 320.0).max(2.5) * k;
  let to = |v: (f32, f32)| (at.0 + v.0 * k, at.1 + v.1 * k);
  for m in marks {
    let ink = PENS[m.pen];
    let (a, b) = (to(m.points[0]), to(m.points[m.points.len() - 1]));
    let between = rect(a.0.min(b.0), a.1.min(b.1), (a.0 - b.0).abs(), (a.1 - b.1).abs());
    match m.tool {
      Tool::Pen => {
        if m.points.len() == 1 {
          c.dot(a, w / 2.0, ink);
        }
        for p in m.points.windows(2) {
          c.line(to(p[0]), to(p[1]), w, ink);
        }
      }
      Tool::Arrow => {
        let long = (b.0 - a.0).hypot(b.1 - a.1);
        let head = (w * 6.0).min(long * 0.6);
        let way = (a.1 - b.1).atan2(a.0 - b.0);
        c.line(a, b, w, ink);
        for turn in [-0.5f32, 0.5] {
          c.line(b, (b.0 + head * (way + turn).cos(), b.1 + head * (way + turn).sin()), w, ink);
        }
      }
      Tool::Box => c.outline(between, w, w, ink),
      Tool::Text => {
        let size = (image.w as f32 / 45.0).max(16.0) * k;
        let f = font(size, 600);
        let pad = size * 0.4;
        let at = rect(a.0, a.1 - size * 0.9, c.gpu().width(&m.text, f).ceil() + pad * 2.0 + 1.0, size * 1.8);
        let light = ink.r * 0.3 + ink.g * 0.59 + ink.b * 0.11 > 0.55;
        c.fill(at, size * 0.4, ink);
        c.text(&m.text, at.pad2(pad, 0.0), f, if light { hex(0x000000) } else { hex(0xffffff) });
      }
      Tool::Blur => match (&m.patch, m.part(image.w, image.h)) {
        (Some(i), Some(p)) => {
          let r = p.rect(at, k);
          let px = &i.bgra;
          c.fill(r, 0.0, Color { r: px[2] as f32 / 255.0, g: px[1] as f32 / 255.0, b: px[0] as f32 / 255.0, a: 1.0 });
          c.image(i, r, 0.0, 1.0, true);
        }
        _ if editing => outline(c, between),
        _ => c.fill(between, 0.0, hex(0x808080)),
      },
      Tool::Crop => {}
    }
  }
  if let Some(m) = marks.iter().rev().find(|m| editing && m.tool == Tool::Crop) {
    let (a, b) = (to(m.points[0]), to(m.points[1]));
    let (w, h) = (image.w as f32 * k, image.h as f32 * k);
    let inside = |v: f32, from: f32, long: f32| v.clamp(from, from + long);
    let (l, r) = (inside(a.0.min(b.0), at.0, w), inside(a.0.max(b.0), at.0, w));
    let (t, u) = (inside(a.1.min(b.1), at.1, h), inside(a.1.max(b.1), at.1, h));
    let dark = hex(0x000000).fade(0.6);
    for out in [rect(at.0, at.1, w, t - at.1), rect(at.0, u, w, at.1 + h - u), rect(at.0, t, l - at.0, u - t), rect(r, t, at.0 + w - r, u - t)] {
      c.fill(out, 0.0, dark);
    }
    outline(c, rect(l, t, r - l, u - t));
  }
}

fn outline(c: &Canvas, r: Rect) {
  c.outline(r, 0.0, 3.0, hex(0x000000).fade(0.5));
  c.outline(r, 0.0, 1.5, hex(0xffffff));
}

#[cfg(test)]
mod tests {
  use super::*;

  fn mark(tool: Tool, a: (f32, f32), b: (f32, f32)) -> Mark {
    let mut m = Mark::new(tool, a, 0, "");
    m.drag(b);
    m
  }

  fn stripes(w: u32, h: u32) -> Image {
    Image::new(w, h, (0..w * h).flat_map(|i| if i % w % 2 == 0 { [0, 0, 0, 255] } else { [200, 100, 50, 255] }).collect()).unwrap()
  }

  #[test]
  fn blur_keeps_only_a_few_averages_of_what_was_there() {
    let image = stripes(400, 200);
    let mut m = mark(Tool::Blur, (300.0, 90.0), (100.0, 60.0));
    assert!(m.done(&image));
    let p = m.patch.as_ref().unwrap();
    assert_eq!((p.w, p.h), (10, 1));
    assert!(p.bgra.chunks(4).all(|c| c == [100, 50, 25, 255]));
  }

  #[test]
  fn a_mark_dragged_off_the_picture_stays_on_it_and_a_slip_is_dropped() {
    let image = stripes(100, 50);
    let all = Part { left: 0, top: 0, right: 100, bottom: 50 };
    let mut m = mark(Tool::Crop, (-40.0, 10.0), (60.5, 900.0));
    assert!(m.done(&image));
    assert_eq!(kept(&[m], &image), Part { left: 0, top: 10, right: 61, bottom: 50 });
    assert_eq!(kept(&[], &image), all);
    for tool in [Tool::Arrow, Tool::Box, Tool::Blur, Tool::Crop] {
      assert!(!mark(tool, (10.0, 10.0), (12.0, 12.0)).done(&image), "{tool:?}");
      assert!(mark(tool, (10.0, 10.0), (40.0, 40.0)).done(&image), "{tool:?}");
    }
    assert!(!mark(Tool::Blur, (-90.0, 10.0), (-10.0, 40.0)).done(&image));
    assert!(mark(Tool::Pen, (1.0, 1.0), (1.0, 1.0)).done(&image));
  }

  #[test]
  fn the_last_crop_wins_until_it_is_undone() {
    let image = stripes(100, 50);
    let mut marks = vec![mark(Tool::Crop, (0.0, 0.0), (80.0, 40.0)), mark(Tool::Crop, (10.0, 10.0), (30.0, 30.0))];
    assert_eq!(kept(&marks, &image), Part { left: 10, top: 10, right: 30, bottom: 30 });
    marks.pop();
    assert_eq!(kept(&marks, &image).right, 80);
  }
}
