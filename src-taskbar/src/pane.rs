use crate::act::{Act, Panel};
use crate::anim::{Feel, CLOSE, PANEL, QUICK, SOFT};
use crate::app::{App, Open};
use crate::canvas::{Canvas, Gpu, Sheet, Surface};
use crate::config::{Edge, Hide};
use crate::geom::{rect, Rect};
use crate::lens::{Backdrop, Kind, Look, Scene};
use crate::sys::windows::{self as win, Screen};
use crate::theme::Theme;
use crate::ui::*;
use crate::views::{self, bar, home, BAR, GAP};
use std::collections::HashMap;
use std::time::{Duration, Instant};
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::Graphics::Dwm::{DwmQueryThumbnailSourceSize, DwmRegisterThumbnail, DwmUnregisterThumbnail, DwmUpdateThumbnailProperties, DWM_THUMBNAIL_PROPERTIES, DWM_TNP_OPACITY, DWM_TNP_RECTDESTINATION, DWM_TNP_SOURCECLIENTAREAONLY, DWM_TNP_VISIBLE};
use windows::Win32::Graphics::Gdi::{CombineRgn, CreateRectRgn, DeleteObject, SetWindowRgn, HRGN, RGN_OR};

pub const TALL: f32 = 760.0;
pub const TIP_AFTER: Duration = Duration::from_millis(450);
const TIP_STAYS: Duration = Duration::from_millis(300);
const TIP_MOVES: f32 = 0.25;

struct Glass {
  at: Rect,
  look: Look,
  radius: f32,
  gen: u64,
  sheet: Sheet,
}

pub struct Tip {
  pub key: String,
  pub text: String,
  pub at: Rect,
  pub since: Instant,
  pub left: Option<Instant>,
}

pub struct Pane {
  pub screen: Screen,
  pub show: HWND,
  pub input: HWND,
  pub surface: Option<Surface>,
  pub memory: Memory,
  scene: Option<Scene>,
  back: Option<Backdrop>,
  pub apps: Vec<Rect>,
  pub gen: u64,
  glass: HashMap<&'static str, Glass>,
  pub shown: [Option<Open>; 2],
  pub panel_at: [Rect; 2],
  pub pieces: Vec<Rect>,
  pub dirty: bool,
  pub waving: bool,
  pub last: Instant,
  region: Vec<[i32; 4]>,
  thumbs: HashMap<isize, isize>,
  pub hidden: bool,
  pub gone: bool,
  pub near: bool,
  pub tip: Option<Tip>,
  pub tip_shown: bool,
  pub place: RECT,
}

fn pixel(r: Rect, k: f32) -> Rect {
  let (x, y) = ((r.x * k).round(), (r.y * k).round());
  rect(x, y, (r.r() * k).round() - x, (r.b() * k).round() - y)
}

