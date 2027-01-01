use super::super::act::{Cmd, Do, Field};
use super::super::app::{items, App, Line, Over};
use super::super::icons;
use super::super::list;
use super::super::menu::Face;
use super::super::ops::{Choice, Side};
use super::super::paths;
use super::act;
use crate::act::Act;
use crate::anim::SOFT;
use crate::geom::{rect, Rect};
use crate::ui::*;

const MENU: f32 = 288.0;
pub const GAP: f32 = 9.0;

pub fn ground(u: &mut Ui, k: &str, r: Rect, q: f32) {
  let t = u.t;
  u.c.shadow(r, q, 24.0, 0.4);
  u.c.fill(r, q, t.popup);
  u.c.fill(r, q, t.tile);
  u.c.outline(r, q, 1.0, t.line);
  u.hit(k, r, Act::None, Role::Still, "");
}

pub fn draw(u: &mut Ui, a: &mut App, w: usize, all: Rect) {
  let mut over = a.wins[w].over.take();
  match &mut over {
    Some(Over::Menu { at, lines, pick }) => menu(u, a, all, *at, lines, *pick),
    Some(o) => {
      u.c.fill(all, 0.0, crate::theme::BLACK.fade(if u.t.dark { 0.45 } else { 0.25 }));
      u.hit("over-ground", all, act(Do::Shut), Role::Still, "");
      match o {
        Over::Clash { clash, every, .. } => {
          let names = [("Coming in", &clash.new), ("Already here", &clash.old)];
          let title = if clash.merge { "There is a folder with this name" } else { "There is a file with this name" };
          let more = if clash.merge { "Put them together? You are asked about each file that is in both." } else { "Replace sends the one already here to the Recycle Bin." };
          let r = dialog(u, all, 292.0);
          heading(u, r, title, &paths::name(&clash.old.path));
          let cards = rect(r.x, r.y + 56.0, r.w, 72.0).columns(2, S8);
          for ((label, s), c) in names.into_iter().zip(cards) {
            about(u, c, label, s, clash.merge);
          }
          u.text(more, rect(r.x, r.y + 140.0, r.w, 34.0), SMALL.lines(2), u.t.soft);
          let line = rect(r.x, r.y + 180.0, r.w, BUTTON);
          u.text("Do the same for the rest", line.pad2(S12, 0.0).before(52.0), BODY, u.t.text);
          u.switch("over-every", line, *every, "Do the same for the rest", act(Do::Every));
          let list = vec![(words("Skip"), act(Do::Answer(Choice::Skip))), (words("Keep both"), act(Do::Answer(Choice::Both))), (words(if clash.merge { "Put together" } else { "Replace" }).kind(Kind::Main), act(Do::Answer(Choice::Replace)))];
          u.line_of_buttons("over-b", rect(r.x, r.b() - BUTTON, r.w, BUTTON), true, list);
          u.button("over-x", rect(r.x, r.b() - BUTTON, 72.0, BUTTON), words("Cancel").kind(Kind::Plain), act(Do::Shut));
        }
        Over::Erase(l) => {
          let r = dialog(u, all, 148.0);
          let what = if let [one] = l.as_slice() { paths::name(one) } else { items(l.len()) };
          heading(u, r, "Delete for good?", &what);
          u.text("This does not go to the Recycle Bin and can't be undone.", rect(r.x, r.y + 56.0, r.w, 34.0), BODY.lines(2), u.t.soft);
          let list = vec![(words("Cancel"), act(Do::Shut)), (words("Delete for good").kind(Kind::Danger), act(Do::EraseNow))];
          u.line_of_buttons("over-b", rect(r.x, r.b() - BUTTON, r.w, BUTTON), true, list);
        }
        Over::Held(h) => super::holders::draw(u, all, h),
        Over::Clear { list, size, whole } => {
          let r = dialog(u, all, 148.0);
          let n = list.len();
          let title = if *whole { "Empty the Recycle Bin?" } else { "Delete for good?" };
          let what = if let [(p, _)] = list.as_slice() { paths::name(p) } else { items(n) };
          heading(u, r, title, &format!("{what}, {}", bytes(*size)));
          u.text("This can't be undone.", rect(r.x, r.y + 56.0, r.w, 34.0), BODY.lines(2), u.t.soft);
          let yes = if *whole { "Empty it".to_string() } else if n == 1 { "Delete for good".into() } else { format!("Delete {} for good", items(n)) };
          let list = vec![(words("Cancel"), act(Do::Shut)), (words(&yes).kind(Kind::Danger), act(Do::ClearNow))];
          u.line_of_buttons("over-b", rect(r.x, r.b() - BUTTON, r.w, BUTTON), true, list);
        }
        Over::Names(b) => {
          let (wide, tall) = super::names::size(all);
          let r = panel(u, all, wide, tall);
          super::names::draw(u, b, r);
        }
        Over::Missed { title, list, admin, undo } => {
          let r = dialog(u, all, (list.len().min(6) as f32 * TALL_ROW + 44.0 + S16 + BUTTON).max(148.0));
          heading(u, r, title, "The rest is done");
          u.scroll("missed", rect(r.x, r.y + 56.0, r.w, (r.h - 56.0 - BUTTON - S16).max(0.0)), |u, r| {
            for (i, (name, why)) in list.iter().enumerate() {
              let row = rect(r.x, r.y + i as f32 * 48.0, r.w, 48.0);
              if u.visible(row.y, row.h) {
                u.text(name, rect(row.x, row.y + S4, row.w, 20.0), STRONG, u.t.text);
                u.text(why, rect(row.x, row.y + 24.0, row.w, 18.0), SMALL, u.t.soft);
                u.hit(&format!("miss{i}"), row, Act::None, Role::Still, &format!("{name}. {why}"));
              }
            }
            list.len() as f32 * 48.0
          });
          let mut all = vec![];
          if *undo {
            all.push((words("Undo the rest"), act(Do::Run(Cmd::Undo))));
          }
          if *admin {
            all.push((words("Try as administrator"), act(Do::Admin)));
          }
          all.push((words("Close").kind(Kind::Main), act(Do::Shut)));
          u.line_of_buttons("over-b", rect(r.x, r.b() - BUTTON, r.w, BUTTON), true, all);
        }
        Over::Name => {
          let r = dialog(u, all, 148.0);
          heading(u, r, "Save these tabs", "Open them again later from the arrow beside the tabs");
          u.field(crate::act::Field::Files(Field::Name), rect(r.x, r.y + 60.0, r.w, 36.0), "Name, for example Taxes", None);
          let list = vec![(words("Cancel"), act(Do::Shut)), (words("Save").kind(Kind::Main), act(Do::SaveSet))];
          u.line_of_buttons("over-b", rect(r.x, r.b() - BUTTON, r.w, BUTTON), true, list);
        }
        Over::Peek => super::peek::over(u, a, w, all),
        Over::Tag(id) => {
          let r = dialog(u, all, 148.0);
          heading(u, r, "Rename this tag", &format!("Every item tagged {} keeps the tag", a.tags.name(*id)));
          u.field(crate::act::Field::Files(Field::Tag), rect(r.x, r.y + 60.0, r.w, 36.0), "Name, for example Work", None);
          let list = vec![(words("Cancel"), act(Do::Shut)), (words("Save").kind(Kind::Main), act(Do::TagSave(*id)))];
          u.line_of_buttons("over-b", rect(r.x, r.b() - BUTTON, r.w, BUTTON), true, list);
        }
        _ => jump(u, a, w, all),
      }
    }
    None => {}
  }
  if a.wins[w].over.is_none() {
    a.wins[w].over = over;
  }
}

