use super::super::act::{Do, Field};
use super::super::app::{no_access, App, Shift};
use super::super::archive;
use super::super::flow::{self, Flow};
use super::super::icons::{ask_for, type_only};
use super::super::list::{self, By};
use super::super::look::View;
use super::super::model::{Got, Pane};
use super::super::paths;
use super::super::place::Place;
use super::{act, columns, marks, pane_rects, HEADER, STRIP};
use crate::anim::QUICK;
use crate::geom::{rect, Rect};
use crate::ui::*;

const ICON: f32 = 16.0;
const PICTURE: (f32, f32) = (96.0, 80.0);

pub fn folder_row(u: &mut Ui, k: &str, row: Rect, picked: bool) {
  if picked {
    u.c.fill(row, S8, u.t.press);
  }
  u.feel(k, row, S8, true);
  u.icon(folder_glyph(false), rect(row.x + S8, row.y, 16.0, row.h), 14.0, u.t.soft);
}

pub fn folder_glyph(open: bool) -> char {
  if open { '\u{E838}' } else { '\u{E8B7}' }
}

fn grid_box(cell: Rect) -> Rect {
  rect(cell.x + (cell.w - PICTURE.0) / 2.0, cell.y + S12, PICTURE.0, PICTURE.1)
}

pub fn draw(u: &mut Ui, a: &mut App, w: usize, body: Rect) {
  let tab = a.wins[w].book.tab();
  let (n, on, part) = (tab.panes.len(), tab.on, tab.part);
  let rects = pane_rects(body, n, part);
  if n > 1 {
    let gap = rect(rects[0].r(), body.y, S8, body.h);
    let lit = u.spring("divider~l", (u.hot("divider") || a.wins[w].shift == Some(Shift::Divider)) as u8 as f32, QUICK);
    u.c.fill(rect(gap.x + 3.0, gap.y + S8, 2.0, gap.h - S16), 1.0, u.t.press.fade(lit));
    u.hit("divider", gap, act(Do::Grab(Shift::Divider)), Role::Still, "");
  }
  for (i, r) in rects.into_iter().enumerate() {
    let tab = a.wins[w].book.tab_mut();
    if i >= tab.panes.len() {
      break;
    }
    let blank = Pane::new(Place::Folder(Default::default()), Default::default(), true);
    let mut p = std::mem::replace(&mut tab.panes[i], blank);
    pane(u, a, w, &mut p, r, n > 1, i == on);
    a.wins[w].book.tab_mut().panes[i] = p;
  }
  a.icons.end_frame();
}

fn pane(u: &mut Ui, a: &mut App, w: usize, p: &mut Pane, r: Rect, split: bool, on: bool) {
  let t = u.t;
  p.at = r;
  u.c.fill(r, ROUND, t.tile);
  let ground = format!("g{}", p.id);
  if split && on {
    u.c.outline(r, ROUND, 1.0, t.press);
  }
  let mut inner = r;
  if split {
    let s = rect(r.x + S16, r.y, r.w - S24, STRIP);
    u.icon(p.place.glyph(on), s.left(16.0), 13.0, if on { t.text } else { t.quiet });
    u.text(&p.place.name(), s.after(24.0), if on { STRONG } else { BODY }, if on { t.text } else { t.soft });
    u.hit(&format!("strip{}", p.id), rect(r.x, r.y, r.w, STRIP), act(Do::Pane(p.id)), Role::Button, &p.place.name());
    inner = rect(r.x, r.y + STRIP, r.w, (r.h - STRIP).max(0.0));
  }
  inner = super::strips::draw(u, a, w, p, inner, on);
  if let Some(file) = p.place.archive().filter(|_| !matches!(p.got, Got::Failed(_))) {
    marks::inside(u, p, file, inner);
    inner = rect(inner.x, inner.y + marks::INSIDE, inner.w, (inner.h - marks::INSIDE).max(0.0));
  }
  let details = p.look.view == View::Details;
  if details && !matches!(p.got, Got::Failed(_)) {
    header(u, a, w, p, rect(inner.x + S8, inner.y, inner.w - S24, HEADER));
    inner = rect(inner.x, inner.y + HEADER, inner.w, (inner.h - HEADER).max(0.0));
  }
  let cols = p.look.view == View::Columns && !matches!(p.got, Got::Failed(_));
  let h = u.hit(&ground, inner, act(Do::Ground(p.id)), Role::Still, "");
  h.menu = Some(act(Do::GroundMenu(p.id)));
  if !cols && a.wins[w].drop.as_ref().is_some_and(|d| d.1 == format!("w/{ground}")) {
    u.c.outline(r, ROUND, 2.0, t.accent);
  }
  if cols { columns::draw(u, a, w, p, inner) } else { rows(u, a, w, p, inner, true) }
}

