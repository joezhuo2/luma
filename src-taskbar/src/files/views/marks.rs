use super::super::act::{Cmd, Do};
use super::super::model::Pane;
use super::super::{archive, paths};
use super::act;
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
