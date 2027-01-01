use super::*;
use crate::act::Field;
use crate::app::Shot;
use crate::marks::{self, PENS, TOOLS, Tool};

const CARD: f32 = 240.0;
const LIVE: f32 = 135.0;
fn preview_windows(a: &App) -> Vec<isize> {
  let id = a.preview.as_deref().unwrap_or("");
  a.slots.iter().find(|s| s.id == id).map(|s| s.windows.clone()).unwrap_or_default()
}

pub fn preview_width(a: &App) -> f32 {
  let n = preview_windows(a).len().clamp(1, 5) as f32;
  n * CARD + (n + 1.0) * S8
}

fn live(u: &mut Ui, id: isize, r: Rect) {
  u.c.fill(r, 6.0, u.t.field);
  let world = r.shift(u.off.0, u.off.1);
  let whole = world.x >= u.bounds.x - 1.0 && world.r() <= u.bounds.r() + 1.0 && world.y >= u.bounds.y - 1.0 && world.b() <= u.bounds.b() + 1.0;
  if whole && u.alive {
    u.m.thumbs.push((id, world, 1.0));
  }
}

pub fn preview(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let list = preview_windows(a);
  for (i, id) in list.iter().take(5).enumerate() {
    let Some(w) = a.window(*id) else { continue };
    let at = rect(r.x + S8 + i as f32 * (CARD + S8), r.y + S8, CARD, 32.0 + LIVE + S8);
    let k = format!("w{id}");
    u.feel(&k, at, ROUND, true);
    u.picture_or(a.picture(&format!("app:{}", w.app)).or(a.picture(&format!("win:{id}"))), rect(at.x + S8, at.y + 8.0, 16.0, 16.0), 0.0, '\u{E71D}');
    u.text(&w.title, rect(at.x + 32.0, at.y, at.w - 32.0 - BUTTON - S4, 32.0), SMALL, u.t.text);
    live(u, *id, rect(at.x + S8, at.y + 32.0, at.w - S16, LIVE));
    u.hit(&k, at, Act::Focus(*id), Role::Button, &w.title);
    u.button(&format!("x{id}"), rect(at.r() - BUTTON, at.y, BUTTON, BUTTON), b('\u{E711}', "Close"), Act::CloseWindow(*id));
  }
  S8 * 2.0 + 32.0 + LIVE + S8
}

pub fn switcher_width(a: &App, screen: f32) -> f32 {
  let n = a.switcher().len().max(1) as f32;
  let most = ((screen - S32 * 2.0) / (CARD + S8)).floor().clamp(1.0, 6.0);
  n.min(most) * (CARD + S8) + S16
}

