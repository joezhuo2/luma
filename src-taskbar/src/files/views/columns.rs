use super::super::act::Do;
use super::super::app::App;
use super::super::list as files;
use super::super::model::{Got, Pane};
use super::list::{picture, rows};
use super::{act, marks};
use crate::anim::SOFT;
use crate::geom::{rect, Rect};
use crate::ui::*;

const WIDE: f32 = 208.0;
const MOST: usize = 6;
const PICTURE: f32 = 96.0;

pub fn draw(u: &mut Ui, a: &mut App, w: usize, p: &mut Pane, r: Rect) {
  let room = ((r.w / WIDE) as usize).clamp(1, MOST);
  if p.cols.room != room {
    p.cols.room = room;
    u.m.again = true;
  }
  let each = r.w / room as f32;
  let mut cols = std::mem::take(&mut p.cols);
  let skip = (cols.before.len() + 2).saturating_sub(room.max(2));
  let bounds = u.bounds;
  u.bounds = r.within(bounds);
  u.clipped(r, 0.0, 1.0, |u| {
    let mut n = 0;
    let mut place = |u: &mut Ui, id: u64, c: &Pane| {
      let x = u.spring(&format!("col{id}:{}", c.place.folder().display()), n as f32, SOFT);
      n += 1;
      let at = rect(r.x + x * each, r.y, each, r.h);
      if at.r() < r.r() - 1.0 {
        u.c.fill(rect(at.r() - 0.5, at.y + S8, 1.0, at.h - S16), 0.0, u.t.line);
      }
      at
    };
    for c in cols.before.iter_mut().skip(skip) {
      let at = place(u, p.id, c);
      side(u, a, w, c, at);
    }
    let at = place(u, p.id, p);
    ground(u, a, w, p, at);
    rows(u, a, w, p, at, true);
    if room > 1 {
      match &mut cols.after {
        Some(c) => {
          let at = place(u, p.id, c);
          side(u, a, w, c, at);
        }
        None => card(u, a, p, rect(at.r(), r.y, each, r.h)),
      }
    }
  });
  u.bounds = bounds;
  p.cols = cols;
}

fn ground(u: &mut Ui, a: &App, w: usize, p: &Pane, at: Rect) {
  let k = format!("g{}", p.id);
  let h = u.hit(&k, at, act(Do::Ground(p.id)), Role::Still, &format!("Column {}", p.place.name()));
  h.menu = Some(act(Do::GroundMenu(p.id)));
  if a.wins[w].drop.as_ref().is_some_and(|d| d.1 == format!("w/{k}")) {
    u.c.outline(at.pad(2.0), ROUND, 2.0, u.t.accent);
  }
}

fn side(u: &mut Ui, a: &mut App, w: usize, c: &mut Pane, at: Rect) {
  c.at = at;
  ground(u, a, w, c, at);
  match c.got {
    Got::Failed(why) => {
      let mid = rect(at.x + S16, at.y + (at.h - 88.0) / 2.0, at.w - S32, 88.0);
      u.icon('\u{E783}', rect(mid.x, mid.y, mid.w, 24.0), 24.0, u.t.quiet);
      u.text(why.words().0, rect(mid.x, mid.y + S32, mid.w, 56.0), BODY.lines(3).mid(), u.t.soft);
    }
    _ if !c.fresh && c.sorted.rows.is_empty() => {
      let (icon, title, _) = marks::nothing(c);
      u.empty(at.pad2(S8, 0.0), icon, title, "");
    }
    _ => rows(u, a, w, c, at, false),
  }
}

fn card(u: &mut Ui, a: &mut App, p: &Pane, r: Rect) {
  let one = p.picked.all().next().filter(|_| p.picked.len() == 1 && !p.fresh);
  let Some(e) = one.and_then(|i| p.list.all.get(i as usize)).copied().filter(|e| !e.folder()) else { return };
  let i = one.unwrap_or(0);
  let t = u.t;
  let r = rect(r.x + S16, r.y, r.w - S32, r.h);
  let (name, ext) = (p.list.name(i as usize), p.list.ext(i as usize));
  let path = p.path(i);
  let real = p.place.archive().is_none();
  let tall = PICTURE + 180.0;
  let mut y = r.y + ((r.h - tall) / 2.0).max(S8);
  let at = rect(r.x, y, r.w, PICTURE).boxed(PICTURE.min(r.w), PICTURE);
  picture(u, a, real.then_some(&path), &ext, &e, at, (PICTURE * u.c.scale).ceil() as i32, true, 1.0);
  y += PICTURE + S12;
  u.text(&name, rect(r.x, y, r.w, 40.0), STRONG.lines(2).mid(), t.text);
  y += 40.0 + S8;
  let mut list = vec![("Type", files::type_name(&ext, false)), ("Size", bytes(e.size)), ("Changed", files::date(e.when))];
  let own = if real { a.tags.of(&path) } else { vec![] };
  if !own.is_empty() {
    list.push(("Tags", own.iter().map(|t| a.tags.name(*t)).collect::<Vec<_>>().join(", ")));
  }
  for (what, say) in &list {
    let line = rect(r.x, y, r.w, 24.0);
    if line.b() > r.b() {
      break;
    }
    u.text(what, line.left(64.0), SMALL, t.quiet);
    u.text(say, line.after(64.0), SMALL.end(), t.soft);
    y += 24.0;
  }
  let say = list.iter().map(|l| format!("{} {}", l.0, l.1)).collect::<Vec<_>>().join(", ");
  u.hit(&format!("card{}", p.id), r, crate::act::Act::None, Role::Still, &format!("{name}, {say}"));
}