pub fn rows(u: &mut Ui, a: &mut App, w: usize, p: &mut Pane, inner: Rect, main: bool) {
  let top = if p.look.view == View::Details { 0.0 } else { S8 };
  let body = rect(inner.x + S8, inner.y + top, (inner.w - S24).max(1.0), (inner.h - S8 - top).max(1.0));
  p.body = body;
  p.flow = Flow::new(p.look.view, body.w as f64, p.sorted.rows.len(), &p.sorted.groups);
  match p.got {
    Got::Failed(why) => return failed(u, p, inner, why),
    Got::Loading(_) if p.fresh && p.slow => return u.loading(body.pad(S8), (body.h / (ROW + S8)) as usize),
    Got::Loading(_) if p.fresh && p.list.len() == 0 => return,
    _ => {}
  }
  let coming = !p.place.real() && (p.reading || !matches!(p.got, Got::Ready));
  if p.sorted.rows.is_empty() && coming {
    return if p.slow { u.loading(body.pad(S8), (body.h / (ROW + S8)) as usize) };
  }
  if p.sorted.rows.is_empty() && !p.fresh {
    if p.sorted.sieve.is_some() && !p.sorted.whole().rows.is_empty() {
      let all = p.sorted.whole().rows.len();
      u.empty(rect(inner.x, inner.y, inner.w, (inner.h - 48.0).max(0.0)), '\u{E71C}', "Nothing fits the filter", &format!("{} here", super::super::app::items(all)));
      let s = words("Clear the filter");
      let wide = u.button_width(&s);
      let y = (inner.y + inner.h / 2.0 + S24).min(inner.b() - 40.0);
      return u.button(&format!("nofit{}", p.id), rect(inner.x + (inner.w - wide) / 2.0, y, wide, BUTTON), s, act(Do::Sift(p.id, super::super::sieve::Ask::Shut)));
    }
    let (icon, title, more) = marks::nothing(p);
    return u.empty(inner, icon, title, &more);
  }
  if let Some(y) = p.back_scroll.take() {
    p.scroll_to(y);
    (p.shown, p.last) = (p.scroll, p.scroll);
  }
  p.scroll_to(p.scroll);
  if std::mem::take(&mut p.show) {
    if let Some(row) = p.focus.and_then(|f| p.row_of(f)) {
      p.scroll = p.flow.show(row, p.scroll, body.h as f64);
    }
  }
  let key = u.key(&format!("s{}", p.id));
  if p.scroll != p.last {
    let far = 1.5 * body.h as f64;
    let by = p.last - p.scroll;
    let now = u.m.anims.value(&key).unwrap_or(0.0) as f64;
    u.m.anims.nudge(&key, ((by + now).clamp(-far, far) - now) as f32);
    p.last = p.scroll;
  }
  let slip = u.m.anims.go(&key, 0.0, QUICK) as f64;
  p.shown = (p.scroll + slip).clamp(0.0, (p.flow.full - body.h as f64).max(0.0));
  let was = u.alive;
  u.alive &= !p.fresh;
  let (bounds, wide) = (u.bounds, rect(body.x, body.y, body.w + S8, body.h));
  u.bounds = wide.within(bounds);
  let seen = p.flow.seen(p.shown, p.shown + body.h as f64);
  heads(u, p, body);
  let cells = if p.look.view == View::Columns { vec![(By::Name, 0.0, body.w)] } else { p.look.cells(body.w - S8) };
  for row in seen {
    let s = p.flow.spot(row);
    let at = rect(body.x + s.x as f32, body.y + (s.y - p.shown) as f32, s.w as f32, s.h as f32);
    if at.b() < body.y || at.y > body.b() {
      continue;
    }
    u.clipped(wide, 0.0, 1.0, |u| item(u, a, w, p, p.sorted.rows[row], at, main, &cells));
  }
  band(u, a, w, p, body);
  (u.bounds, u.alive) = (bounds, was);
  bar(u, a, w, p, body, inner);
}

