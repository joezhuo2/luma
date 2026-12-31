use super::small::{fact, head, HEAD};
use super::*;
use crate::anim::QUICK;
use crate::app::rule_text;
use crate::data::*;
use crate::when;
use serde_json::json;

const MOOD_INK: [u32; 10] = [0x653862, 0x6f4588, 0x7657af, 0x786fca, 0x7d89d9, 0x85a2e6, 0x92bbed, 0xa7d2ee, 0xcfe4ec, 0xfef3de];

pub fn draw(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let d = &a.today_data;
  if d.at == 0 {
    return if a.luna_up {
      u.loading(r, 5);
      240.0
    } else {
      need_luna(u, r, "Luna is not running")
    };
  }
  u.scroll("list", r, |u, r| {
    let mut c = Col::new(r);
    stale(u, a, &mut c);
    if let Some(l) = d.ledger.as_ref().filter(|l| l.pl.is_some() || !fills_today(a, l).is_empty()) {
      section(u, &mut c, "Ledger");
      result(u, a, &mut c, l);
      fills(u, a, &mut c, l, 3);
    }
    if let Some(g) = &d.gap {
      if g.until / 1000 > a.now {
        section(u, &mut c, "Free time");
        let at = c.take(TALL_ROW);
        let more = g.task.as_ref().map(|t| if t.minutes > 0 { format!("{} fits, about {}", t.title, span(t.minutes * 60)) } else { format!("{} fits", t.title) }).unwrap_or_default();
        row(u, a, "gap", at, Front::Icon('\u{E823}', u.t.text), &format!("Free until {}", when::soon(g.until / 1000, a.now)), &more, Act::OpenLuna("tasks"));
      }
    }
    if !d.mail.is_empty() {
      section(u, &mut c, "Courier");
      mail(u, a, &mut c, 5);
    }
    if let Some(m) = d.money.as_ref().filter(|m| !m.cards.is_empty() || !m.budgets.is_empty()) {
      section(u, &mut c, "Vault");
      money(u, a, &mut c, m, 3, 6);
    }
    if let Some(s) = d.study.as_ref().filter(|s| s.exam.is_some() || s.due > 0 || s.quiz.is_some()) {
      section(u, &mut c, "Observatory");
      study(u, a, &mut c, s);
    }
    if let Some(o) = &d.orbit {
      section(u, &mut c, "Orbit");
      orbit(u, a, &mut c, o);
    }
    c.used()
  });
  u.full("list")
}

fn stale(u: &mut Ui, a: &App, c: &mut Col) {
  if !a.luna_up {
    let at = c.take(ROW);
    row(u, a, "stale", at, Front::Icon('\u{E946}', u.t.warn), &format!("From {} ago, Luna is closed", when::ago(a.today_data.at / 1000, a.now)), "", Act::OpenLuna(""));
  }
}

fn result(u: &mut Ui, a: &App, c: &mut Col, l: &Ledger) {
  if let Some(pl) = l.pl {
    let at = c.take(TALL_ROW);
    u.card(at);
    let ink = if a.cfg.private { u.t.text } else if pl < 0.0 { u.t.bad } else { u.t.good };
    u.text(&a.gain(pl, &l.currency), at.pad2(S16, 0.0), TITLE, ink);
    u.text("Today", at.pad2(S16, 0.0), SMALL.end(), u.t.soft);
    u.feel("pl", at, ROUND, true);
    u.hit("pl", at, Act::OpenLuna("trades"), Role::Button, "Profit and loss today");
  }
}

pub fn fills_today<'l>(a: &App, l: &'l Ledger) -> Vec<&'l Fill> {
  l.fills.iter().filter(|f| when::local(f.at / 1000).day == a.today).collect()
}

fn fills(u: &mut Ui, a: &App, c: &mut Col, l: &Ledger, most: usize) {
  for (i, f) in fills_today(a, l).into_iter().take(most).enumerate() {
    let at = c.take(ROW);
    let text = if a.cfg.private { "Order filled" } else { &f.text };
    row(u, a, &format!("fill{i}"), at, Front::Icon('\u{E9D9}', u.t.text), text, &when::ago(f.at / 1000, a.now), Act::OpenLuna("trades"));
  }
}

