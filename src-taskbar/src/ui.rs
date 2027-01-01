use crate::act::{Act, Field};
use crate::anim::{Anims, Feel, QUICK, SOFT};
use crate::canvas::{font, Align, Canvas, Font, Image};
use crate::edit::Edit;
use crate::geom::{rect, Rect};
use crate::theme::{Color, Theme};
use std::collections::HashMap;
use std::rc::Rc;

pub const S4: f32 = 4.0;
pub const S8: f32 = 8.0;
pub const S12: f32 = 12.0;
pub const S16: f32 = 16.0;
pub const S24: f32 = 24.0;
pub const S32: f32 = 32.0;

pub const ROW: f32 = 40.0;
pub const TALL_ROW: f32 = 56.0;
pub const BUTTON: f32 = 32.0;
const TABS: f32 = 0.25;
pub const ROUND: f32 = 12.0;
pub const PANEL_ROUND: f32 = 24.0;

pub const BODY: Font = font(13.0, 400);
pub const STRONG: Font = font(13.0, 600);
pub const SMALL: Font = font(12.0, 400);
pub const TITLE: Font = font(16.0, 600);
pub const HUGE: Font = font(40.0, 600);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Role {
  Button,
  Toggle(bool),
  Tab(bool),
  Slider(i32),
  Field,
  Item(bool),
  Still,
}

#[derive(Clone, Debug)]
pub struct Hit {
  pub key: String,
  pub at: Rect,
  pub act: Act,
  pub menu: Option<Act>,
  pub middle: Option<Act>,
  pub role: Role,
  pub name: String,
  pub tip: bool,
  pub on: bool,
  pub slide: Option<Slide>,
  pub drag: Option<Drag>,
  pub arc: Option<Arc>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Arc {
  pub at: (f32, f32),
  pub inner: f32,
  pub outer: f32,
  pub from: f32,
  pub to: f32,
}

impl Arc {
  pub fn has(&self, p: (f32, f32)) -> bool {
    let (x, y) = (p.0 - self.at.0, p.1 - self.at.1);
    let turn = (x.atan2(-y) / std::f32::consts::TAU).rem_euclid(1.0);
    (self.inner..=self.outer).contains(&x.hypot(y)) && (self.from..self.to).contains(&turn)
  }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Drag {
  Pin(String),
  Files(Vec<String>),
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Slide {
  Seek,
  Volume,
  AppVolume(u32),
  Brightness(usize),
  Zoom,
  Mood,
}

#[derive(Clone, Debug, Default)]
pub struct Scroll {
  pub to: f32,
  pub view: f32,
  pub full: f32,
  pub at: Rect,
}

#[derive(Default)]
pub struct Memory {
  pub anims: Anims,
  pub live: Anims,
  pub waves: bool,
  pub wave_at: Option<Rect>,
  pub wave_apart: bool,
  pub hits: Vec<Hit>,
  pub scrolls: HashMap<String, Scroll>,
  pub mouse: Option<(f32, f32)>,
  pub hot: Option<String>,
  pub down: Option<String>,
  pub focus: Option<String>,
  pub show_focus: bool,
  pub caret_on: bool,
  pub place: String,
  pub again: bool,
  pub shown: Option<String>,
  pub thumbs: Vec<(isize, Rect, f32)>,
}

pub struct Ui<'a, 'c> {
  pub c: &'a mut Canvas<'c>,
  pub t: Theme,
  pub m: &'a mut Memory,
  pub fields: &'a HashMap<Field, Edit>,
  pub off: (f32, f32),
  pub bounds: Rect,
  pub alive: bool,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
  Plain,
  Soft,
  Main,
  Danger,
}

pub struct Spec<'s> {
  pub icon: Option<char>,
  pub label: &'s str,
  pub name: &'s str,
  pub kind: Kind,
  pub on: bool,
}

pub fn b<'s>(icon: char, name: &'s str) -> Spec<'s> {
  Spec { icon: Some(icon), label: "", name, kind: Kind::Plain, on: true }
}

pub fn words<'s>(label: &'s str) -> Spec<'s> {
  Spec { icon: None, label, name: label, kind: Kind::Soft, on: true }
}

impl<'s> Spec<'s> {
  pub fn kind(self, kind: Kind) -> Self {
    Spec { kind, ..self }
  }

  pub fn when(self, on: bool) -> Self {
    Spec { on, ..self }
  }

