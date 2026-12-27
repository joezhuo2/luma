use super::app::{App, Do, Entry, Over, Win};
use super::paint::{self, Cell, Extra, Palette};
use super::suggest::{Item, Kind as What};
use super::tree::GAP;
use crate::act::{Act, Field};
use crate::anim::{QUICK, SOFT};
use crate::files::views::chrome::{caption, strip, Strip, TabActs};
use crate::files::views::over::{dialog, ground};
use crate::files::views::TITLE_BAR;
use crate::geom::{rect, Rect};
use crate::ui::*;
use std::time::Duration;

pub const KEEP: f32 = BUTTON * 4.0 + S4 * 4.0;
pub const BAR: f32 = 12.0;
pub const NOTE: Duration = Duration::from_secs(4);
const MENU: f32 = 304.0;
const LINE: f32 = 9.0;
const SHOWN: usize = 8;
const FOOT: f32 = 48.0;

fn act(d: Do) -> Act {
  Act::Term(d)
}

pub fn body((w, h): (f32, f32)) -> Rect {
  rect(0.0, TITLE_BAR, w, (h - TITLE_BAR).max(0.0))
}

pub fn thumb(r: Rect, rows: usize, history: usize, offset: usize) -> Rect {
  let all = (rows + history) as f32;
  let h = (r.h * rows as f32 / all).max(S24).min(r.h);
  let part = if history == 0 { 1.0 } else { 1.0 - offset as f32 / history as f32 };
  rect(r.x, r.y + (r.h - h) * part, r.w, h)
}

pub fn draw(u: &mut Ui, a: &mut App, w: usize, size: (f32, f32), scale: f32) {
  let all = rect(0.0, 0.0, size.0, size.1);
  u.c.fill(all, 0.0, u.t.popup);
  let covered = a.wins[w].over.is_some();
  u.alive = !covered;
  title(u, a, w, rect(0.0, 0.0, size.0, TITLE_BAR));
  let room = body(size);
  let points = a.set.size;
  let cell = match a.wins[w].cell {
    Some((p, s, c)) if p == points && s == scale => c,
    _ => Cell::new(u.c.gpu(), points, scale),
  };
  let win = &mut a.wins[w];
  win.cell = Some((points, scale, cell));
  let (mut places, mut dividers) = (vec![], vec![]);
  if let Some(t) = win.tab() {
    t.root.lay(room, &mut places, &mut dividers);
  }
  (win.places, win.dividers) = (places.clone(), dividers);
  if places.is_empty() {
    u.error("none", room.boxed(320.0, 176.0), "The shell could not be started", Some(("Try again", act(Do::New(None)))));
  }
  let several = places.len() > 1;
  for (id, r) in &places {
    pane(u, a, w, *id, *r, cell, several);
  }
  for d in &a.wins[w].dividers {
    let k = format!("div{}", d.id);
    let lit = u.hot(&k) || u.m.down.as_deref() == Some(&u.key(&k));
    let glow = u.spring(&format!("{k}~g"), lit as u8 as f32, QUICK).clamp(0.0, 1.0);
    u.c.fill(d.at, 0.0, u.t.press.fade(glow));
    let grab = if d.down { rect(d.at.x, d.at.y - GAP / 2.0, d.at.w, GAP * 2.0) } else { rect(d.at.x - GAP / 2.0, d.at.y, GAP * 2.0, d.at.h) };
    u.hit(&k, grab, act(Do::Divider(d.id)), Role::Still, "");
  }
  if let Some(r) = a.wins[w].drop.and_then(|(p, z)| places.iter().find(|x| x.0 == p).map(|x| z.half(x.1))) {
    mark(u, r);
  }
  if let Some(r) = a.wins[w].files.and_then(|p| places.iter().find(|x| x.0 == p)).map(|x| x.1) {
    mark(u, r);
  }
  u.alive = true;
  note(u, &a.wins[w], room);
  if covered {
    over(u, a, w, all);
  }
}

fn mark(u: &Ui, r: Rect) {
  u.c.fill(r.pad(S4), ROUND, u.t.accent.fade(0.14));
  u.c.outline(r.pad(S4), ROUND, 1.5, u.t.accent.fade(0.7));
}

