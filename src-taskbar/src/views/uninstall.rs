use super::*;
use crate::act::Field;
use crate::anim::QUICK;
use crate::store::file_name;
use crate::sys::installed::Program;
use crate::sys::leftovers::{Group, Item, Thing};
use crate::sys::uninstaller::Answer;
use crate::uninstall::{Do, Fate, Page, Sort};
use crate::when;

const SIZE: f32 = 72.0;
const TICK: f32 = 24.0;
const ITEM: f32 = 64.0;

pub fn draw(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let s = &a.uninstall;
  if a.cfg.private && s.page != Page::Run {
    u.empty(rect(r.x, r.y, r.w, 200.0), '\u{ED1A}', "Privacy mode is on", "Turn it off to see and uninstall your apps.");
    return 200.0;
  }
  let old = std::mem::replace(&mut u.m.place, String::new());
  u.m.place = format!("{old}:{:?}", s.page);
  let used = match s.page {
    Page::List => list(u, a, r),
    Page::Ask => ask(u, a, r),
    Page::Run => run(u, a, r),
    Page::Left => left(u, a, r),
    Page::Done => done(u, a, r),
  };
  u.m.place = old;
  used
}

fn count(n: usize, one: &str) -> String {
  if n == 1 { format!("1 {one}") } else { format!("{n} {one}s") }
}

fn go(d: Do) -> Act {
  Act::Uninstall(d)
}

fn tickable(u: &mut Ui, k: &str, at: Rect, on: bool, name: &str, act: Act) {
  u.feel(k, at, ROUND, true);
  let p = u.spring(&format!("{k}~tick"), on as u8 as f32, SOFT).clamp(0.0, 1.0);
  let glow = u.spring(&format!("{k}~near"), u.hot(k) as u8 as f32, QUICK).clamp(0.0, 1.0);
  let dot = rect(at.x + S8, at.y, 20.0, at.h).boxed(20.0, 20.0);
  u.c.outline(dot, 10.0, 1.5, u.t.soft.fade(1.0 - p));
  u.c.fill(dot, 10.0, u.t.accent.fade(p));
  u.icon('\u{E73E}', dot, 11.0, u.t.soft.fade(glow).toward(u.t.on_accent, p));
  u.hit(k, at, act, Role::Toggle(on), name);
}

fn foot_of(r: Rect) -> (Rect, Rect) {
  (rect(r.x, r.y, r.w, r.h - BUTTON - S16), rect(r.x, r.b() - BUTTON, r.w, BUTTON))
}

fn all(u: &mut Ui, row: Rect, on: bool, d: Do) {
  let s = if on { b('\u{E8E6}', "Clear selection") } else { b('\u{E8B3}', "Select all") };
  u.button("all", row.before(S4).right(BUTTON), s, go(d));
}

fn head(u: &mut Ui, r: Rect, title: &str, back: bool) -> f32 {
  let at = rect(r.x, r.y, r.w, BUTTON);
  u.button("back", rect(at.x, at.y, BUTTON, BUTTON), b('\u{E72B}', "Back to installed apps").when(back), go(Do::Back));
  u.text(title, at.after(BUTTON + S8).before(BUTTON + S12), TITLE, u.t.text);
  BUTTON + S12
}

fn front(p: &Program) -> Front<'_> {
  Front::Picture(&p.picture, '\u{E74C}')
}

fn about(p: &Program, sort: Sort, now: i64) -> String {
  let when = match sort {
    Sort::Used if p.used == 0 => "No recorded use".into(),
    Sort::Used => match when::ago(p.used, now).as_str() {
      "now" => "Used just now".into(),
      t => format!("Used {t} ago"),
    },
    _ if p.at == 0 => String::new(),
    _ => format!("Installed {}", when::local(p.at).day.written("MMM d, yyyy")),
  };
  let broken = if p.broken { "Uninstaller missing" } else { "" };
  let list = if sort == Sort::Size { [p.maker.as_str(), broken, &when] } else { [when.as_str(), broken, &p.maker] };
  list.into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" · ")
}

