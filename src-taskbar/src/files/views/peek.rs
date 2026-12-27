use super::super::act::{Cmd, Do};
use super::super::app::{items, App, Over, Shift};
use super::super::icons::{ask_for, type_only};
use super::super::list;
use super::super::peek::text::{self, Tone};
use super::super::peek::{Bad, Body, Of, Peek, Pull, Rows, Tap, CODE, LINE, TEXT};
use super::{act, folder_glyph};
use crate::act::Act;
use crate::anim::{QUICK, SOFT};
use crate::canvas::Image;
use crate::geom::{rect, Rect};
use crate::ui::*;
use std::rc::Rc;

const LINE_OF_FACTS: f32 = 20.0;
const LABEL: f32 = 78.0;
const PLAIN: f32 = 96.0;
const LEAST_BODY: f32 = 240.0;
const LEAST_SIDE: f32 = 200.0;
const ONE_ROW: f32 = 440.0;

pub fn room(wide: f32, panes: usize) -> f32 {
  wide - S8 - if panes > 1 { LEAST_SIDE * 2.0 + S8 } else { LEAST_BODY }
}

pub fn pane(u: &mut Ui, a: &mut App, w: usize, r: Rect) {
  let t = u.t;
  let gap = rect(r.x - S8, r.y, S8, r.h);
  let lit = u.spring("peek-edge~l", (u.hot("peek-edge") || a.wins[w].shift == Some(Shift::Peek)) as u8 as f32, QUICK);
  u.c.fill(rect(gap.x + 3.0, gap.y + S8, 2.0, gap.h - S16), 1.0, t.press.fade(lit));
  u.hit("peek-edge", gap, act(Do::Grab(Shift::Peek)), Role::Still, "");
  u.c.fill(r, ROUND, t.tile);
  if matches!(a.wins[w].over, Some(Over::Peek)) {
    return;
  }
  let mut p = std::mem::take(&mut a.wins[w].peek);
  inside(u, a, w, &mut p, r.pad(S12));
  a.wins[w].peek = p;
}

fn inside(u: &mut Ui, a: &mut App, w: usize, p: &mut Peek, r: Rect) {
  let t = u.t;
  let name = match &p.of {
    Of::Nothing => return u.empty(r, '\u{E8FF}', "Nothing selected", "Select a file to see it here"),
    Of::Many(n, folders, size) => {
      let files = n - folders;
      let more = if files > 0 { format!("{} in {}", bytes(*size), if files == 1 { "1 file".into() } else { format!("{files} files") }) } else { String::new() };
      return u.empty(r, '\u{E8B3}', &format!("{} selected", items(*n)), &more);
    }
    Of::File { name, .. } => name.clone(),
  };
  let name_tall = u.height(&name, STRONG.lines(2), r.w);
  let facts = facts(p);
  let fits = ((r.h * 0.42 - name_tall) / LINE_OF_FACTS).max(1.0) as usize;
  let shown = facts.len().min(fits);
  let info = S12 + name_tall + S4 + shown as f32 * LINE_OF_FACTS;
  let foot = controls_tall(p, r.w);
  let most = (r.h - info - foot).max(0.0);
  let shape = |full: (u32, u32)| r.w * full.1 as f32 / full.0.max(1) as f32;
  let tall = match &p.body {
    Body::Still { full, .. } | Body::Moving { full, .. } | Body::Media { full, video: true, .. } => shape(*full),
    Body::Pages { image: Some(i), .. } => shape((i.w, i.h)),
    Body::Text(_) => most,
    Body::Media { .. } => r.w.min(180.0),
    Body::Plain | Body::Held => PLAIN + S32,
    Body::Failed(_) => 190.0,
    _ => r.w * 0.7,
  };
  let at = rect(r.x, r.y, r.w, tall.max(72.0).min(most));
  show(u, a, w, p, at);
  controls(u, p, rect(r.x, at.b(), r.w, foot));
  let y = at.b() + foot + S12;
  u.text(&name, rect(r.x, y, r.w, name_tall + 2.0), STRONG.lines(2), t.text);
  for (i, (label, what)) in facts.iter().take(shown).enumerate() {
    let line = rect(r.x, y + name_tall + S4 + i as f32 * LINE_OF_FACTS, r.w, LINE_OF_FACTS);
    u.text(label, line.left(LABEL), SMALL, t.quiet);
    u.text(what, line.after(LABEL), SMALL, t.soft);
  }
}

