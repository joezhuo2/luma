use super::*;
use crate::anim::QUICK;
use crate::space::Do;
use crate::store::file_name;
use crate::sys::caches::Kind;
use crate::sys::clean::Plan;
use crate::sys::space::{Cache, Folder};
use crate::sys::stats::Disk;
use crate::when;

const FEW: usize = 8;
const SIZE: f32 = 72.0;
const TICK: f32 = 24.0;

pub fn card(u: &mut Ui, a: &App, c: &mut Col, disks: &[Disk]) {
  let open = a.space.open;
  let top = rect(c.r.x, c.y, c.r.w, disks.len() as f32 * (S32 + S8) - S8 + S24);
  let p = u.m.anims.value(&u.key("space~fold")).unwrap_or(0.0).clamp(0.0, 1.0);
  let more = if p < 0.005 { 0.0 } else { (u.full("space") + S8) * p };
  u.card(rect(top.x, top.y, top.w, top.h + more));
  u.feel("disks", top, ROUND, true);
  let turn = u.spring("disks~turn", open as u8 as f32, QUICK).clamp(0.0, 1.0);
  let arrow = rect(top.x + S12, top.y, 12.0, top.h);
  u.icon('\u{E76C}', arrow, 10.0, u.t.soft.fade(1.0 - turn));
  u.icon('\u{E70D}', arrow, 10.0, u.t.soft.fade(turn));
  let mut list = Col::new(rect(arrow.r() + S12, top.y + S12, top.r() - S12 - arrow.r() - S12, top.h - S24));
  for (i, d) in disks.iter().enumerate() {
    tabs::disk(u, &mut list, i, d);
  }
  u.hit("disks", top, Act::Space(Do::Fold), Role::Toggle(open), "Largest folders and build caches");
  let mut body = Col { r: rect(top.x + S12, top.y, top.w - S24, top.h), y: top.b() };
  fold(u, &mut body, "space", open, |u, c| {
    inside(u, a, c, disks);
    c.skip(S4);
  });
  c.y = body.y + S8;
}

fn inside(u: &mut Ui, a: &App, c: &mut Col, disks: &[Disk]) {
  let s = &a.space;
  if s.asking.is_none() {
    u.m.shown = None;
  }
  let of = s.of.as_ref().map(|p| if a.cfg.private { "this folder".into() } else { file_name(p) });
  if let Some(name) = &of {
    let at = c.take(BUTTON);
    let back = words("All disks");
    let w = u.button_width(&back);
    u.text(name, at.before(w + S8), STRONG, u.t.text);
    u.button("all-disks", at.right(w), back.when(s.busy.is_none()), Act::Space(Do::All));
  }
  let at = c.take(BUTTON);
  if let (Some((seen, folders)), true) = (s.scan, of.is_some()) {
    u.text(&format!("Scanning… {}", bytes(seen)), rect(at.x, at.y, at.w, 20.0), SMALL, u.t.soft);
    u.text(&format!("{folders} folders"), rect(at.x, at.y, at.w, 20.0), SMALL.end(), u.t.soft);
    u.shimmer(rect(at.x, at.b() - 6.0, at.w, 6.0), 3.0, at);
  } else if let Some((seen, folders)) = s.scan {
    let all = disks.iter().map(|d| d.used).sum::<u64>().max(1);
    u.text(&format!("Scanning… {} of {}", bytes(seen), bytes(all)), rect(at.x, at.y, at.w, 20.0), SMALL, u.t.soft);
    u.text(&format!("{folders} folders"), rect(at.x, at.y, at.w, 20.0), SMALL.end(), u.t.soft);
    u.meter("scan", rect(at.x, at.b() - 6.0, at.w, 6.0), (seen as f64 / all as f64) as f32, u.t.accent);
  } else {
    let said = s.found.as_ref().map_or(if s.busy.is_some() { "Scans once the cleanup is done" } else { "Not scanned yet" }.into(), |f| match when::ago(f.at, a.now).as_str() {
      "now" => "Scanned just now".into(),
      t => format!("Scanned {t} ago"),
    });
    u.text(&said, at.before(BUTTON + S8), SMALL, u.t.soft);
    u.button("rescan", at.right(BUTTON), b('\u{E72C}', "Scan again").when(s.busy.is_none()), Act::Space(Do::Again));
  }
  let Some(f) = &s.found else {
    if s.scan.is_some() {
      let at = c.take(3.0 * (ROW + S8) - S8);
      u.loading(at, 3);
    }
    return;
  };
  if a.cfg.private {
    paragraph(u, c, "Privacy mode hides the names. Turn it off to clean up.", 2, u.t.soft);
  }
  section(u, c, "Largest folders");
  if f.folders.is_empty() {
    paragraph(u, c, if of.is_some() { "No folder of 1 MB or more in here." } else { "No large folders." }, 1, u.t.soft);
  }
  for x in &f.folders {
    folder(u, a, c, x);
  }
  let shown = if s.more { f.caches.len() } else { FEW };
  let mut last = None;
  for x in f.caches.iter().take(shown) {
    let old = x.old(a.now);
    if last.replace(old) != Some(old) {
      section(u, c, if old { "Build caches, untouched for 2 weeks" } else { "Build caches, used lately" });
    }
    cache(u, a, c, x);
  }
  if f.caches.is_empty() {
    section(u, c, "Build caches");
    paragraph(u, c, "No build caches found.", 1, u.t.soft);
  }
  if f.caches.len() > FEW {
    let at = c.take(BUTTON);
    let label = if s.more { "Show fewer".into() } else { format!("Show all {}", f.caches.len()) };
    u.line_of_buttons("more", at, false, vec![(words(&label), Act::Space(Do::More))]);
  }
}