fn title(u: &mut Ui, a: &App, w: usize, r: Rect) {
  let win = &a.wins[w];
  let dim = if win.front { 1.0 } else { 0.6 };
  caption(u, r, win.max, dim, [act(Do::Minimize), act(Do::Maximize), act(Do::Close)]);
  let of = |t: &super::app::Tab| a.pane(t.on);
  let s = Strip {
    ids: win.tabs.iter().map(|t| t.id).collect(),
    names: win.tabs.iter().map(|t| of(t).map_or_else(String::new, |p| p.name())).collect(),
    glyphs: win.tabs.iter().map(|t| if a.admin { '\u{E7EF}' } else { of(t).map_or('\u{E756}', |p| p.shell.glyph()) }).collect(),
    on: win.on,
    carried: win.carried.filter(|c| win.tab().is_some_and(|t| t.id == c.0)).map(|c| c.1),
    dim,
    keep: KEEP,
    shut: "Close (Ctrl+Shift+W)",
  };
  let ids = s.ids.clone();
  let mut x = strip(u, r, &s, |i| TabActs { go: act(Do::Tab(ids[i])), shut: act(Do::CloseTab(ids[i])), menu: act(Do::TabMenu(ids[i])) });
  for (k, glyph, name, d) in [("tab-new", '\u{E710}', "New tab (Ctrl+Shift+T)", Do::New(None)), ("shells", '\u{E70D}', "Other shells", Do::Shells), ("find", '\u{E721}', "Find (Ctrl+Shift+F)", Do::Find), ("sets", '\u{E713}', "Settings", Do::Sets)] {
    u.button(k, rect(x, r.y + S8, BUTTON, BUTTON), b(glyph, name).when(k != "find" || !win.tabs.is_empty()), act(d));
    x += BUTTON + S4;
  }
}

fn pane(u: &mut Ui, a: &mut App, w: usize, id: u64, r: Rect, cell: Cell, several: bool) {
  let t = u.t;
  let on = a.wins[w].pane() == id;
  let look = a.set.highlight;
  let Some(i) = a.panes.iter().position(|p| p.id == id) else { return };
  let left = a.panes[i].left;
  let screen = if left.is_some() { rect(r.x, r.y, r.w, (r.h - FOOT).max(cell.h * 2.0)) } else { r };
  let cells = cell.fits(screen);
  a.panes[i].resize(cells);
  if on {
    a.cells = cells;
  }
  u.c.fill(r, 0.0, Palette::of(t.dark).ground);
  u.hit(&format!("p{id}"), screen, act(Do::Pane(id)), Role::Still, a.panes[i].shell.name()).menu = Some(act(Do::PaneMenu(id)));
  let win = &a.wins[w];
  let find = win.find.as_ref().filter(|_| on);
  let link = win.link.as_ref().filter(|l| l.0 == id).map(|l| &l.1);
  let f = paint::frame(&a.panes[i], &t, &Extra { find: find.map_or("", |f| f.edit.text.as_str()), hit: find.and_then(|f| f.hit), link, highlight: look });
  let ready = on && win.front && win.over.is_none() && left.is_none() && !find.is_some_and(|f| f.typing);
  paint::draw(u.c, screen, &f, cell, &t, ready, u.m.caret_on);
  if several {
    let lit = u.spring(&format!("p{id}~on"), on as u8 as f32, QUICK).clamp(0.0, 1.0);
    u.c.outline(r.pad(0.5), 0.0, 1.0, t.accent.fade(0.35 * lit));
  }
  if f.history > 0 {
    let track = screen.right(BAR);
    let k = format!("bar{id}");
    let hot = u.hot(&k) || u.m.down.as_deref() == Some(&u.key(&k));
    let v = u.spring(&format!("{k}~v"), if hot { 1.0 } else if f.offset > 0 { 0.6 } else { 0.0 }, QUICK).clamp(0.0, 1.0);
    let at = thumb(track, cells.1, f.history, f.offset);
    u.c.fill(rect(at.r() - S8, at.y + S4, S4, (at.h - S8).max(S4)), 2.0, t.text.fade(0.45 * v));
    u.hit(&k, track, act(Do::Bar(id)), Role::Still, "");
  }
  if let Some(code) = left {
    let foot = rect(r.x, screen.b(), r.w, FOOT).pad2(S12, S8);
    let list = vec![(words("Close"), act(Do::ClosePane(id))), (words("Start again").kind(Kind::Main), act(Do::Again(id)))];
    let wide: f32 = list.iter().map(|x| u.button_width(&x.0) + S8).sum();
    u.text(&format!("The shell stopped with code {}", code as i32), foot.before(wide), BODY, t.soft);
    u.line_of_buttons(&format!("left{id}"), foot, true, list);
  }
  if !on {
    return;
  }
  if find.is_some() {
    finder(u, &a.wins[w], r);
  } else if let Some((items, pick)) = a.items(id).filter(|_| ready) {
    if let Some(at) = paint::cursor_at(screen, &f, cell) {
      suggestions(u, items, pick, at, r);
    }
  }
}