pub fn draw_tip(tip: &mut Option<Tip>, shown: &mut bool, m: &mut Memory, t: Theme, c: &mut Canvas, (w, h): (f32, f32), top: bool) {
  let ready = tip.as_ref().is_some_and(|x| x.left.is_none_or(|l| l.elapsed() < TIP_STAYS) && (*shown || x.since.elapsed() >= TIP_AFTER));
  let v = m.anims.go_from("tip~o", 0.0, ready as u8 as f32, if ready { SOFT } else { QUICK }).clamp(0.0, 1.0);
  if !ready && v < 0.02 {
    m.anims.forget("tip~");
    if tip.as_ref().is_some_and(|x| x.left.is_some()) {
      *tip = None;
    }
    *shown = false;
    return;
  }
  let Some(x) = tip.as_mut() else { return };
  *shown = true;
  if let Some(now) = m.hits.iter().find(|h| h.key == x.key && h.tip && !h.name.is_empty()) {
    x.text.clone_from(&now.name);
    x.at = now.at;
  }
  let g = c.gpu();
  let rows: Vec<(&str, &str)> = if x.text.contains('\n') { x.text.split('\n').map(|l| l.split_once('\t').unwrap_or((l, ""))).collect() } else { vec![] };
  let (wide, tall) = if rows.is_empty() {
    let wide = (g.width(&x.text, SMALL).ceil() + S24).min(w - S16).min(360.0);
    (wide, g.height(&x.text, SMALL.lines(3), wide - S24).ceil() + S12)
  } else {
    let need = rows.iter().map(|(l, r)| g.width(l, STRONG) + if r.is_empty() { 0.0 } else { S24 + g.width(r, STRONG) }).fold(0.0, f32::max);
    ((need.ceil() + S24).clamp(180.0, 340.0).min(w - S16), rows.len() as f32 * 20.0 + S16)
  };
  let left = (x.at.mid().0 - wide / 2.0).clamp(S8, (w - wide - S8).max(S8));
  let an = &mut m.anims;
  let ink = an.go_from(&format!("tip~t:{}", x.key), 0.0, 1.0, SOFT).clamp(0.0, 1.0);
  let [left, wide, tall] = [("tip~x", left), ("tip~w", wide), ("tip~h", tall)].map(|(k, v)| an.glide(k, v, TIP_MOVES));
  let above = x.at.y - tall - S8;
  let below = above < 0.0 || top && x.at.b() + S8 + tall <= h;
  let y = if below { x.at.b() + S8 } else { above };
  let r = rect(left, y.min(h - tall - S4).max(S4), wide, tall);
  c.clipped(r.pad(-12.0), 0.0, v, |c| {
    c.shadow(r, S8, 10.0, 0.3);
    c.fill(r, S8, t.popup);
    if t.high_contrast {
      c.outline(r.pad(0.5), S8, 1.0, t.line);
    }
    if rows.is_empty() {
      c.clipped(r, 0.0, 1.0, |c| c.text(&x.text, r.pad2(S12, 6.0), SMALL.lines(3).mid(), t.text.fade(ink)));
    }
    c.clipped(r, 0.0, 1.0, |c| {
      for (i, (label, value)) in rows.iter().enumerate() {
        let line = rect(r.x + S12, r.y + S8 + i as f32 * 20.0, r.w - S24, 20.0);
        let f = if i == 0 { STRONG } else { SMALL };
        let tail = if value.is_empty() { 0.0 } else { (c.gpu().width(value, f).ceil() + S12).min(line.w - c.gpu().width(label, f).min(line.w * 0.4)) };
        c.text(label, line.before(tail), f, if i == 0 { t.text } else { t.soft }.fade(ink));
        c.text(value, line.right(tail), f.end(), t.text.fade(ink));
      }
    });
  });
}

pub fn leave_tip(tip: &mut Option<Tip>, shown: bool) {
  match tip {
    Some(t) if shown => t.left = t.left.or(Some(Instant::now())),
    t => *t = None,
  }
}

pub fn next_tip(tip: &Option<Tip>, shown: bool) -> Option<Duration> {
  let t = tip.as_ref()?;
  let wait = match t.left {
    Some(l) => TIP_STAYS.saturating_sub(l.elapsed()),
    None if shown => return None,
    None => TIP_AFTER.saturating_sub(t.since.elapsed()),
  };
  Some(wait.max(Duration::from_millis(1)))
}

impl Pane {
  pub fn new(screen: Screen, show: HWND, input: HWND, place: RECT) -> Pane {
    Pane {
      screen, show, input, surface: None, memory: Memory::default(), scene: None, back: None, apps: vec![], gen: 0, glass: HashMap::new(),
      shown: [None, None], panel_at: [Rect::default(); 2], pieces: vec![], dirty: true, waving: false, last: Instant::now(), region: vec![], thumbs: HashMap::new(), hidden: false, gone: false, near: false,
      tip: None, tip_shown: false, place,
    }
  }

  pub fn scale(&self) -> f32 {
    self.screen.scale
  }

  pub fn size(&self) -> (f32, f32) {
    let k = self.scale();
    ((self.place.right - self.place.left) as f32 / k, (self.place.bottom - self.place.top) as f32 / k)
  }

