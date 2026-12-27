use super::super::act::{Cmd, Do};
use super::super::app::App;
use super::super::git::Mark;
use super::super::model::Pane;
use super::super::place::Place;
use super::super::{archive, paths, tags};
use super::{act, folder_glyph};
use crate::canvas::{Align, Font};
use crate::geom::{rect, Rect};
use crate::ui::*;
use std::path::Path;

pub const INSIDE: f32 = 40.0;

pub fn inside(u: &mut Ui, p: &Pane, file: &Path, r: Rect) {
  let t = u.t;
  let at = rect(r.x + S8, r.y + S4, r.w - S16, INSIDE - S8);
  u.c.fill(at, ROUND, t.tile);
  let kind = archive::kind(&paths::name(file)).unwrap_or("zip").to_uppercase();
  let locked = archive::is_locked(file);
  let (label, d) = if locked { ("Open with another app", Do::Other(file.into())) } else { ("Extract all", Do::ExtractAll) };
  let s = words(label).kind(Kind::Plain);
  let wide = u.button_width(&s);
  let room = at.w > wide + 160.0;
  let text = at.after(S32 + S4).before(if room { wide + S8 } else { S8 });
  u.icon(if locked { '\u{E72E}' } else { '\u{F012}' }, rect(at.x + S12, at.y, 16.0, at.h), 14.0, t.soft);
  let long = if locked { format!("This {kind} has a password, so its files can't be opened here") } else { format!("Inside a {kind}. Files open as copies and can't be changed here") };
  let short = if locked { "Has a password" } else { "Read-only" };
  let say = if u.width(&long, SMALL) <= text.w { long.as_str() } else { short };
  u.text(say, text, SMALL, t.soft);
  u.hit(&format!("inside{}", p.id), text, crate::act::Act::None, Role::Still, &long);
  if room {
    u.button(&format!("extract{}", p.id), at.right(wide), s, act(d));
  }
}

pub fn failed(p: &Pane) -> Vec<(Spec<'static>, crate::act::Act)> {
  let mut list = vec![(words("Try again"), act(Do::Run(Cmd::Refresh)))];
  match p.place.archive() {
    Some(f) => list.insert(0, (words("Open with another app").kind(Kind::Main), act(Do::Other(f.into())))),
    None if super::super::app::no_access(p) => list.insert(0, (words("Open as administrator").kind(Kind::Main), act(Do::LookAsAdmin(p.id)))),
    None => {}
  }
  list
}

pub const DOT: f32 = 14.0;
const SHOWN: usize = 3;
const GIT: f32 = 14.0;
const GIT_LETTER: Font = Font { size: 12.0, weight: 600, align: Align::Middle, lines: 1, icon: false, mono: false };
const LETTER: Font = Font { size: 9.0, weight: 700, align: Align::Middle, lines: 1, icon: false, mono: false };

pub fn dot(u: &mut Ui, id: u32, name: &str, r: Rect) {
  let at = r.boxed(DOT, DOT);
  let (ground, ink) = tags::ink(id);
  u.c.fill(at, DOT / 2.0, ground);
  if u.t.high_contrast {
    u.c.outline(at, DOT / 2.0, 1.0, u.t.text);
  }
  let first: String = name.trim().chars().take(1).flat_map(char::to_uppercase).take(1).collect();
  u.text(&first, at, LETTER, ink);
}

pub fn dots(u: &mut Ui, a: &App, own: &[u32], r: Rect) -> f32 {
  if own.is_empty() || r.w < 80.0 {
    return 0.0;
  }
  let shown = own.len().min(SHOWN);
  let more = if own.len() > shown { format!("+{}", own.len() - shown) } else { String::new() };
  let tail = if more.is_empty() { 0.0 } else { u.width(&more, SMALL) + S4 };
  let wide = shown as f32 * (DOT + 2.0) + tail;
  let mut x = r.r() - wide;
  for id in &own[..shown] {
    dot(u, *id, a.tags.name(*id), rect(x, r.y, DOT, r.h));
    x += DOT + 2.0;
  }
  u.text(&more, rect(x + 2.0, r.y, tail + 1.0, r.h), SMALL, u.t.soft);
  wide + S4
}

pub fn beside(u: &mut Ui, a: &App, own: &[u32], git: Option<Mark>, r: Rect) -> f32 {
  let Some(m) = git.filter(|_| r.w >= 80.0) else { return dots(u, a, own, r) };
  let t = u.t;
  let ink = match m {
    Mark::Ignored => t.quiet,
    Mark::New | Mark::Added => t.good,
    Mark::Modified => t.warn,
    Mark::Conflict => t.bad,
  };
  u.text(m.letter(), r.right(GIT), GIT_LETTER, if t.high_contrast { t.text } else { ink });
  GIT + S4 + dots(u, a, own, r.before(GIT + S4))
}