fn failed(u: &mut Ui, p: &Pane, r: Rect, why: list::Fail) {
  let (title, more) = why.words();
  let mid = rect(r.x, r.y, r.w, (r.h - 48.0).max(0.0));
  u.empty(mid, if no_access(p) { '\u{E72E}' } else { '\u{E783}' }, title, more);
  let list = marks::failed(p);
  let wide = list.iter().map(|b| u.button_width(&b.0)).sum::<f32>() + S8 * (list.len() - 1) as f32;
  let y = (r.y + r.h / 2.0 + 48.0).min(r.b() - 40.0);
  u.line_of_buttons(&format!("fail{}", p.id), rect(r.x + (r.w - wide) / 2.0, y, wide, BUTTON), false, list);
}

fn header(u: &mut Ui, a: &App, w: usize, p: &Pane, r: Rect) {
  let t = u.t;
  let cells = p.look.cells(r.w - S8);
  let name_at = cells.iter().position(|c| c.0 == By::Name).unwrap_or(0);
  let carried = match a.wins[w].shift {
    Some(Shift::Column(id, by, x)) if id == p.id => Some((by, x)),
    _ => None,
  };
  for (i, (by, x, wide)) in cells.iter().copied().enumerate() {
    let k = format!("h{}:{by:?}", p.id);
    let mut at = rect(r.x + x, r.y + S4, wide, r.h - S8);
    if let Some((_, to)) = carried.filter(|c| c.0 == by) {
      at.x = to;
      u.c.fill(at, S8, t.press);
    }
    u.feel(&k, at, S8, true);
    let on = p.look.by == by;
    let label = p.place.title(by);
    let ink = if on { t.text } else { t.soft };
    let room = at.pad2(S8, 0.0);
    let tail = if on { 14.0 } else { 0.0 };
    let f = if by == By::Size { SMALL.end() } else { SMALL };
    let len = super::fit(u, label, SMALL, room.w - tail);
    u.text(label, if by == By::Size { room.before(tail) } else { room.left(len) }, f, ink);
    if on {
      let at = if by == By::Size { room.right(10.0) } else { rect(room.x + len + 4.0, room.y, 10.0, room.h) };
      u.icon(if p.look.down { '\u{E70D}' } else { '\u{E70E}' }, at, 8.0, ink);
    }
    let way = if !on { "" } else if p.look.down { ", down" } else { ", up" };
    u.hit(&k, at, act(Do::Sort(p.id, by)), Role::Button, &format!("Sort by {}{way}", label.to_lowercase()));
    if by != By::Name {
      let edge = if i > name_at { at.x } else { at.r() };
      let k = format!("hw{}:{by:?}", p.id);
      let lit = u.spring(&format!("{k}~l"), u.hot(&k) as u8 as f32, QUICK);
      u.c.fill(rect(edge - 0.5, at.y + S4, 1.0, at.h - S8), 0.0, t.line);
      u.c.fill(rect(edge - 1.0, at.y, 2.0, at.h), 1.0, t.soft.fade(lit));
      u.hit(&k, rect(edge - S4, r.y, S8, r.h), act(Do::Grab(Shift::Width(p.id, by))), Role::Still, "");
    }
  }
}

fn heads(u: &mut Ui, p: &Pane, body: Rect) {
  let t = u.t;
  for (g, b) in p.sorted.groups.iter().zip(&p.flow.blocks) {
    let y = b.y - flow::HEAD - p.shown;
    if y + flow::HEAD < 0.0 || y > body.h as f64 {
      continue;
    }
    let at = rect(body.x + S8, body.y + y as f32 + S8, body.w - S16, 32.0);
    u.clipped(body, 0.0, 1.0, |u| {
      let wide = super::fit(u, &g.name, STRONG, at.w - 48.0);
      u.text(&g.name, at.left(wide), STRONG, t.text);
      u.text(&super::super::app::thousands(g.len), at.after(wide + S8), SMALL, t.quiet);
    });
  }
}