  fn glass(&mut self, c: &Canvas, name: &'static str, r: Rect, radius: f32, kind: Kind, t: Theme, opacity: f32, solid: f32) {
    let k = c.scale;
    let at = pixel(r, k);
    if at.w < 2.0 || at.h < 2.0 {
      return;
    }
    if t.high_contrast {
      c.fill(r, radius, t.popup.fade(opacity));
      c.outline(r.pad(0.5), radius, 1.0, t.line);
      return;
    }
    if let Some(b) = self.scene.take().and_then(|s| c.gpu().lens().and_then(|l| l.still(&s)).ok()) {
      self.back = Some(b);
    }
    let shade = if kind == Kind::Bar { 10.0 } else { 24.0 };
    let dim = if t.dark { 0.28 } else { 0.16 } * opacity;
    if solid >= 1.0 {
      c.shadow(r, radius, shade, dim);
      return c.fill(r, radius, t.popup.fade(opacity));
    }
    let Some(back) = &self.back else { return c.fill(r, radius, t.popup.fade(opacity * 0.6)) };
    let look = Look { kind, dark: t.dark, scale: k };
    if !self.glass.get(name).is_some_and(|g| g.at == at && g.radius == radius && g.look == look && g.gen == self.gen) {
      let off = ((self.place.left - self.screen.area.left) as f32, (self.place.top - self.screen.area.top) as f32);
      let (w, h) = ((at.w as u32).next_multiple_of(64), (at.h as u32).next_multiple_of(64));
      let old = self.glass.remove(name).map(|g| g.sheet).filter(|s| (s.w, s.h) == (w, h));
      if let Some(sheet) = old.or_else(|| c.gpu().sheet(w, h).ok()) {
        c.gpu().glass(back, at.shift(off.0, off.1), radius * k, look, &sheet);
        self.glass.insert(name, Glass { at, look, radius, gen: self.gen, sheet });
      }
    }
    if let Some(g) = self.glass.get(name) {
      c.shadow(r, radius, shade, dim);
      c.sheet(&g.sheet, rect(at.x / k, at.y / k, at.w / k, at.h / k), radius, opacity);
    }
    if solid > 0.0 {
      c.fill(r, radius, t.popup.fade(opacity * solid));
    }
  }

  fn solid(&mut self, key: &str, r: Rect) -> f32 {
    let over = self.apps.iter().any(|a| a.meets(&r.pad(1.0)));
    self.memory.anims.glide(key, over as u8 as f32, 0.2)
  }

  fn step(&mut self, a: &App, reduced: bool) -> f32 {
    let now = Instant::now();
    let dt = (now - self.last).as_secs_f32().clamp(0.001, 0.034);
    self.last = now;
    let m = &mut self.memory;
    for x in [&mut m.anims, &mut m.live] {
      (x.reduced, x.calm, x.pace) = (reduced, a.cfg.calm, a.cfg.pace);
    }
    m.live.begin(dt);
    dt
  }

  pub fn wave(&mut self, gpu: &Gpu, a: &App, t: Theme, reduced: bool) -> bool {
    let free = self.shown.iter().all(Option::is_none) && a.carried.is_none();
    let Some(at) = self.memory.wave_at.filter(|_| free) else { return self.draw(gpu, a, t, reduced) };
    let Some(mut surface) = self.surface.take() else { return true };
    let apart = surface.has_small();
    if apart {
      self.step(a, reduced);
    }
    let live = &mut self.memory.live;
    let done = gpu.small(&mut surface, self.screen.scale, at, |c| home::bars(c, live, at, &a.wave, t.accent));
    self.waving = self.memory.live.busy;
    self.surface = Some(surface);
    done.is_ok() && (apart || self.redraw(gpu, a, t, reduced, true))
  }

  pub fn draw(&mut self, gpu: &Gpu, a: &App, t: Theme, reduced: bool) -> bool {
    self.redraw(gpu, a, t, reduced, false)
  }