fn facts(p: &Peek) -> Vec<(&'static str, String)> {
  let Of::File { ext, size, when, folder, .. } = &p.of else { return vec![] };
  let mut out = vec![("Type", list::type_name(ext, *folder))];
  if !folder {
    out.push(("Size", bytes(*size)));
  }
  out.extend(p.facts.iter().filter(|f| f.0 != "Created").cloned());
  out.push(("Changed", list::date(*when)));
  out.extend(p.facts.iter().filter(|f| f.0 == "Created").cloned());
  out.retain(|f| !f.1.is_empty());
  out
}

pub fn over(u: &mut Ui, a: &mut App, w: usize, all: Rect) {
  let t = u.t;
  let edge = if all.w < 640.0 || all.h < 480.0 { S8 } else { S32 };
  let up = u.spring_from("over~y", S16, 0.0, SOFT);
  let r = all.boxed((all.w - edge * 2.0).min(1400.0), all.h - edge * 2.0).shift(0.0, up);
  super::over::ground(u, "over", r, PANEL_ROUND);
  let mut p = std::mem::take(&mut a.wins[w].peek);
  let r = r.pad(S16);
  let head = rect(r.x, r.y, r.w, 40.0);
  let (name, folder) = match &p.of {
    Of::File { name, folder, .. } => (name.clone(), *folder),
    _ => (String::new(), false),
  };
  let list = facts(&p);
  let about: Vec<String> = ["Dimensions", "Length", "Pages", "Size", "Changed"].iter().filter_map(|k| list.iter().find(|f| f.0 == *k)).map(|f| if f.0 == "Pages" { format!("{} page{}", f.1, if f.1 == "1" { "" } else { "s" }) } else { f.1.clone() }).collect();
  let words = head.before(BUTTON * 2.0 + S16);
  u.text(&name, rect(words.x, words.y, words.w, 20.0), STRONG, t.text);
  u.text(&about.join("   "), rect(words.x, words.y + 20.0, words.w, 18.0), SMALL, t.soft);
  let x = head.r() - BUTTON;
  u.button("over-x", rect(x, head.y, BUTTON, BUTTON), b('\u{E711}', "Close (Space)"), act(Do::Shut));
  u.button("over-open", rect(x - BUTTON - S4, head.y, BUTTON, BUTTON), b('\u{E8E5}', if folder { "Open this folder (Enter)" } else { "Open in its own app (Enter)" }), act(Do::Run(Cmd::Open)));
  let foot = controls_tall(&p, r.w);
  let at = rect(r.x, head.b() + S8, r.w, (r.h - head.h - S8 - foot).max(0.0));
  show(u, a, w, &mut p, at);
  controls(u, &mut p, rect(r.x, at.b(), r.w, foot));
  a.wins[w].peek = p;
}

fn fitted(at: Rect, (w, h): (u32, u32), scale: f32) -> Rect {
  let k = (at.w / w.max(1) as f32).min(at.h / h.max(1) as f32).min(4.0 / scale).max(0.0);
  at.boxed(w as f32 * k, h as f32 * k)
}

fn picture(u: &mut Ui, p: &mut Peek, image: Option<&Rc<Image>>, full: (u32, u32), at: Rect) -> Rect {
  let scale = u.c.scale;
  let to = fitted(at, full, scale);
  p.seen(to.w.max(to.h) * scale);
  let v = u.spring_from(&format!("peek-in{}", p.shown), 0.0, 1.0, QUICK).clamp(0.0, 1.0);
  match image {
    Some(i) => u.c.image(i, to, S8.min(to.w / 8.0), v, false),
    None => u.shimmer(to, S8, to),
  }
  to
}