fn mail(u: &mut Ui, a: &App, c: &mut Col, most: usize) {
  for (i, m) in a.today_data.mail.iter().take(most).enumerate() {
    let at = c.take(TALL_ROW);
    let icon = match m.kind.as_str() {
      "delivery" => '\u{E7B8}',
      "followup" => '\u{E8F2}',
      _ => '\u{E715}',
    };
    let (t, s) = if a.cfg.private { ("Hidden in privacy mode", "") } else { (m.title.as_str(), m.detail.as_str()) };
    row(u, a, &format!("mail{i}"), at, Front::Icon(icon, u.t.text), t, s, Act::OpenLuna(if m.kind == "delivery" { "mail" } else { "jobs" }));
  }
}

fn money(u: &mut Ui, a: &App, c: &mut Col, m: &Money, cards: usize, budgets: usize) {
  for (i, k) in m.cards.iter().take(cards).enumerate() {
    let at = c.take(ROW);
    let days = when::local(k.due / 1000).day.number() - a.today.number();
    let due = match days {
      ..0 => "overdue".to_string(),
      0 => "due today".into(),
      1 => "due tomorrow".into(),
      n => format!("due in {n} days"),
    };
    let ink = if days <= 3 { u.t.warn } else { u.t.text };
    let sum = k.amount.map(|v| format!("{} · ", a.money(v, &m.currency))).unwrap_or_default();
    let name = if a.cfg.private { "Card" } else { &k.name };
    row(u, a, &format!("card{i}"), at, Front::Icon('\u{E8C7}', ink), name, &format!("{sum}{due}"), Act::OpenLuna("financials"));
  }
  for (i, k) in m.budgets.iter().take(budgets).enumerate() {
    let at = c.take(36.0);
    let ink = if k.used >= 1.0 { u.t.bad } else if k.used >= 0.8 { u.t.warn } else { u.t.accent };
    let line = rect(at.x + S12, at.y, at.w - S24, 20.0);
    u.text(if a.cfg.private { "Budget" } else { &k.name }, line.before(48.0), SMALL, u.t.text);
    u.text(&if a.cfg.private { "•••".into() } else { format!("{:.0}%", k.used * 100.0) }, line, SMALL.end(), ink);
    let part = if a.cfg.private { 0.0 } else { k.used as f32 };
    u.meter(&format!("budget{i}"), rect(line.x, line.b() + S4, line.w, 4.0), part, ink);
  }
}

fn chart_card(u: &mut Ui, at: Rect, title: &str, sum: &str, ink: Color) -> Rect {
  u.card(at);
  let inner = at.pad(S12);
  let line = rect(inner.x, inner.y, inner.w, 16.0);
  let wide = u.width(sum, SMALL).ceil() + S4;
  u.text(title, line.before(wide), SMALL, u.t.soft);
  u.text(sum, line, SMALL.end(), ink);
  rect(inner.x, line.b() + S12, inner.w, inner.b() - line.b() - S12)
}

fn charts(u: &mut Ui, a: &App, c: &mut Col, m: &Money) {
  section(u, c, &m.period);
  if a.cfg.private {
    let at = c.take(20.0);
    u.text("Charts are hidden in privacy mode", at, SMALL, u.t.soft);
    return;
  }
  let at = c.take(148.0).columns(2, S8);
  cash_flow(u, a, at[0], m);
  spending(u, a, at[1], m);
}