  fn redraw(&mut self, gpu: &Gpu, a: &App, t: Theme, reduced: bool, apart: bool) -> bool {
    let Some(mut surface) = self.surface.take() else { return true };
    let dt = self.step(a, reduced);
    let m = &mut self.memory;
    (m.waves, m.wave_at, m.wave_apart) = (false, None, apart);
    m.anims.begin(dt);
    m.hits.clear();
    m.thumbs.clear();
    m.again = false;
    let scale = self.scale();
    let mut done = gpu.paint(&mut surface, scale, |c| self.paint(gpu, a, t, c));
    if !apart {
      done = done.and(gpu.hide_small(&mut surface));
    }
    self.surface = Some(surface);
    self.memory.anims.end();
    self.memory.live.end();
    self.set_region(scale);
    self.set_thumbs(scale);
    self.dirty = self.memory.anims.busy || self.memory.again;
    self.waving = self.memory.live.busy || apart;
    done.is_ok()
  }

  pub fn paint(&mut self, gpu: &Gpu, a: &App, t: Theme, c: &mut Canvas) {
    let (w, h) = self.size();
    let top = a.cfg.edge == Edge::Top;
    let base = if top { 0.0 } else { h - BAR };
    let here = a.open.as_ref().filter(|o| o.screen == self.screen.id);
    let away = self.hidden && here.is_none() && !self.near && a.dropping.is_none();
    let whole = rect(0.0, 0.0, w, h);
    let mut m = std::mem::take(&mut self.memory);
    m.place = "bar".into();
    m.scrolls.values_mut().for_each(|s| s.at = Rect::default());
    let hide = m.anims.go("bar/hide", if away { 1.0 } else { 0.0 }, SOFT).clamp(0.0, 1.0);
    self.gone = hide > 0.99;
    let y = base + hide * BAR * if top { -1.0 } else { 1.0 };
    let mut plan = bar::plan(a, gpu, &self.screen, w, y);
    {
      let mut u = Ui { c, t, m: &mut m, fields: &a.fields, off: (0.0, 0.0), bounds: whole, alive: true };
      bar::settle(&mut u, &mut plan);
    }
    self.pieces = [plan.apps, plan.pill, plan.tray_at, plan.rings, plan.tools, plan.items].into_iter().filter(|r| r.w > 0.0).collect();
    let grown = here.is_some_and(|o| !a.cfg.floating && o.panel == Panel::Home);
    self.memory = m;
    if hide < 0.99 {
      for (name, r) in [("apps", plan.apps), ("pill", plan.pill), ("tray", plan.tray_at), ("rings", plan.rings), ("tools", plan.tools), ("items", plan.items)] {
        if name != "pill" || !grown {
          let solid = self.solid(name, r);
          self.glass(c, name, r, r.h / 2.0, Kind::Bar, t, 1.0, solid);
        }
      }
      let mut m = std::mem::take(&mut self.memory);
      let mut u = Ui { c, t, m: &mut m, fields: &a.fields, off: (0.0, 0.0), bounds: whole, alive: hide < 0.5 };
      bar::draw(&mut u, a, &plan);
      self.memory = m;
    }
    self.panel(0, a, t, c, &plan, (w, h), y);
    self.panel(1, a, t, c, &plan, (w, h), y);
    if let Some(d) = a.carried.as_ref().filter(|d| d.to.is_none() && d.screen == self.screen.id) {
      let u = Ui { c, t, m: &mut self.memory, fields: &a.fields, off: (0.0, 0.0), bounds: whole, alive: false };
      u.picture_or(a.picture(&format!("app:{}", d.id)), rect(d.at.0 - 18.0, d.at.1 - 18.0, 36.0, 36.0), 0.0, '\u{E71D}');
    }
    draw_tip(&mut self.tip, &mut self.tip_shown, &mut self.memory, t, c, (w, h), top);
  }

  fn anchor(&self, o: &Open, plan: &bar::Plan) -> Rect {
    if let Some((x, y)) = o.at {
      return rect(x, y, 1.0, 1.0);
    }
    let key = format!("bar/{}", o.from);
    self.memory.hits.iter().find(|h| h.key == key).map(|h| h.at).unwrap_or(plan.pill)
  }