pub fn tail_of(u: &Ui, path: &str, w: f32) -> String {
  let mut s = path.to_string();
  let mut rest = path;
  while u.width(&s, SMALL) > w {
    let Some((_, r)) = rest.split_once('\\').filter(|r| r.1.contains('\\')) else { break };
    rest = r;
    s = format!("…\\{rest}");
  }
  s
}

struct Line<'a> {
  icon: char,
  title: &'a str,
  before: &'a str,
  plan: Plan,
  stays: bool,
}

fn line(u: &mut Ui, a: &App, c: &mut Col, l: Line) {
  let path = &l.plan.path;
  let whole = c.take(ROW);
  let hidden = a.cfg.private;
  let at = if hidden { whole } else { whole.after(TICK) };
  if u.visible(at.y, at.h) {
    let busy = a.space.busy.as_ref() == Some(path);
    let waits = a.space.queue.iter().any(|x| x.path == *path);
    let shown = if hidden { String::new() } else { tail_of(u, path, at.w - S12 * 3.0 - 20.0 - SIZE - BUTTON - S16 - u.width(l.before, SMALL)) };
    let detail = format!("{}{shown}", l.before);
    let go = if hidden { Act::None } else if l.icon == '\u{E74D}' { Act::BinOpen } else { Act::Url(format!("{}\\", path.trim_end_matches('\\'))) };
    row_to(u, a, &format!("sp{path}"), at, SIZE + BUTTON + S8, Front::Icon(l.icon, u.t.text), l.title, &detail, go);
    let end = at.before(S4);
    u.text(&if busy { "Cleaning…".into() } else if waits { "Waiting…".into() } else { bytes(l.plan.size) }, end.before(BUTTON + S8), BODY.end(), u.t.soft);
    if !l.stays && !hidden {
      let name = if l.plan.kind.is_some() { "Delete this cache" } else { "Move to the Recycle Bin" };
      u.button(&format!("rm{path}"), rect(end.r() - BUTTON, at.y + 4.0, BUTTON, BUTTON), b('\u{E74D}', name).when(a.space.busy.is_none()), Act::Space(Do::Ask(path.clone())));
      if a.space.busy.is_none() {
        let on = a.space.picked.iter().any(|x| x.path == *path);
        u.tick(&format!("pick{path}"), whole.left(TICK), on, &format!("Pick {}", l.title), Act::Space(Do::Pick(l.plan.clone())));
      }
    }
  }
  let asking = a.space.asking.as_ref() == Some(path) && !hidden;
  let (key, top) = (format!("ask{path}"), c.y);
  fold(u, c, &key, asking, |u, c| confirm(u, c, l.plan.clone()));
  if asking {
    show_it(u, path, top, u.full(&key));
  }
}

fn folder(u: &mut Ui, a: &App, c: &mut Col, f: &Folder) {
  let bin = file_name(&f.path).eq_ignore_ascii_case("$recycle.bin");
  let name = if bin { "Recycle Bin".into() } else if a.cfg.private { "Folder".into() } else { file_name(&f.path) };
  let plan = Plan { path: f.path.clone(), size: f.size, kind: None, git: f.git };
  line(u, a, c, Line { icon: if bin { '\u{E74D}' } else { '\u{E8B7}' }, title: &name, before: "", plan, stays: f.stays.is_some() });
}

fn cache(u: &mut Ui, a: &App, c: &mut Col, x: &Cache) {
  let project = std::path::Path::new(&x.path).parent().map(|p| file_name(&p.to_string_lossy())).filter(|_| x.kind.of_a_project() && !a.cfg.private);
  let title = project.map_or(x.kind.label().into(), |p| format!("{} · {p}", x.kind.label()));
  let age = match when::ago(x.touched, a.now).as_str() {
    _ if x.kind == Kind::Temp => "Older than 2 days  ".into(),
    "now" => "Changed just now  ".into(),
    t => format!("Changed {t} ago  "),
  };
  let plan = Plan { path: x.path.clone(), size: x.size, kind: Some(x.kind), git: false };
  line(u, a, c, Line { icon: '\u{E9F5}', title: &title, before: &age, plan, stays: x.stays });
}

pub fn question(p: &Plan) -> (&'static str, String, &'static str) {
  let size = bytes(p.size);
  match p.kind {
    Some(Kind::Temp) => ("Delete old temporary files for good?", format!("{size} that nothing changed for 2 days. This cannot be undone. Files in use stay."), "Delete for good"),
    Some(_) => ("Delete this cache for good?", format!("{size}. This cannot be undone, but the next build or install makes it again. Files in use stay."), "Delete for good"),
    None => ("Move this folder to the Recycle Bin?", format!("{size} with everything in it.{} You can restore it from the Recycle Bin.", if p.git { " It is a Git repository, with its history." } else { "" }), "Move to Recycle Bin"),
  }
}

