use super::super::act::{action, Cmd, Do, Field};
use super::super::app::{thousands, App};
use super::super::model::{Got, Pane};
use super::super::place::Place;
use super::super::search::{self, Ask as Find};
use super::super::sieve::{Ask, Sieve};
use super::{act, fit};
use crate::act::Act;
use crate::geom::{rect, Rect};
use crate::sys::files;
use crate::ui::*;
use std::sync::atomic::Ordering;

const TALL: f32 = 40.0;

pub fn draw(u: &mut Ui, a: &App, w: usize, p: &Pane, mut r: Rect, on: bool) -> Rect {
  let searching = on && a.wins[w].typing == Some(Field::Search);
  let mut row = |u: &mut Ui, paint: &mut dyn FnMut(&mut Ui, Rect)| {
    paint(u, rect(r.x + S8, r.y + S4, r.w - S16, BUTTON));
    r = rect(r.x, r.y + TALL, r.w, (r.h - TALL).max(0.0));
  };
  match &p.place {
    Place::Search(s) => row(u, &mut |u, r| found(u, p, r, s.all)),
    Place::Bin => row(u, &mut |u, r| bin(u, p, r)),
    Place::Folder(_) if searching => row(u, &mut |u, r| found(u, p, r, a.wins[w].everywhere)),
    Place::Folder(_) => {}
  }
  if let Some(s) = p.sift.clone() {
    row(u, &mut |u, r| filter(u, a, w, p, r, on, &s));
  }
  r
}

pub fn still_field(u: &mut Ui, k: &str, r: Rect, icon: char, text: &str, hint: &str, d: Act) {
  let t = u.t;
  u.c.fill(r, ROUND, t.field);
  u.feel(k, r, ROUND, true);
  u.icon(icon, r.pad2(S12, 0.0).left(14.0), 13.0, t.quiet);
  let (say, ink) = if text.is_empty() { (hint, t.quiet) } else { (text, t.text) };
  u.text(say, r.pad2(S12, 0.0).after(22.0), BODY, ink);
  u.hit(k, r, d, Role::Button, &if text.is_empty() { hint.to_string() } else { format!("{hint}: {text}") });
}

fn found(u: &mut Ui, p: &Pane, r: Rect, all: bool) {
  let wide = 224.0f32.min(r.w);
  u.tabs("scope", r.left(wide), &[(' ', "This folder", act(Do::Search(Find::Scope(false))), !all), (' ', "Everywhere", act(Do::Search(Find::Scope(true))), all)], true);
  let say = if files::FIRST.load(Ordering::Relaxed) && files::listing() {
    "Listing every file for the first time. This takes a minute".into()
  } else if p.list.more && !p.place.is_folder() {
    format!("The first {} are shown. Type more to narrow it down", thousands(search::MOST))
  } else if files::listing() {
    "Refreshing the list of files".into()
  } else {
    files::age(&search::list_file()).map_or(String::new(), |a| if a.as_secs() < 60 { "List of files made just now".into() } else { format!("List of files made {} ago. F5 refreshes it", span(a.as_secs() as i64)) })
  };
  u.text(&say, r.after(wide + S12), SMALL, u.t.quiet);
}

fn bin(u: &mut Ui, p: &Pane, r: Rect) {
  let (some, any) = (p.picked.len() > 0 && !p.fresh, matches!(p.got, Got::Ready) && !p.reading && !p.sorted.rows.is_empty());
  let small = r.w < 440.0;
  let spec = |c: Cmd, on: bool| {
    let a = action(c);
    let s = if small { b(a.icon, a.name) } else { words(a.name).icon(a.icon) };
    s.when(on)
  };
  let first = vec![(spec(Cmd::Restore, some).kind(if some { Kind::Main } else { Kind::Soft }), act(Do::Run(Cmd::Restore))), (spec(Cmd::Erase, some).kind(if some { Kind::Danger } else { Kind::Soft }), act(Do::Run(Cmd::Erase)))];
  u.line_of_buttons("bin-l", r, false, first);
  let mut last = spec(Cmd::Empty, any).kind(Kind::Soft);
  if p.sorted.sieve.is_some() && !small {
    last = words("Delete all shown").icon('\u{E74D}').when(any);
  }
  u.line_of_buttons("bin-r", r, true, vec![(last, act(Do::Run(Cmd::Empty)))]);
}

fn filter(u: &mut Ui, a: &App, w: usize, p: &Pane, r: Rect, on: bool, s: &Sieve) {
  let t = u.t;
  let go = |x| act(Do::Sift(p.id, x));
  let shut = rect(r.r() - BUTTON, r.y, BUTTON, BUTTON);
  let k = |n: &str| format!("sift{}-{n}", p.id);
  u.button(&k("x"), shut, b('\u{E711}', "Close the filter (Esc)"), go(Ask::Shut));
  let mut end = shut.x - S4;
  if r.w >= 520.0 {
    let chips = [("size", s.bulk.map_or("Size", |b| b.name()), s.bulk.is_some(), Ask::Bulks), ("date", s.age.map_or("Date", |b| b.name()), s.age.is_some(), Ask::Ages), ("type", s.kind.map_or("Type", |b| b.name()), s.kind.is_some(), Ask::Kinds)];
    for (n, label, set, ask) in chips {
      let name = if set { format!("{n}: {label}") } else { format!("Filter by {n}") };
      let spec = Spec { icon: Some('\u{E70D}'), label, name: &name, kind: if set { Kind::Main } else { Kind::Soft }, on: true };
      let wide = u.button_width(&spec);
      end -= wide;
      u.button(&k(n), rect(end, r.y, wide, BUTTON), spec, go(ask));
      end -= S4;
    }
  } else {
    end -= BUTTON;
    let spec = b('\u{E712}', "Type, date and size");
    u.button(&k("more"), rect(end, r.y, BUTTON, BUTTON), if s.choices() > 0 { spec.kind(Kind::Main) } else { spec }, go(Ask::More));
    end -= S4;
  }
  if s.on() {
    let clear = rect(end - BUTTON, r.y, BUTTON, BUTTON);
    u.button(&k("clear"), clear, b('\u{ED62}', "Clear the filter"), go(Ask::Clear));
    end = clear.x - S4;
    let say = format!("{} of {}", thousands(p.sorted.rows.len()), thousands(p.sorted.whole().rows.len()));
    let wide = fit(u, &say, STRONG, 160.0);
    if end - wide - S8 - r.x > 140.0 {
      u.text(&say, rect(end - wide - S4, r.y, wide + 1.0, BUTTON), STRONG, t.text);
      end -= wide + S12;
    }
  }
  let field = rect(r.x, r.y, (end - r.x).max(0.0), BUTTON);
  if on && a.wins[w].typing == Some(Field::Filter) {
    u.field(crate::act::Field::Files(Field::Filter), field, "Filter by name, for example *.pdf", Some('\u{E71C}'));
  } else {
    still_field(u, &k("name"), field, '\u{E71C}', &s.text, "Filter by name", go(Ask::Type));
  }
}