  fn panel(&mut self, n: usize, a: &App, t: Theme, c: &mut Canvas, plan: &bar::Plan, (w, h): (f32, f32), y: f32) {
    let name = ["panel", "menu"][n];
    let here = [&a.open, &a.over][n].as_ref().filter(|o| o.screen == self.screen.id).cloned();
    let fresh = self.shown[n].is_none();
    if let Some(o) = &here {
      if self.shown[n].as_ref() != Some(o) {
        let same = self.shown[n].as_ref().is_some_and(|s| s.panel == o.panel);
        if !same {
          self.memory.anims.jump(&format!("{name}~o"), 0.0);
          if n == 0 {
            self.memory.focus = None;
          }
        }
        self.shown[n] = Some(o.clone());
        self.look_under(a);
      }
    }
    let Some(o) = self.shown[n].clone() else { return };
    let open = here.is_some();
    let top = a.cfg.edge == Edge::Top;
    let place = format!("{:?}", o.panel);
    let from = self.anchor(&o, plan);
    let grown = !a.cfg.floating && o.panel == Panel::Home;
    let room = if grown { h - S16 } else { h - BAR - GAP * 2.0 };
    let wide = views::width(a, o.panel, w);
    let key = format!("{place}/panel");
    let tall = self.memory.scrolls.get(&key).map(|s| s.full).unwrap_or(0.0);
    let known = tall > 0.0;
    let high = tall.max(48.0).min(views::most_height(o.panel, room));
    let x = match o.panel {
      Panel::Switcher | Panel::Start | Panel::Shot if o.at.is_none() => (w - wide) / 2.0,
      Panel::Menu => from.x,
      _ => from.mid().0 - wide / 2.0,
    };
    let x = x.clamp(S8, (w - wide - S8).max(S8)).round();
    let to = if o.panel == Panel::Menu && from.w <= 1.0 {
      let y = if from.y + high > h - S8 || !top { (from.y - high - S4).max(S8) } else { from.y + S4 };
      rect(x, y, wide, high)
    } else if grown {
      if top { rect(x, plan.pill.y, wide, high) } else { rect(x, plan.pill.b() - high, wide, high) }
    } else if top {
      rect(x, y + BAR + S4, wide, high)
    } else {
      rect(x, y - S4 - high, wide, high)
    };
    let to = if o.panel == Panel::Switcher && h > 500.0 && !top { rect(x, (y - S24 - high).max(S8), wide, high) } else { to };
    let small = matches!(o.panel, Panel::Menu | Panel::Preview | Panel::Switcher | Panel::Overflow);
    let start = if small { rect(to.x + wide * 0.03, to.y + if top { -S8 } else { S8 }, wide * 0.94, high) } else { from };
    let feel: Feel = if !open { CLOSE } else if small { SOFT } else { PANEL };
    let target = if open { to } else { start };
    let an = &mut self.memory.anims;
    let mut at = Rect::default();
    if open && !known {
      at = start;
      for (k, v) in [("x", start.x), ("y", start.y), ("w", start.w), ("h", start.h)] {
        if fresh {
          an.jump(&format!("{name}~{k}"), v);
        }
        let v = an.value(&format!("{name}~{k}")).unwrap_or(v);
        an.go(&format!("{name}~{k}"), v, feel);
      }
    } else {
      for (k, s, v, out) in [("x", start.x, target.x, &mut at.x), ("y", start.y, target.y, &mut at.y), ("w", start.w, target.w, &mut at.w), ("h", start.h, target.h, &mut at.h)] {
        *out = if fresh { an.go_from(&format!("{name}~{k}"), s, v, feel) } else { an.go(&format!("{name}~{k}"), v, feel) };
      }
    }
    (at.w, at.h) = (at.w.max(8.0), at.h.max(8.0));
    let ink = an.go_from(&format!("{name}~o"), 0.0, if open && known { 1.0 } else { 0.0 }, if open { SOFT } else { CLOSE }).clamp(0.0, 1.0);
    let body = an.go_from(&format!("{name}~b"), 0.0, open as u8 as f32, QUICK).clamp(0.0, 1.0);
    if !open && body < 0.02 {
      self.shown[n] = None;
      self.panel_at[n] = Rect::default();
      self.memory.scrolls.retain(|k, _| !k.starts_with(&place) && !k.starts_with("home:"));
      self.glass.remove(name);
      self.memory.anims.forget(&format!("{name}~"));
      self.memory.again = true;
      return;
    }
    let radius = PANEL_ROUND.min(at.h / 2.0).min(at.w / 2.0);
    let radius = if small { 16.0f32.min(radius) } else { radius };
    if views::popup(o.panel) {
      c.shadow(at, radius, 16.0, 0.35 * body);
      c.fill(at, radius, t.popup.fade(body));
      if t.high_contrast {
        c.outline(at.pad(0.5), radius, 1.0, t.line);
      }
    } else {
      let solid = self.solid(&format!("{name}~solid"), to);
      self.glass(c, name, at, radius, Kind::Panel, t, body, solid);
    }
    self.panel_at[n] = at;
    let mut m = std::mem::take(&mut self.memory);
    m.place = place.clone();
    let ground = Hit { key: format!("{place}/ground"), at, act: Act::None, menu: None, middle: None, role: Role::Still, name: String::new(), tip: false, on: open, slide: None, drag: None, arc: None };
    m.hits.push(ground);
    let off = (0.0, 0.0);
    let mut used = tall;
    let place_at = if top || (o.panel == Panel::Menu && o.at.is_some()) { rect(to.x + (at.mid().0 - to.mid().0), at.y, wide, high) } else { rect(to.x + (at.mid().0 - to.mid().0), at.b() - high, wide, high) };
    c.clipped(at, radius, if known { ink } else { 0.003 }, |c| {
      let mut u = Ui { c, t, m: &mut m, fields: &a.fields, off, bounds: at, alive: open };
      used = views::draw(&mut u, a, o.panel, place_at);
    });
    m.place = place;
    let s = m.scrolls.entry(key).or_default();
    if (s.full - used).abs() > 0.5 {
      s.full = used;
      m.again = true;
    }
    self.memory = m;
  }

