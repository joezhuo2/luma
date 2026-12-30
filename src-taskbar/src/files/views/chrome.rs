use super::super::act::{tip, Cmd, Do, Field};
use super::super::app::{App, Shift};
use super::super::model::Tab;
use super::super::paths;
use super::super::place::Place;
use super::super::search::Ask as Find;
use super::{act, fit};
use crate::act::Act;
use crate::anim::{QUICK, SOFT};
use crate::geom::{rect, Rect};
use crate::ui::*;

const CAPTION: f32 = 44.0;
pub const KEEP: f32 = 76.0;

pub struct Strip<'s> {
  pub ids: Vec<u64>,
  pub names: Vec<String>,
  pub glyphs: Vec<char>,
  pub on: usize,
  pub carried: Option<f32>,
  pub dim: f32,
  pub keep: f32,
  pub shut: &'s str,
}

pub struct TabActs {
  pub go: Act,
  pub shut: Act,
  pub menu: Act,
}

pub fn caption(u: &mut Ui, r: Rect, max: bool, dim: f32, acts: [Act; 3]) {
  let t = u.t;
  let caption = rect(r.r() - CAPTION * 3.0 - S4, r.y, CAPTION * 3.0 + S4, r.h);
  let marks = [("cap-min", '\u{E921}', "Minimize"), ("cap-max", if max { '\u{E923}' } else { '\u{E922}' }, if max { "Restore" } else { "Maximize" }), ("cap-close", '\u{E8BB}', "Close")];
  let was = std::mem::replace(&mut u.alive, true);
  for (i, ((k, glyph, name), d)) in marks.into_iter().zip(acts).enumerate() {
    let cell = rect(caption.x + i as f32 * CAPTION, r.y, if i == 2 { CAPTION + S4 } else { CAPTION }, r.h);
    let at = rect(cell.x + S4, r.y + S8, 36.0, BUTTON);
    let hot = u.hot(k);
    u.feel(k, at, ROUND, true);
    let ink = if hot && i == 2 { t.bad } else { t.text.fade(0.88 * dim) };
    u.icon(glyph, at, 10.0, ink);
    u.hit(k, cell, d, Role::Button, name).tip = k != "cap-max";
  }
  u.alive = was;
}

pub fn strip(u: &mut Ui, r: Rect, s: &Strip, acts: impl Fn(usize) -> TabActs) -> f32 {
  let on = s.on;
  let (each, all, first) = slots(r.w, s.names.len(), on, s.keep);
  let strip = rect(S8, r.y, all, r.h);
  let mut later = None;
  for (i, name) in s.names.iter().enumerate() {
    let k = format!("tab{}", s.ids[i]);
    let place = u.spring(&format!("{k}~x"), i as f32 * each - first, SOFT);
    let open = u.spring_from(&format!("{k}~w"), 0.0, 1.0, SOFT).clamp(0.0, 1.0);
    let mut at = rect(S8 + place, r.y + S8, (each - S4) * open, BUTTON);
    if let Some(x) = s.carried.filter(|_| i == on) {
      at.x = x.clamp(S8, (strip.r() - at.w).max(S8));
      later = Some((k.clone(), at));
    }
    if at.r() < strip.x || at.x > strip.r() {
      continue;
    }
    let paint = |u: &mut Ui| tab(u, &k, at, name, i, s.glyphs[i], s, acts(i));
    if i != on || s.carried.is_none() {
      paint(u);
    }
  }
  if let Some((k, at)) = later {
    u.c.fill(at, ROUND, u.t.popup);
    tab(u, &k, at, &s.names[on], on, s.glyphs[on], s, acts(on));
  }
  strip.r() + S4
}

