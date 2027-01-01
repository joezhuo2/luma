use super::super::act::{Do, Field};
use super::super::names::{Ask, Bulk, Case, Number};
use super::{act, fit};
use crate::geom::{rect, Rect};
use crate::ui::*;

const FORM: f32 = 288.0;
const FORM_TALL: f32 = 456.0;
const LINE: f32 = 44.0;

pub fn size(all: Rect) -> (f32, f32) {
  (840.0f32.min(all.w - S16), 600.0f32.min(all.h - S16))
}

pub fn draw(u: &mut Ui, m: &Bulk, r: Rect) {
  let t = u.t;
  let n = m.source.items.len();
  u.text(&format!("Rename {}", super::super::app::items(n)), rect(r.x, r.y, r.w, 24.0), TITLE, t.text);
  let foot = rect(r.x, r.b() - BUTTON, r.w, BUTTON);
  let body = rect(r.x, r.y + 24.0 + S16, r.w, (r.h - 24.0 - S16 - BUTTON - S16).max(0.0));
  if r.w >= 640.0 {
    u.scroll("names-form", rect(body.x, body.y, FORM, body.h), |u, r| {
      form(u, m, r);
      FORM_TALL
    });
    preview(u, m, body.after(FORM + S24), None);
  } else {
    u.scroll("names-all", body, |u, r| {
      let r = rect(r.x, r.y, r.w - S4, r.h);
      form(u, m, r);
      let rows = shown(m);
      preview(u, m, rect(r.x, r.y + FORM_TALL + S16, r.w, 0.0), Some(rows));
      FORM_TALL + S16 + rows as f32 * LINE
    });
  }
  let (say, bad) = m.say();
  let list = vec![(words("Cancel"), act(Do::Shut)), (words("Rename").kind(Kind::Main).when(m.ready()), act(Do::Names(Ask::Go)))];
  let used = u.line_of_buttons("names-b", foot, true, list);
  let mut room = foot.before(used + S12);
  if m.made.as_ref().is_some_and(|p| p.bad > 0) {
    let s = words(if m.only_bad { "Show all" } else { "Show them" });
    let wide = u.button_width(&s);
    let len = fit(u, &say, BODY, (room.w - wide - S8).max(0.0));
    u.button("names-bad", rect(room.x + len + S8, foot.y, wide, BUTTON), s, act(Do::Names(Ask::OnlyBad)));
    room = room.left(len);
  }
  u.text(&say, room, BODY, if bad { t.bad } else { t.soft });
}

fn form(u: &mut Ui, m: &Bulk, r: Rect) {
  let rule = &m.rule;
  let mut y = r.y;
  let head = |u: &Ui, y: &mut f32, s: &str| {
    u.heading(s, rect(r.x, *y, r.w, 20.0));
    *y += 24.0;
  };
  let field = |u: &mut Ui, at: Rect, f: Field, hint: &str| u.field(crate::act::Field::Files(f), at, hint, None);
  let line = |y: &mut f32, more: f32| {
    let at = rect(r.x, *y, r.w, BUTTON);
    *y += BUTTON + more;
    at
  };
  head(u, &mut y, "Find and replace");
  field(u, line(&mut y, S8), Field::Find, "Find");
  field(u, line(&mut y, S4), Field::Swap, "Replace with");
  for (k, on, name, a) in [("names-exact", rule.exact, "Match big and small letters", Ask::Exact), ("names-ext", rule.ext, "Change the extension too", Ask::Ext)] {
    let at = line(&mut y, 0.0);
    u.text(name, at.pad2(S12, 0.0).before(52.0), BODY, u.t.text);
    u.switch(k, at, on, name, act(Do::Names(a)));
  }
  y += S12;
  head(u, &mut y, "Add around the name");
  let both = line(&mut y, S16).columns(2, S8);
  field(u, both[0], Field::Before, "Before");
  field(u, both[1], Field::After, "After");
  head(u, &mut y, "Letters");
  let cases = [("Keep", Case::Keep), ("lower", Case::Lower), ("UPPER", Case::Upper), ("Title", Case::Title), ("First", Case::First)];
  u.tabs("names-case", line(&mut y, S16), &cases.map(|(n, c)| (' ', n, act(Do::Names(Ask::Case(c))), rule.case == c)), true);
  head(u, &mut y, "Numbers");
  let numbers = [("None", Number::Off), ("Before", Number::Before), ("After", Number::After), ("Only", Number::Instead)];
  u.tabs("names-number", line(&mut y, S8), &numbers.map(|(n, c)| (' ', n, act(Do::Names(Ask::Number(c))), rule.number == c)), true);
  if rule.number != Number::Off {
    field(u, line(&mut y, 0.0), Field::Start, "First number, for example 001");
  }
}

fn shown(m: &Bulk) -> usize {
  match &m.made {
    Some(p) if m.only_bad => p.bad,
    Some(p) => p.rows.len(),
    None => 0,
  }
}

fn preview(u: &mut Ui, m: &Bulk, r: Rect, inside: Option<usize>) {
  let Some(p) = &m.made else {
    let rows = (r.h / (ROW + S8)) as usize;
    return u.loading(r, rows.max(1));
  };
  let bad: Vec<usize> = if m.only_bad { (0..p.rows.len()).filter(|i| p.rows[*i].bad.is_some()).collect() } else { vec![] };
  let n = shown(m);
  let paint = |u: &mut Ui, r: Rect| {
    let first = ((u.bounds.y - u.off.1 - r.y) / LINE).max(0.0) as usize;
    let last = (first + (u.bounds.h / LINE) as usize + 2).min(n);
    for i in first..last {
      let at = if m.only_bad { bad[i] } else { i };
      line(u, m, at, rect(r.x, r.y + i as f32 * LINE, r.w, LINE));
    }
  };
  if inside.is_some() {
    return paint(u, r);
  }
  u.card(r);
  u.scroll("names-list", r.pad(S8), |u, r| {
    paint(u, r);
    n as f32 * LINE
  });
}

fn line(u: &mut Ui, m: &Bulk, i: usize, r: Rect) {
  let t = u.t;
  let Some(row) = m.made.as_ref().and_then(|p| p.rows.get(i)) else { return };
  let old = &m.source.items[i].name;
  let same = row.new == *old;
  let at = r.pad2(S8, 0.0);
  u.text(old, rect(at.x, at.y + S4, at.w, 16.0), SMALL, t.quiet);
  let why = row.bad.map_or(0.0, |b| fit(u, b, SMALL, at.w * 0.6) + S8);
  let say = if row.new.is_empty() { "(no name)" } else { &row.new };
  u.text(say, rect(at.x, at.y + 20.0, at.w - why, 20.0), if same { BODY } else { STRONG }, if row.bad.is_some() { t.bad } else if same { t.soft } else { t.text });
  if let Some(b) = row.bad {
    u.text(b, rect(at.x, at.y + 20.0, at.w, 20.0), SMALL.end(), t.bad);
  }
  let name = match row.bad {
    Some(b) => format!("{old} becomes {}. {b}", row.new),
    None if same => format!("{old} stays the same"),
    None => format!("{old} becomes {}", row.new),
  };
  u.hit(&format!("name{i}"), r, crate::act::Act::None, Role::Still, &name);
}