  pub fn leave_tip(&mut self) {
    leave_tip(&mut self.tip, self.tip_shown);
  }

  pub fn next_tip(&self) -> Option<Duration> {
    next_tip(&self.tip, self.tip_shown)
  }

  fn set_region(&mut self, k: f32) {
    let (w, h) = self.size();
    let mut list: Vec<Rect> = vec![];
    if self.gone {
      list.push(rect(0.0, if self.pieces.first().is_some_and(|p| p.y < h / 2.0) { 0.0 } else { h - 2.0 }, w, 2.0));
    } else {
      list.extend(self.pieces.iter().copied());
    }
    list.extend(self.panel_at.iter().filter(|r| r.w > 0.0));
    let px: Vec<[i32; 4]> = list.iter().map(|r| [(r.x * k) as i32, (r.y * k) as i32, (r.r() * k).ceil() as i32, (r.b() * k).ceil() as i32]).collect();
    if px == self.region {
      return;
    }
    unsafe {
      let all = CreateRectRgn(0, 0, 0, 0);
      for p in &px {
        let one = CreateRectRgn(p[0], p[1], p[2], p[3]);
        CombineRgn(Some(all), Some(all), Some(one), RGN_OR);
        let _ = DeleteObject(one.into());
      }
      SetWindowRgn(self.input, Some(all), false);
    }
    self.region = px;
  }