pub fn title(u: &mut Ui, a: &mut App, w: usize, r: Rect) {
  let win = &a.wins[w];
  let dim = if win.front { 1.0 } else { 0.6 };
  caption(u, r, win.max, dim, [act(Do::Minimize), act(Do::Maximize), act(Do::Close)]);
  let mut tabs: Vec<&Tab> = win.book.tabs.iter().collect();
  let coming = win.incoming.and_then(|c| Some((c, a.wins.iter().flat_map(|x| &x.book.tabs).find(|t| t.id == c.tab)?)));
  let on = coming.map_or(win.book.on, |c| c.0.at.min(tabs.len()));
  if let Some((_, t)) = coming {
    tabs.insert(on, t);
  }
  let s = Strip {
    ids: tabs.iter().map(|t| t.id).collect(),
    names: tabs.iter().map(|t| t.name()).collect(),
    glyphs: tabs.iter().enumerate().map(|(i, t)| if t.panes.len() > 1 { '\u{E90C}' } else { t.panes[0].place.glyph(i == on) }).collect(),
    on,
    carried: if let Some(Shift::Tab(x)) = win.shift { Some(x) } else { coming.map(|c| c.0.x) },
    dim,
    keep: KEEP,
    shut: &tip(Cmd::CloseTab),
  };
  let to = |i: usize, d: fn(usize) -> Do| if coming.is_some() && i == on { Act::None } else { act(d(i - (coming.is_some() && i > on) as usize)) };
  let x = strip(u, r, &s, |i| TabActs { go: to(i, Do::Tab), shut: to(i, Do::CloseTab), menu: to(i, Do::TabMenu) });
  u.button("tab-new", rect(x, r.y + S8, BUTTON, BUTTON), b('\u{E710}', &tip(Cmd::NewTab)), act(Do::Run(Cmd::NewTab)));
  u.button("tab-sets", rect(x + BUTTON + S4, r.y + S8, BUTTON, BUTTON), b('\u{E70D}', "Saved tabs"), act(Do::Sets));
}

fn slots(wide: f32, n: usize, on: usize, keep: f32) -> (f32, f32, f32) {
  let room = wide - CAPTION * 3.0 - S4 - S8 - keep - S16;
  let each = (room / n.max(1) as f32).clamp(40.0, 220.0);
  let all = (each * n as f32).min(room.max(0.0));
  (each, all, ((on + 1) as f32 * each - all).max(0.0))
}

pub fn slot_at(x: f32, wide: f32, n: usize, on: usize, keep: f32) -> usize {
  let (each, _, first) = slots(wide, n, on, keep);
  ((x - S8 + first) / each).round().clamp(0.0, n.saturating_sub(1) as f32) as usize
}

pub fn land(x: f32, grab: f32, wide: f32, n: usize, on: usize) -> (f32, usize) {
  let x = x - grab.min(slots(wide, n + 1, on, KEEP).0 - S4);
  (x, slot_at(x, wide, n + 1, on, KEEP))
}

#[test]
fn a_tab_from_another_window_lands_anywhere_in_the_strip() {
  let at = |x: f32| land(x, 30.0, 1080.0, 2, 0).1;
  assert_eq!([at(0.0), at(140.0), at(160.0), at(400.0), at(2000.0)], [0, 0, 1, 2, 2]);
  assert_eq!(land(300.0, 200.0, 420.0, 5, 0).0, 264.0);
}

#[test]
fn a_dragged_tab_takes_the_nearest_place() {
  let at = |x: f32| slot_at(x, 1080.0, 3, 1, KEEP);
  assert_eq!([at(-50.0), at(8.0), at(110.0), at(130.0), at(228.0), at(400.0), at(2000.0)], [0, 0, 0, 1, 1, 2, 2]);
}

fn tab(u: &mut Ui, k: &str, at: Rect, name: &str, i: usize, glyph: char, s: &Strip, acts: TabActs) {
  let t = u.t;
  let (on, dim) = (i == s.on, s.dim);
  let shut = format!("{k}-x");
  let lit = u.spring(&format!("{k}~on"), on as u8 as f32, QUICK).clamp(0.0, 1.0);
  u.c.fill(at, ROUND, t.press.fade(lit));
  let hot = u.hot(k) || u.hot(&shut);
  u.feel(k, at, ROUND, !on);
  let h = u.hit(k, at, acts.go, Role::Tab(on), name);
  (h.middle, h.menu) = (Some(acts.shut.clone()), Some(acts.menu));
  let ink = t.soft.toward(t.text, lit).fade(dim);
  let wide = at.w >= 72.0;
  let tail = if wide && (on || hot) { 28.0 } else { S8 };
  if at.w > 40.0 {
    u.icon(glyph, rect(at.x + S12, at.y, 14.0, at.h), 13.0, ink);
    u.text(name, rect(at.x + 34.0, at.y, at.w - 34.0 - tail, at.h), if on { STRONG } else { BODY }, ink);
  } else {
    u.icon(glyph, at, 13.0, ink);
  }
  if wide && (on || hot) {
    let x = rect(at.r() - 28.0, at.y + S4, 24.0, 24.0);
    u.feel(&shut, x, S8, true);
    u.icon('\u{E711}', x, 9.0, ink);
    u.hit(&shut, x, acts.shut, Role::Button, s.shut).tip = true;
  }
}