fn cash_flow(u: &mut Ui, a: &App, at: Rect, m: &Money) {
  let net: f64 = m.flow.iter().map(|f| f.income - f.spent).sum();
  let area = chart_card(u, at, "Cash flow", &a.gain(net, &m.currency), if net < 0.0 { u.t.bad } else { u.t.good });
  let area = area.pad2(S4, S4);
  let grown = u.spring_from("flow~in", 0.0, 1.0, SOFT).clamp(0.0, 1.0);
  let lines = [
    (m.flow.iter().map(|f| f.income as f32).collect::<Vec<_>>(), u.t.good, 1.5, 0.16),
    (m.flow.iter().map(|f| f.spent as f32).collect(), u.t.bad, 1.5, 0.16),
    (m.flow.iter().map(|f| (f.income - f.spent) as f32).collect(), u.t.text.fade(0.5), 1.0, 0.0),
  ];
  let all = || lines.iter().flat_map(|l| l.0.iter().copied());
  let (lo, hi) = (all().fold(0.0, f32::min), all().fold(1.0, f32::max));
  let (lo, hi) = (u.spring("flow~lo", lo, SOFT), u.spring("flow~hi", hi, SOFT));
  let y = |v: f32| area.b() - (v - lo) / (hi - lo).max(f32::EPSILON) * area.h;
  u.c.line((area.x, y(0.0)), (area.r(), y(0.0)), 1.0, u.t.line);
  for (i, (values, ink, width, fill)) in lines.iter().enumerate() {
    let key = u.key(&format!("flow~line{i}"));
    let mut points: Vec<f32> = u.m.anims.series(&key, values, 0.45).0.iter().map(|v| v * grown).collect();
    if points.len() == 1 {
      points.push(points[0]);
    }
    u.c.curve(area, &points, (lo, hi), *width, *fill, *ink);
  }
  let step = area.w / (m.flow.len().max(2) - 1) as f32;
  for (i, f) in m.flow.iter().enumerate() {
    let k = format!("flow{i}");
    let x = if m.flow.len() == 1 { area.mid().0 } else { area.x + step * i as f32 };
    let on = u.hot(&k);
    let glow = u.spring(&format!("{k}~on"), on as u8 as f32, QUICK).clamp(0.0, 1.0);
    if glow > 0.01 {
      u.c.line((x, area.y), (x, area.b()), 1.0, u.t.text.fade(0.3 * glow));
      for (values, ink, ..) in &lines {
        u.c.dot((x, y(values[i])), 3.0, ink.fade(glow));
      }
    }
    let name = format!("{}\nIncome\t{}\nExpenses\t{}\nNet\t{}", f.day, a.money(f.income, &m.currency), a.money(f.spent, &m.currency), a.gain(f.income - f.spent, &m.currency));
    let zone = if m.flow.len() == 1 { area } else { rect(x - step / 2.0, area.y, step, area.h) };
    u.hit(&k, zone, Act::None, Role::Still, &name).tip = true;
  }
}

fn spending(u: &mut Ui, a: &App, at: Rect, m: &Money) {
  let all: f64 = m.spending.iter().map(|s| s.value).sum();
  let area = chart_card(u, at, "Spending", &a.money(all, &m.currency), u.t.text);
  let mid = area.mid();
  let size = area.w.min(area.h) / 2.0;
  let (width, radius) = (12.0, size - 8.0);
  u.c.ring(mid, radius, width, 0.0, u.t.field, u.t.field);
  if all <= 0.0 {
    return;
  }
  let grown = u.spring_from("spent~in", 0.0, 1.0, SOFT).clamp(0.0, 1.0);
  let any = (0..m.spending.len()).any(|i| u.hot(&format!("spent{i}")));
  let gap = if m.spending.len() > 1 { 1.5 / (std::f32::consts::TAU * radius) } else { 0.0 };
  let mut from = 0.0;
  let start = |part: f32| if grown > 0.99 { 0.0 } else { part };
  let shares: Vec<f32> = m.spending.iter().map(|s| (s.value / all) as f32).map(f32::abs).zip(&m.spending).map(|(part, s)| u.spring_from(&format!("spent~{}", s.name), start(part), part, SOFT).max(0.0)).collect();
  let whole = shares.iter().sum::<f32>().max(f32::EPSILON);
  for (i, s) in m.spending.iter().enumerate() {
    let k = format!("spent{i}");
    let part = s.value / all;
    let to = from + shares[i] / whole;
    let up = u.spring(&format!("{k}~on"), u.hot(&k) as u8 as f32, QUICK).clamp(0.0, 1.0);
    let dim = u.spring(&format!("{k}~dim"), if any && !u.hot(&k) { 0.45 } else { 1.0 }, QUICK).clamp(0.0, 1.0);
    let ink = u32::from_str_radix(s.color.trim_start_matches('#'), 16).map_or(u.t.soft, crate::theme::hex);
    u.c.arc(mid, radius, width + up * 4.0, from * grown, (to - gap).max(from + 0.004) * grown, false, ink.fade(dim));
    let name = format!("{}\nSpent\t{}\nShare\t{:.0}%", s.name, a.money(s.value, &m.currency), part * 100.0);
    let arc = Arc { at: (mid.0 + u.off.0, mid.1 + u.off.1), inner: radius - width, outer: radius + width, from, to };
    let hit = u.hit(&k, rect(mid.0 - size, mid.1 - size, size * 2.0, size * 2.0), Act::None, Role::Still, &name);
    (hit.tip, hit.arc) = (true, Some(arc));
    from = to;
  }
}

