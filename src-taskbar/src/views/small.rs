use super::*;
use crate::act::Field;
use crate::data::Event;
use crate::store::file_name;
use crate::when::{self, Day};

pub fn sky(icon: &str) -> char {
  match icon {
    "sun" => '\u{E706}',
    "moon" => '\u{E708}',
    "partly" => '\u{E753}',
    "rain" => '\u{EB42}',
    "storm" => '\u{E945}',
    "snow" => crate::canvas::SNOW,
    "fog" | "wind" => '\u{E81E}',
    _ => '\u{E753}',
  }
}

pub fn head(u: &Ui, r: Rect, title: &str, more: &str) -> Rect {
  let at = rect(r.x, r.y, r.w, 24.0);
  u.text(title, at, TITLE, u.t.text);
  u.text(more, at, SMALL.end(), u.t.soft);
  rect(r.x, r.y + 24.0 + S12, r.w, (r.h - 24.0 - S12).max(0.0))
}

pub const HEAD: f32 = 24.0 + S12;

pub fn fact(u: &Ui, cell: Rect, value: &str, name: &str, ink: Color) {
  u.card(cell);
  u.text(value, rect(cell.x, cell.y + 10.0, cell.w, 18.0), STRONG.mid(), ink);
  u.text(name, rect(cell.x, cell.y + 30.0, cell.w, 16.0), SMALL.mid(), u.t.soft);
}

pub fn weather(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let r = r.pad(PAD);
  let Some(w) = &a.today_data.weather else {
    return PAD * 2.0 + if a.luna_up {
      u.empty(rect(r.x, r.y, r.w, 160.0), '\u{E753}', "No weather yet", "Choose your city in Luna's settings.");
      160.0
    } else {
      need_luna(u, r, "Luna brings the weather, and it is not running")
    };
  };
  let mut c = Col::new(r);
  let top = c.take(72.0);
  u.icon(sky(&w.icon), top.left(64.0), 40.0, u.t.text);
  let side = top.after(64.0 + S16);
  let temp = w.temp.map(|t| format!("{t:.0}°")).unwrap_or("–".into());
  u.text(&temp, side.left(110.0), HUGE, u.t.text);
  let x = side.after(110.0 + S8);
  two_lines(u, x, &w.condition, &w.place);
  let facts: Vec<(String, &str)> = [w.feels.map(|v| (format!("{v:.0}°"), "Feels like")), w.humidity.map(|v| (format!("{v:.0}%"), "Humidity")), (!w.wind.is_empty()).then(|| (w.wind.clone(), "Wind"))].into_iter().flatten().collect();
  if !facts.is_empty() {
    let at = c.take(TALL_ROW);
    for (cell, (v, name)) in at.columns(facts.len(), S8).iter().zip(&facts) {
      fact(u, *cell, v, name, u.t.text);
    }
  }
  if let Some(x) = &w.alert {
    let at = c.take(ROW);
    row(u, a, "alert", at, Front::Icon('\u{E7BA}', u.t.warn), x, "", Act::OpenLuna("home"));
  }
  let hours: Vec<_> = w.hours.iter().filter(|h| h.at / 1000 > a.now - 1800).take(7).collect();
  if hours.len() > 2 {
    let at = c.take(84.0);
    for (cell, h) in at.columns(hours.len(), 0.0).iter().zip(&hours) {
      u.text(&when::hour(h.at / 1000), rect(cell.x, cell.y, cell.w, 16.0), SMALL.mid(), u.t.soft);
      u.icon(sky(&h.icon), rect(cell.x, cell.y + 20.0, cell.w, 24.0), 18.0, u.t.text);
      u.text(&format!("{:.0}°", h.temp), rect(cell.x, cell.y + 48.0, cell.w, 18.0), BODY.mid(), u.t.text);
      if let Some(p) = h.rain.filter(|p| *p >= 10.0) {
        u.text(&format!("{p:.0}%"), rect(cell.x, cell.y + 67.0, cell.w, 16.0), SMALL.mid(), u.t.soft);
      }
    }
  }
  for d in w.days.iter().take(6) {
    let at = c.take(28.0);
    u.text(&d.name, at.left(130.0), BODY, u.t.text);
    u.icon(sky(&d.icon), rect(at.x + 138.0, at.y, 24.0, at.h), 16.0, u.t.text);
    if let Some(p) = d.rain.filter(|p| *p >= 10.0) {
      u.text(&format!("{p:.0}%"), rect(at.x + 170.0, at.y, 60.0, at.h), SMALL, u.t.soft);
    }
    let v = |n: Option<f64>| n.map(|n| format!("{n:.0}°")).unwrap_or_default();
    u.text(&v(d.low), at, BODY.end(), u.t.quiet);
    u.text(&v(d.high), at.before(48.0), BODY.end(), u.t.text);
  }
  if a.now - a.today_data.at / 1000 > 3 * 3600 {
    let at = c.take(16.0);
    u.text(&format!("From {} ago", when::ago(a.today_data.at / 1000, a.now)), at, SMALL, u.t.quiet);
  }
  c.used() + PAD * 2.0
}