fn list(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let s = &a.uninstall;
  let Some(apps) = &s.list else {
    u.loading(rect(r.x, r.y, r.w, 280.0), 6);
    return 280.0;
  };
  u.field(Field::Apps, rect(r.x, r.y, r.w, ROW), "Find an app or its maker", Some('\u{E721}'));
  let bar = rect(r.x, r.y + ROW + S8, r.w, 36.0);
  let tabs = [(Sort::Size, "Size"), (Sort::Date, "Installed"), (Sort::Used, "Last used")].map(|(x, name)| (' ', name, go(Do::Sort(x)), s.sort == x));
  u.tabs("sort", bar, &tabs, true);
  let top = bar.b() + S12 - r.y;
  let picked = s.chosen();
  let (body, foot) = if picked.is_empty() { (r, r) } else { foot_of(r) };
  u.scroll("list", rect(r.x, r.y + top, r.w, body.h - top), |u, r| {
    let mut c = Col::new(r);
    if let Some(p) = &s.problem {
      paragraph(u, &mut c, p, 4, u.t.warn);
    }
    if let Some(l) = &s.last {
      let at = c.take(ROW);
      let done = match when::ago(l.at, a.now).as_str() {
        "now" => "Removed just now".into(),
        t => format!("Removed {t} ago"),
      };
      row_to(u, a, "last", at, 72.0, Front::Icon('\u{E7A7}', u.t.text), &format!("Leftovers of {}", l.name), &done, Act::None);
      u.line_of_buttons("undo", at.before(S4), true, vec![(words("Undo").when(!s.busy), go(Do::Undo))]);
    }
    let shown = s.shown(a.text(Field::Apps));
    if a.text(Field::Apps).trim().is_empty() {
      let at = c.take(ROW);
      row_to(u, a, "orphans", at, S24, Front::Icon('\u{EA99}', u.t.text), "Leftovers of removed apps", "Folders and entries whose app is gone", go(Do::Orphans));
      u.icon('\u{E76C}', at.before(S12).right(12.0), 10.0, u.t.soft);
    }
    if apps.iter().all(|p| !p.shown()) {
      let at = c.take(160.0);
      u.empty(at, '\u{E71D}', "No apps to uninstall", "Apps you install show here.");
    } else if shown.is_empty() {
      paragraph(u, &mut c, "No app has that name.", 1, u.t.soft);
    } else {
      let at = c.take(BUTTON);
      u.heading(&count(shown.len(), "app"), at.before(BUTTON + S12));
      all(u, at, shown.iter().all(|p| s.picked.contains(&p.id)), Do::PickAll);
    }
    for p in shown {
      let at = c.take(ROW);
      if !u.visible(at.y, at.h) {
        continue;
      }
      let detail = about(p, s.sort, a.now);
      tickable(u, &format!("a{}", p.id), at.before(BUTTON + S8), s.picked.contains(&p.id), &format!("{}, {detail}", p.name), go(Do::Pick(p.id.clone())));
      row_to(u, a, &p.id, at.after(TICK), SIZE + BUTTON + S8, front(p), &p.name, &detail, Act::None);
      let end = at.before(S4);
      let size = if p.size > 0 { bytes(p.size) } else if s.measuring { "…".into() } else { String::new() };
      u.text(&size, end.before(BUTTON + S8), BODY.end(), u.t.soft);
      u.button(&format!("x{}", p.id), rect(end.r() - BUTTON, at.y + 4.0, BUTTON, BUTTON), b('\u{E74D}', "Uninstall…"), go(Do::One(p.id.clone())));
    }
    c.used()
  });
  if picked.is_empty() {
    return top + u.full("list");
  }
  let size = picked.iter().map(|p| p.size).sum::<u64>();
  let label = format!("Uninstall {}…", picked.len());
  let line = vec![(words("Clear"), go(Do::Clear)), (words(&label).kind(Kind::Main), go(Do::Ask))];
  let w = u.line_of_buttons("foot", foot, true, line);
  u.text(&format!("{} picked{}", picked.len(), if size > 0 { format!(" · {}", bytes(size)) } else { String::new() }), foot.before(w + S8), BODY, u.t.soft);
  top + u.full("list") + BUTTON + S16
}