fn show(u: &mut Ui, a: &mut App, w: usize, p: &mut Peek, at: Rect) {
  let t = u.t;
  p.box_at = at.shift(u.off.0, u.off.1);
  if at.h < S24 {
    return;
  }
  let Of::File { path, name, ext, when, folder, packed, .. } = p.of.clone() else { return };
  let body = std::mem::take(&mut p.body);
  match &body {
    Body::Wait => {
      p.seen(at.w.max(at.h) * u.c.scale);
      if p.slow {
        u.shimmer(at, S8, at);
      }
    }
    Body::Plain | Body::Held => {
      let spot = at.boxed(PLAIN.min(at.h), PLAIN.min(at.h));
      if folder {
        u.icon(folder_glyph(false), spot, spot.h * 0.7, t.text.fade(0.88));
      } else {
        let size = (PLAIN * u.c.scale).ceil() as i32;
        let ask = if packed { type_only(&ext, size) } else { ask_for(&path, &ext, size, false, when) };
        match a.icons.get(ask) {
          Some(i) => u.c.image(&i, spot, 0.0, 1.0, false),
          None => u.icon('\u{E7C3}', spot, spot.h * 0.6, t.quiet),
        }
      }
    }
    Body::Still { image, full } => {
      let to = picture(u, p, Some(image), *full, at);
      u.hit("peek-picture", to, Act::None, Role::Still, &format!("Preview of {name}"));
    }
    Body::Moving { image, full, .. } => {
      let to = picture(u, p, image.as_ref(), *full, at);
      u.hit("peek-picture", to, act(Do::Peek(Tap::Play)), Role::Still, &format!("Preview of {name}"));
    }
    Body::Pages { image, n, drawn, .. } => match image {
      Some(i) => {
        let to = picture(u, p, Some(i), (i.w, i.h), at);
        let page = format!("Page {} of {name}", n + 1);
        u.hit("peek-picture", to, Act::None, Role::Still, &page);
      }
      None if *drawn == Some(*n) => u.empty(at, '\u{E783}', "This page could not be shown", ""),
      None => {
        p.seen(at.w.max(at.h) * u.c.scale);
        u.shimmer(at, S8, at);
      }
    },
    Body::Media { image, video: true, full, on, .. } => {
      let to = picture(u, p, image.as_ref(), *full, at);
      start(u, to, *on);
    }
    Body::Media { .. } => {
      let side = at.w.min(at.h).min(320.0);
      let spot = at.boxed(side, side);
      let ask = ask_for(&path, &ext, (side * u.c.scale).ceil() as i32, true, when);
      match a.icons.get(ask) {
        Some(i) => u.c.image(&i, spot, S8, 1.0, false),
        None => {
          u.c.fill(spot, ROUND, t.field);
          u.icon('\u{E8D6}', spot, (side * 0.3).min(64.0), t.soft);
        }
      }
    }
    Body::Text(d) => words_of(u, a, w, p, d, &name, at),
    Body::Failed(why) => failed(u, *why, at),
  }
  p.body = body;
}

fn start(u: &mut Ui, at: Rect, on: bool) {
  let t = u.t;
  let v = u.spring("peek-start~o", !on as u8 as f32, QUICK).clamp(0.0, 1.0);
  let hot = u.hot("peek-screen");
  let grow = u.spring("peek-start~g", hot as u8 as f32, QUICK);
  let side = 48.0f32.min(at.h * 0.6) + grow * S4;
  let c = at.boxed(side, side);
  u.c.fill(c, side / 2.0, t.popup.fade(0.82 * v));
  u.c.outline(c, side / 2.0, 1.0, t.line.fade(v));
  u.icon('\u{E768}', c, side * 0.36, t.text.fade(v));
  u.hit("peek-screen", at, act(Do::Peek(Tap::Play)), Role::Still, if on { "Pause" } else { "Play" });
}

fn failed(u: &mut Ui, why: Bad, at: Rect) {
  let (title, more) = why.words();
  let what = if why == Bad::Online { Some(("Download and preview", Tap::Fetch)) } else { why.again().then_some(("Try again", Tap::Again)) };
  let icon = match why {
    Bad::Online => '\u{E753}',
    Bad::Password | Bad::NoAccess => '\u{E72E}',
    Bad::Empty => '\u{E7C3}',
    _ => '\u{E783}',
  };
  u.empty(rect(at.x - S16, at.y, at.w + S32, at.h - if what.is_some() { 40.0 } else { 0.0 }), icon, title, &more);
  if let Some((label, tap)) = what {
    let s = words(label).kind(if why == Bad::Online { Kind::Main } else { Kind::Soft });
    let wide = u.button_width(&s).min(at.w);
    let tall = if more.is_empty() { 60.0 } else { 60.0 + u.height(&more, SMALL.lines(3), at.w - S32) };
    let y = (at.y + (at.h - 40.0 + tall) / 2.0 + S12).min(at.b() - BUTTON);
    u.button("peek-again", rect(at.x + (at.w - wide) / 2.0, y, wide, BUTTON), s, act(Do::Peek(tap)));
  }
}

