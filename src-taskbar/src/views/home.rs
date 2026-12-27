use super::*;
use crate::act::{Field, Media, Tab, TABS};
use crate::anim::{Anims, QUICK};
use crate::canvas::Canvas;
use crate::when;
use serde_json::json;

pub fn draw(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let body = r.pad(PAD);
  let head = rect(body.x, body.y, body.w, 40.0);
  let list: Vec<_> = TABS.iter().map(|(t, icon, name)| (*icon, *name, Act::Tab(*t), a.tab == *t)).collect();
  u.tabs("tabs", head, &list, false);
  let area = rect(body.x, head.b() + S16, body.w, r.b() - PAD - head.b() - S16);
  let key = format!("{:?}", a.tab);
  let old = std::mem::replace(&mut u.m.place, format!("home:{key}"));
  let show = u.spring_from("in", 0.0, 1.0, crate::anim::SOFT);
  let bounds = u.bounds;
  let mut used = 0.0;
  let (t, off, alive, fields) = (u.t, u.off, u.alive, u.fields);
  let m = &mut *u.m;
  u.c.clipped(area.pad2(-S8, -S4), 0.0, show.clamp(0.0, 1.0), |c| {
    let mut inner = Ui { c, t, m, fields, off, bounds, alive };
    used = match a.tab {
      Tab::Now => now(&mut inner, a, area),
      Tab::Luna => luna::draw(&mut inner, a, area),
      Tab::Agents => tabs::agents(&mut inner, a, area),
      Tab::Convert => tabs::convert(&mut inner, a, area),
      Tab::Stash => tabs::stash(&mut inner, a, area),
      Tab::System => tabs::system(&mut inner, a, area),
      Tab::Startup => tabs::startup(&mut inner, a, area),
      Tab::Apps => uninstall::draw(&mut inner, a, area),
      Tab::Stocks => tabs::stocks(&mut inner, a, area),
      Tab::Focus => tabs::focus(&mut inner, a, area),
      Tab::Notes => tabs::notes(&mut inner, a, area),
    };
  });
  u.m.place = old;
  used + PAD * 2.0 + 40.0 + S16
}

pub fn media(u: &mut Ui, a: &App, r: Rect) {
  let Some(p) = &a.playing else { return };
  u.card(r);
  let r = r.pad(S12);
  let art = rect(r.x, r.y, 72.0, 72.0);
  u.picture_or(a.cover.as_ref(), art, S8, '\u{E8D6}');
  let side = r.after(72.0 + S16);
  u.text(&p.title, rect(side.x, side.y, side.w - 40.0, 20.0), STRONG, u.t.text);
  u.text(&p.artist, rect(side.x, side.y + 20.0, side.w - 40.0, 16.0), SMALL, u.t.soft);
  if p.playing {
    wave(u, rect(side.r() - 28.0, side.y + 2.0, 28.0, 24.0), &a.wave);
  }
  let y = side.y + 40.0;
  let buttons = [('\u{E892}', "Previous", Media::Back, p.can_back), (if p.playing { '\u{E769}' } else { '\u{E768}' }, if p.playing { "Pause" } else { "Play" }, Media::Toggle, true), ('\u{E893}', "Next", Media::Next, p.can_next)];
  for (i, (icon, name, act, on)) in buttons.into_iter().enumerate() {
    u.button(&format!("media{i}"), rect(side.x + i as f32 * (BUTTON + S4), y, BUTTON, BUTTON), b(icon, name).when(on), Act::Media(act));
  }
  if p.length > 0.0 {
    let x = side.x + 3.0 * (BUTTON + S4) + S8;
    let line = rect(x, y, side.r() - x, BUTTON);
    u.text(&clock(p.now() as i64), line.left(40.0), SMALL, u.t.soft);
    u.text(&clock(p.length as i64), line.right(40.0), SMALL.end(), u.t.soft);
    let bar = rect(line.x + 44.0, line.y, line.w - 88.0, line.h);
    let part = (p.now() / p.length) as f32;
    if p.can_seek {
      u.slider("seek", bar, part, "Position in the track", Slide::Seek);
    } else {
      u.meter("seek", bar.boxed(bar.w, 6.0), part, u.t.accent);
    }
  }
}

pub fn wave(u: &mut Ui, r: Rect, levels: &[f32; 5]) {
  u.m.waves = true;
  bars(u.c, &mut u.m.live, r, levels, u.t.accent);
}