  pub fn icon(self, icon: char) -> Self {
    Spec { icon: Some(icon), ..self }
  }
}

pub fn area_shift(caret: Rect, tall: f32) -> f32 {
  (caret.b() - tall).max(0.0)
}

impl<'a, 'c> Ui<'a, 'c> {
  pub fn key(&self, k: &str) -> String {
    format!("{}/{k}", self.m.place)
  }

  pub fn spring(&mut self, k: &str, to: f32, feel: Feel) -> f32 {
    let k = self.key(k);
    self.m.anims.go(&k, to, feel)
  }

  pub fn spring_from(&mut self, k: &str, start: f32, to: f32, feel: Feel) -> f32 {
    let k = self.key(k);
    self.m.anims.go_from(&k, start, to, feel)
  }

  pub fn width(&self, s: &str, f: Font) -> f32 {
    self.c.gpu().width(s, f)
  }

  pub fn height(&self, s: &str, f: Font, w: f32) -> f32 {
    self.c.gpu().height(s, f, w)
  }

  pub fn text(&self, s: &str, r: Rect, f: Font, c: Color) {
    self.c.text(s, r, f, c);
  }

  pub fn icon(&self, glyph: char, r: Rect, size: f32, c: Color) {
    self.c.icon(glyph, r, size, c);
  }

  pub fn hot(&self, k: &str) -> bool {
    self.m.hot.as_deref() == Some(self.key(k).as_str())
  }

  pub fn hit(&mut self, k: &str, at: Rect, act: Act, role: Role, name: &str) -> &mut Hit {
    let key = self.key(k);
    let world = at.shift(self.off.0, self.off.1);
    let seen = world.within(self.bounds);
    let on = self.alive && seen.w > 0.0 && seen.h > 0.0;
    self.m.hits.push(Hit { key, at: seen, act, menu: None, middle: None, role, name: name.into(), tip: false, on, slide: None, drag: None, arc: None });
    self.m.hits.last_mut().unwrap()
  }

  pub fn feel(&mut self, k: &str, r: Rect, q: f32, on: bool) -> f32 {
    let key = self.key(k);
    let hot = on && self.alive && self.m.hot.as_ref() == Some(&key);
    let down = hot && self.m.down.as_ref() == Some(&key);
    let glow = self.spring(&format!("{k}~hot"), if hot { 1.0 } else { 0.0 }, QUICK);
    let press = self.spring(&format!("{k}~down"), if down { 1.0 } else { 0.0 }, QUICK);
    self.c.fill(r.pad(press * 1.5), q, self.t.hover.fade(glow));
    self.c.fill(r.pad(press * 1.5), q, self.t.press.fade(press * 0.6));
    if self.m.show_focus && self.m.focus.as_ref() == Some(&key) {
      self.c.outline(r.pad(-2.0), q + 2.0, 2.0, self.t.accent);
    }
    press
  }

  pub fn button(&mut self, k: &str, r: Rect, s: Spec, act: Act) {
    let t = self.t;
    let dim = if s.on { 1.0 } else { 0.4 };
    let q = r.h.min(r.w) / 2.0;
    let q = q.min(16.0);
    let (ground, ink) = match s.kind {
      Kind::Plain => (t.tile.fade(0.0), t.text),
      Kind::Soft => (t.field, t.text),
      Kind::Main => (t.accent, t.on_accent),
      Kind::Danger => (t.bad.fade(0.18), t.bad),
    };
    self.c.fill(r, q, ground.fade(dim));
    let press = self.feel(k, r, q, s.on);
    let ink = ink.fade(dim * if s.kind == Kind::Plain { 0.88 } else { 1.0 });
    match (s.icon, s.label.is_empty()) {
      (Some(i), true) => self.icon(i, r.shift(0.0, press), 15.0, ink),
      (Some(i), false) => {
        let w = self.width(s.label, STRONG).min(r.w - S24 - 20.0);
        let x = r.x + (r.w - w - 20.0) / 2.0;
        self.icon(i, rect(x, r.y, 14.0, r.h), 13.0, ink);
        self.text(s.label, rect(x + 20.0, r.y, w + 1.0, r.h), STRONG, ink);
      }
      _ => self.text(s.label, r.pad2(S8, 0.0), STRONG.mid(), ink),
    }
    if s.on {
      let tip = s.label.is_empty();
      self.hit(k, r, act, Role::Button, s.name).tip = tip;
    }
  }