fn ask(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let picked = a.uninstall.chosen();
  let title = match &picked[..] {
    [p] => format!("Uninstall {}?", p.name),
    _ => format!("Uninstall {} apps?", picked.len()),
  };
  let top = head(u, r, &title, true);
  let (body, foot) = foot_of(r);
  u.scroll("list", rect(r.x, r.y + top, r.w, body.h - top), |u, r| {
    let mut c = Col::new(r);
    let intro = if picked.len() == 1 { "Luna closes it if it is open, uninstalls it, then shows what it left behind so you can choose what else goes." } else { "One after another, Luna closes each app, uninstalls it, then shows what they left behind so you can choose what else goes." };
    paragraph(u, &mut c, intro, 4, u.t.soft);
    for p in &picked {
      let note = if p.store() {
        "Windows deletes its data, saves and sign-ins with it. This cannot be undone."
      } else if p.broken {
        "Its uninstaller is missing. Luna can remove its entry and files instead."
      } else {
        "Its own uninstaller opens. It may ask you questions."
      };
      let w = c.r.w - S24 - 28.0 - S12;
      let f = SMALL.lines(3);
      let tall = u.height(note, f, w);
      let at = c.take(S24 + 18.0 + S4 + tall);
      u.card(at);
      let inner = at.pad(S12);
      u.picture_or(a.picture(&p.picture), rect(inner.x, inner.y + (inner.h - 28.0) / 2.0, 28.0, 28.0), 4.0, '\u{E74C}');
      let side = inner.after(28.0 + S12);
      let size = if p.size > 0 { bytes(p.size) } else { String::new() };
      u.text(&p.name, rect(side.x, side.y, side.w - SIZE, 18.0), STRONG, u.t.text);
      u.text(&size, rect(side.x, side.y, side.w, 18.0), SMALL.end(), u.t.soft);
      u.text(note, rect(side.x, side.y + 22.0, side.w, tall), f, if p.store() { u.t.warn } else { u.t.soft });
    }
    c.used()
  });
  let label = if picked.len() == 1 { "Uninstall".to_string() } else { format!("Uninstall {} apps", picked.len()) };
  u.line_of_buttons("foot", foot, true, vec![(words("Cancel"), go(Do::Back)), (words(&label).kind(Kind::Danger).when(!picked.is_empty()), go(Do::Go))]);
  top + u.full("list") + BUTTON + S16
}

fn fate(u: &Ui, f: &Fate) -> (String, Option<(char, Color)>) {
  let quiet = u.t.soft;
  match f {
    Fate::Waiting => ("Waiting its turn".into(), None),
    Fate::Closing => ("Closing it…".into(), Some(('\u{E916}', quiet))),
    Fate::StillOpen => ("Still open".into(), Some(('\u{E7BA}', u.t.warn))),
    Fate::Running => ("Uninstalling… Its uninstaller may ask you something.".into(), Some(('\u{E916}', quiet))),
    Fate::Gone => ("Uninstalled".into(), Some(('\u{E73E}', u.t.good))),
    Fate::Broken => ("Its uninstaller is missing".into(), Some(('\u{E7BA}', u.t.warn))),
    Fate::Skipped => ("Skipped, still installed".into(), Some(('\u{E738}', quiet))),
    Fate::Failed(e) => (e.clone(), Some(('\u{E783}', u.t.bad))),
  }
}

fn outcome(u: &mut Ui, a: &App, c: &mut Col, p: &Program, f: &Fate) {
  let (said, mark) = fate(u, f);
  let font = SMALL.lines(4);
  let w = c.r.w - S24 - 28.0 - S12 - 28.0;
  let tall = u.height(&said, font, w);
  let at = c.take((18.0 + tall + S16).max(ROW));
  if !u.visible(at.y, at.h) {
    return;
  }
  let inner = at.pad2(S12, S8);
  let hidden = a.cfg.private;
  u.picture_or(a.picture(&p.picture).filter(|_| !hidden), rect(inner.x, inner.y + (inner.h - 28.0) / 2.0, 28.0, 28.0), 4.0, '\u{E74C}');
  let side = inner.after(28.0 + S12);
  u.text(if hidden { "App" } else { &p.name }, rect(side.x, side.y, w, 18.0), BODY, u.t.text);
  u.text(&said, rect(side.x, side.y + 18.0, w, tall), font, u.t.soft);
  if let Some((i, ink)) = mark {
    u.icon(i, inner.right(20.0), 14.0, ink);
  }
}

