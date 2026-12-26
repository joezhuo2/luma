use super::*;
use crate::act::Field;
use crate::canvas::{PIN, PINNED};
use crate::store::file_name;
use crate::sys::clip::What;
use crate::theme::hex;
use crate::when;

pub fn draw(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let r = r.pad(PAD);
  let top = rect(r.x, r.y, r.w, ROW);
  u.field(Field::Clips, top, "Search what you copied", Some('\u{E721}'));
  let bar = rect(r.x, top.b() + S8, r.w - BUTTON - S8, 36.0);
  let f = |n: u8, name: &'static str| (' ', name, Act::ClipFilter(n), a.clip_filter == n);
  u.tabs("filter", bar, &[f(0, "All"), f(2, "Text"), f(1, "Pictures"), f(3, "Files")], true);
  u.button("clear", rect(r.r() - BUTTON, bar.y + 2.0, BUTTON, BUTTON), b('\u{E74D}', "Clear all but the kept ones").when(!a.clips.clips.is_empty()), Act::ClipClear);
  let area = rect(r.x, bar.b() + S16, r.w, r.b() - bar.b() - S16);
  let list = a.clips_shown();
  if list.is_empty() {
    let (title, more) = if !a.cfg.clipboard_history { ("Clipboard history is off", "Turn it on in the taskbar settings.") } else if a.clips.clips.is_empty() { ("Nothing copied yet", "Text, pictures and files you copy show here.") } else { ("Nothing matches", "") };
    u.empty(area, '\u{E77F}', title, more);
    return 400.0;
  }
  u.scroll("list", area, |u, r| {
    let mut c = Col::new(r);
    for (i, x) in list.iter().enumerate() {
      let tall = matches!(x.what, What::Picture { .. });
      let at = c.take(if tall { 96.0 } else { TALL_ROW });
      if !u.visible(at.y, at.h) {
        continue;
      }
      let k = format!("c{}", x.id);
      u.card(at);
      if i == a.pick {
        u.c.outline(at.pad(1.0), ROUND, 2.0, u.t.accent);
      }
      u.feel(&k, at, ROUND, true);
      let body = at.pad2(S12, S8).before(3.0 * (BUTTON + S4));
      let age = when::ago(x.at, a.now);
      let from = if x.from.is_empty() { age } else { format!("{} · {age}", a.name_of(&x.from)) };
      let name = match &x.what {
        What::Text { text } => {
          let one = text.split_whitespace().take(60).collect::<Vec<_>>().join(" ");
          let mut b = body;
          if let Some(rgb) = x.colour() {
            u.c.fill(rect(b.x, b.y + 8.0, 24.0, 24.0), 6.0, hex(rgb));
            b = b.after(24.0 + S12);
          }
          two_lines(u, b, &one, &from);
          one
        }
        What::Files { files } => {
          let n = if files.len() == 1 { file_name(&files[0]) } else { format!("{} and {} more", file_name(&files[0]), files.len() - 1) };
          u.picture_or(a.picture(&format!("file:{}", files[0])), rect(body.x, body.y + 6.0, 28.0, 28.0), 4.0, '\u{E8A5}');
          two_lines(u, body.after(28.0 + S12), &n, &from);
          n
        }
        What::Picture { file, w, h } => {
          let size = (*w as f32 / (*h).max(1) as f32 * body.h).min(body.w - 110.0);
          u.picture_or(a.picture(&format!("img:{}", a.clips.path(file).to_string_lossy())), rect(body.x, body.y, size, body.h), S8, '\u{EB9F}');
          two_lines(u, body.after(size + S12), &format!("{w} × {h}"), &from);
          format!("Picture {w} by {h}")
        }
      };
      let files = match &x.what {
        What::Files { files } => Some(files.clone()),
        What::Picture { file, .. } => Some(vec![a.clips.path(file).to_string_lossy().into_owned()]),
        _ => None,
      };
      u.hit(&k, at, Act::Clip(x.id), Role::Item(i == a.pick), &name).drag = files.map(Drag::Files);
      let y = at.y + (at.h - BUTTON) / 2.0;
      let right = at.r() - S8;
      u.button(&format!("{k}k"), rect(right - 3.0 * BUTTON - S8, y, BUTTON, BUTTON), b(if x.kept { PINNED } else { PIN }, if x.kept { "Stop keeping" } else { "Keep" }), Act::ClipKeep(x.id));
      u.button(&format!("{k}c"), rect(right - 2.0 * BUTTON - S4, y, BUTTON, BUTTON), b('\u{E8C8}', "Copy without pasting"), Act::ClipCopy(x.id));
      u.button(&format!("{k}d"), rect(right - BUTTON, y, BUTTON, BUTTON), b('\u{E74D}', "Delete"), Act::ClipDelete(x.id));
    }
    c.used()
  });
  u.full("list") + PAD * 2.0 + ROW + S8 + 36.0 + S16
}