pub fn tools(u: &mut Ui, a: &mut App, w: usize, r: Rect) {
  let win = &a.wins[w];
  let p = win.book.pane();
  let y = r.y + S8;
  let mut x = r.x + S8;
  for (k, c, glyph, on) in [("back", Cmd::Back, '\u{E72B}', !p.back.is_empty()), ("forward", Cmd::Forward, '\u{E72A}', !p.next.is_empty()), ("up", Cmd::Up, '\u{E74A}', p.place.up().is_some())] {
    u.button(k, rect(x, y, BUTTON, BUTTON), b(glyph, &tip(c)).when(on), act(Do::Run(c)));
    x += BUTTON + S4;
  }
  x += S4;
  let split = win.book.tab().panes.len() > 1;
  let peek = a.peek_shown(w);
  let searching = win.typing == Some(Field::Search) || matches!(p.place, Place::Search(_));
  let find = if matches!(p.place, Place::Bin | Place::Archive { .. } | Place::Tag { .. }) { Cmd::Filter } else { Cmd::Find };
  let right = [("search", '\u{E721}', tip(find), Do::Run(find)), ("filter", '\u{E71C}', tip(Cmd::Filter), Do::Run(Cmd::Filter)), ("peek", '\u{E8FF}', if peek { "Hide the preview pane (Alt+P)".into() } else { tip(Cmd::PeekPane) }, Do::Run(Cmd::PeekPane)), ("jump", '\u{E945}', tip(Cmd::Jump), Do::Run(Cmd::Jump)), ("split", '\u{E90C}', if split { "Close the other side (Ctrl+\\)".into() } else { tip(Cmd::Split) }, Do::Run(Cmd::Split)), ("views", '\u{E8CB}', "View and sort".into(), Do::Views)];
  let mut end = r.r() - S8;
  let filtered = p.sift.is_some();
  let hide = |k: &str| matches!(k, "jump" | "peek") && r.w < 560.0 || k == "search" && (searching || p.place == Place::Bin);
  for (k, glyph, name, d) in right.into_iter().rev().filter(|x| !hide(x.0)) {
    end -= BUTTON;
    let own = k == "peek";
    let lit = if own { u.spring("peek~on", peek as u8 as f32, QUICK).clamp(0.0, 1.0) } else { 0.0 };
    u.c.fill(rect(end, y, BUTTON, BUTTON), BUTTON / 2.0, u.t.press.fade(lit));
    u.button(k, rect(end, y, BUTTON, BUTTON), b(glyph, &name).kind(if k == "filter" && filtered { Kind::Soft } else { Kind::Plain }), act(d));
    if own {
      u.m.hits.last_mut().unwrap().role = Role::Toggle(peek);
    }
    end -= S4;
  }
  let room = rect(x, y, (end - S4 - x).max(0.0), BUTTON);
  if searching { search(u, a, w, room) } else { address(u, a, w, room) }
}

fn search(u: &mut Ui, a: &App, w: usize, r: Rect) {
  let win = &a.wins[w];
  let from = Place::of(win.book.pane().place.folder().into()).name();
  let (field, shut) = (r.before(BUTTON + S4), r.right(BUTTON));
  let hint = if win.everywhere { "Search every drive".to_string() } else { format!("Search in {from}") };
  if win.typing == Some(Field::Search) {
    u.field(crate::act::Field::Files(Field::Search), field, &hint, Some('\u{E721}'));
  } else {
    let text = if let Place::Search(s) = &win.book.pane().place { s.text.clone() } else { String::new() };
    super::strips::still_field(u, "search-field", field, '\u{E721}', &text, "Search by name", act(Do::Run(Cmd::Find)));
  }
  u.button("search-x", shut, b('\u{E711}', "Close the search (Esc)"), act(Do::Search(Find::Shut)));
}

