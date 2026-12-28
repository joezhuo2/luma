use super::super::act::Do;
use super::super::app::{App, Shift};
use super::super::drives::{Drive, Kind};
use super::super::{bin, paths};
use super::super::store;
use super::{act, Act};
use crate::geom::{rect, Rect};
use crate::ui::*;
use std::path::{Path, PathBuf};

const DRIVE: f32 = 44.0;
const RECENT: usize = 5;
const DEEPEST: usize = 12;
const EDGE: f32 = 10.0;

struct Item<'s> {
  key: String,
  name: &'s str,
  icon: char,
  path: PathBuf,
  deep: usize,
  pinned: bool,
  tree: bool,
}

fn row(u: &mut Ui, a: &App, w: usize, x: f32, y: &mut f32, wide: f32, i: Item) {
  let t = u.t;
  let r = rect(x, *y, wide, BUTTON);
  *y += BUTTON;
  let open = a.wins[w].open.contains(&store::key(&i.path));
  if u.visible(r.y, r.h) {
    let here = a.wins[w].book.pane().place.is(&i.path);
    if here {
      u.c.fill(r, S8, t.press);
    }
    let k = &i.key;
    u.feel(k, r, S8, true);
    let left = r.x + S4 + i.deep as f32 * S12;
    let h = u.hit(k, r, act(Do::Go(i.path.clone())), Role::Item(here), i.name);
    (h.middle, h.menu) = (Some(act(Do::GoNew(i.path.clone()))), Some(act(Do::SideMenu(i.path.clone(), i.pinned))));
    if i.tree {
      let f = format!("{k}-fold");
      let at = rect(left, r.y + S4, 20.0, 24.0);
      u.feel(&f, at, 6.0, true);
      u.icon(if open { '\u{E70D}' } else { '\u{E76C}' }, at, 8.0, t.quiet);
      u.hit(&f, at, act(Do::Unfold(i.path.clone())), Role::Button, if open { "Hide the folders inside" } else { "Show the folders inside" }).tip = true;
    }
    let inner = r.after(left - r.x + 22.0).before(S8);
    u.icon(i.icon, inner.left(16.0), 14.0, if here { t.text } else { t.soft });
    u.text(i.name, inner.after(24.0), if here { STRONG } else { BODY }, t.text.fade(if here { 1.0 } else { 0.88 }));
  }
  if i.tree && open {
    kids(u, a, w, x, y, wide, &i.path, i.deep + 1);
  }
}

#[allow(clippy::too_many_arguments)]
fn kids(u: &mut Ui, a: &App, w: usize, x: f32, y: &mut f32, wide: f32, of: &Path, deep: usize) {
  let k = store::key(of);
  let Some(names) = a.kids.get(&k) else {
    u.text("Looking", rect(x + S32 + deep as f32 * S12, *y, wide - S32, BUTTON), SMALL, u.t.quiet);
    *y += BUTTON;
    return;
  };
  if names.is_empty() {
    u.text("No folders inside", rect(x + S32 + deep as f32 * S12, *y, wide - S32, BUTTON), SMALL, u.t.quiet);
    *y += BUTTON;
  }
  for n in names {
    let path = of.join(n);
    row(u, a, w, x, y, wide, Item { key: format!("in:{}", path.display()), name: n, icon: super::folder_glyph(false), path, deep: deep.min(DEEPEST), pinned: false, tree: true });
  }
}

pub fn heading(u: &Ui, x: f32, y: &mut f32, wide: f32, s: &str) {
  if *y > 100.0 || s != "Pinned" {
    *y += S12;
  }
  u.heading(s, rect(x + S8, *y, wide - S16, 24.0));
  *y += 24.0;
}

