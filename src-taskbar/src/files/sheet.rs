use super::app::App;
use super::act::Do;
use super::views;
use crate::act::{Act, Field};
use crate::canvas::{Canvas, Gpu, Surface};
use crate::geom::{rect, Rect};
use crate::pane::{self, Tip};
use crate::theme::Theme;
use crate::ui::*;
use crate::{uia, window};
use std::time::{Duration, Instant};
use windows::Win32::Foundation::{HWND, POINT, RECT};
use windows::Win32::Graphics::Gdi::ClientToScreen;
use windows::Win32::System::Ole::RevokeDragDrop;
use windows::Win32::UI::WindowsAndMessaging::*;

pub const PLACE: &str = "w";

pub struct Sheet {
  pub w: HWND,
  pub surface: Option<Surface>,
  pub memory: Memory,
  pub size: (u32, u32),
  pub scale: f32,
  pub dirty: bool,
  pub tip: Option<Tip>,
  pub tip_shown: bool,
  pub drawn: Option<Instant>,
  pub shown: bool,
}

pub fn key_of(f: super::act::Field) -> String {
  format!("{PLACE}/{:?}", Field::Files(f))
}

impl Sheet {
  pub fn new(w: HWND, scale: f32) -> Sheet {
    Sheet { w, surface: None, memory: Memory { place: PLACE.into(), caret_on: true, ..Memory::default() }, size: (0, 0), scale, dirty: true, tip: None, tip_shown: false, drawn: None, shown: false }
  }

  pub fn area(&self) -> (f32, f32) {
    (self.size.0 as f32 / self.scale, self.size.1 as f32 / self.scale)
  }

  pub fn under(&self, at: (f32, f32)) -> Option<&Hit> {
    self.memory.hits.iter().rev().find(|h| h.on && h.at.has(at))
  }

  pub fn draw(&mut self, gpu: &Gpu, a: &mut App, w: usize, t: Theme, reduced: bool) -> bool {
    self.render(gpu, reduced || a.set.calm, |s, c| s.paint(c, a, w, t))
  }

  pub fn render(&mut self, gpu: &Gpu, reduced: bool, paint: impl FnOnce(&mut Sheet, &mut Canvas)) -> bool {
    if self.size.0 == 0 || self.size.1 == 0 {
      self.dirty = false;
      return true;
    }
    let made = match self.surface.take() {
      Some(mut s) => gpu.resize(&mut s, self.size.0, self.size.1).map(|_| s),
      None => gpu.surface(self.w, self.size.0, self.size.1),
    };
    let Ok(mut s) = made else { return false };
    self.begin(reduced);
    let done = gpu.paint(&mut s, self.scale, |c| paint(self, c));
    self.surface = Some(s);
    self.end();
    done.is_ok()
  }

  #[cfg(test)]
  pub fn step(&mut self, a: &App, reduced: bool) {
    self.begin(reduced || a.set.calm);
  }

  pub fn begin(&mut self, reduced: bool) {
    let now = Instant::now();
    let dt = self.drawn.map_or(1.0 / 60.0, |d| (now - d).as_secs_f32().min(1.0 / 30.0));
    self.drawn = Some(now);
    let m = &mut self.memory;
    m.anims.reduced = reduced;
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
    self.tips(c, t);
  }

  pub fn tips(&mut self, c: &mut Canvas, t: Theme) {
    let size = self.area();
    if self.tip.as_ref().is_some_and(|x| !self.memory.hits.iter().any(|h| h.key == x.key && h.tip)) {
      pane::leave_tip(&mut self.tip, self.tip_shown);
    }
    pane::draw_tip(&mut self.tip, &mut self.tip_shown, &mut self.memory, t, c, size, true);
  }

  pub fn hover(&mut self, key: Option<String>) {
    if self.memory.hot == key {
      return;
    }
    match self.memory.hits.iter().find(|h| h.tip && !h.name.is_empty() && Some(&h.key) == key.as_ref()) {
      Some(h) => self.tip = Some(Tip { key: h.key.clone(), text: h.name.clone(), at: h.at, since: Instant::now(), left: None }),
      None => pane::leave_tip(&mut self.tip, self.tip_shown),
    }
    self.memory.hot = key;
    self.dirty = true;
  }

  pub fn next_tip(&self) -> Option<Duration> {
    pane::next_tip(&self.tip, self.tip_shown)
  }

  pub fn drop_tip(&mut self) {
    (self.tip, self.tip_shown) = (None, false);
  }