pub fn branch(u: &mut Ui, p: &Pane, r: Rect) -> f32 {
  let Some(s) = &p.git.state else { return 0.0 };
  let t = u.t;
  let picked = if p.picked.len() == 1 { p.picked.all().next().filter(|i| (*i as usize) < p.list.len()) } else { None };
  let about = picked.and_then(|i| Some(s.of(&p.list.name(i as usize))?.words(p.list.all[i as usize].folder())));
  let mut label = s.branch.clone();
  for (n, way) in [(s.ahead, '\u{2191}'), (s.behind, '\u{2193}')] {
    if n > 0 {
      label += &format!(" {way}{n}");
    }
  }
  let wide = super::fit(u, &label, SMALL, (r.w * 0.5).min(220.0)) + 22.0 + S16;
  let at = r.right(wide).boxed(wide, 24.0);
  u.feel("branch", at, S8, true);
  let inner = at.pad2(S8, 0.0);
  let ink = if s.why.is_some() { t.quiet } else { t.soft };
  fork(u, inner.left(14.0), ink);
  u.text(&label, inner.after(20.0), SMALL, ink);
  u.hit("branch", at, crate::act::Act::None, Role::Still, &s.words()).tip = true;
  let say = about.or(s.why.map(|_| "Changes are not shown")).unwrap_or("");
  let more = super::fit(u, say, SMALL, (r.w - wide - S16) * 0.6);
  if !say.is_empty() && more > 60.0 {
    u.text(say, r.before(wide + S8).right(more), SMALL, t.soft);
    return wide + more + S24;
  }
  wide + S8
}

fn fork(u: &mut Ui, r: Rect, ink: crate::theme::Color) {
  let m = r.boxed(12.0, 12.0);
  u.c.fill(rect(m.x + 2.0, m.y + 3.0, 1.5, 7.0), 0.0, ink);
  u.c.fill(rect(m.x + 9.0, m.y + 4.0, 1.5, 3.0), 0.0, ink);
  u.c.fill(rect(m.x + 3.0, m.y + 6.0, 7.5, 1.5), 0.0, ink);
  for (x, y) in [(2.75, 2.0), (2.75, 10.0), (9.75, 2.0)] {
    u.c.dot((m.x + x, m.y + y), 2.0, ink);
  }
}

pub fn about(a: &App, p: &Pane, i: u32, own: &[u32], git: Option<Mark>, mut name: String) -> String {
  if let Some(g) = git {
    name = format!("{name}, {}", g.words(p.list.all[i as usize].folder()).to_lowercase().replace(" git", " Git"));
  }
  if let Some(h) = p.list.from(i as usize) {
    name = format!("{name}, in {}", h.display());
  }
  if !own.is_empty() {
    name = format!("{name}, tagged {}", own.iter().map(|t| a.tags.name(*t)).collect::<Vec<_>>().join(" and "));
  }
  name
}

pub fn nothing(p: &Pane) -> (char, &'static str, String) {
  match &p.place {
    Place::Search(s) => ('\u{E721}', "Nothing found", if s.all { "Try fewer or other letters. Only names are searched, not what is inside files" } else { "Try fewer or other letters, or search everywhere" }.into()),
    Place::Bin => ('\u{E74D}', "The Recycle Bin is empty", "Deleted files wait here until you restore them or empty it".into()),
    _ if p.list.len() > 0 => (folder_glyph(true), "Only hidden items", "Everything here is hidden. Press Ctrl+H to show it".into()),
    Place::Folder(_) => (folder_glyph(true), "This folder is empty", "Drop files here, or press Ctrl+Shift+N to make a folder".into()),
    Place::Archive { .. } => (folder_glyph(true), "This folder is empty", "Nothing is stored at this place in the archive".into()),
    Place::Tag { .. } if p.list.gone > 0 => ('\u{E8EC}', "The tagged items are not there now", "They were moved outside Luna Files, deleted, or are on a drive that is not connected".into()),
    Place::Tag { name, .. } => ('\u{E8EC}', "Nothing has this tag yet", format!("Select files and press Ctrl+G, or drop them on {name} in the sidebar")),
  }
}

pub fn tags(u: &mut Ui, a: &App, w: usize, x: f32, y: &mut f32, wide: f32) {
  let t = u.t;
  super::side::heading(u, x, y, wide, "Tags");
  for id in a.tags.ids() {
    let r = rect(x, *y, wide, BUTTON);
    *y += BUTTON;
    if !u.visible(r.y, r.h) {
      continue;
    }
    let place = Place::tag(id, a.tags.name(id));
    let to = place.folder().to_path_buf();
    let here = a.wins[w].book.pane().place.is(&to);
    if here {
      u.c.fill(r, S8, t.press);
    }
    let k = format!("tag:{id}");
    u.feel(&k, r, S8, true);
    let n = a.tags.count(id);
    let name = place.name();
    let h = u.hit(&k, r, act(Do::Go(to.clone())), Role::Item(here), &format!("Tag {name}, {}", super::super::app::items(n)));
    (h.middle, h.menu) = (Some(act(Do::GoNew(to))), Some(act(Do::TagMenu(id))));
    let inner = r.after(26.0).before(S8);
    dot(u, id, &name, inner.left(16.0));
    let many = if n > 0 { super::super::app::thousands(n) } else { String::new() };
    let tail = u.width(&many, SMALL) + S8;
    u.text(&name, inner.after(24.0).before(tail), if here { STRONG } else { BODY }, t.text.fade(if here { 1.0 } else { 0.88 }));
    u.text(&many, inner.right(tail), SMALL.end(), t.quiet);
  }
}