  fn set_thumbs(&mut self, k: f32) {
    let want = std::mem::take(&mut self.memory.thumbs);
    let ink = self.memory.anims.value("panel~o").unwrap_or(0.0).clamp(0.0, 1.0);
    self.thumbs.retain(|id, t| {
      let stay = want.iter().any(|w| w.0 == *id);
      if !stay {
        let _ = unsafe { DwmUnregisterThumbnail(*t) };
      }
      stay
    });
    for (id, r, _) in want {
      let t = match self.thumbs.get(&id) {
        Some(t) => *t,
        None => match unsafe { DwmRegisterThumbnail(self.show, win::handle(id)) } {
          Ok(t) => {
            self.thumbs.insert(id, t);
            t
          }
          Err(_) => continue,
        },
      };
      unsafe {
        let Ok(size) = DwmQueryThumbnailSourceSize(t) else { continue };
        let f = (r.w / size.cx.max(1) as f32).min(r.h / size.cy.max(1) as f32);
        let at = r.boxed(size.cx as f32 * f, size.cy as f32 * f);
        let p = DWM_THUMBNAIL_PROPERTIES {
          dwFlags: DWM_TNP_RECTDESTINATION | DWM_TNP_VISIBLE | DWM_TNP_OPACITY | DWM_TNP_SOURCECLIENTAREAONLY,
          rcDestination: RECT { left: (at.x * k) as i32, top: (at.y * k) as i32, right: (at.r() * k) as i32, bottom: (at.b() * k) as i32 },
          opacity: (ink * 255.0) as u8,
          fVisible: (ink > 0.05).into(),
          fSourceClientAreaOnly: false.into(),
          ..Default::default()
        };
        let _ = DwmUpdateThumbnailProperties(t, &p);
      }
    }
  }

  pub fn drop_thumbs(&mut self) {
    for (_, t) in self.thumbs.drain() {
      let _ = unsafe { DwmUnregisterThumbnail(t) };
    }
  }

  pub fn set_scene(&mut self, s: Scene) {
    self.scene = Some(s);
    self.gen += 1;
    self.dirty = true;
  }

  pub fn scroll_by(&mut self, at: (f32, f32), by: f32) {
    let over = self.memory.scrolls.values_mut().filter(|s| s.at.has(at) && s.full > s.view + 1.0).min_by(|x, y| (x.at.w * x.at.h).total_cmp(&(y.at.w * y.at.h)));
    if let Some(s) = over {
      s.to = (s.to - by).min(s.full - s.view).max(0.0);
      self.dirty = true;
    }
  }

  pub fn on_screen(&self, key: &str) -> Option<RECT> {
    let k = self.scale();
    let at = self.memory.hits.iter().find(|h| h.key == key)?.at;
    let to = |v: f32, from: i32| from + (v * k).round() as i32;
    Some(RECT { left: to(at.x, self.place.left), top: to(at.y, self.place.top), right: to(at.r(), self.place.left), bottom: to(at.b(), self.place.top) })
  }

  pub fn under(&self, p: (f32, f32)) -> Option<&Hit> {
    self.memory.hits.iter().rev().find(|h| h.on && h.at.has(p) && h.arc.is_none_or(|x| x.has(p)))
  }

  fn look_under(&mut self, a: &App) -> bool {
    let (k, p) = (self.scale(), self.place);
    let apps: Vec<Rect> = a.windows.iter().filter(|w| !w.minimized).filter_map(|w| win::frame(w.id)).map(|r| rect((r.left - p.left) as f32 / k, (r.top - p.top) as f32 / k, (r.right - r.left) as f32 / k, (r.bottom - r.top) as f32 / k)).filter(|r| r.meets(&rect(0.0, 0.0, self.size().0, self.size().1))).collect();
    let changed = apps != self.apps;
    self.apps = apps;
    changed
  }

  pub fn look_covered(&mut self, a: &App) -> bool {
    self.dirty |= self.look_under(a);
    let covered = match a.cfg.hide {
      Hide::Never => false,
      Hide::Always => a.windows.iter().any(|w| !w.minimized && w.screen == self.screen.id),
      Hide::Covered => {
        let edge = if a.cfg.edge == Edge::Top { self.place.top } else { self.place.bottom };
        let bar = (BAR * self.scale()) as i32;
        let (from, to) = if a.cfg.edge == Edge::Top { (edge, edge + bar) } else { (edge - bar, edge) };
        a.windows.iter().filter(|w| !w.minimized && w.screen == self.screen.id).any(|w| win::frame(w.id).is_some_and(|r| r.top < to && r.bottom > from && r.left < self.place.right && r.right > self.place.left))
      }
    };
    let changed = covered != self.hidden;
    self.hidden = covered;
    self.dirty |= changed;
    changed
  }
}

pub fn no_region(w: HWND) {
  unsafe {
    let r: HRGN = CreateRectRgn(0, 0, 0, 0);
    SetWindowRgn(w, Some(r), false);
  }
}