fn on_day(e: &Event, d: Day) -> bool {
  let from = when::local(e.at / 1000).day;
  let end = if e.end > e.at { when::local(e.end / 1000 - 1).day } else { from };
  from <= d && d <= end
}

pub fn calendar(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let r = r.pad(PAD);
  let first = a.today.month(a.month);
  let mut c = Col::new(r);
  let top = c.take(BUTTON);
  u.text(&first.written("MMMM yyyy"), top, TITLE, u.t.text);
  let mut line = vec![(b('\u{E76B}', "Previous month"), Act::Month(-1)), (b('\u{E76C}', "Next month"), Act::Month(1))];
  if a.month != 0 {
    line.insert(0, (words("Today"), Act::Many(vec![Act::Month(-a.month), Act::Day(a.today.number() as i32)])));
  }
  u.line_of_buttons("month", top, true, line);
  let names = c.take(16.0);
  let monday = Day { y: 2024, m: 1, d: 1 };
  for (i, cell) in names.columns(7, 0.0).iter().enumerate() {
    u.text(&monday.plus(i as i64).written("ddd"), *cell, SMALL.mid(), u.t.quiet);
  }
  let start = first.plus(-(first.weekday() as i64));
  let next = first.month(1);
  let weeks = (((next.number() - start.number()) + 6) / 7) as usize;
  for w in 0..weeks {
    let at = rect(r.x, c.y, r.w, 36.0);
    c.skip(36.0 + S4);
    for (i, cell) in at.columns(7, 0.0).iter().enumerate() {
      let d = start.plus((w * 7 + i) as i64);
      let k = format!("d{}", d.number());
      let spot = cell.boxed(36.0, 36.0);
      let (today, picked, here) = (d == a.today, d == a.day, d.m == first.m);
      if today {
        u.c.fill(spot, 18.0, u.t.accent);
      } else if picked {
        u.c.fill(spot, 18.0, u.t.press);
      }
      u.feel(&k, spot, 18.0, true);
      let ink = if today { u.t.on_accent } else if here { u.t.text } else { u.t.quiet };
      u.text(&d.d.to_string(), rect(spot.x, spot.y, spot.w, spot.h - 4.0), if picked { STRONG.mid() } else { BODY.mid() }, ink);
      if a.today_data.events.iter().any(|e| on_day(e, d)) {
        u.c.dot((spot.mid().0, spot.b() - 7.0), 2.0, if today { u.t.on_accent } else { u.t.accent });
      }
      u.hit(&k, spot, Act::Day(d.number() as i32), Role::Toggle(picked), &d.written("dddd d MMMM"));
    }
  }
  c.skip(S4);
  section(u, &mut c, &a.day.written("dddd d MMMM"));
  let mut list: Vec<&Event> = a.today_data.events.iter().filter(|e| on_day(e, a.day)).collect();
  list.sort_by_key(|e| (!e.all_day, e.at));
  if list.is_empty() {
    let at = c.take(20.0);
    u.text(if a.today_data.at == 0 { "Open Luna to see your calendar" } else { "Nothing planned" }, at, BODY, u.t.soft);
  }
  let shown = list.len().min(5);
  for (i, e) in list.iter().take(shown).enumerate() {
    let at = c.take(ROW);
    let time = if e.all_day { "All day".into() } else if e.end > e.at { format!("{} to {}", when::time(e.at / 1000), when::time(e.end / 1000)) } else { when::time(e.at / 1000) };
    row(u, a, &format!("e{i}"), at, Front::Icon(if e.kind == "task" { '\u{E73A}' } else { '\u{E787}' }, u.t.text), &e.title, &time, Act::OpenLuna(if e.kind == "task" { "tasks" } else { "calendar" }));
  }
  if list.len() > shown {
    let at = c.take(BUTTON);
    let label = format!("{} more in Luna", list.len() - shown);
    u.line_of_buttons("more", at, false, vec![(words(&label), Act::OpenLuna("calendar"))]);
  }
  if a.luna_up {
    c.skip(S8);
    let at = c.take(ROW);
    u.field(Field::QuickAdd, at.before(BUTTON + S8), "Add an event, like “lunch at 1pm”", Some('\u{E710}'));
    let on = !a.text(Field::QuickAdd).trim().is_empty();
    u.button("add", rect(at.r() - BUTTON, at.y + 4.0, BUTTON, BUTTON), b('\u{E724}', "Add").kind(Kind::Main).when(on), Act::QuickAdd);
  }
  c.used() + PAD * 2.0
}