fn study(u: &mut Ui, a: &App, c: &mut Col, s: &Study) {
  if let Some(e) = &s.exam {
    let days = when::local(e.at / 1000).day.number() - a.today.number();
    let at = c.take(TALL_ROW);
    let left = match days {
      0 => "today".to_string(),
      1 => "tomorrow".into(),
      n => format!("in {n} days"),
    };
    row(u, a, "exam", at, Front::Icon('\u{E7BE}', if days <= 3 { u.t.warn } else { u.t.text }), &e.name, &format!("{left}, {}", when::soon(e.at / 1000, a.now)), Act::OpenLuna("observatory"));
  }
  if s.due > 0 {
    let at = c.take(ROW);
    let n = if s.due == 1 { "1 review due".into() } else { format!("{} reviews due", s.due) };
    row(u, a, "due", at, Front::Icon('\u{E82D}', u.t.text), &n, "", Act::OpenLuna("observatory"));
  }
  if let Some(q) = &s.quiz {
    let w = c.r.w - S32;
    let f = BODY.lines(6);
    let front = u.height(&q.front, STRONG.lines(6), w);
    let back = if a.shown_quiz { u.height(&q.back, f, w) + S12 } else { 0.0 };
    let at = c.take(front + back + S32 + S12 + BUTTON);
    u.card(at);
    let inner = at.pad(S16);
    u.text(&q.front, rect(inner.x, inner.y, w, front), STRONG.lines(6), u.t.text);
    if a.shown_quiz {
      u.text(&q.back, rect(inner.x, inner.y + front + S12, w, back - S12), f, u.t.soft);
    }
    let foot = rect(inner.x, inner.b() - BUTTON, w, BUTTON);
    if a.shown_quiz {
      let grade = |g: &str| Act::Many(vec![Act::Luna(json!({ "type": "review", "id": q.id, "grade": g })), Act::Reveal(false)]);
      u.line_of_buttons("grade", foot, false, vec![(words("Again"), grade("again")), (words("Hard"), grade("hard")), (words("Good").kind(Kind::Main), grade("good")), (words("Easy"), grade("easy"))]);
    } else {
      u.line_of_buttons("grade", foot, false, vec![(words("Show the answer"), Act::Reveal(true))]);
    }
  }
}

pub fn mood_at(v: f32) -> i64 {
  ((v * 10.0).round() as i64).clamp(1, 10)
}

fn orbit(u: &mut Ui, a: &App, c: &mut Col, o: &Orbit) {
  let at = c.take(ROW);
  u.text("Mood", at.left(60.0), BODY, u.t.text);
  let mood = o.mood.unwrap_or(0).clamp(0, 10);
  let ink = if a.luna_up { crate::theme::hex(MOOD_INK[(mood as usize).saturating_sub(1)]) } else { u.t.soft.fade(0.4) };
  u.slider_in("mood", at.after(60.0).before(52.0), mood as f32 / 10.0, &if mood > 0 { format!("Mood, {mood} of 10") } else { "Mood, not set".into() }, Slide::Mood, ink);
  u.text(&if mood > 0 { format!("{mood}/10") } else { "Not set".into() }, at, SMALL.end(), u.t.soft);
  for (i, h) in o.habits.iter().take(12).enumerate() {
    let at = c.take(ROW);
    let more = if h.streak > 1 { format!("{} days in a row", h.streak) } else { String::new() };
    two_lines(u, at.pad2(S12, 0.0).before(56.0), &h.name, &more);
    u.switch(&format!("habit{i}"), at.pad2(S12, 0.0), h.done, &h.name, Act::Luna(json!({ "type": "habit", "id": h.id, "done": !h.done })));
  }
}