fn drive(u: &mut Ui, a: &App, w: usize, x: f32, y: &mut f32, wide: f32, d: &Drive) {
  let t = u.t;
  let path = PathBuf::from(&d.root);
  let r = rect(x, *y, wide, DRIVE);
  *y += DRIVE;
  let open = a.wins[w].open.contains(&store::key(&path));
  let here = a.wins[w].book.pane().place.is(&path);
  let k = format!("drive:{}", d.root);
  if here {
    u.c.fill(r, S8, t.press);
  }
  u.feel(&k, r, S8, true);
  let letter = d.root.trim_end_matches('\\');
  let name = format!("{} ({letter})", d.name);
  let free = if d.all > 0 { format!("{} free of {}", bytes(d.free), bytes(d.all)) } else { "Empty or not connected".into() };
  let h = u.hit(&k, r, act(Do::Go(path.clone())), Role::Item(here), &format!("{name}, {free}"));
  (h.middle, h.menu, h.tip) = (Some(act(Do::GoNew(path.clone()))), Some(act(Do::SideMenu(path.clone(), false))), true);
  let f = format!("{k}-fold");
  let at = rect(r.x + S4, r.y + S4, 20.0, 24.0);
  u.feel(&f, at, 6.0, true);
  u.icon(if open { '\u{E70D}' } else { '\u{E76C}' }, at, 8.0, t.quiet);
  u.hit(&f, at, act(Do::Unfold(path.clone())), Role::Button, if open { "Hide the folders inside" } else { "Show the folders inside" }).tip = true;
  let out = matches!(d.kind, Kind::Usb | Kind::Disc);
  let inner = rect(r.x + 26.0, r.y + S4, r.w - 26.0 - if out { 36.0 } else { S8 }, 24.0);
  let glyph = match d.kind {
    Kind::Fixed => '\u{EDA2}',
    Kind::Usb => '\u{E88E}',
    Kind::Net => '\u{E968}',
    Kind::Disc => '\u{E958}',
  };
  u.icon(glyph, inner.left(16.0), 14.0, t.soft);
  u.text(&name, inner.after(24.0), if here { STRONG } else { BODY }, t.text.fade(if here { 1.0 } else { 0.88 }));
  if d.all > 0 {
    let used = 1.0 - d.free as f32 / d.all as f32;
    u.meter(&k, rect(inner.x + 24.0, r.y + 32.0, inner.w - 24.0, S4), used, if used > 0.9 { t.bad } else { t.soft });
  }
  if out {
    let at = rect(r.r() - S32, r.y + 6.0, BUTTON, BUTTON).pad(S4);
    let e = format!("{k}-eject");
    u.feel(&e, at, S8, true);
    u.icon('\u{F847}', at, 12.0, t.soft);
    u.hit(&e, at, act(Do::Eject(d.root.clone())), Role::Button, &format!("Eject {name}")).tip = true;
  }
  if open {
    kids(u, a, w, x, y, wide, &path, 1);
  }
}

pub fn pin_spot(pins: &[PathBuf], hit: Option<&Hit>, y: f32) -> Option<usize> {
  let Some((h, Act::Files(Do::Go(p)))) = hit.map(|h| (h, &h.act)) else { return Some(pins.len()) };
  let k = h.key.strip_prefix("w/pin:")?;
  let below = y >= h.at.b() - EDGE;
  if !below && y >= h.at.y + EDGE {
    return None;
  }
  Some(match pins.iter().position(|x| paths::same(x, p)) {
    Some(i) => i + below as usize,
    None if k == "bin" => pins.len(),
    None => 0,
  })
}

pub fn gap_key(i: usize) -> String {
  format!("pin-gap{i}")
}

fn gap(u: &mut Ui, a: &App, w: usize, x: f32, y: &mut f32, wide: f32, i: usize, gaps: &mut Vec<(usize, f32)>) {
  let new = a.wins[w].pinning.as_ref().filter(|p| p.at == i);
  let part = u.spring(&gap_key(i), new.is_some() as u8 as f32, crate::anim::QUICK).clamp(0.0, 1.0);
  if part < 0.01 {
    return;
  }
  let r = rect(x, *y, wide, BUTTON);
  *y += BUTTON * part;
  if let Some(p) = new {
    let t = u.t;
    u.c.fill(rect(r.x, r.y, r.w, BUTTON * part), S8, t.press.fade(part));
    let inner = r.after(S4 + 22.0).before(S8);
    u.icon('\u{E718}', inner.left(16.0), 14.0, t.soft.fade(part));
    u.text(&p.name, inner.after(24.0), BODY, t.text.fade(part));
  }
  gaps.push((u.m.hits.len(), BUTTON * part));
}