pub fn switcher(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let r = r.pad(S12);
  let list = a.switcher();
  let find = a.text(Field::Switcher);
  let top = rect(r.x + S4, r.y, r.w - S8, 24.0);
  u.text(if find.is_empty() { "Type to filter, or press a number" } else { find }, top, if find.is_empty() { SMALL } else { STRONG }, if find.is_empty() { u.t.soft } else { u.t.text });
  let area = rect(r.x, top.b() + S8, r.w, (r.b() - top.b() - S8).max(0.0));
  if list.is_empty() {
    u.empty(rect(area.x, area.y, area.w, 140.0), '\u{E8A9}', if find.is_empty() { "No open windows" } else { "No window has that name" }, "");
    return 24.0 + S8 + 140.0 + S24;
  }
  let across = ((r.w + S8) / (CARD + S8)).floor().max(1.0) as usize;
  let h = 32.0 + LIVE + S8;
  let line = (a.pick / across) as f32;
  let key = u.key("list");
  if let Some(s) = u.m.scrolls.get_mut(&key) {
    let y = line * (h + S8);
    s.to = s.to.max(y + h - s.view).min(y).max(0.0);
  }
  u.scroll("list", area, |u, r| {
    for (i, w) in list.iter().enumerate() {
      let at = rect(r.x + (i % across) as f32 * (CARD + S8), r.y + (i / across) as f32 * (h + S8), CARD, h);
      let k = format!("w{}", w.id);
      if i == a.pick {
        u.c.fill(at, ROUND, u.t.press);
        u.c.outline(at.pad(1.0), ROUND, 2.0, u.t.accent);
      }
      u.feel(&k, at, ROUND, true);
      u.picture_or(a.picture(&format!("app:{}", w.app)).or(a.picture(&format!("win:{}", w.id))), rect(at.x + S8, at.y + 8.0, 16.0, 16.0), 0.0, '\u{E71D}');
      u.text(&w.title, rect(at.x + 32.0, at.y, at.w - 32.0 - S16 - BUTTON, 32.0), SMALL, u.t.text);
      if i < 9 {
        u.text(&(i + 1).to_string(), rect(at.x, at.y, at.w - BUTTON - S4, 32.0), SMALL.end(), u.t.quiet);
      }
      live(u, w.id, rect(at.x + S8, at.y + 32.0, at.w - S16, LIVE));
      u.hit(&k, at, Act::SwitchTo(i), Role::Item(i == a.pick), &w.title);
      u.button(&format!("x{}", w.id), rect(at.r() - BUTTON, at.y, BUTTON, BUTTON), b('\u{E711}', "Close"), Act::CloseWindow(w.id));
    }
    list.len().div_ceil(across) as f32 * (h + S8) - S8
  });
  24.0 + S8 + S24 + u.full("list")
}

pub fn menu(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let mut y = r.y + S4;
  for (i, m) in a.menu.iter().enumerate() {
    let at = rect(r.x + S4, y, r.w - S8, 36.0);
    let k = format!("m{i}");
    if i == a.menu_pick {
      u.c.fill(at, S8, u.t.press);
    }
    u.feel(&k, at, S8, true);
    let ink = if m.danger { u.t.bad } else { u.t.text };
    let inner = at.pad2(S12, 0.0);
    match m.on {
      Some(on) => {
        u.text(&m.label, inner, BODY, ink);
        if on {
          u.icon('\u{E73E}', inner.right(16.0), 13.0, u.t.text);
        }
      }
      None => {
        u.icon(m.icon, inner.left(16.0), 14.0, ink);
        u.text(&m.label, inner.after(16.0 + S12), BODY, ink);
      }
    }
    u.hit(&k, at, m.act.clone(), m.on.map(Role::Toggle).unwrap_or(Role::Item(i == a.menu_pick)), &m.label);
    y += 36.0;
  }
  y - r.y + S4
}

pub fn overflow(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let r = r.pad(S12);
  let list: Vec<_> = a.tray.iter().filter(|t| !t.hidden && !a.tray_shown.borrow().contains(&t.key)).collect();
  if list.is_empty() {
    u.empty(rect(r.x, r.y, r.w, 110.0), '\u{E70E}', "No hidden icons", "");
    return 110.0 + S24;
  }
  let across = (r.w / 40.0).floor().max(1.0) as usize;
  for (i, t) in list.iter().enumerate() {
    let at = rect(r.x + (i % across) as f32 * 40.0, r.y + (i / across) as f32 * 40.0, 40.0, 40.0);
    let k = format!("tray:{}", t.key);
    u.feel(&k, at.pad(2.0), 10.0, true);
    u.picture_or(a.picture(&k), at.boxed(16.0, 16.0), 0.0, '\u{E71D}');
    let hit = u.hit(&k, at, Act::Tray(t.key.clone(), false), Role::Button, if t.tip.is_empty() { "Notification icon" } else { &t.tip });
    hit.tip = true;
    hit.menu = Some(Act::Tray(t.key.clone(), true));
    hit.middle = Some(Act::TrayMove(bar::tray_name(t)));
  }
  let h = list.len().div_ceil(across) as f32 * 40.0;
  let line = rect(r.x, r.y + h + S8, r.w, 32.0);
  u.text("Middle-click an icon to move it to or from the bar.", line, SMALL.lines(2), u.t.quiet);
  h + S8 + 32.0 + S24
}