pub fn dialog(u: &mut Ui, all: Rect, tall: f32) -> Rect {
  panel(u, all, 440.0f32.min(all.w - S32), (tall + S24 * 2.0).min(all.h - S16))
}

fn panel(u: &mut Ui, all: Rect, wide: f32, tall: f32) -> Rect {
  let r = all.boxed(wide, tall);
  let up = u.spring_from("over~y", S16, 0.0, SOFT);
  let r = r.shift(0.0, up);
  ground(u, "over", r, PANEL_ROUND);
  r.pad(S24)
}

pub fn heading(u: &Ui, r: Rect, title: &str, more: &str) {
  u.text(title, rect(r.x, r.y, r.w, 24.0), TITLE, u.t.text);
  u.text(more, rect(r.x, r.y + 28.0, r.w, 20.0), BODY, u.t.soft);
}

fn about(u: &Ui, r: Rect, label: &str, s: &Side, folder: bool) {
  u.card(r);
  let r = r.pad2(S12, S8);
  u.text(label, rect(r.x, r.y, r.w, 18.0), SMALL, u.t.soft);
  u.text(&list::date(s.when), rect(r.x, r.y + 18.0, r.w, 20.0), STRONG, u.t.text);
  let from = s.path.parent().map(paths::name).unwrap_or_default();
  let more = if folder { format!("in {from}") } else { format!("{}, in {from}", bytes(s.size)) };
  u.text(&more, rect(r.x, r.y + 38.0, r.w, 18.0), SMALL, u.t.soft);
}