  pub fn button_width(&self, s: &Spec) -> f32 {
    if s.label.is_empty() {
      return BUTTON;
    }
    self.width(s.label, STRONG) + S24 + if s.icon.is_some() { 20.0 } else { 0.0 }
  }

  pub fn line_of_buttons(&mut self, k: &str, r: Rect, end: bool, list: Vec<(Spec, Act)>) -> f32 {
    let widths: Vec<f32> = list.iter().map(|(s, _)| self.button_width(s)).collect();
    let all = widths.iter().sum::<f32>() + S8 * (widths.len().max(1) - 1) as f32;
    let mut x = if end { r.r() - all } else { r.x };
    for (i, ((s, act), w)) in list.into_iter().zip(widths).enumerate() {
      self.button(&format!("{k}{i}"), rect(x, r.y + (r.h - BUTTON) / 2.0, w, BUTTON), s, act);
      x += w + S8;
    }
    all
  }

  pub fn switch(&mut self, k: &str, r: Rect, on: bool, name: &str, act: Act) {
    let at = r.before(S12).right(40.0).boxed(40.0, 22.0);
    let p = self.spring(&format!("{k}~sw"), if on { 1.0 } else { 0.0 }, SOFT);
    self.feel(k, r, ROUND, true);
    self.c.fill(at, 11.0, self.t.press.toward(self.t.accent, p.clamp(0.0, 1.0)));
    self.c.dot((at.x + 11.0 + p * 18.0, at.y + 11.0), 8.0, if on { self.t.on_accent } else { self.t.text });
    self.hit(k, r, act, Role::Toggle(on), name);
  }

  pub fn tick(&mut self, k: &str, r: Rect, on: bool, name: &str, act: Act) {
    let at = r.boxed(20.0, 20.0);
    let p = self.spring(&format!("{k}~tick"), on as u8 as f32, SOFT).clamp(0.0, 1.0);
    self.feel(k, r.boxed(BUTTON, BUTTON), BUTTON / 2.0, true);
    let glow = self.spring(&format!("{k}~hot"), self.hot(k) as u8 as f32, QUICK).clamp(0.0, 1.0);
    self.c.outline(at, 10.0, 1.5, self.t.soft.fade(1.0 - p));
    self.c.fill(at, 10.0, self.t.accent.fade(p));
    self.icon('\u{E73E}', at, 11.0, self.t.soft.fade(glow).toward(self.t.on_accent, p));
    self.hit(k, r, act, Role::Toggle(on), name).tip = true;
  }

  pub fn slider(&mut self, k: &str, r: Rect, value: f32, name: &str, what: Slide) {
    self.slider_in(k, r, value, name, what, self.t.accent);
  }

  pub fn slider_in(&mut self, k: &str, r: Rect, value: f32, name: &str, what: Slide, ink: Color) {
    let value = value.clamp(0.0, 1.0);
    let v = self.spring(&format!("{k}~v"), value, QUICK).clamp(0.0, 1.0);
    let hot = self.hot(k) || self.m.down.as_ref() == Some(&self.key(k));
    let grow = self.spring(&format!("{k}~g"), if hot { 1.0 } else { 0.0 }, QUICK);
    let bar = rect(r.x, r.y + r.h / 2.0 - 3.0 - grow, r.w, 6.0 + grow * 2.0);
    self.c.fill(bar, 4.0, self.t.press);
    self.c.fill(bar.left((bar.w * v).max(bar.h)), 4.0, ink);
    self.c.dot((r.x + (r.w * v).min(r.w - 6.0).max(6.0), r.y + r.h / 2.0), 6.0 + grow, self.t.text);
    if self.m.show_focus && self.m.focus.as_ref() == Some(&self.key(k)) {
      self.c.outline(r.pad2(-4.0, 0.0), 8.0, 2.0, self.t.accent);
    }
    self.hit(k, r, Act::None, Role::Slider((value * 100.0).round() as i32), name).slide = Some(what);
  }

  pub fn meter(&mut self, k: &str, r: Rect, value: f32, c: Color) {
    let v = self.spring(&format!("{k}~m"), value.clamp(0.0, 1.0), SOFT);
    self.c.fill(r, r.h / 2.0, self.t.field);
    if v > 0.003 {
      self.c.fill(r.left((r.w * v).max(r.h)), r.h / 2.0, c);
    }
  }