pub fn fit(s: &Shot, r: Rect) -> Rect {
  let k = (r.w / s.image.w as f32).min(r.h / s.image.h as f32).min(1.0) * s.zoom;
  r.boxed(s.image.w as f32 * k, s.image.h as f32 * k).shift(s.pan.0, s.pan.1)
}

pub fn shot(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let r = r.pad(PAD);
  let Some(s) = &a.shot else {
    u.empty(rect(r.x, r.y, r.w, 160.0), '\u{E722}', "No screenshot", "Take one with Win+Shift+S or Print Screen.");
    return 160.0 + PAD * 2.0;
  };
  let tools = if s.drawing { BUTTON + S8 } else { 0.0 };
  let area = rect(r.x, r.y, r.w, (r.h - BUTTON - S16 - tools).max(60.0));
  let at = fit(s, area);
  u.c.fill(area, ROUND, u.t.tile);
  u.c.clipped(area, ROUND, 1.0, |c| {
    c.image(&s.image, at, 0.0, 1.0, false);
    let k = at.w / s.image.w as f32;
    marks::draw(c, &s.marks, &s.image, (at.x, at.y), k, true);
  });
  let name = if s.drawing { "Draw on the screenshot" } else { "Drag the screenshot out" };
  let hit = u.hit("canvas", area, Act::None, Role::Still, name);
  if !s.drawing {
    hit.drag = Some(Drag::Files(vec![s.path.clone()]));
  }
  if s.drawing {
    let row = rect(r.x, area.b() + S16, r.w, BUTTON);
    let mut x = row.x;
    for (tool, icon, name) in TOOLS {
      u.button(&format!("tool{name}"), rect(x, row.y, BUTTON, BUTTON), b(icon, name).kind(if s.tool == tool { Kind::Main } else { Kind::Soft }), Act::ShotTool(tool));
      x += BUTTON + S4;
    }
    x += S4;
    u.button("undo", rect(x, row.y, BUTTON, BUTTON), b('\u{E7A7}', "Undo").when(!s.marks.is_empty()), Act::ShotUndo);
    x += BUTTON + S8;
    if s.tool.coloured() {
      for (i, pen) in PENS.iter().enumerate() {
        let at = rect(x, row.y, 28.0, BUTTON);
        let k = format!("pen{i}");
        u.feel(&k, at, 14.0, true);
        u.c.dot(at.mid(), 7.0, *pen);
        if s.colour == i {
          u.c.outline(at.boxed(22.0, 22.0), 11.0, 2.0, u.t.accent);
        }
        let name = ["Red", "Yellow", "Green", "Blue", "White"][i];
        u.hit(&k, at, Act::ShotPen(i), Role::Toggle(s.colour == i), name).tip = true;
        x += 28.0;
      }
      x += S8;
    }
    if s.tool == Tool::Text {
      u.field(Field::ShotText, rect(x, row.y, row.r() - x, BUTTON), "Type, then click the picture", None);
    }
  }
  let foot = rect(r.x, area.b() + S16 + tools, r.w, BUTTON);
  u.button("draw", foot.left(BUTTON), b('\u{E70F}', "Draw").kind(if s.drawing { Kind::Main } else { Kind::Soft }), Act::ShotDraw);
  u.slider("zoom", rect(foot.x + BUTTON + S8, foot.y, 110.0, BUTTON), (s.zoom - 1.0) / 4.0, "Zoom", Slide::Zoom);
  u.line_of_buttons("end", foot, true, vec![(words("Throw away").kind(Kind::Plain), Act::ShotGo), (words("Save").when(!s.marks.is_empty()), Act::ShotSave), (words("Copy").kind(Kind::Main), Act::ShotCopy)]);
  let tall = (s.image.h as f32 * (r.w / s.image.w as f32).min(1.0)).clamp(160.0, 520.0);
  tall + BUTTON + S16 + tools + PAD * 2.0
}
