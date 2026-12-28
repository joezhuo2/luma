mod bottom;
pub mod chrome;
mod columns;
mod holders;
pub mod list;
mod marks;
mod names;
pub mod over;
pub mod peek;
pub mod side;
mod strips;

use super::act::Do;
use super::app::App;
use crate::act::Act;
use crate::canvas::Font;
use crate::geom::{rect, Rect};
use crate::ui::*;

pub const TITLE_BAR: f32 = 48.0;
pub const TOOLS: f32 = 48.0;
pub const STATUS: f32 = 32.0;
pub const STRIP: f32 = 32.0;
pub const HEADER: f32 = 32.0;
pub const LEAST: (f32, f32) = (480.0, 360.0);

pub use list::folder_glyph;

pub fn act(d: Do) -> Act {
  Act::Files(d)
}

pub struct Areas {
  pub title: Rect,
  pub tools: Rect,
  pub side: Option<Rect>,
  pub body: Rect,
  pub peek: Option<Rect>,
  pub status: Rect,
}

pub fn areas(a: &App, win: usize, (w, h): (f32, f32)) -> Areas {
  let top = TITLE_BAR + TOOLS;
  let room = rect(0.0, top, w, (h - top - STATUS).max(0.0));
  let side = (a.state.side_shown && w >= 560.0).then(|| rect(0.0, top, a.state.side.min(w * 0.45), room.h));
  let left = side.map_or(S8, |s| s.r());
  let mut body = rect(left, top, (w - left - S8).max(0.0), room.h);
  let peek = a.state.peek_shown.then(|| peek::room(body.w, a.wins[win].book.tab().panes.len()).min(a.state.peek)).filter(|p| *p >= super::peek::LEAST).map(|p| body.right(p));
  if let Some(p) = peek {
    body.w -= p.w + S8;
  }
  Areas { title: rect(0.0, 0.0, w, TITLE_BAR), tools: rect(0.0, TITLE_BAR, w, TOOLS), side, body, peek, status: rect(0.0, h - STATUS, w, STATUS) }
}

pub fn pane_rects(body: Rect, n: usize, part: f32) -> Vec<Rect> {
  if n < 2 {
    return vec![body];
  }
  let w = ((body.w - S8) * part).clamp(200.0f32.min(body.w / 2.0), (body.w - S8 - 200.0).max(body.w / 2.0));
  vec![rect(body.x, body.y, w, body.h), rect(body.x + w + S8, body.y, body.w - w - S8, body.h)]
}

pub fn fit(u: &Ui, s: &str, f: Font, most: f32) -> f32 {
  (u.width(s, f) + 1.0).min(most.max(0.0))
}

pub fn draw(u: &mut Ui, a: &mut App, w: usize, size: (f32, f32)) {
  let all = rect(0.0, 0.0, size.0, size.1);
  u.c.fill(all, 0.0, u.t.popup);
  let r = areas(a, w, size);
  a.wins[w].peek.room = peek::room(r.peek.map_or(r.body.r(), |p| p.r()) - r.body.x, a.wins[w].book.tab().panes.len());
  a.wins[w].peek.box_at = Rect::default();
  let covered = a.wins[w].over.is_some();
  u.alive = !covered;
  chrome::title(u, a, w, r.title);
  if let Some(s) = r.side {
    side::draw(u, a, w, s);
  }
  list::draw(u, a, w, r.body);
  if let Some(p) = r.peek {
    peek::pane(u, a, w, p);
  }
  bottom::status(u, a, w, r.status);
  chrome::tools(u, a, w, r.tools);
  u.alive = true;
  bottom::notes(u, a, w, rect(0.0, 0.0, size.0, r.status.y));
  if covered {
    over::draw(u, a, w, all);
  }
}
