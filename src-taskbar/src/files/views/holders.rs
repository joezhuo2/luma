use super::super::act::Do;
use super::super::holders::{Do as Step, Held, Stage};
use super::super::paths;
use super::act;
use super::over::{dialog, heading};
use crate::geom::{rect, Rect};
use crate::ui::*;

const SHOWN: usize = 4;

pub fn draw(u: &mut Ui, all: Rect, h: &Held) {
  let waiting = h.stage == Stage::Looking;
  let rows = if waiting { 2 } else { h.list.len().min(SHOWN) };
  let fixed = !waiting && h.closable().is_empty();
  let who = h.who();
  let many = h.closable().len() > 1;
  let force = if many { "Force them to close" } else { "Force it to close" };
  let title = if h.stage == Stage::Sure { format!("Force {who} to close?") } else { format!("Something is using this, so it was not {}", h.verb) };
  let more = match h.stage {
    Stage::Looking => String::new(),
    Stage::Sure => format!("Work that is not saved in {who} is lost."),
    Stage::Refused if many => format!("{who} did not close. They may be asking you about unsaved work. Look at their windows, or force them to close."),
    Stage::Refused => format!("{who} did not close. It may be asking you about unsaved work. Look at its window, or force it to close."),
    Stage::Forcing if many => format!("{who} are forced to close. This can take half a minute."),
    Stage::Forcing => format!("{who} is forced to close. This can take half a minute."),
    _ if h.list.is_empty() => "Windows does not say what. It may be a terminal, a window or a device that has the folder open. Close it and try again.".into(),
    _ if fixed => "This is part of Windows or Luna, so it is not closed from here. Wait a moment and try again.".into(),
    _ if many => format!("{who} are asked to close, so you can save your work first."),
    _ => format!("{who} is asked to close, so you can save your work first."),
  };
  let wide = 440.0f32.min(all.w - S32) - S24 * 2.0;
  let tall = if more.is_empty() { 0.0 } else { u.height(&more, BODY.lines(4), wide).min(80.0) + S12 };
  let list = if rows == 0 { 0.0 } else { rows as f32 * ROW + S12 };
  let r = dialog(u, all, 56.0 + list + tall + BUTTON);
  heading(u, r, &title, &paths::name(&h.path));
  let mut y = r.y + 56.0;
  let room = ((r.b() - BUTTON - tall - y) / ROW).floor().max(0.0) as usize;
  if waiting {
    for i in 0..rows.min(room) {
      u.shimmer(rect(r.x, y + i as f32 * ROW, r.w * [1.0, 0.8][i % 2], ROW - S8), S8, r);
    }
    u.hit("held-wait", rect(r.x, y, r.w, list.max(1.0)), crate::act::Act::None, Role::Still, "Looking for the app that uses it");
  }
  for (i, x) in h.list.iter().enumerate().take(rows.min(room)) {
    let row = rect(r.x, y + i as f32 * ROW, r.w, ROW);
    u.icon('\u{E7F4}', rect(row.x, row.y, 16.0, row.h), 14.0, u.t.soft);
    let name = if i + 1 == SHOWN { h.list[i..].iter().map(|x| x.name.as_str()).collect::<Vec<_>>().join(", ") } else { x.name.clone() };
    let note = if x.stays && i + 1 < SHOWN { "Stays open" } else { "" };
    let tail = u.width(note, SMALL) + S8;
    u.text(&name, row.after(S24 + S4).before(tail), STRONG, u.t.text);
    u.text(note, row.right(tail), SMALL.end(), u.t.quiet);
    u.hit(&format!("held{i}"), row, crate::act::Act::None, Role::Still, &name);
  }
  y = r.b() - BUTTON - tall;
  if tall > 0.0 {
    u.text(&more, rect(r.x, y, r.w, tall - S12), BODY.lines(4), if h.stage == Stage::Refused { u.t.text } else { u.t.soft });
  }
  let closing = h.stage.busy();
  let again = (words("Try again").kind(if fixed { Kind::Main } else { Kind::Soft }).when(!closing), act(Do::Held(Step::Again)));
  let name = format!("Close {}", if who.chars().count() > 18 { "it" } else { &who });
  let mut buttons = vec![(words(if closing { "Do not wait" } else { "Cancel" }).kind(Kind::Plain), act(Do::Shut))];
  match h.stage {
    Stage::Looking => buttons.push((words("Try again").kind(Kind::Soft), act(Do::Held(Step::Again)))),
    Stage::Sure => {
      let keep = if many { "No, keep them open" } else { "No, keep it open" };
      buttons = vec![(words(force).kind(Kind::Danger), act(Do::Held(Step::ForceNow))), (words(keep).kind(Kind::Soft), act(Do::Shut))];
    }
    Stage::Refused => {
      buttons.push(again);
      buttons.push((words(force).kind(Kind::Danger), act(Do::Held(Step::Force))));
    }
    Stage::Ready | Stage::Closing | Stage::Forcing => {
      buttons.push(again);
      if !fixed {
        buttons.push((words(if h.stage == Stage::Forcing { "Closing" } else if closing { "Waiting for an answer" } else { &name }).kind(Kind::Main).when(!closing), act(Do::Held(Step::Close))));
      }
    }
  }
  u.line_of_buttons("over-b", rect(r.x, r.b() - BUTTON, r.w, BUTTON), true, buttons);
}