#[allow(clippy::too_many_arguments)]
fn item(u: &mut Ui, a: &mut App, w: usize, p: &Pane, i: u32, at: Rect, main: bool, cells: &[(By, f32, f32)]) {
  let (details, cols) = (p.look.view != View::Grid, p.look.view == View::Columns);
  let t = u.t;
  let e = p.list.all[i as usize];
  let k = format!("r{}:{i}", p.id);
  let picked = p.picked.has(i) && !p.fresh;
  let from = p.list.from(i as usize);
  let full = p.list.name(i as usize);
  let path = p.path(i);
  let inside = p.place.archive().is_some();
  let cell = if details { at } else { at.pad(S4) };
  let q = if details { S8 } else { ROUND };
  if picked {
    u.c.fill(cell, q, if main { t.press } else { t.press.fade(0.6) });
  }
  u.feel(&k, cell, q, true);
  let typing = a.wins[w].typing == Some(Field::Rename) && a.wins[w].rename.as_ref().is_some_and(|r| r.0 == p.id && r.1 == i);
  if p.focus == Some(i) && !p.fresh && u.m.focus.is_none() && a.wins[w].front && (!picked || p.picked.len() > 1) {
    u.c.outline(cell, q, 1.0, t.soft);
  }
  if a.wins[w].drop.as_ref().is_some_and(|d| d.1 == format!("w/{k}")) {
    u.c.outline(cell, q, 2.0, t.accent);
  }
  let shown = if a.set.extensions { full.as_str() } else { paths::split(&full, e.folder()).0 };
  let cut = !a.cut.is_empty() && a.cut.contains(&path.to_string_lossy().to_lowercase());
  let ink = if cut { 0.45 } else if e.hidden() { 0.6 } else { 1.0 };
  let ext = p.list.ext(i as usize);
  let k_size = u.c.scale;
  let field = crate::act::Field::Files(Field::Rename);
  let own = if inside { vec![] } else { a.tags.of(&path) };
  let git = p.git.state.as_ref().and_then(|s| s.of(&full));
  if details {
    for (by, x, wide) in cells.iter().copied() {
      let c = rect(at.x + x, at.y, wide, at.h).pad2(S8, 0.0);
      match by {
        By::Name => {
          picture(u, a, (!inside).then_some(&path), &ext, &e, rect(c.x, at.y + 8.0, ICON, ICON), (ICON * k_size).ceil() as i32, false, ink);
          let tail = if cols && e.folder() { S16 } else { 0.0 };
          if tail > 0.0 {
            u.icon('\u{E76C}', c.right(8.0), 8.0, t.quiet);
          }
          let c = c.before(tail);
          let text = c.after(ICON + S8).before(marks::beside(u, a, &own, git, c));
          if typing {
            u.field(field, rect(text.x - S4, at.y + 2.0, text.w + S8, at.h - S4), "Name", None);
          } else {
            u.text(shown, text, BODY, t.text.fade(ink));
          }
        }
        By::Date => u.text(&list::date(e.when), c, SMALL, t.soft.fade(ink)),
        By::Type => u.text(&list::type_name(&ext, e.folder()), c, SMALL, t.soft.fade(ink)),
        By::Size if e.folder() && a.is_weighing(&path) => u.shimmer(rect(c.r() - 48.0f32.min(c.w), c.y + (c.h - S12) / 2.0, 48.0f32.min(c.w), S12), S4, c),
        By::Size => {
          if let Some(s) = e.known_size() {
            u.text(&bytes(s), c, SMALL.end(), t.soft.fade(ink));
          }
        }
        By::Where => {
          if let Some(f) = from {
            u.text(&short(u, &f.to_string_lossy(), c.w), c, SMALL, t.soft.fade(ink));
          }
        }
        By::Best => {}
      }
    }
  } else {
    let pic = grid_box(at);
    picture(u, a, (!inside).then_some(&path), &ext, &e, pic, (PICTURE.0 * k_size).ceil() as i32, true, ink);
    let label = rect(cell.x + S4, pic.b() + S4, cell.w - S8, 34.0);
    marks::beside(u, a, &own, git, rect(cell.x, cell.y + S4, cell.w - S4, 20.0));
    if typing {
      u.field(field, rect(cell.x, pic.b() + S4, cell.w, BUTTON), "Name", None);
    } else {
      u.text(shown, label, SMALL.lines(2).mid(), t.text.fade(ink));
    }
  }
  if !typing {
    let size = if e.folder() && e.weighed && p.place.real() { a.size_words(&path) } else { None };
    let mut about = if e.folder() { format!("{full}, folder") } else { full };
    if let Some(s) = &size {
      about = format!("{about}, {s}");
    }
    about = marks::about(a, p, i, &own, git, about);
    let h = u.hit(&k, cell, act(Do::Row(p.id, i)), Role::Item(picked), &about);
    h.tip = size.is_some() || from.is_some();
    h.menu = Some(act(Do::RowMenu(p.id, i)));
    h.middle = (p.place != Place::Bin && (e.folder() || !inside && archive::opens(&ext))).then(|| act(Do::GoNew(path)));
  }
}