fn run(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let s = &a.uninstall;
  let going = s.running();
  let top = head(u, r, if going { "Uninstalling" } else { "Nothing was uninstalled" }, !going);
  let (body, foot) = foot_of(r);
  u.scroll("list", rect(r.x, r.y + top, r.w, body.h - top), |u, r| {
    let mut c = Col::new(r);
    for (i, (p, f)) in s.queue.iter().enumerate() {
      outcome(u, a, &mut c, p, f);
      fold(u, &mut c, &format!("open{i}"), *f == Fate::StillOpen, |u, c| {
        let note = "It did not close when asked. It may have unsaved work: look at its window, then try again. Ending it loses what is not saved.";
        let f = SMALL.lines(5);
        let tall = u.height(note, f, c.r.w - S24);
        let at = c.take(S24 + tall + S12 + BUTTON);
        u.card(at);
        let inner = at.pad(S12);
        u.text(note, rect(inner.x, inner.y, inner.w, tall), f, u.t.text);
        let line = vec![(words("Skip it"), go(Do::Answer(Answer::Skip))), (words("End it").kind(Kind::Danger), go(Do::Answer(Answer::End))), (words("Try again").kind(Kind::Main), go(Do::Answer(Answer::Again)))];
        u.line_of_buttons(&format!("answer{i}"), rect(inner.x, inner.b() - BUTTON, inner.w, BUTTON), true, line);
      });
    }
    c.used()
  });
  let line = if going { vec![(words("Stop waiting"), go(Do::Stop))] } else { vec![(words("Done").kind(Kind::Main), go(Do::Back))] };
  let w = u.line_of_buttons("foot", foot, true, line);
  if going {
    let over = s.queue.iter().filter(|q| q.1.over()).count();
    u.text(&format!("{over} of {} done", s.queue.len()), foot.before(w + S8), BODY, u.t.soft);
  }
  top + u.full("list") + BUTTON + S16
}

fn glyph(t: &Thing) -> char {
  match t {
    Thing::Folder { .. } => '\u{E8B7}',
    Thing::Shortcut { .. } => '\u{E71B}',
    Thing::Key { .. } | Thing::Value { .. } => '\u{E74C}',
    Thing::Service { .. } => '\u{E912}',
    Thing::Task { .. } => '\u{E823}',
    Thing::Rule { .. } => '\u{E83D}',
  }
}

fn kind(t: &Thing) -> &'static str {
  match t {
    Thing::Folder { .. } => "Folder",
    Thing::Shortcut { .. } => "Shortcut",
    Thing::Key { .. } => "Registry key",
    Thing::Value { path, .. } if path.to_lowercase().contains(r"currentversion\run") => "Startup entry",
    Thing::Value { .. } => "Registry value",
    Thing::Service { .. } => "Service",
    Thing::Task { .. } => "Scheduled task",
    Thing::Rule { .. } => "Firewall rule",
  }
}

fn item(u: &mut Ui, a: &App, c: &mut Col, i: usize, x: &Item, many: bool) {
  let s = &a.uninstall;
  let at = c.take(ITEM);
  if !u.visible(at.y, at.h) {
    return;
  }
  let place = x.thing.place();
  let (name, spot) = match &x.thing {
    Thing::Service { name } => (name.clone(), kind(&x.thing).to_string()),
    Thing::Rule { rule } => (rule.name.clone(), kind(&x.thing).to_string()),
    Thing::Value { name, .. } => (name.clone(), kind(&x.thing).to_string()),
    Thing::Task { .. } => (file_name(&place), kind(&x.thing).to_string()),
    _ => (file_name(&place), place.clone()),
  };
  let why = if many && !x.app.is_empty() { format!("{}: {}", x.app, x.why) } else { x.why.clone() };
  let folder = matches!(x.thing, Thing::Folder { .. });
  let tail = if folder { BUTTON + S8 } else { 0.0 };
  let label = format!("{}: {name}, {why}{}", kind(&x.thing), if x.admin { ", needs administrator rights" } else { "" });
  tickable(u, &format!("i{i}"), at.before(tail), s.left.ticked.contains(&i), &label, go(Do::Tick(i)));
  let inner = at.after(TICK).pad2(S12, 0.0);
  u.icon(glyph(&x.thing), inner.left(20.0), 15.0, u.t.text);
  let text = inner.after(20.0 + S12).before(BUTTON + S8);
  let size = if x.size > 0 { bytes(x.size) } else { String::new() };
  let wide = u.width(&size, SMALL).ceil();
  let line = rect(text.x, at.y + S8, text.w, 18.0);
  u.text(&size, line, SMALL.end(), u.t.soft);
  let mut title = line.before(wide + S8);
  if x.admin {
    let w = u.width(&name, BODY).ceil().min(title.w - 18.0);
    u.icon('\u{EA18}', rect(title.x + w + 4.0, title.y, 14.0, title.h), 11.0, u.t.soft);
    title.w = w + 1.0;
  }
  u.text(&name, title, BODY, u.t.text);
  u.text(&space::tail_of(u, &spot, text.w), rect(text.x, at.y + 26.0, text.w, 16.0), SMALL, u.t.soft);
  u.text(&why, rect(text.x, at.y + 42.0, text.w, 16.0), SMALL, u.t.soft);
  if folder {
    let open = rect(at.r() - S4 - BUTTON, at.y + (at.h - BUTTON) / 2.0, BUTTON, BUTTON);
    u.button(&format!("o{i}"), open, b('\u{E838}', "Look inside"), Act::Url(format!("{}\\", place.trim_end_matches('\\'))));
  }
}