pub fn bars(c: &Canvas, live: &mut Anims, r: Rect, levels: &[f32; 5], ink: Color) {
  let w = r.w / 9.0;
  for (i, v) in levels.iter().enumerate() {
    let h = live.go(["0", "1", "2", "3", "4"][i], v.clamp(0.08, 1.0), QUICK).clamp(0.08, 1.0) * r.h;
    c.fill(rect(r.x + i as f32 * w * 2.0, r.y + (r.h - h) / 2.0, w, h), w / 2.0, ink);
  }
}

fn now(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let add = u.luna_field(a, r);
  let list = rect(r.x, r.y + add, r.w, r.h - add);
  u.scroll("list", list, |u, r| {
    let mut c = Col::new(r);
    if a.playing.is_some() {
      let at = c.take(96.0);
      media(u, a, at);
    }
    let coming: Vec<_> = a.luna.upcoming.iter().take(4).collect();
    if !coming.is_empty() {
      section(u, &mut c, "Next");
      for (i, e) in coming.iter().enumerate() {
        let at = c.take(ROW);
        let when = when::soon(e.at / 1000, a.now);
        let icon = if e.kind == "task" { '\u{E73A}' } else { '\u{E787}' };
        let ink = u.t.text;
        let act = if e.kind == "task" { Act::OpenLuna("tasks") } else { Act::Open(Panel::Calendar) };
        row(u, a, &format!("next{i}"), at.pad2(0.0, -2.0), Front::Icon(icon, ink), &e.title, &when, act);
      }
    }
    if a.notes_denied {
      section(u, &mut c, "Notifications");
      paragraph(u, &mut c, "Windows has not let Luna read notifications.", 2, u.t.soft);
      let at = c.take(BUTTON);
      u.line_of_buttons("allow", at, false, vec![(words("Open the setting"), Act::Page("privacy-notifications"))]);
    } else if !a.notes.is_empty() {
      c.skip(S8);
      let head = c.take(24.0);
      u.heading("Notifications", head);
      let s = words("Clear all").kind(Kind::Plain);
      let w = u.button_width(&s);
      u.button("clear", rect(head.r() - w, head.y - 4.0, w, BUTTON), s, Act::DismissAll);
      for n in a.notes.iter().take(30) {
        let at = c.take(TALL_ROW);
        let k = format!("n{}", n.id);
        let title = if n.title.is_empty() { &n.app_name } else { &n.title };
        let detail = if n.body.is_empty() { format!("{} · {}", n.app_name, when::ago(n.at, a.now)) } else { format!("{} · {}", n.body.lines().next().unwrap_or_default(), when::ago(n.at, a.now)) };
        row_to(u, a, &k, at, BUTTON, Front::Picture(&format!("note:{}", n.app), '\u{E7E7}'), title, &detail, Act::NoteOpen(n.id));
        if u.visible(at.y, at.h) {
          u.button(&format!("x{k}"), rect(at.r() - BUTTON - S8, at.y + 12.0, BUTTON, BUTTON), b('\u{E711}', "Dismiss"), Act::Dismiss(n.id));
        }
      }
    }
    if a.playing.is_none() && coming.is_empty() && a.notes.is_empty() && !a.notes_denied {
      let at = c.take(160.0);
      u.empty(at, '\u{E73E}', "Nothing needs you", "Music, events and notifications show here.");
    }
    c.used()
  });
  add + u.full("list")
}

impl Ui<'_, '_> {
  pub fn luna_field(&mut self, a: &App, r: Rect) -> f32 {
    if !a.luna_up {
      return 0.0;
    }
    let at = rect(r.x, r.y, r.w - BUTTON - S8, ROW);
    self.field(Field::QuickAdd, at, "Add a task or event, like “gym tomorrow 6pm”", Some('\u{E710}'));
    let on = !a.text(Field::QuickAdd).trim().is_empty();
    self.button("add", rect(r.r() - BUTTON, r.y + 4.0, BUTTON, BUTTON), b('\u{E724}', "Add").kind(Kind::Main).when(on), Act::QuickAdd);
    ROW + S16
  }
}

pub fn pomodoro(op: &str) -> Act {
  Act::Luna(json!({ "type": "pomodoro", "op": op }))
}