  fn field_ground(&mut self, k: &str, r: Rect) -> bool {
    let focused = self.m.focus.as_ref() == Some(&self.key(k));
    self.c.fill(r, ROUND, self.t.field);
    let ring = self.spring(&format!("{k}~f"), if focused { 1.0 } else { 0.0 }, QUICK);
    self.c.outline(r, ROUND, 1.5, self.t.accent.fade(ring * 0.9));
    focused
  }

  pub fn field(&mut self, f: Field, r: Rect, hint: &str, icon: Option<char>) {
    let k = format!("{f:?}");
    let focused = self.field_ground(&k, r);
    let mut inner = r.pad2(S12, 0.0);
    if let Some(i) = icon {
      self.icon(i, inner.left(14.0), 13.0, self.t.quiet);
      inner = inner.after(22.0);
    }
    let empty = Edit::default();
    let e = self.fields.get(&f).unwrap_or(&empty);
    let before = self.width(&e.text[..e.caret], BODY);
    let full = self.width(&e.text, BODY);
    let shift = if full <= inner.w { 0.0 } else { (before - inner.w * 0.8).clamp(0.0, full - inner.w + 2.0) };
    let shift = if focused { shift } else { 0.0 };
    let (t, caret_on) = (self.t, self.m.caret_on);
    let picked = e.picked();
    let (from, to) = (self.width(&e.text[..picked.start], BODY), self.width(&e.text[..picked.end], BODY));
    let text = e.text.clone();
    self.c.clipped(inner.pad2(-1.0, 0.0), 0.0, 1.0, |c| {
      let line = rect(inner.x - shift, inner.y, full.max(inner.w) + 4.0, inner.h);
      if text.is_empty() {
        c.text(hint, inner, BODY, t.quiet);
      }
      if focused && !picked.is_empty() {
        c.fill(rect(line.x + from, inner.y + inner.h / 2.0 - 10.0, to - from, 20.0), 3.0, t.accent.fade(0.4));
      }
      c.text(&text, line, BODY, t.text);
      if focused && caret_on {
        c.fill(rect(line.x + before - 0.5, inner.y + inner.h / 2.0 - 9.0, 1.5, 18.0), 0.0, t.text);
      }
    });
    self.hit(&k, r, Act::Edit(f), Role::Field, hint);
  }

  pub fn area_height(&self, f: Field, w: f32) -> f32 {
    let text = self.fields.get(&f).map_or("", |e| e.text.as_str());
    (self.c.gpu().spot(text, BODY, w - S24, text.len()).b() + S24).clamp(96.0, 220.0).ceil()
  }

  pub fn area(&mut self, f: Field, r: Rect, hint: &str) {
    let k = format!("{f:?}");
    let focused = self.field_ground(&k, r);
    let inner = r.pad(S12);
    let empty = Edit::default();
    let e = self.fields.get(&f).unwrap_or(&empty);
    let gpu = self.c.gpu();
    let caret = gpu.spot(&e.text, BODY, inner.w, e.caret);
    let shift = if focused { area_shift(caret, inner.h) } else { 0.0 };
    let marks = if focused { gpu.marks(&e.text, BODY, inner.w, e.picked()) } else { vec![] };
    let (t, caret_on, text) = (self.t, self.m.caret_on, e.text.clone());
    self.c.clipped(inner.pad2(-2.0, 0.0), 0.0, 1.0, |c| {
      if text.is_empty() {
        c.text(hint, rect(inner.x, inner.y, inner.w, 20.0), BODY, t.quiet);
      }
      for m in marks {
        c.fill(m.shift(inner.x, inner.y - shift), 3.0, t.accent.fade(0.4));
      }
      c.text(&text, rect(inner.x, inner.y - shift, inner.w, crate::canvas::PAGE), BODY.lines(u8::MAX), t.text);
      if focused && caret_on {
        c.fill(rect(inner.x + caret.x - 0.5, inner.y + caret.y - shift, 1.5, caret.h), 0.0, t.text);
      }
    });
    self.hit(&k, r, Act::Edit(f), Role::Field, hint);
  }