fn address(u: &mut Ui, a: &mut App, w: usize, r: Rect) {
  let t = u.t;
  let win = &a.wins[w];
  if win.typing == Some(Field::Address) {
    u.field(crate::act::Field::Files(Field::Address), r, "Type a folder, or a program to run here", None);
    return suggestions(u, a, w, r);
  }
  u.c.fill(r, ROUND, t.field);
  u.hit("address", r, act(Do::Run(Cmd::Address)), Role::Button, "Address. Press to type");
  let parts = win.book.pane().place.parts();
  let widths: Vec<f32> = parts.iter().map(|p| fit(u, &p.0, STRONG, 200.0) + S16).collect();
  let room = r.w - S16 - 40.0;
  let mut from = 0;
  let sum = |from: usize| widths[from..].iter().sum::<f32>() + (widths.len() - from) as f32 * 14.0;
  while from + 1 < parts.len() && sum(from) > room - if from > 0 { 36.0 } else { 0.0 } {
    from += 1;
  }
  let mut x = r.x + S4;
  let sep = |u: &mut Ui, x: &mut f32| {
    u.icon('\u{E76C}', rect(*x, r.y, 14.0, r.h), 8.0, t.quiet);
    *x += 14.0;
  };
  if from > 0 {
    let at = rect(x, r.y + S4, 22.0, r.h - S8);
    u.feel("crumb-more", at, S8, true);
    u.icon('\u{E712}', at, 12.0, t.soft);
    u.hit("crumb-more", at, act(Do::Go(parts[from - 1].1.clone())), Role::Button, &format!("Up to {}", parts[from - 1].0)).tip = true;
    x += 22.0;
    sep(u, &mut x);
  }
  for (i, (name, path)) in parts.iter().enumerate().skip(from) {
    let last = i + 1 == parts.len();
    let k = format!("crumb{i}");
    let at = rect(x, r.y + S4, widths[i].min(r.r() - S8 - x), r.h - S8);
    if at.w < 12.0 {
      break;
    }
    u.feel(&k, at, S8, true);
    u.text(name, at.pad2(S8, 0.0), if last { STRONG } else { BODY }, if last { t.text } else { t.soft });
    u.hit(&k, at, act(Do::Go(path.clone())), Role::Button, &format!("Go to {name}")).middle = Some(act(Do::GoNew(path.clone())));
    x += widths[i];
    if !last {
      sep(u, &mut x);
    }
  }
}

fn suggestions(u: &mut Ui, a: &mut App, w: usize, r: Rect) {
  let found = &a.wins[w].found;
  if found.list.is_empty() {
    return;
  }
  let t = u.t;
  let at = rect(r.x, r.b() + S4, r.w, found.list.len() as f32 * BUTTON + S8);
  u.c.shadow(at, ROUND, 16.0, 0.35);
  u.c.fill(at, ROUND, t.popup);
  u.c.outline(at, ROUND, 1.0, t.line);
  u.hit("suggest", at, Act::None, Role::Still, "");
  for (i, p) in found.list.iter().enumerate() {
    let k = format!("suggest{i}");
    let row = rect(at.x + S4, at.y + S4 + i as f32 * BUTTON, at.w - S8, BUTTON);
    if found.pick == Some(i) {
      u.c.fill(row, S8, t.press);
    }
    u.feel(&k, row, S8, true);
    u.icon(super::folder_glyph(false), rect(row.x + S8, row.y, 16.0, row.h), 14.0, t.soft);
    u.text(&paths::name(p), row.after(S32).before(S8), BODY, t.text);
    u.hit(&k, row, act(Do::Suggest(i)), Role::Item(found.pick == Some(i)), &p.to_string_lossy());
  }
}
