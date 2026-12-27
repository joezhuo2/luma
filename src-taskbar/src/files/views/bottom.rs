use super::super::act::Do;
use super::super::app::{items, thousands, App, JOB_SHOWN};
use super::super::model::Got;
use super::{act, fit};
use crate::act::Act;
use crate::anim::SOFT;
use crate::geom::{rect, Rect};
use crate::ui::*;

pub fn status(u: &mut Ui, a: &mut App, w: usize, r: Rect) {
  let p = a.wins[w].book.pane();
  let r = r.before(super::marks::branch(u, p, r.pad2(S8, 0.0)));
  let all = p.sorted.rows.len();
  let left = match p.got {
    Got::Loading(_) if p.fresh => "Opening".into(),
    Got::Loading(_) => format!("{} so far", items(all)),
    Got::Failed(_) => String::new(),
    Got::Ready => {
      let shown = p.sorted.whole().rows.len();
      let hidden = p.list.len() - shown;
      let gone = if p.list.gone > 0 { format!(", {} not found", p.list.gone) } else { String::new() };
      if p.sorted.sieve.is_some() {
        format!("{} of {} shown", thousands(all), items(shown))
      } else if hidden > 0 { format!("{}, {hidden} hidden{gone}", items(all)) } else { items(all) + &gone }
    }
  };
  let r = r.pad2(S16, 0.0);
  let w1 = fit(u, &left, SMALL, r.w * 0.5);
  u.text(&left, r.left(w1), SMALL, u.t.soft);
  if p.picked.len() > 0 {
    let (folders, size) = p.sizes();
    let files = p.picked.len() - folders;
    let n = items(p.picked.len());
    let one = p.picked.all().next().filter(|_| p.picked.len() == 1 && folders == 1 && p.place.real()).and_then(|i| a.size_words(&p.path(i)));
    let known = p.picked.all().filter_map(|i| p.list.all.get(i as usize)).all(|e| e.known_size().is_some());
    let more = match one {
      Some(s) => format!("{n} selected, {s}"),
      None if known => format!("{n} selected, {}", bytes(size)),
      None if files > 0 => format!("{n} selected, at least {}", bytes(size)),
      None => format!("{n} selected"),
    };
    u.text(&more, r.after(w1 + S16), SMALL, u.t.text);
  }
}

pub fn notes(u: &mut Ui, a: &mut App, w: usize, r: Rect) {
  let t = u.t;
  let wide = 440.0f32.min(r.w - S32);
  let mut y = r.b() - S8;
  let x0 = r.x + (r.w - wide) / 2.0;
  let ground = |u: &mut Ui, at: Rect, k: &str| {
    u.c.shadow(at, ROUND, 16.0, 0.3);
    u.c.fill(at, ROUND, t.popup);
    u.c.fill(at, ROUND, t.tile);
    u.c.outline(at, ROUND, 1.0, t.line);
    u.hit(k, at, Act::None, Role::Still, "");
  };
  let window = a.wins[w].id;
  for j in a.jobs.iter().filter(|j| j.window == window && j.since.elapsed() >= JOB_SHOWN) {
    let k = format!("job{}", j.id);
    let up = u.spring_from(&format!("{k}~y"), S24, 0.0, SOFT);
    y -= 72.0;
    let at = rect(x0, y + up, wide, 72.0);
    ground(u, at, &k);
    let inner = at.pad2(S16, S12);
    let name = j.job.as_ref().map_or("Making shortcuts".into(), |j| j.doing());
    let stopping = j.hooks.stop.load(std::sync::atomic::Ordering::Relaxed);
    let say = if stopping { "Stopping".into() } else if j.at.size.1 > 0 { format!("{} of {}", bytes(j.at.size.0), bytes(j.at.size.1)) } else if j.at.items.1 > 0 { format!("{} of {}", thousands(j.at.items.0 as usize), items(j.at.items.1 as usize)) } else { "Getting ready".into() };
    u.text(&name, rect(inner.x, inner.y, inner.w - 72.0, 20.0), STRONG, t.text);
    u.text(&say, rect(inner.x, inner.y + 20.0, inner.w - 72.0, 16.0), SMALL, t.soft);
    u.meter(&k, rect(inner.x, inner.b() - 4.0, inner.w - 72.0, 4.0), j.at.part, t.accent);
    u.button(&format!("{k}-stop"), rect(inner.r() - 64.0, inner.y + 8.0, 64.0, BUTTON), words("Stop").when(!stopping), act(Do::Stop(j.id)));
    y -= S8;
  }
  for x in a.weighing.iter().filter(|x| x.window == window && x.since.elapsed() >= JOB_SHOWN) {
    let k = format!("weigh{}", x.id);
    let up = u.spring_from(&format!("{k}~y"), S24, 0.0, SOFT);
    y -= 72.0;
    let at = rect(x0, y + up, wide, 72.0);
    ground(u, at, &k);
    let inner = at.pad2(S16, S12);
    let done = x.all - x.left.len();
    let name = if x.all == 1 { "Measuring 1 folder".into() } else { format!("Measuring {} folders", thousands(x.all)) };
    u.text(&name, rect(inner.x, inner.y, inner.w - 72.0, 20.0), STRONG, t.text);
    u.text(&format!("{} so far, {} of {} done", bytes(x.bytes), thousands(done), thousands(x.all)), rect(inner.x, inner.y + 20.0, inner.w - 72.0, 16.0), SMALL, t.soft);
    u.meter(&k, rect(inner.x, inner.b() - 4.0, inner.w - 72.0, 4.0), done as f32 / x.all.max(1) as f32, t.accent);
    u.button(&format!("{k}-stop"), rect(inner.r() - 64.0, inner.y + 8.0, 64.0, BUTTON), words("Stop"), act(Do::StopWeighing(x.id)));
    y -= S8;
  }
  if let Some(n) = &a.wins[w].note {
    let label = n.act.as_ref().map(|x| words(x.0));
    let act_w = label.as_ref().map_or(0.0, |s| u.button_width(s) + S8);
    let need = fit(u, &n.words, BODY, 520.0f32.min(r.w - S32) - S16 - act_w - 44.0);
    let wide = (need + S16 + act_w + 44.0).max(200.0);
    let tall = (u.height(&n.words, BODY.lines(4), need) + S24).max(48.0);
    let key = format!("note{:?}", n.since);
    let up = u.spring_from(&format!("{key}~y"), S24, 0.0, SOFT);
    let at = rect(r.x + (r.w - wide) / 2.0, y - tall + up, wide, tall);
    ground(u, at, "note");
    let line = u.height(&n.words, BODY.lines(4), need);
    u.text(&n.words, rect(at.x + S16, at.y + (at.h - line) / 2.0, need, line + 2.0), BODY.lines(4), if n.bad { t.bad } else { t.text });
    if let (Some(s), Some((_, d))) = (label, &n.act) {
      let w = act_w - S8;
      u.button("note-act", rect(at.r() - 44.0 - w, at.y + (at.h - BUTTON) / 2.0, w, BUTTON), s, act(d.clone()));
    }
    u.button("note-x", rect(at.r() - 40.0, at.y + (at.h - BUTTON) / 2.0, BUTTON, BUTTON), b('\u{E711}', "Dismiss"), act(Do::Quiet));
  }
}