pub fn question_all(l: &[Plan]) -> (String, String, &'static str) {
  let sum = |good: bool| l.iter().filter(|p| p.kind.is_some() == good).fold((0, 0), |(n, size), p| (n + 1, size + p.size));
  let ((bin, bin_size), (good, good_size)) = (sum(false), sum(true));
  let mut more = vec![];
  if bin > 0 {
    let git = l.iter().filter(|p| p.git && p.kind.is_none()).count();
    let git = if git > 0 { format!(" Git repositories with their history: {git}.") } else { String::new() };
    more.push(format!("To the Recycle Bin, where you can restore them: {bin} ({}).{git}", bytes(bin_size)));
  }
  if good > 0 {
    more.push(format!("Caches and temporary files deleted for good: {good} ({}). This cannot be undone, but builds and installs make caches again.", bytes(good_size)));
  }
  let yes = if good == 0 { "Move to Recycle Bin" } else if bin == 0 { "Delete for good" } else { "Delete" };
  (format!("Delete {} item{}?", l.len(), if l.len() == 1 { "" } else { "s" }), more.join(" "), yes)
}

pub fn foot(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let s = &a.space;
  if s.busy.is_some() && s.batch.all > 1 && s.open {
    let at = rect(r.x, r.b() - BUTTON, r.w, BUTTON);
    u.text(&format!("Deleting {} of {}. It goes on if you close this.", s.batch.all - s.queue.len(), s.batch.all), at, BODY, u.t.soft);
    return BUTTON + S16;
  }
  if s.picked.is_empty() || a.cfg.private {
    return 0.0;
  }
  if !s.sure {
    let at = rect(r.x, r.b() - BUTTON, r.w, BUTTON);
    let ready = s.busy.is_none() && s.scan.is_none();
    let w = u.line_of_buttons("picked", at, true, vec![(words("Clear"), Act::Space(Do::Clear)), (words("Delete…").kind(crate::ui::Kind::Danger).when(ready), Act::Space(Do::Sure(true)))]);
    u.text(&format!("{} picked · {}", s.picked.len(), bytes(s.picked.iter().map(|p| p.size).sum())), at.before(w + S8), BODY, u.t.soft);
    return BUTTON + S16;
  }
  let (title, more, yes) = question_all(&s.picked);
  let f = SMALL.lines(8);
  let note = u.height(&more, f, r.w - S24);
  let tall = S24 + 24.0 + note + S12 + BUTTON;
  let at = rect(r.x, r.b() - tall, r.w, tall);
  u.card(at);
  let inner = at.pad(S12);
  u.text(&title, rect(inner.x, inner.y, inner.w, 20.0), STRONG, u.t.text);
  u.text(&more, rect(inner.x, inner.y + 24.0, inner.w, note), f, u.t.soft);
  u.line_of_buttons("sure", rect(inner.x, inner.b() - BUTTON, inner.w, BUTTON), true, vec![(words("Keep"), Act::Space(Do::Sure(false))), (words(yes).kind(crate::ui::Kind::Danger), Act::Space(Do::CleanAll))]);
  tall + S16
}

fn show_it(u: &mut Ui, path: &str, top: f32, tall: f32) {
  if !u.alive || u.m.shown.as_deref() == Some(path) {
    return;
  }
  let key = u.key("list");
  let here = u.m.anims.value(&format!("{key}~s")).unwrap_or(0.0);
  let end = top + u.off.1 + if tall > 0.0 { tall } else { 180.0 } + S8;
  if let Some(s) = u.m.scrolls.get_mut(&key) {
    s.to = s.to.max(here + end - s.at.b());
    u.m.again = true;
  }
  if tall > 0.0 {
    u.m.shown = Some(path.into());
  }
}

fn confirm(u: &mut Ui, c: &mut Col, p: Plan) {
  let (title, more, label) = question(&p);
  let w = c.r.w - S24;
  let f = SMALL.lines(40);
  let (tall, note) = (u.height(&p.path, f, w), u.height(&more, f, w));
  let at = c.take(S24 + 20.0 + S4 + tall + S8 + note + S12 + BUTTON);
  u.card(at);
  let inner = at.pad(S12);
  u.text(title, rect(inner.x, inner.y, w, 20.0), STRONG, u.t.text);
  u.text(&p.path, rect(inner.x, inner.y + 24.0, w, tall), f, u.t.text);
  u.text(&more, rect(inner.x, inner.y + 24.0 + tall + S8, w, note), f, u.t.soft);
  let foot = rect(inner.x, inner.b() - BUTTON, w, BUTTON);
  let keep = Act::Space(Do::Ask(p.path.clone()));
  u.line_of_buttons(&format!("yes{}", p.path), foot, true, vec![(words("Keep"), keep), (words(label).kind(crate::ui::Kind::Danger), Act::Space(Do::Clean(p)))]);
}