  pub fn tabs(&mut self, k: &str, r: Rect, list: &[(char, &str, Act, bool)], labels: bool) {
    if list.is_empty() {
      return;
    }
    self.c.fill(r, r.h / 2.0, self.t.tile);
    let cells = r.pad(S4).columns(list.len(), 0.0);
    if let Some(i) = list.iter().position(|l| l.3) {
      let key = self.key(&format!("{k}~x"));
      let x = self.m.anims.glide(&key, (cells[i].x - r.x) / r.w.max(1.0), TABS) * r.w;
      self.c.fill(rect(r.x + x, cells[i].y, cells[i].w, cells[i].h), cells[i].h / 2.0, self.t.press);
    }
    for (i, (icon, name, act, on)) in list.iter().enumerate() {
      let kk = format!("{k}{i}");
      self.feel(&kk, cells[i], cells[i].h / 2.0, false);
      let (key, lit) = (self.key(&format!("{kk}~ink")), *on || self.hot(&kk));
      let ink = self.t.soft.toward(self.t.text, self.m.anims.glide(&key, lit as u8 as f32, TABS));
      if labels {
        self.text(name, cells[i].pad2(S4, 0.0), STRONG.mid(), ink);
      } else {
        self.icon(*icon, cells[i], 15.0, ink);
      }
      self.hit(&kk, cells[i], act.clone(), Role::Tab(*on), name).tip = !labels;
    }
  }

  pub fn heading(&self, s: &str, r: Rect) {
    self.text(s, r, SMALL_STRONG, self.t.soft);
  }

  pub fn card(&self, r: Rect) {
    self.c.fill(r, ROUND, self.t.tile);
  }

  pub fn empty(&self, r: Rect, icon: char, title: &str, more: &str) {
    let h = if more.is_empty() { 60.0 } else { 60.0 + self.height(more, SMALL.lines(3), r.w - S32 * 2.0) };
    let top = r.y + ((r.h - h) / 2.0).max(S8);
    self.icon(icon, rect(r.x, top, r.w, 28.0), 24.0, self.t.quiet);
    self.text(title, rect(r.x + S16, top + 34.0, r.w - S32, 20.0), STRONG.mid(), self.t.text);
    self.text(more, rect(r.x + S32, top + 56.0, r.w - S32 * 2.0, 60.0), SMALL.lines(3).mid(), self.t.soft);
  }

  pub fn plot(&mut self, k: &str, r: Rect, points: &[f32], ink: Color) {
    let (lo, hi) = points.iter().fold((f32::MAX, f32::MIN), |(a, b), v| (a.min(*v), b.max(*v)));
    let ends = (self.spring(&format!("{k}~lo"), lo, SOFT), self.spring(&format!("{k}~hi"), hi, SOFT));
    let key = self.key(&format!("{k}~plot"));
    let (now, slid) = self.m.anims.series(&key, points, 0.45);
    let slides = now.len() > points.len();
    let room = rect(r.x, r.y - 2.0, r.w, r.h + 8.0);
    if slides {
      self.c.clipped(room, 0.0, 1.0, |c| c.plot(r, &now, ends, Some(slid), 1.5, ink));
    } else {
      self.c.plot(r, &now, ends, None, 1.5, ink);
    }
  }

  pub fn shimmer(&mut self, at: Rect, q: f32, across: Rect) {
    self.c.fill(at, q, self.t.tile);
    if let Some(p) = self.m.anims.turn(1.6) {
      let p = p * p * (3.0 - 2.0 * p);
      self.c.sweep(at, q, (across.x - across.w * (1.0 - p * 2.0), across.w), self.t.text.fade(0.09));
    }
  }

  pub fn loading(&mut self, r: Rect, rows: usize) {
    for i in 0..rows {
      let at = rect(r.x, r.y + i as f32 * (ROW + S8), r.w * [1.0, 0.86, 0.94][i % 3], ROW);
      if at.b() <= r.b() + 1.0 {
        self.shimmer(at, ROUND, r);
      }
    }
  }

  pub fn error(&mut self, k: &str, r: Rect, what: &str, again: Option<(&str, Act)>) {
    self.empty(rect(r.x, r.y, r.w, r.h - if again.is_some() { 40.0 } else { 0.0 }), '\u{E783}', what, "");
    if let Some((label, act)) = again {
      let s = words(label);
      let w = self.button_width(&s);
      self.button(k, rect(r.x + (r.w - w) / 2.0, r.b() - 40.0, w, BUTTON), s, act);
    }
  }