pub fn menu_ground(u: &mut Ui, all: Rect, at: (f32, f32), wide: f32, rows: usize, gaps: usize) -> Rect {
  let tall = rows as f32 * BUTTON + gaps as f32 * GAP + S8;
  let (w, h) = (wide.min(all.w - S16), tall.min(all.h - S16));
  let x = if at.0 + w > all.r() - S8 { (at.0 - w).max(S8) } else { at.0 };
  let y = at.1.min(all.b() - S8 - h).max(S8);
  let v = u.spring_from("menu~o", 0.0, 1.0, SOFT).clamp(0.0, 1.0);
  let r = rect(x, y - (1.0 - v) * S8, w, h);
  ground(u, "menu", r, ROUND);
  r
}

pub fn menu_row(u: &mut Ui, r: Rect, y: &mut f32, gap: bool) -> Rect {
  if gap {
    u.c.fill(rect(r.x + S8, *y + 4.0, r.w - S16, 1.0), 0.0, u.t.line);
    *y += GAP;
  }
  let row = rect(r.x, *y, r.w, BUTTON);
  *y += BUTTON;
  row
}

fn menu(u: &mut Ui, a: &mut App, all: Rect, at: (f32, f32), lines: &[Line], pick: Option<usize>) {
  let t = u.t;
  let r = menu_ground(u, all, at, MENU, lines.len(), lines.iter().filter(|l| l.gap).count());
  let arrows = lines.iter().any(|l| l.more);
  u.scroll("menu-list", rect(r.x + S4, r.y + S4, r.w - S8, r.h - S8), |u, r| {
    let mut y = r.y;
    for (i, l) in lines.iter().enumerate() {
      let row = menu_row(u, r, &mut y, l.gap);
      let k = format!("menu{i}");
      if l.wait {
        if u.visible(row.y, row.h) {
          u.shimmer(rect(row.x + S4, row.y + S4, (row.w - S8) * [0.72, 0.9, 0.6, 0.8][i % 4], row.h - S8), S8, r);
        }
        u.hit(&k, row, Act::None, Role::Still, &l.name);
        continue;
      }
      if pick == Some(i) {
        u.c.fill(row, S8, t.hover);
      }
      u.feel(&k, row, S8, !l.dim);
      let ink = if l.dim { t.text.fade(0.45) } else if l.danger { t.bad } else { t.text };
      if l.on == Some(true) {
        u.icon('\u{E73E}', rect(row.x + S8, row.y, 16.0, row.h), 12.0, t.text);
      } else if l.on.is_none() {
        let at = rect(row.x + S8, row.y, 16.0, row.h);
        let image = match &l.face {
          Face::Glyph => None,
          Face::Picture(p) => Some(p.0.clone()),
          Face::Type(ext) => a.icons.get(icons::ask_for(std::path::Path::new(""), ext, 16, false, 0)),
        };
        match image {
          Some(p) => u.c.image(&p, at.boxed(16.0, 16.0), 0.0, if l.dim { 0.4 } else { 1.0 }, false),
          None => u.icon(l.icon, at, 14.0, if l.danger { t.bad } else if l.dim { t.text.fade(0.45) } else { t.soft }),
        }
      }
      let more = if arrows { S16 } else { 0.0 };
      let tail = more + if l.keys.is_empty() { S8 } else { u.width(&l.keys, SMALL) + S16 };
      let left = match l.tag {
        Some(id) => {
          super::marks::dot(u, id, &l.name, rect(row.x + S32 + S4, row.y, super::marks::DOT, row.h));
          S32 + S4 + super::marks::DOT + S8
        }
        None => S32 + S4,
      };
      u.text(&l.name, row.after(left).before(tail), BODY, ink);
      u.text(&l.keys, row.right(tail - S8 + 1.0).shift(-S8 - more, 0.0), SMALL.end(), t.quiet);
      if l.more {
        u.icon('\u{E76C}', row.right(S24), 10.0, t.quiet);
      }
      let role = l.on.map_or(Role::Button, Role::Toggle);
      u.hit(&k, row, act(l.act.clone()), role, &l.name);
    }
    y - r.y
  });
}

