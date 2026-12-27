pub mod bar;
pub mod clips;
pub mod home;
pub mod luna;
pub mod over;
pub mod quick;
pub mod small;
pub mod space;
pub mod start;
pub mod tabs;
pub mod uninstall;

use crate::act::{Act, Panel};
use crate::anim::SOFT;
use crate::app::{App, Mood};
use crate::geom::{rect, Rect};
use crate::theme::Color;
use crate::ui::*;

pub const BAR: f32 = 48.0;
pub const PIECE: f32 = 40.0;
pub const GAP: f32 = 8.0;
pub const PAD: f32 = 16.0;

pub fn width(a: &App, panel: Panel, screen: f32) -> f32 {
  let w = match panel {
    Panel::Home => 480.0,
    Panel::Start => 640.0,
    Panel::Clips => 480.0,
    Panel::Quick => 400.0,
    Panel::Mail | Panel::Tasks | Panel::Trades | Panel::Financials | Panel::Observatory | Panel::Orbit => 400.0,
    Panel::Weather | Panel::Calendar | Panel::Time | Panel::Limits => 400.0,
    Panel::Github | Panel::Wallpaper => 480.0,
    Panel::Menu => 264.0,
    Panel::Overflow => 240.0,
    Panel::Preview => over::preview_width(a),
    Panel::Switcher => over::switcher_width(a, screen),
    Panel::Shot => 760.0,
  };
  w.min(screen - S16)
}

pub fn most_height(panel: Panel, room: f32) -> f32 {
  let h: f32 = match panel {
    Panel::Home => 600.0,
    Panel::Start => 620.0,
    Panel::Clips => 560.0,
    Panel::Switcher => 680.0,
    _ => 640.0,
  };
  h.min(room)
}

pub fn draw(u: &mut Ui, a: &App, panel: Panel, r: Rect) -> f32 {
  match panel {
    Panel::Home => home::draw(u, a, r),
    Panel::Start => start::draw(u, a, r),
    Panel::Clips => clips::draw(u, a, r),
    Panel::Quick => quick::draw(u, a, r),
    Panel::Mail | Panel::Tasks | Panel::Trades | Panel::Financials | Panel::Observatory | Panel::Orbit => luna::card(u, a, panel, r),
    Panel::Weather => small::weather(u, a, r),
    Panel::Calendar => small::calendar(u, a, r),
    Panel::Github => small::github(u, a, r),
    Panel::Time => small::time(u, a, r),
    Panel::Limits => small::limits(u, a, r),
    Panel::Wallpaper => small::wallpaper(u, a, r),
    Panel::Switcher => over::switcher(u, a, r),
    Panel::Menu => over::menu(u, a, r),
    Panel::Preview => over::preview(u, a, r),
    Panel::Shot => over::shot(u, a, r),
    Panel::Overflow => over::overflow(u, a, r),
  }
}

pub fn popup(panel: Panel) -> bool {
  matches!(panel, Panel::Menu | Panel::Preview | Panel::Overflow)
}

pub struct Col {
  pub r: Rect,
  pub y: f32,
}

impl Col {
  pub fn new(r: Rect) -> Col {
    Col { r, y: r.y }
  }

  pub fn take(&mut self, h: f32) -> Rect {
    let r = rect(self.r.x, self.y, self.r.w, h);
    self.y += h + S8;
    r
  }

  pub fn skip(&mut self, h: f32) {
    self.y += h;
  }

  pub fn used(&self) -> f32 {
    (self.y - self.r.y - S8).max(0.0)
  }
}

pub fn colour(u: &Ui, m: Mood) -> Color {
  match m {
    Mood::Plain => u.t.text,
    Mood::Good => u.t.good,
    Mood::Warn => u.t.warn,
    Mood::Bad => u.t.bad,
  }
}

pub enum Front<'a> {
  Icon(char, Color),
  Picture(&'a str, char),
}

pub fn two_lines(u: &Ui, r: Rect, title: &str, detail: &str) {
  if detail.is_empty() {
    u.text(title, r, BODY, u.t.text);
  } else {
    let top = r.y + r.h / 2.0;
    u.text(title, rect(r.x, top - 18.0, r.w, 18.0), BODY, u.t.text);
    u.text(detail, rect(r.x, top + 1.0, r.w, 16.0), SMALL, u.t.soft);
  }
}

pub fn row(u: &mut Ui, a: &App, k: &str, r: Rect, front: Front, title: &str, detail: &str, act: Act) {
  row_to(u, a, k, r, 0.0, front, title, detail, act);
}

pub fn row_to(u: &mut Ui, a: &App, k: &str, r: Rect, tail: f32, front: Front, title: &str, detail: &str, act: Act) {
  let seen = u.visible(r.y, r.h);
  if act != Act::None {
    u.feel(k, r, ROUND, true);
  }
  let mut inner = r.pad2(S12, 0.0).before(tail);
  if seen {
    match front {
      Front::Icon(i, c) => {
        let wide = if r.h > ROW { 28.0 } else { 20.0 };
        u.icon(i, rect(inner.x, r.y, wide, r.h), 15.0, c);
        inner = inner.after(wide + S12);
      }
      Front::Picture(p, i) => {
        let size = if r.h > ROW { 28.0 } else { 20.0 };
        let at = rect(inner.x, r.y + (r.h - size) / 2.0, size, size);
        u.picture_or(a.picture(p), at, 4.0, i);
        inner = inner.after(size + S12);
      }
    }
    two_lines(u, inner, title, detail);
  }
  if act != Act::None {
    let name = if detail.is_empty() { title.to_string() } else { format!("{title}, {detail}") };
    u.hit(k, r, act, Role::Item(false), &name);
  }
}

pub fn section(u: &Ui, c: &mut Col, title: &str) {
  if c.y > c.r.y {
    c.skip(S8);
  }
  let r = c.take(16.0);
  u.heading(title, r);
}

pub fn fold(u: &mut Ui, c: &mut Col, k: &str, open: bool, draw: impl FnOnce(&mut Ui, &mut Col)) {
  let p = u.spring(&format!("{k}~fold"), open as u8 as f32, SOFT).clamp(0.0, 1.0);
  if p < 0.005 {
    return;
  }
  let full = u.full(k);
  let at = rect(c.r.x, c.y, c.r.w, (full * p).max(1.0));
  let bounds = at.shift(u.off.0, u.off.1).within(u.bounds);
  let (t, off, alive, fields) = (u.t, u.off, u.alive && open, u.fields);
  let m = &mut *u.m;
  let mut used = 0.0;
  u.c.clipped(at, 0.0, p, |c| {
    let mut col = Col::new(rect(at.x, at.y, at.w, full));
    draw(&mut Ui { c, t, m, fields, off, bounds, alive }, &mut col);
    used = col.used();
  });
  if used > 0.0 {
    u.used(k, used);
  }
  c.skip((full + S8) * p);
}

pub fn paragraph(u: &Ui, c: &mut Col, s: &str, most: u8, color: Color) {
  let f = BODY.lines(most);
  let h = u.height(s, f, c.r.w);
  let r = c.take(h);
  u.text(s, r, f, color);
}

pub fn need_luna(u: &mut Ui, r: Rect, what: &str) -> f32 {
  let r = rect(r.x, r.y, r.w, 200.0);
  u.error("open-luna", r, what, Some(("Open Luna", Act::OpenLuna(""))));
  200.0
}