fn left(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let s = &a.uninstall;
  let title = match &s.left.gone[..] {
    _ if s.left.orphans => "Leftovers of removed apps".into(),
    [g] => format!("Left by {}", g.name),
    all => format!("Left by {} apps", all.len()),
  };
  let top = head(u, r, &title, !s.busy);
  let Some(items) = &s.left.items else {
    u.text("Looking through folders, settings, services and tasks…", rect(r.x, r.y + top, r.w, 20.0), BODY, u.t.soft);
    u.loading(rect(r.x, r.y + top + 28.0, r.w, 200.0), 4);
    return top + 228.0;
  };
  if !items.is_empty() && !s.busy {
    all(u, rect(r.x, r.y, r.w, BUTTON), s.left.ticked.len() == items.len(), Do::TickAll);
  }
  let missed: Vec<_> = s.queue.iter().filter(|q| matches!(q.1, Fate::Failed(_) | Fate::Skipped)).collect();
  let asking = s.asking.map(|g| question(s.ticked(false), s.ticked(true), g));
  let note = asking.as_ref().map_or(0.0, |q| u.height(&q.1, SMALL.lines(8), r.w - S24));
  let tall = if asking.is_some() { S24 + 24.0 + note + S12 + BUTTON } else { BUTTON };
  let (body, foot) = (r.h - tall - S16, rect(r.x, r.b() - tall, r.w, tall));
  u.scroll("list", rect(r.x, r.y + top, r.w, body - top), |u, r| {
    let mut c = Col::new(r);
    if !missed.is_empty() {
      section(u, &mut c, "Not uninstalled");
      for (p, f) in &missed {
        outcome(u, a, &mut c, p, f);
      }
    }
    if items.is_empty() {
      let at = c.take(160.0);
      let more = if s.left.orphans { "No folders or entries of removed apps were found." } else { "The uninstaller cleaned up after itself." };
      u.empty(at, '\u{E73E}', "Nothing was left behind", more);
      return c.used();
    }
    if s.left.orphans {
      paragraph(u, &mut c, "These seem to belong to apps that are gone. Luna cannot be certain, so nothing is ticked.", 3, u.t.soft);
    }
    let many = s.left.gone.len() > 1 || s.left.orphans;
    for (g, name, more) in [
      (Group::Sure, "Belongs to it for certain", ""),
      (Group::Guess, "Might belong to it", "The name matches, but another app could own these. Look before you tick."),
      (Group::Saved, "Saved data and settings", "May hold saves, projects, sign-ins or settings. Luna asks once more before it removes these."),
    ] {
      if items.iter().all(|x| x.group != g) {
        continue;
      }
      let name = match g {
        Group::Sure if many => "Belongs to them for certain",
        Group::Guess if many => "Might belong to them",
        _ => name,
      };
      section(u, &mut c, name);
      if !more.is_empty() {
        let f = SMALL.lines(3);
        let at = c.take(u.height(more, f, r.w));
        u.text(more, at, f, u.t.soft);
      }
      for (i, x) in items.iter().enumerate().filter(|(_, x)| x.group == g) {
        item(u, a, &mut c, i, x, many);
      }
    }
    c.used()
  });
  if let Some((title, more, keep, yes)) = asking {
    u.card(foot);
    let inner = foot.pad(S12);
    u.text(&title, rect(inner.x, inner.y, inner.w, 20.0), STRONG, u.t.text);
    u.text(&more, rect(inner.x, inner.y + 24.0, inner.w, note), SMALL.lines(8), u.t.soft);
    u.line_of_buttons(&format!("sure{:?}", s.asking), rect(inner.x, inner.b() - BUTTON, inner.w, BUTTON), true, vec![(words(keep), go(Do::Spare)), (words(yes).kind(Kind::Danger), go(Do::Yes))]);
  } else if items.is_empty() {
    u.line_of_buttons("foot", foot, true, vec![(words("Done").kind(Kind::Main), go(Do::Back))]);
  } else {
    let n = s.left.ticked.len();
    let size: u64 = s.ticked(false).iter().chain(&s.ticked(true)).map(|x| x.size).sum();
    let line = vec![(words("Keep all").when(!s.busy), go(Do::Back)), (words(if s.busy { "Removing…" } else { "Remove…" }).kind(Kind::Danger).when(n > 0 && !s.busy), go(Do::Remove))];
    let w = u.line_of_buttons("foot", foot, true, line);
    u.text(&format!("{n} of {} ticked{}", items.len(), if size > 0 { format!(" · {}", bytes(size)) } else { String::new() }), foot.before(w + S8), BODY, u.t.soft);
  }
  top + u.full("list") + tall + S16
}