pub fn picked(win: &super::super::app::Win) -> Option<(&'static str, f32, f32)> {
  match &win.over {
    Some(Over::Menu { lines, pick, .. }) => {
      let i = (*pick)?;
      Some(("w/menu-list", i as f32 * BUTTON + lines.iter().take(i + 1).filter(|l| l.gap).count() as f32 * GAP, BUTTON))
    }
    Some(Over::Jump) => win.found.pick.map(|i| ("w/jump-list", i as f32 * ROW, ROW)),
    _ => None,
  }
}

fn jump(u: &mut Ui, a: &mut App, w: usize, all: Rect) {
  let t = u.t;
  let found = &a.wins[w].found;
  let wide = 560.0f32.min(all.w - S32);
  let shown = found.list.len().max(1) as f32 * ROW;
  let tall = (shown + 36.0 + S16 * 2.0 + S8).min(480.0).min(all.h - 96.0);
  let up = u.spring_from("jump~y", -S16, 0.0, SOFT);
  let r = rect(all.x + (all.w - wide) / 2.0, all.y + 64.0f32.min(all.h * 0.1) + up, wide, tall);
  ground(u, "over", r, PANEL_ROUND);
  let inner = r.pad(S16);
  u.field(crate::act::Field::Files(Field::Jump), rect(inner.x, inner.y, inner.w, 36.0), "Jump to a folder by name", Some('\u{E721}'));
  let body = rect(inner.x, inner.y + 36.0 + S8, inner.w, (inner.h - 36.0 - S8).max(0.0));
  if found.list.is_empty() {
    let text = u.fields.get(&crate::act::Field::Files(Field::Jump)).map_or("", |e| e.text.as_str());
    let first = crate::sys::files::FIRST.load(std::sync::atomic::Ordering::Relaxed);
    let say = if first { "Listing every folder for the first time. Try again in a minute." } else if text.trim().chars().count() < 2 { "Type a folder name" } else if found.text != text { "Looking" } else { "No folder with this name" };
    return u.text(say, rect(body.x + S8, body.y, body.w, ROW), BODY, t.soft);
  }
  let (list, pick) = (&found.list, found.pick);
  u.scroll("jump-list", body, |u, r| {
    for (i, p) in list.iter().enumerate() {
      let row = rect(r.x, r.y + i as f32 * ROW, r.w, ROW);
      if !u.visible(row.y, row.h) {
        continue;
      }
      let k = format!("jump{i}");
      super::list::folder_row(u, &k, row, pick == Some(i));
      let name = paths::name(p);
      let wide = super::fit(u, &name, STRONG, row.w * 0.5);
      u.text(&name, rect(row.x + 36.0, row.y, wide, row.h), STRONG, t.text);
      let up = p.parent().map(|u| u.to_string_lossy().into_owned()).unwrap_or_default();
      u.text(&up, row.after(36.0 + wide + S12).before(S8), SMALL, t.quiet);
      u.hit(&k, row, act(Do::Found(i)), Role::Item(pick == Some(i)), &p.to_string_lossy());
    }
    list.len() as f32 * ROW
  });
}