fn words_of(u: &mut Ui, a: &App, w: usize, p: &mut Peek, d: &Rc<text::Doc>, name: &str, at: Rect) {
  let t = u.t;
  u.c.fill(at, S8, t.field);
  let r = rect(at.x + S12, at.y + S8, at.w - S24, at.h - S16);
  let cell = u.width("0000000000", CODE) / 10.0;
  let cols = (r.w / cell.max(1.0)) as usize;
  if p.rows.cols != cols {
    p.rows = Rows { cols, list: text::rows(&d.text, cols) };
  }
  if std::mem::take(&mut p.top) {
    let key = u.key(TEXT);
    u.m.scrolls.remove(&key);
    u.m.anims.jump(&format!("{key}~s"), 0.0);
  }
  let first: String = d.text.chars().take(300).collect();
  u.hit("peek-words", at, act(Do::Grab(Shift::Pull(Pull::Text))), Role::Still, &format!("Text of {name}: {first}"));
  let mark = p.mark.map(|(a, b)| (a.min(b), a.max(b))).filter(|m| m.0 < m.1);
  let mut paper = r;
  let rows = &p.rows.list;
  let front = a.wins[w].front;
  u.scroll(TEXT, r, |u, r| {
    paper = r.shift(u.off.0, u.off.1);
    let from = ((u.bounds.y - paper.y) / LINE).floor().max(0.0) as usize;
    let to = (((u.bounds.b() - paper.y) / LINE).ceil().max(0.0) as usize).min(rows.len());
    for (i, (a, b)) in rows.iter().enumerate().take(to).skip(from) {
      let (a, b) = (*a as usize, *b as usize);
      let line = rect(r.x, r.y + i as f32 * LINE, r.w + S12, LINE);
      let s = &d.text[a..b];
      if let Some((x, y)) = mark.filter(|m| m.0 < b.max(a + 1) && m.1 > a) {
        let (x, y) = (x.max(a) - a, y.min(b) - a);
        let (x, y) = (u.width(&s[..x], CODE), u.width(&s[..y], CODE).max(S4));
        u.c.fill(rect(line.x + x, line.y, y - x, LINE), 2.0, t.accent.fade(if front { 0.25 } else { 0.14 }));
      }
      let tints = d.within(a..b).map(|(r, tone)| {
        let ink = match tone {
          Tone::Note => t.quiet,
          Tone::Quote => t.good,
          Tone::Number => t.warn,
          Tone::Word => t.text,
        };
        (r, ink, tone == Tone::Word)
      });
      u.c.tinted(s, line, CODE, t.text.fade(if t.high_contrast { 1.0 } else { 0.86 }), tints);
    }
    let end = r.y + rows.len() as f32 * LINE;
    if d.part {
      u.text("Only the start is shown", rect(r.x, end + S8, r.w, LINE), SMALL, t.quiet);
    }
    end - r.y + if d.part { LINE + S16 } else { 0.0 }
  });
  p.paper = paper;
}

fn controls_tall(p: &Peek, wide: f32) -> f32 {
  match p.body {
    Body::Media { .. } if wide < ONE_ROW => S8 + S24 + BUTTON,
    Body::Media { .. } | Body::Moving { .. } | Body::Pages { .. } => S8 + BUTTON,
    _ => 0.0,
  }
}