pub fn question(plain: Vec<&Item>, saved: Vec<&Item>, g: Group) -> (String, String, &'static str, &'static str) {
  let admin = plain.iter().chain(&saved).filter(|x| x.admin).count();
  let asks = if admin > 0 { format!(" {} administrator rights, so Windows asks you once.", if admin == 1 { "1 needs".into() } else { format!("{admin} need") }) } else { String::new() };
  if g == Group::Saved {
    let names: Vec<String> = saved.iter().take(3).map(|x| x.thing.place()).collect();
    let rest = saved.len().saturating_sub(names.len());
    let more = if rest > 0 { format!(" and {rest} more") } else { String::new() };
    let keep = if plain.is_empty() { "Keep it" } else { "Keep saved data" };
    return ("Remove saved data too?".into(), format!("{}{more}. Saves, projects, sign-ins or settings in there go with it. Files go to the Recycle Bin and Undo brings them back.{}", names.join(", "), if plain.is_empty() { &asks } else { "" }), keep, "Remove saved data");
  }
  (format!("Remove {}?", count(plain.len(), "thing")), format!("Files go to the Recycle Bin and the rest is backed up first, so Undo can bring it all back.{asks}"), "Keep", "Remove")
}

fn done(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let s = &a.uninstall;
  let Some(d) = &s.done else { return 0.0 };
  let title = if d.undone { "Brought back" } else if d.count == 0 { "Nothing was removed" } else { "Cleaned up" };
  let top = head(u, r, title, !s.busy);
  let (body, foot) = foot_of(r);
  u.scroll("list", rect(r.x, r.y + top, r.w, body.h - top), |u, r| {
    let mut c = Col::new(r);
    let n = count(d.count, "thing");
    if d.count > 0 {
      let at = c.take(140.0);
      let (what, more) = if d.undone { (format!("{n} back in place"), String::new()) } else { (format!("Removed {n}"), if d.size > 0 { format!("{} is in the Recycle Bin. Empty it to free the space.", bytes(d.size)) } else { "Undo can bring it back.".into() }) };
      u.empty(at, if d.undone { '\u{E7A7}' } else { '\u{E73E}' }, &what, &more);
    }
    if !d.failed.is_empty() {
      section(u, &mut c, if d.undone { "Could not be brought back" } else { "Still there" });
    }
    for (place, why) in &d.failed {
      let f = SMALL.lines(3);
      let tall = if why.is_empty() { 0.0 } else { u.height(why, f, r.w - S24) };
      let own = BODY.lines(3);
      let high = u.height(place, own, r.w - S24);
      let at = c.take(S16 + high + tall);
      u.card(at);
      let inner = at.pad2(S12, S8);
      u.text(place, rect(inner.x, inner.y, inner.w, high), own, u.t.text);
      u.text(why, rect(inner.x, inner.y + high, inner.w, tall), f, u.t.soft);
    }
    c.used()
  });
  let mut line = vec![(words("Done").kind(Kind::Main).when(!s.busy), go(Do::Back))];
  if d.undo {
    line.insert(0, (words(if s.busy { "Undoing…" } else { "Undo" }).when(!s.busy), go(Do::Undo)));
  }
  u.line_of_buttons("foot", foot, true, line);
  top + u.full("list") + BUTTON + S16
}