pub fn github(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let r = r.pad(PAD);
  let Some(g) = &a.today_data.github else {
    return PAD * 2.0 + if a.luna_up {
      u.error("connect", rect(r.x, r.y, r.w, 200.0), "Sign in to the GitHub CLI, then try again", Some(("Copy the command", Act::CopyText("gh auth login".into()))));
      200.0
    } else {
      need_luna(u, r, "Luna reads GitHub, and it is not running")
    };
  };
  let body = head(u, r, "GitHub", &match g.today {
    1 => "1 contribution today".into(),
    n => format!("{n} contributions today"),
  });
  let mut c = Col::new(body);
  if !g.days.is_empty() {
    let weeks = g.days.len().div_ceil(7).min(26);
    let cell = ((body.w - (weeks - 1) as f32 * 3.0) / weeks as f32).min(15.0);
    let at = c.take(cell * 7.0 + 18.0);
    let most = g.days.iter().copied().max().unwrap_or(1).max(1) as f32;
    let skip = g.days.len().saturating_sub(weeks * 7);
    for (i, n) in g.days.iter().skip(skip).enumerate() {
      let spot = rect(at.x + (i / 7) as f32 * (cell + 3.0), at.y + (i % 7) as f32 * (cell + 3.0), cell, cell);
      let ink = if *n == 0 { u.t.field } else { u.t.accent.fade(0.3 + 0.7 * (*n as f32 / most).sqrt()) };
      u.c.fill(spot, 3.0, ink);
    }
  }
  section(u, &mut c, "Inbox");
  if g.items.is_empty() {
    let at = c.take(20.0);
    u.text("Nothing waiting for you", at, BODY, u.t.soft);
  }
  for (i, n) in g.items.iter().take(7).enumerate() {
    let at = c.take(TALL_ROW - S8);
    let icon = if n.kind == "pr" { '\u{E8AB}' } else { '\u{E9CE}' };
    row(u, a, &format!("g{i}"), at, Front::Icon(icon, u.t.text), &n.title, &n.repo, Act::Url(n.url.clone()));
  }
  let at = c.take(BUTTON);
  u.line_of_buttons("open", at, true, vec![(words("Open GitHub"), Act::Url("https://github.com/notifications".into()))]);
  c.used() + HEAD + PAD * 2.0
}

pub fn time(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let r = r.pad(PAD);
  let today = a.today.key();
  let total = a.clock.total(&today);
  let body = head(u, r, "Screen time", "");
  let mut c = Col::new(body);
  if !a.cfg.screen_time {
    let at = c.take(160.0);
    u.empty(at, '\u{E916}', "Screen time is off", "Turn it on in the taskbar settings.");
    return c.used() + HEAD + PAD * 2.0;
  }
  let at = c.take(48.0);
  u.text(&span(total), at, HUGE, u.t.text);
  let at = c.take(88.0);
  let days: Vec<(Day, i64)> = (0..7).rev().map(|i| a.today.plus(-i)).map(|d| (d, a.clock.total(&d.key()))).collect();
  let most = days.iter().map(|d| d.1).max().unwrap_or(1).max(3600) as f32;
  for (i, (cell, (d, n))) in at.columns(7, S8).iter().zip(&days).enumerate() {
    let h = u.spring(&format!("day{i}"), *n as f32 / most, crate::anim::SOFT).clamp(0.0, 1.0) * 64.0;
    u.c.fill(rect(cell.x, cell.y, cell.w, 64.0), 6.0, u.t.tile);
    u.c.fill(rect(cell.x, cell.y + 64.0 - h, cell.w, h), 6.0, if i == 6 { u.t.accent } else { u.t.accent.fade(0.5) });
    u.text(&d.written("ddd"), rect(cell.x, cell.y + 70.0, cell.w, 16.0), SMALL.mid(), u.t.soft);
    u.hit(&format!("day{i}"), *cell, Act::None, Role::Still, &format!("{} {}", d.written("dddd"), span(*n))).tip = true;
  }
  let top = a.clock.top(&today);
  section(u, &mut c, "Today");
  if top.is_empty() {
    let at = c.take(20.0);
    u.text("Nothing counted yet", at, BODY, u.t.soft);
  }
  for (i, (app, n)) in top.iter().take(7).enumerate() {
    let at = c.take(ROW);
    let inner = at.pad2(0.0, 0.0);
    u.picture_or(a.picture(&format!("app:{app}")), rect(inner.x, inner.y + 8.0, 24.0, 24.0), 4.0, '\u{E71D}');
    let line = inner.after(24.0 + S12);
    let top = rect(line.x, line.y + 4.0, line.w, 20.0);
    u.text(&a.name_of(app), top.before(70.0), BODY, u.t.text);
    u.text(&span(*n), top, SMALL.end(), u.t.soft);
    u.meter(&format!("app{i}"), rect(line.x, line.y + 29.0, line.w, 4.0), *n as f32 / total.max(1) as f32, u.t.accent);
  }
  c.used() + HEAD + PAD * 2.0
}