fn finder(u: &mut Ui, win: &Win, r: Rect) {
  let wide = 376.0f32.min(r.w - S16 - BAR);
  let up = u.spring_from("find~y", -S16, 0.0, SOFT);
  let at = rect(r.r() - BAR - S4 - wide, r.y + S8 + up, wide, BUTTON + S16);
  ground(u, "find-ground", at, ROUND);
  let inner = at.pad(S8);
  let none = win.find.as_ref().is_some_and(|f| f.none);
  let tail = (BUTTON + S4) * 3.0 + if none { 72.0 } else { 0.0 };
  u.field(Field::Term, inner.before(tail), "Find in this terminal", Some('\u{E721}'));
  if none {
    u.text("No match", rect(inner.r() - tail + S8, inner.y, 64.0, inner.h), SMALL, u.t.bad);
  }
  let mut x = inner.r() - BUTTON;
  for (k, glyph, name, d) in [("find-x", '\u{E711}', "Close (Esc)", Do::FindShut), ("find-next", '\u{E70D}', "Next match (Shift+Enter)", Do::FindNext(false)), ("find-back", '\u{E70E}', "Match above (Enter)", Do::FindNext(true))] {
    u.button(k, rect(x, inner.y, BUTTON, BUTTON), b(glyph, name).when(k == "find-x" || !none), act(d));
    x -= BUTTON + S4;
  }
}

fn suggestions(u: &mut Ui, items: &[Item], pick: Option<usize>, cursor: Rect, r: Rect) {
  let t = u.t;
  let from = pick.map_or(0, |p| (p + 1).saturating_sub(SHOWN)).min(items.len().saturating_sub(SHOWN));
  let list = &items[from..(from + SHOWN).min(items.len())];
  let text = list.iter().map(|i| u.width(&i.label, BODY)).fold(0.0, f32::max);
  let (wide, tall) = ((text + S32 + S24).clamp(200.0, 480.0).min(r.w - S16), list.len() as f32 * BUTTON + S8);
  let below = cursor.b() + S4 + tall <= r.b() - S4;
  if !below && cursor.y - S4 - tall < TITLE_BAR {
    return;
  }
  let v = u.spring_from("sug~o", 0.0, 1.0, QUICK).clamp(0.0, 1.0);
  let y = if below { cursor.b() + S4 - (1.0 - v) * S4 } else { cursor.y - S4 - tall + (1.0 - v) * S4 };
  let at = rect((cursor.x - S32).min(r.r() - wide - S8).max(r.x + S8), y, wide, tall);
  ground(u, "sug", at, ROUND);
  if let Some(p) = pick {
    let y = u.spring("sug~y", (p - from) as f32 * BUTTON, QUICK);
    u.c.fill(rect(at.x + S4, at.y + S4 + y, at.w - S8, BUTTON), S8, t.press);
  }
  for (n, i) in list.iter().enumerate() {
    let row = rect(at.x + S4, at.y + S4 + n as f32 * BUTTON, at.w - S8, BUTTON);
    let k = format!("sug{}", from + n);
    u.feel(&k, row, S8, true);
    let glyph = match i.kind {
      What::History => '\u{E81C}',
      What::Command => '\u{E756}',
      What::Sub => '\u{E8FD}',
      What::Flag => '\u{E7C1}',
      What::Folder => '\u{E8B7}',
      What::File => '\u{E8A5}',
    };
    u.icon(glyph, rect(row.x + S8, row.y, 16.0, row.h), 12.0, t.soft);
    u.text(&i.label, row.after(S32).before(S8), BODY, t.text);
    u.hit(&k, row, act(Do::Suggested(from + n)), Role::Item(pick == Some(from + n)), &i.label);
  }
}

