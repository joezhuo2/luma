use super::app::App;
use super::views;
use crate::act::Field;
use crate::anim::{QUICK, SOFT};
use crate::canvas::{Canvas, Gpu, Surface};
use crate::geom::{rect, Rect};
use crate::theme::Theme;
use crate::ui::*;
use std::time::{Duration, Instant};
use windows::Win32::Foundation::HWND;

pub const PLACE: &str = "w";
const TIP_AFTER: Duration = Duration::from_millis(500);

pub struct Tip {
  pub key: String,
  pub since: Instant,
}

pub struct Sheet {
  pub w: HWND,
  pub surface: Option<Surface>,
  pub memory: Memory,
  pub size: (u32, u32),
  pub scale: f32,
  pub dirty: bool,
  pub tip: Option<Tip>,
  pub drawn: Option<Instant>,
  pub shown: bool,
}

pub fn key_of(f: super::act::Field) -> String {
  format!("{PLACE}/{:?}", Field::Files(f))
}

impl Sheet {
  pub fn new(w: HWND, scale: f32) -> Sheet {
    Sheet { w, surface: None, memory: Memory { place: PLACE.into(), caret_on: true, ..Memory::default() }, size: (0, 0), scale, dirty: true, tip: None, drawn: None, shown: false }
  }

  pub fn area(&self) -> (f32, f32) {
    (self.size.0 as f32 / self.scale, self.size.1 as f32 / self.scale)
  }

  pub fn under(&self, at: (f32, f32)) -> Option<&Hit> {
    self.memory.hits.iter().rev().find(|h| h.on && h.at.has(at))
  }

  pub fn draw(&mut self, gpu: &Gpu, a: &mut App, w: usize, t: Theme, reduced: bool) -> bool {
    if self.size.0 == 0 || self.size.1 == 0 {
      self.dirty = false;
      return true;
    }
    let made = match self.surface.take() {
      Some(mut s) => gpu.resize(&mut s, self.size.0, self.size.1).map(|_| s),
      None => gpu.surface(self.w, self.size.0, self.size.1),
    };
    let Ok(mut s) = made else { return false };
    self.step(a, reduced);
    let done = gpu.paint(&mut s, self.scale, |c| self.paint(c, a, w, t));
    self.surface = Some(s);
    self.end();
    done.is_ok()
  }

  pub fn step(&mut self, a: &App, reduced: bool) {
    let now = Instant::now();
    let dt = self.drawn.map_or(1.0 / 60.0, |d| (now - d).as_secs_f32().min(1.0 / 30.0));
    self.drawn = Some(now);
    let m = &mut self.memory;
    m.anims.reduced = reduced || a.set.calm;
    m.anims.pace = 1.0;
    m.anims.begin(dt);
    m.hits.clear();
    m.scrolls.values_mut().for_each(|s| s.at = Rect::default());
    m.again = false;
  }

  pub fn end(&mut self) {
    self.memory.anims.end();
    self.dirty = self.memory.anims.busy || self.memory.again;
    if !self.dirty {
      self.drawn = None;
    }
  }

  pub fn paint(&mut self, c: &mut Canvas, a: &mut App, w: usize, t: Theme) {
    let size = self.area();
    let whole = rect(0.0, 0.0, size.0, size.1);
    let typing = a.wins[w].typing;
    let m = &mut self.memory;
    if let Some(f) = typing {
      m.focus = Some(key_of(f));
    } else if m.focus.as_ref().is_some_and(|f| f.contains("/Files(")) {
      m.focus = None;
    }
    let fields = std::mem::take(&mut a.wins[w].fields);
    views::draw(&mut Ui { c, t, m, fields: &fields, off: (0.0, 0.0), bounds: whole, alive: true }, a, w, size);
    let made = std::mem::replace(&mut a.wins[w].fields, fields);
    made.into_iter().for_each(|(k, v)| _ = a.wins[w].fields.insert(k, v));
    self.draw_tip(c, t, whole);
  }

  fn draw_tip(&mut self, c: &mut Canvas, t: Theme, all: Rect) {
    let ready = self.tip.as_ref().is_some_and(|x| x.since.elapsed() >= TIP_AFTER);
    let v = self.memory.anims.go_from("tip~o", 0.0, ready as u8 as f32, if ready { SOFT } else { QUICK }).clamp(0.0, 1.0);
    let Some(h) = self.tip.as_ref().filter(|_| ready).and_then(|x| self.memory.hits.iter().find(|h| h.key == x.key && h.tip)) else { return };
    let wide = (c.gpu().width(&h.name, SMALL) + S24).min(all.w - S16);
    let tall = 28.0;
    let below = h.at.b() + S8 + tall < all.b();
    let y = if below { h.at.b() + S8 } else { h.at.y - S8 - tall };
    let r = rect((h.at.mid().0 - wide / 2.0).clamp(S8, (all.r() - S8 - wide).max(S8)), y, wide, tall);
    c.clipped(r.pad(-S12), 0.0, v, |c| {
      c.shadow(r, S8, 10.0, 0.3);
      c.fill(r, S8, t.popup);
      c.outline(r, S8, 1.0, t.line);
      c.text(&h.name, r.pad2(S12, 0.0), SMALL.mid(), t.text);
    });
  }

  pub fn hover(&mut self, key: Option<String>) {
    if self.memory.hot == key {
      return;
    }
    let tip = key.as_ref().filter(|k| self.memory.hits.iter().any(|h| h.key == **k && h.tip));
    self.tip = tip.map(|k| Tip { key: k.clone(), since: Instant::now() });
    self.memory.hot = key;
    self.dirty = true;
  }

  pub fn next_tip(&mut self) -> Option<Duration> {
    let left = TIP_AFTER.saturating_sub(self.tip.as_ref()?.since.elapsed());
    if left.is_zero() {
      return None;
    }
    Some(left + Duration::from_millis(1))
  }

  pub fn scroll_by(&mut self, at: (f32, f32), by: f32) -> bool {
    let over = self.memory.scrolls.values_mut().filter(|s| s.at.has(at) && s.full > s.view + 1.0).min_by(|x, y| (x.at.w * x.at.h).total_cmp(&(y.at.w * y.at.h)));
    let Some(s) = over else { return false };
    s.to = (s.to - by).min(s.full - s.view).max(0.0);
    self.dirty = true;
    true
  }
}