pub fn limits(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let r = r.pad(PAD);
  let body = head(u, r, "AI plan limits", "");
  let list = a.limits();
  let mut c = Col::new(body);
  if let Err(e) = &a.own_limits {
    let at = c.take(ROW);
    row(u, a, "own", at, Front::Icon('\u{E783}', u.t.bad), e, "", Act::OpenLuna("settings:taskbar"));
  }
  if list.is_empty() && a.own_limits.is_ok() {
    let at = c.take(160.0);
    u.empty(at, '\u{E9D9}', "No limits yet", "Nova shares the limits of your Claude, Codex and Kiro logins while it runs.");
  }
  for (i, l) in list.iter().enumerate() {
    if c.y > c.r.y {
      c.skip(S8);
    }
    let at = c.take(20.0);
    u.text(&crate::app::capital(&l.provider), at, STRONG, u.t.text);
    u.text(if a.cfg.private { "" } else { &l.login }, at, SMALL.end(), u.t.soft);
    for (j, w) in l.windows.iter().enumerate() {
      let at = c.take(32.0);
      let top = rect(at.x, at.y, at.w, 18.0);
      let ink = if w.used >= 0.9 { u.t.bad } else if w.used >= 0.75 { u.t.warn } else { u.t.accent };
      u.text(&w.label, top, SMALL, u.t.soft);
      u.text(&used(a, w), top, SMALL.end(), u.t.text);
      u.meter(&format!("w{i}.{j}"), rect(at.x, at.b() - 8.0, at.w, 6.0), w.used as f32, ink);
    }
  }
  c.used() + HEAD + PAD * 2.0
}

pub fn used(a: &App, w: &crate::data::Window) -> String {
  let back = w.resets_at.map(|t| if t > 100_000_000_000 { t / 1000 } else { t }).filter(|t| *t > a.now).map(|t| format!(", resets in {}", span(t - a.now))).unwrap_or_default();
  format!("{:.0}% used{back}", w.used * 100.0)
}

pub fn wallpaper(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let r = r.pad(PAD);
  let body = head(u, r, "Wallpaper", "");
  let (now, list) = &a.walls;
  if list.is_empty() {
    u.error("bg", rect(body.x, body.y, body.w, 180.0), "No other pictures next to this one", Some(("Background settings", Act::Page("personalization-background"))));
    return 180.0 + HEAD + PAD * 2.0;
  }
  let area = rect(body.x, body.y, body.w, (body.h - BUTTON - S16).max(0.0));
  u.scroll("list", area, |u, r| {
    let mut c = Col::new(r);
    for line in list.chunks(3) {
      let at = c.take(88.0);
      for (cell, p) in at.columns(3, S8).iter().zip(line) {
        if !u.visible(cell.y, cell.h) {
          continue;
        }
        let k = format!("w{p}");
        let on = now.as_ref() == Some(p);
        u.picture_or(a.picture(&format!("wall:{p}")), *cell, ROUND, '\u{EB9F}');
        u.feel(&k, *cell, ROUND, true);
        if on {
          u.c.outline(cell.pad(1.0), ROUND, 2.0, u.t.accent);
        }
        u.hit(&k, *cell, Act::Wallpaper(p.clone()), Role::Toggle(on), &file_name(p)).tip = true;
      }
    }
    c.used()
  });
  let foot = rect(body.x, r.b() - BUTTON, body.w, BUTTON);
  u.line_of_buttons("step", foot, true, vec![(b('\u{E76B}', "Previous wallpaper"), Act::WallpaperStep(-1)), (b('\u{E76C}', "Next wallpaper"), Act::WallpaperStep(1))]);
  u.full("list") + HEAD + BUTTON + S16 + PAD * 2.0
}