pub fn draw(u: &mut Ui, a: &mut App, w: usize, r: Rect) {
  let a = &*a;
  u.scroll("side", rect(r.x + S8, r.y, r.w - S16, r.h), |u, r| {
    let (x, wide, mut y) = (r.x, r.w, r.y);
    let off = |p: &Path| a.state.off.iter().any(|o| paths::same(o, p));
    let mut gaps = vec![];
    heading(u, x, &mut y, wide, "Pinned");
    let home = paths::home();
    row(u, a, w, x, &mut y, wide, Item { key: "pin:home".into(), name: "Home", icon: '\u{E80F}', path: home.clone(), deep: 0, pinned: true, tree: true });
    for k in a.known.iter().filter(|k| !off(&k.path)) {
      row(u, a, w, x, &mut y, wide, Item { key: format!("pin:{}", k.path.display()), name: &k.name, icon: k.icon, path: k.path.clone(), deep: 0, pinned: true, tree: true });
    }
    for (i, p) in a.state.pins.iter().enumerate() {
      gap(u, a, w, x, &mut y, wide, i, &mut gaps);
      row(u, a, w, x, &mut y, wide, Item { key: format!("pin:{}", p.display()), name: &paths::name(p), icon: super::folder_glyph(false), path: p.clone(), deep: 0, pinned: true, tree: true });
    }
    gap(u, a, w, x, &mut y, wide, a.state.pins.len(), &mut gaps);
    row(u, a, w, x, &mut y, wide, Item { key: "pin:bin".into(), name: "Recycle Bin", icon: '\u{E74D}', path: bin::MARKER.into(), deep: 0, pinned: false, tree: false });
    if !a.clouds.is_empty() {
      heading(u, x, &mut y, wide, "Cloud");
      for k in &a.clouds {
        row(u, a, w, x, &mut y, wide, Item { key: format!("cloud:{}", k.path.display()), name: &k.name, icon: k.icon, path: k.path.clone(), deep: 0, pinned: false, tree: true });
      }
    }
    if !a.drives.is_empty() {
      heading(u, x, &mut y, wide, "Drives");
      a.drives.iter().for_each(|d| drive(u, a, w, x, &mut y, wide, d));
    }
    if !a.linux.is_empty() {
      heading(u, x, &mut y, wide, "Linux");
      for k in &a.linux {
        row(u, a, w, x, &mut y, wide, Item { key: format!("linux:{}", k.path.display()), name: &k.name, icon: k.icon, path: k.path.clone(), deep: 0, pinned: false, tree: true });
      }
    }
    super::marks::tags(u, a, w, x, &mut y, wide);
    let above = |p: &Path| paths::same(p, &home) || a.state.pins.iter().chain(a.known.iter().chain(&a.clouds).map(|k| &k.path)).any(|o| paths::same(o, p));
    let recent: Vec<_> = a.state.recent.iter().filter(|p| !above(p)).take(RECENT).collect();
    if !recent.is_empty() {
      heading(u, x, &mut y, wide, "Recent");
      for p in recent {
        row(u, a, w, x, &mut y, wide, Item { key: format!("recent:{}", p.display()), name: &paths::name(p), icon: '\u{E823}', path: p.clone(), deep: 0, pinned: false, tree: false });
      }
    }
    for (from, tall) in gaps {
      u.m.hits[from..].iter_mut().for_each(|h| h.at.y -= tall);
    }
    y - r.y + S16
  });
  let edge = rect(r.r() - S4, r.y, S8, r.h);
  let lit = u.spring("side-edge~l", (u.hot("side-edge") || a.wins[w].shift == Some(Shift::Side)) as u8 as f32, crate::anim::QUICK);
  u.c.fill(rect(r.r() - 1.0, r.y + S8, 2.0, r.h - S16), 1.0, u.t.press.fade(lit));
  u.hit("side-edge", edge, act(Do::Grab(Shift::Side)), Role::Still, "");
}