fn short(u: &Ui, path: &str, room: f32) -> String {
  if u.width(path, SMALL) <= room {
    return path.into();
  }
  let mut rest = path;
  while let Some((_, tail)) = rest.split_once('\\') {
    rest = tail;
    let say = format!("\u{2026}\\{rest}");
    if u.width(&say, SMALL) <= room {
      return say;
    }
  }
  rest.into()
}

#[allow(clippy::too_many_arguments)]
pub fn picture(u: &mut Ui, a: &mut App, path: Option<&std::path::PathBuf>, ext: &str, e: &list::Entry, r: Rect, size: i32, large: bool, ink: f32) {
  let t = u.t;
  let glyph = if large { 48.0 } else { 15.0 };
  if e.folder() {
    u.icon(folder_glyph(false), r, glyph, t.text.fade(0.88 * ink));
    if e.link() {
      u.icon('\u{E71B}', rect(r.r() - r.w * 0.4, r.b() - r.w * 0.4, r.w * 0.4, r.w * 0.4), if large { 14.0 } else { 7.0 }, t.soft.fade(ink));
    }
    return;
  }
  if let Some(path) = path.filter(|_| large && !e.online_only()) {
    let ask = ask_for(path, ext, size, true, e.when);
    let key = ask.key.clone();
    match a.icons.get(ask) {
      Some(i) => return u.c.image(&i, r, S4, ink, false),
      None if !a.icons.failed(&key) => return u.c.fill(r.boxed(56.0, 56.0), S8, t.field),
      None => {}
    }
  }
  let size = if large { (48.0 * u.c.scale).ceil() as i32 } else { size };
  let when = if ext == "exe" || ext == "ico" { e.when } else { 0 };
  match a.icons.get(path.map_or_else(|| type_only(ext, size), |p| ask_for(p, ext, size, false, when))) {
    Some(i) => u.c.image(&i, if large { r.boxed(48.0, 48.0) } else { r }, 0.0, ink, false),
    None => u.icon('\u{E7C3}', r, if large { 40.0 } else { 14.0 }, t.quiet.fade(ink)),
  }
}

fn band(u: &mut Ui, a: &App, w: usize, p: &Pane, body: Rect) {
  let Some(b) = a.wins[w].band.as_ref().filter(|b| b.pane == p.id) else { return };
  let (x0, x1) = (b.from.0.min(b.to.0), b.from.0.max(b.to.0));
  let (y0, y1) = (b.from.1.min(b.to.1) - p.shown, b.from.1.max(b.to.1) - p.shown);
  let (y0, y1) = (y0.max(-4.0), y1.min(body.h as f64 + 4.0));
  let r = rect(body.x + x0 as f32, body.y + y0 as f32, (x1 - x0) as f32, (y1 - y0).max(0.0) as f32);
  let t = u.t;
  u.clipped(body.pad2(-S8, 0.0), 0.0, 1.0, |u| {
    u.c.fill(r, S4, t.accent.fade(0.10));
    u.c.outline(r, S4, 1.0, t.accent.fade(0.5));
  });
}

fn bar(u: &mut Ui, a: &App, w: usize, p: &Pane, body: Rect, r: Rect) {
  let view = body.h as f64;
  if p.flow.full <= view + 1.0 {
    return;
  }
  let track = rect(r.r() - S12, body.y, S8, body.h);
  let k = format!("bar{}", p.id);
  let held = a.wins[w].shift == Some(Shift::Bar(p.id));
  let lit = u.spring(&format!("{k}~l"), (u.hot(&k) || held) as u8 as f32, QUICK).clamp(0.0, 1.0);
  let (y, h) = thumb(p, body.h);
  let wide = 3.0 + 3.0 * lit;
  u.c.fill(rect(track.x + (track.w - wide) / 2.0, track.y + y, wide, h), wide / 2.0, u.t.press.toward(u.t.soft, lit * 0.6));
  u.hit(&k, track.pad2(-2.0, 0.0), act(Do::Grab(Shift::Bar(p.id))), Role::Still, "");
}

pub fn thumb(p: &Pane, tall: f32) -> (f32, f32) {
  let (view, full) = (tall as f64, p.flow.full.max(1.0));
  let h = (view * view / full).max(32.0).min(view);
  (((view - h) * p.shown / (full - view).max(1.0)) as f32, h as f32)
}