fn note(u: &mut Ui, win: &Win, r: Rect) {
  let Some((text, _)) = win.note.as_ref().filter(|n| n.1.elapsed() < NOTE) else { return };
  let wide = (u.width(text, BODY) + S32 + 1.0).min(r.w - S32);
  let up = u.spring_from("note~y", S24, 0.0, SOFT);
  let at = rect(r.x + (r.w - wide) / 2.0, r.b() - S16 - ROW + up, wide, ROW);
  ground(u, "note", at, ROUND);
  u.text(text, at.pad2(S16, 0.0), BODY, u.t.text);
}

fn over(u: &mut Ui, a: &App, w: usize, all: Rect) {
  match a.wins[w].over.as_ref() {
    Some(Over::Menu { at, lines, pick }) => menu(u, all, *at, lines, *pick),
    Some(Over::Ask { title, more, yes, .. }) => {
      u.c.fill(all, 0.0, crate::theme::BLACK.fade(if u.t.dark { 0.45 } else { 0.25 }));
      u.hit("over-ground", all, act(Do::Shut), Role::Still, "");
      let r = dialog(u, all, 120.0);
      u.text(title, rect(r.x, r.y, r.w, 24.0), TITLE, u.t.text);
      u.text(more, rect(r.x, r.y + 28.0, r.w, 40.0), BODY.lines(2), u.t.soft);
      u.line_of_buttons("over-b", rect(r.x, r.b() - BUTTON, r.w, BUTTON), true, vec![(words("Cancel"), act(Do::Shut)), (words(yes).kind(Kind::Main), act(Do::Sure))]);
    }
    None => {}
  }
}

pub fn picked(lines: &[Entry], pick: usize) -> f32 {
  pick as f32 * BUTTON + lines.iter().take(pick + 1).filter(|l| l.gap).count() as f32 * LINE
}

fn menu(u: &mut Ui, all: Rect, at: (f32, f32), lines: &[Entry], pick: Option<usize>) {
  let t = u.t;
  let tall = lines.len() as f32 * BUTTON + lines.iter().filter(|l| l.gap).count() as f32 * LINE + S8;
  let (w, h) = (MENU.min(all.w - S16), tall.min(all.h - S16));
  let x = if at.0 + w > all.r() - S8 { (at.0 - w).max(S8) } else { at.0 };
  let y = at.1.min(all.b() - S8 - h).max(S8);
  let v = u.spring_from("menu~o", 0.0, 1.0, SOFT).clamp(0.0, 1.0);
  let r = rect(x, y - (1.0 - v) * S8, w, h);
  ground(u, "menu", r, ROUND);
  u.scroll("menu-list", rect(r.x + S4, r.y + S4, r.w - S8, r.h - S8), |u, r| {
    let mut y = r.y;
    for (i, l) in lines.iter().enumerate() {
      if l.gap {
        u.c.fill(rect(r.x + S8, y + 4.0, r.w - S16, 1.0), 0.0, t.line);
        y += LINE;
      }
      let row = rect(r.x, y, r.w, BUTTON);
      y += BUTTON;
      let k = format!("menu{i}");
      if pick == Some(i) {
        u.c.fill(row, S8, t.hover);
      }
      u.feel(&k, row, S8, !l.dim);
      let ink = if l.dim { t.text.fade(0.45) } else if l.danger { t.bad } else { t.text };
      let glyph = if l.on == Some(true) { '\u{E73E}' } else { l.icon };
      if glyph != ' ' {
        u.icon(glyph, rect(row.x + S8, row.y, 16.0, row.h), 13.0, ink);
      }
      let tail = if l.keys.is_empty() { S8 } else { u.width(l.keys, SMALL) + S16 };
      u.text(&l.name, row.after(S32 + S4).before(tail), BODY, ink);
      u.text(l.keys, row.right(tail - S8 + 1.0).shift(-S8, 0.0), SMALL.end(), t.quiet);
      let d = if l.dim { Act::None } else { act(l.act) };
      u.hit(&k, row, d, l.on.map_or(Role::Button, Role::Toggle), &l.name);
    }
    y - r.y
  });
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn the_thumb_follows_the_place() {
    let track = rect(0.0, 0.0, 12.0, 100.0);
    assert_eq!(thumb(track, 50, 50, 0).b(), 100.0);
    assert_eq!(thumb(track, 50, 50, 50).y, 0.0);
    assert_eq!(thumb(track, 50, 0, 0).h, 100.0);
  }
}