fn controls(u: &mut Ui, p: &mut Peek, r: Rect) {
  let t = u.t;
  if r.h <= 0.0 {
    return;
  }
  let r = rect(r.x, r.y + S8, r.w, r.h - S8);
  let toggle = |u: &mut Ui, x: f32, y: f32, on: bool| u.button("peek-play", rect(x, y, BUTTON, BUTTON), b(if on { '\u{E769}' } else { '\u{E768}' }, if on { "Pause" } else { "Play" }), act(Do::Peek(Tap::Play)));
  match p.body {
    Body::Moving { on, .. } => toggle(u, r.x + (r.w - BUTTON) / 2.0, r.y, on),
    Body::Pages { n, of, .. } => {
      let say = format!("{} of {}", n + 1, super::super::app::thousands(of as usize));
      let wide = u.width(&say, SMALL).max(56.0) + S16;
      let x = r.x + (r.w - wide - BUTTON * 2.0) / 2.0;
      u.button("peek-back", rect(x, r.y, BUTTON, BUTTON), b('\u{E76B}', "Page before").when(n > 0), act(Do::Peek(Tap::Page(-1))));
      u.text(&say, rect(x + BUTTON, r.y, wide, BUTTON), SMALL.mid(), t.soft);
      u.button("peek-next", rect(x + BUTTON + wide, r.y, BUTTON, BUTTON), b('\u{E76C}', "Next page").when(n + 1 < of), act(Do::Peek(Tap::Page(1))));
    }
    Body::Media { on, at, long, .. } => {
      let one = r.w >= ONE_ROW;
      let y = r.b() - BUTTON;
      toggle(u, r.x, y, on);
      let part = if long > 0.0 { (at / long) as f32 } else { 0.0 };
      let (now, all) = (clock(at as i64), clock(long.round() as i64));
      let quiet = p.sound.1 || p.sound.0 == 0.0;
      let bar_w = if r.w >= 260.0 { 72.0 } else { 44.0 };
      let loud = rect(r.r() - bar_w - S4, y, bar_w, BUTTON);
      u.button("peek-quiet", rect(loud.x - BUTTON - S8, y, BUTTON, BUTTON), b(if quiet { '\u{E74F}' } else { '\u{E767}' }, if quiet { "Sound on" } else { "Mute" }), act(Do::Peek(Tap::Quiet)));
      p.bars[1] = bar(u, "peek-loud", loud, if quiet { 0.0 } else { p.sound.0 as f32 }, "Volume", Pull::Volume);
      let end = loud.x - BUTTON - S16;
      if one {
        let side = u.width(&all, SMALL).max(u.width(&now, SMALL)) + S8;
        u.text(&now, rect(r.x + BUTTON + S4, y, side, BUTTON), SMALL, t.soft);
        u.text(&all, rect(end - side, y, side, BUTTON), SMALL.end(), t.soft);
        let x = r.x + BUTTON + S4 + side + S8;
        p.bars[0] = bar(u, "peek-seek", rect(x, y, end - side - S8 - x, BUTTON), part, "Position", Pull::Seek);
      } else {
        u.text(&format!("{now} / {all}"), rect(r.x + BUTTON + S4, y, end - r.x - BUTTON - S4, BUTTON), SMALL, t.soft);
        p.bars[0] = bar(u, "peek-seek", rect(r.x + S4, r.y, r.w - S8, S24), part, "Position", Pull::Seek);
      }
    }
    _ => {}
  }
}

fn bar(u: &mut Ui, k: &str, r: Rect, part: f32, name: &str, pull: Pull) -> Rect {
  let t = u.t;
  let part = part.clamp(0.0, 1.0);
  let hot = u.hot(k) || u.m.down.as_ref() == Some(&u.key(k));
  let grow = u.spring(&format!("{k}~g"), hot as u8 as f32, QUICK);
  let line = rect(r.x, r.y + r.h / 2.0 - 2.0 - grow, r.w, 4.0 + grow * 2.0);
  u.c.fill(line, 4.0, t.press);
  u.c.fill(line.left((line.w * part).max(line.h)), 4.0, t.accent);
  u.c.dot((r.x + (r.w * part).clamp(5.0, (r.w - 5.0).max(5.0)), r.y + r.h / 2.0), 5.0 + grow, t.text);
  if u.m.show_focus && u.m.focus.as_ref() == Some(&u.key(k)) {
    u.c.outline(r.pad2(-S4, (r.h - 20.0) / 2.0), S8, 2.0, t.accent);
  }
  u.hit(k, r, act(Do::Grab(Shift::Pull(pull))), Role::Slider((part * 100.0).round() as i32), name);
  r.shift(u.off.0, u.off.1)
}