pub fn card(u: &mut Ui, a: &App, panel: Panel, r: Rect) -> f32 {
  let r = r.pad(PAD);
  let d = &a.today_data;
  let (title, tab) = match panel {
    Panel::Mail => ("Courier", "mail"),
    Panel::Tasks => ("Tasks", "tasks"),
    Panel::Trades => ("Ledger", "trades"),
    Panel::Financials => ("Vault", "financials"),
    Panel::Observatory => ("Observatory", "observatory"),
    _ => ("Orbit", "orbit"),
  };
  if d.at == 0 {
    return PAD * 2.0 + if a.luna_up {
      u.loading(r, 4);
      ROW * 4.0 + S8 * 3.0
    } else {
      need_luna(u, r, "Luna is not running")
    };
  }
  let count = |n: usize, one: &str, many: &str| match n {
    0 => String::new(),
    1 => format!("1 {one}"),
    n => format!("{n} {many}"),
  };
  let more = match panel {
    Panel::Mail => count(d.mail.len(), "needs you", "need you"),
    Panel::Tasks if d.tasks.as_ref().is_some_and(|t| t.upcoming > 0) => "Nothing left today".into(),
    Panel::Tasks => count(d.tasks.as_ref().map_or(0, |t| t.today.max(0) as usize), "for today", "for today"),
    Panel::Trades => count(d.ledger.as_ref().and_then(|l| l.unread).unwrap_or(0).max(0) as usize, "new fill", "new fills"),
    Panel::Orbit => d.orbit.as_ref().filter(|o| !o.habits.is_empty()).map_or(String::new(), |o| format!("{} of {} done", o.habits.iter().filter(|h| h.done).count(), o.habits.len())),
    _ => String::new(),
  };
  let mut body = head(u, r, title, &more);
  let mut above = 0.0;
  if panel == Panel::Tasks && d.tasks.is_some() {
    above = u.luna_field(a, body);
    body = rect(body.x, body.y + above, body.w, (body.h - above).max(0.0));
  }
  let area = rect(body.x, body.y, body.w, (body.h - BUTTON - S16).max(0.0));
  u.scroll("list", area, |u, r| {
    let mut c = Col::new(r);
    stale(u, a, &mut c);
    let nothing = |u: &mut Ui, c: &mut Col, icon: char, title: &str, more: &str| {
      let at = c.take(136.0);
      u.empty(at, icon, title, more);
    };
    match panel {
      Panel::Mail if d.mail.is_empty() => nothing(u, &mut c, '\u{E715}', "Nothing needs you", "Interviews, offers, follow-ups and parcels show here."),
      Panel::Mail => mail(u, a, &mut c, 20),
      Panel::Tasks => match &d.tasks {
        None => nothing(u, &mut c, '\u{E73E}', "Tasks are not installed", "Add them back in Luna's settings."),
        Some(t) if t.items.is_empty() && t.today > 0 => nothing(u, &mut c, '\u{E73E}', &count(t.today as usize, "task for today", "tasks for today"), "Open Tasks to see them."),
        Some(t) if t.items.is_empty() => nothing(u, &mut c, '\u{E73E}', "Nothing left for today", if t.all > 0 { "Your other tasks are for later." } else { "" }),
        Some(t) => tasks(u, a, &mut c, t),
      },
      Panel::Trades => match &d.ledger {
        Some(l) if l.pl.is_some() || !fills_today(a, l).is_empty() || l.rules.as_ref().is_some_and(|x| x.trades > 0 || !x.alerts.is_empty()) => trades(u, a, &mut c, l),
        Some(l) if !l.fills.is_empty() => nothing(u, &mut c, '\u{E9D9}', "No trades today", "Older fills are in Ledger."),
        _ => nothing(u, &mut c, '\u{E9D9}', "No trades yet", "Fills from your broker's mail show here."),
      },
      Panel::Financials => match d.money.as_ref().filter(|m| !m.flow.is_empty() || !m.cards.is_empty() || !m.budgets.is_empty()) {
        Some(m) => {
          if !m.flow.is_empty() {
            charts(u, a, &mut c, m);
          }
          money(u, a, &mut c, m, 20, 20);
        }
        None => nothing(u, &mut c, '\u{E8C7}', "Nothing in Vault yet", "Cash flow, spending, card payments and budgets show here."),
      },
      Panel::Observatory => match d.study.as_ref().filter(|s| s.exam.is_some() || s.due > 0 || s.quiz.is_some()) {
        Some(s) => study(u, a, &mut c, s),
        None => nothing(u, &mut c, '\u{E7BE}', "Nothing to review", "Exams and review cards from Observatory show here."),
      },
      _ => match &d.orbit {
        Some(o) => {
          orbit(u, a, &mut c, o);
          if o.habits.is_empty() {
            let at = c.take(ROW);
            u.text("No habits for today", at, BODY.mid(), u.t.soft);
          }
        }
        None => nothing(u, &mut c, '\u{E9D5}', "No habits yet", "Add one in Orbit to tick it here."),
      },
    }
    c.used()
  });
  let foot = rect(body.x, r.b() - BUTTON, body.w, BUTTON);
  u.line_of_buttons("open", foot, true, vec![(words(&format!("Open {title}")), Act::OpenLuna(tab))]);
  u.full("list") + above + HEAD + BUTTON + S16 + PAD * 2.0
}