  pub fn picture_or(&self, image: Option<&Rc<Image>>, r: Rect, q: f32, glyph: char) {
    match image {
      Some(i) => self.c.image(i, r, q, 1.0, q > 0.0),
      None => {
        self.c.fill(r, q.max(6.0), self.t.field);
        self.icon(glyph, r, r.w * 0.5, self.t.soft);
      }
    }
  }

  pub fn clipped(&mut self, r: Rect, q: f32, opacity: f32, draw: impl FnOnce(&mut Ui)) {
    let (t, off, bounds, alive, fields) = (self.t, self.off, self.bounds, self.alive, self.fields);
    let m = &mut *self.m;
    self.c.clipped(r, q, opacity, |c| draw(&mut Ui { c, t, m, fields, off, bounds, alive }));
  }

  pub fn scroll(&mut self, k: &str, r: Rect, draw: impl FnOnce(&mut Ui, Rect) -> f32) {
    let key = self.key(k);
    let world = r.shift(self.off.0, self.off.1);
    let s = self.m.scrolls.entry(key.clone()).or_default();
    let full = s.full.max(r.h);
    let most = (full - r.h).max(0.0);
    s.to = s.to.clamp(0.0, most);
    (s.view, s.at) = (r.h, world);
    let to = s.to;
    let at = self.m.anims.go(&format!("{key}~s"), to, QUICK).clamp(0.0, most);
    let (t, off, alive, fields) = (self.t, self.off, self.alive, self.fields);
    let bounds = world.within(self.bounds);
    let m = &mut *self.m;
    let mut used = 0.0;
    self.c.clipped(r, 0.0, 1.0, |c| {
      c.moved(0.0, -at, |c| {
        let mut inner = Ui { c, t, m, fields, off: (off.0, off.1 - at), bounds, alive };
        used = draw(&mut inner, rect(r.x, r.y, r.w, full));
      });
    });
    self.used(k, used);
    if most > 1.0 {
      let h = (r.h * r.h / full).max(24.0);
      let y = r.y + (r.h - h) * at / most;
      self.c.fill(rect(r.r() + S4, y, 3.0, h), 1.5, self.t.press);
    }
  }

  pub fn used(&mut self, k: &str, full: f32) {
    let key = self.key(k);
    let s = self.m.scrolls.entry(key).or_default();
    if (s.full - full).abs() > 0.5 {
      s.full = full;
      self.m.again = true;
    }
  }

  pub fn full(&self, k: &str) -> f32 {
    self.m.scrolls.get(&self.key(k)).map(|s| s.full).unwrap_or(0.0)
  }

  pub fn visible(&self, y: f32, h: f32) -> bool {
    let top = y + self.off.1;
    top < self.bounds.b() && top + h > self.bounds.y
  }
}

const SMALL_STRONG: Font = Font { size: 12.0, weight: 600, align: Align::Start, lines: 1, icon: false, mono: false };

pub fn bytes(n: u64) -> String {
  let mut v = n as f64;
  for unit in ["B", "KB", "MB", "GB"] {
    if v < 1000.0 {
      return if unit == "B" || v >= 100.0 { format!("{v:.0} {unit}") } else { format!("{v:.1} {unit}") };
    }
    v /= 1024.0;
  }
  format!("{v:.1} TB")
}

pub fn span(secs: i64) -> String {
  let s = secs.max(0);
  match s {
    0..60 => format!("{s}s"),
    60..3600 => format!("{}m", s / 60),
    3600..86400 if s % 3600 / 60 == 0 => format!("{}h", s / 3600),
    3600..86400 => format!("{}h {}m", s / 3600, s % 3600 / 60),
    _ => format!("{}d", s / 86400),
  }
}

pub fn clock(secs: i64) -> String {
  let s = secs.max(0);
  if s >= 3600 { format!("{}:{:02}:{:02}", s / 3600, s % 3600 / 60, s % 60) } else { format!("{}:{:02}", s / 60, s % 60) }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn sizes_and_times_read_short() {
    assert_eq!([bytes(0), bytes(999), bytes(1536), bytes(200 << 20), bytes(3 << 40)], ["0 B", "999 B", "1.5 KB", "200 MB", "3.0 TB"]);
    assert_eq!([span(-5), span(59), span(3600), span(5400), span(90000)], ["0s", "59s", "1h", "1h 30m", "1d"]);
    assert_eq!([clock(5), clock(65), clock(3661)], ["0:05", "1:05", "1:01:01"]);
  }
}