  pub fn scroll_by(&mut self, at: (f32, f32), by: f32) -> bool {
    let over = self.memory.scrolls.values_mut().filter(|s| s.at.has(at) && s.full > s.view + 1.0).min_by(|x, y| (x.at.w * x.at.h).total_cmp(&(y.at.w * y.at.h)));
    let Some(s) = over else { return false };
    s.to = (s.to - by).min(s.full - s.view).max(0.0);
    self.dirty = true;
    true
  }

  pub fn part(&self, at: (f32, f32), max: bool) -> u32 {
    let p = (at.0 / self.scale, at.1 / self.scale);
    let wide = self.area().0;
    if !max && p.1 < 6.0 {
      return if p.0 < 12.0 { HTTOPLEFT } else if p.0 > wide - 12.0 { HTTOPRIGHT } else { HTTOP };
    }
    let hits = || self.memory.hits.iter().rev().filter(|h| h.at.has(p));
    if let Some(h) = hits().find(|h| h.key.starts_with("w/cap-")) {
      return match h.key.as_str() {
        "w/cap-min" => HTMINBUTTON,
        "w/cap-max" => HTMAXBUTTON,
        _ => HTCLOSE,
      };
    }
    let free = hits().all(|h| !h.on || h.key == "w/over-ground");
    if p.1 < views::TITLE_BAR && free { HTCAPTION } else { HTCLIENT }
  }

  pub fn fit(&mut self) {
    let mut r = RECT::default();
    let _ = unsafe { GetClientRect(self.w, &mut r) };
    self.size = (r.right.max(0) as u32, r.bottom.max(0) as u32);
    self.scale = window::scale(self.w);
    self.dirty = true;
  }

  pub fn time_tip(&mut self, next: &mut Vec<Duration>) {
    if let Some(t) = self.next_tip() {
      if t <= Duration::from_millis(1) { self.dirty = true } else { next.push(t) }
    }
  }

  pub fn close(self) {
    unsafe {
      let _ = RevokeDragDrop(self.w);
      let _ = DestroyWindow(self.w);
    }
  }
}

pub fn tell(sheets: &[Sheet]) {
  let places: Vec<_> = sheets.iter().map(|s| {
    let mut at = POINT::default();
    let _ = unsafe { ClientToScreen(s.w, &mut at) };
    (s.w, RECT { left: at.x, top: at.y, right: at.x + s.size.0 as i32, bottom: at.y + s.size.1 as i32 }, s.scale, &s.memory)
  }).collect();
  uia::keep(places.into_iter());
}

pub fn step_focus(m: &mut Memory, over: bool, back: bool) -> Option<Act> {
  let hidden = |h: &Hit| over && h.at.h <= 0.0 && matches!(h.act, Act::Files(Do::Names(_)) | Act::Edit(crate::act::Field::Files(_)));
  let list: Vec<&Hit> = m.hits.iter().filter(|h| (h.on || hidden(h)) && h.role != Role::Still && !h.key.starts_with("w/r") && !(over && h.key.starts_with("w/cap-"))).collect();
  if list.is_empty() {
    return None;
  }
  let now = m.focus.as_ref().and_then(|k| list.iter().position(|h| h.key == *k));
  let to = match (now, back) {
    (Some(n), false) if n + 1 < list.len() => Some(n + 1),
    (Some(n), true) if n > 0 => Some(n - 1),
    (Some(_), false) if over => Some(0),
    (Some(_), true) if over => Some(list.len() - 1),
    (Some(_), _) => None,
    (None, false) => Some(0),
    (None, true) => Some(list.len() - 1),
  };
  let next = to.map(|t| (list[t].key.clone(), list[t].act.clone()));
  let place = to.map(|t| list[t].at);
  if let Some(at) = place.filter(|_| over) {
    reveal(m, at, to == Some(0));
  }
  m.focus = next.as_ref().map(|n| n.0.clone());
  m.show_focus = true;
  next.map(|n| n.1)
}

fn reveal(m: &mut Memory, at: crate::geom::Rect, first: bool) {
  let inside = |s: &Scroll| s.full > s.view + 1.0 && s.at.w > 0.0 && at.x >= s.at.x - 1.0 && at.r() <= s.at.r() + 1.0 && at.b() > s.at.y - 1.0;
  let Some((k, s)) = m.scrolls.iter_mut().find(|(k, s)| k.starts_with("w/names-") && inside(s)) else { return };
  if at.y >= s.at.b() && at.h > 0.0 {
    return;
  }
  let now = m.anims.value(&format!("{k}~s")).unwrap_or(s.to);
  if first {
    s.to = 0.0;
  } else if at.b() >= s.at.b() {
    s.to = now + at.y + BUTTON + S8 - s.at.b();
  } else if at.y <= s.at.y {
    s.to = now - BUTTON * 3.0;
  }
}