fn tasks(u: &mut Ui, a: &App, c: &mut Col, t: &Tasks) {
  if t.upcoming > 0 {
    section(u, c, "Upcoming");
  }
  for x in &t.items {
    let at = c.take(if x.detail.is_empty() { ROW } else { TALL_ROW - S8 });
    let k = format!("task{}", x.id);
    let gone = a.sending.contains(&format!("task:{}", x.id));
    let open = if a.luna_up { Act::Many(vec![Act::Close, Act::Luna(json!({ "type": "open", "kind": "task", "id": x.id }))]) } else { Act::OpenLuna("tasks") };
    if !gone {
      u.feel(&k, at, ROUND, true);
    }
    let text = at.pad2(S12, 0.0).after(20.0 + S12);
    let ink = if gone { u.t.soft } else { u.t.text };
    if x.detail.is_empty() {
      u.text(&x.title, text, BODY, ink);
    } else {
      let mid = text.y + text.h / 2.0;
      u.text(&x.title, rect(text.x, mid - 18.0, text.w, 18.0), BODY, ink);
      u.text(&x.detail, rect(text.x, mid + 1.0, text.w, 16.0), SMALL, if x.overdue { u.t.warn } else { u.t.soft });
    }
    if !gone {
      let name = if x.detail.is_empty() { x.title.clone() } else { format!("{}, {}", x.title, x.detail) };
      u.hit(&k, at, open, Role::Item(false), &name);
    }
    let act = if gone || !a.luna_up { Act::None } else { Act::TaskDone(x.id.clone()) };
    u.tick(&format!("{k}~done"), at.left(44.0), gone, &format!("Mark {} as done", x.title), act);
  }
  let left = t.today + t.upcoming - t.items.iter().filter(|x| !x.overdue).count() as i64;
  if left > 0 {
    let at = c.take(20.0);
    u.text(&format!("{left} more in Tasks"), at, SMALL, u.t.soft);
  }
}

fn trades(u: &mut Ui, a: &App, c: &mut Col, l: &Ledger) {
  if l.pl.is_some() {
    result(u, a, c, l);
  } else {
    let at = c.take(20.0);
    u.text("No closed trades today", at, BODY, u.t.soft);
  }
  if let Some(x) = &l.rules {
    let at = c.take(TALL_ROW).columns(2, S8);
    let trades = if x.max_trades > 0 { format!("{} of {}", x.trades, x.max_trades) } else { x.trades.to_string() };
    let ink = |over: bool| if over { u.t.warn } else { u.t.text };
    fact(u, at[0], &trades, "Trades today", ink(x.max_trades > 0 && x.trades > x.max_trades));
    fact(u, at[1], &x.losses.to_string(), "Losses today", ink(x.losses > 0));
    let most = if a.cfg.private { 1 } else { x.alerts.len() };
    for y in x.alerts.iter().take(most) {
      let text = rule_text(a.cfg.private, &y.text);
      let f = BODY.lines(3);
      let w = c.r.w - S12 * 2.0 - 20.0 - S12;
      let h = u.height(text, f, w).max(20.0) + S12 * 2.0;
      let at = c.take(h);
      u.card(at);
      u.icon('\u{E7BA}', rect(at.x + S12, at.y + S12, 20.0, 20.0), 15.0, u.t.warn);
      u.text(text, rect(at.x + S12 + 20.0 + S12, at.y + S12, w, h - S12 * 2.0), f, u.t.text);
    }
  }
  if !fills_today(a, l).is_empty() {
    section(u, c, "Fills");
    fills(u, a, c, l, 20);
  }
}

#[cfg(test)]
mod tests {
  use super::mood_at;

  #[test]
  fn the_mood_bar_gives_whole_steps_from_1_to_10() {
    assert_eq!([0.0, 0.04, 0.16, 0.5, 0.96, 1.0].map(mood_at), [1, 1, 2, 5, 10, 10]);
    for n in 1..10 {
      let at = n as f32 / 10.0;
      assert_eq!((mood_at(at), mood_at(at + 0.1), mood_at(at - 0.1)), (n, n + 1, (n - 1).max(1)));
    }
  }
}
