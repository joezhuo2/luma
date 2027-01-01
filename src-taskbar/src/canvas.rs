mod gpu;

use crate::geom::{rect, Rect};
use crate::lens::{Backdrop, Lens, Look};
use crate::theme::Color;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::{Rc, Weak};
use std::sync::atomic::{AtomicU64, Ordering};
use windows::core::{Interface, Result, HSTRING, PCWSTR};
use windows::Win32::Foundation::{HMODULE, HWND};
use windows::Win32::Graphics::Direct2D::Common::*;
use windows::Win32::Graphics::Direct2D::*;
use windows::Win32::Graphics::Direct3D::*;
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::DirectComposition::*;
use windows::Win32::Graphics::DirectWrite::*;
use windows::Win32::Graphics::Dxgi::Common::*;
use windows::Win32::Graphics::Dxgi::*;
use windows_numerics::{Matrix3x2, Vector2};

pub struct Image {
  id: u64,
  pub w: u32,
  pub h: u32,
  pub bgra: Vec<u8>,
}

impl Image {
  pub fn new(w: u32, h: u32, bgra: Vec<u8>) -> Option<Image> {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    (w > 0 && h > 0 && bgra.len() == w as usize * h as usize * 4).then(|| Image { id: NEXT.fetch_add(1, Ordering::Relaxed), w, h, bgra })
  }
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Align {
  Start,
  Middle,
  End,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Font {
  pub size: f32,
  pub weight: u16,
  pub align: Align,
  pub lines: u8,
  pub icon: bool,
  pub mono: bool,
}

pub const fn font(size: f32, weight: u16) -> Font {
  Font { size, weight, align: Align::Start, lines: 1, icon: false, mono: false }
}

impl Font {
  pub const fn mid(self) -> Font {
    Font { align: Align::Middle, ..self }
  }

  pub const fn end(self) -> Font {
    Font { align: Align::End, ..self }
  }

  pub const fn lines(self, lines: u8) -> Font {
    Font { lines, ..self }
  }

  pub const fn mono(self) -> Font {
    Font { mono: true, ..self }
  }
}

#[derive(PartialEq, Eq, Hash, Clone)]
struct LayoutKey {
  text: String,
  size: u32,
  weight: u16,
  align: Align,
  lines: u8,
  icon: bool,
  mono: bool,
  w: u32,
  h: u32,
}

struct Shaped {
  layout: IDWriteTextLayout,
  used: u64,
}

pub struct Sheet {
  view: ID3D11RenderTargetView,
  bitmap: ID2D1Bitmap1,
  pub w: u32,
  pub h: u32,
}

const MONO: &str = "Cascadia Mono";
static FONTS: std::sync::Mutex<(String, String)> = std::sync::Mutex::new((String::new(), String::new()));

pub fn use_fonts(text: &str, mono: &str) {
  if let Ok(mut f) = FONTS.lock() {
    *f = (text.into(), mono.into());
  }
}

pub struct Gpu {
  lens: std::cell::OnceCell<Lens>,
  d3d: ID3D11Device,
  d2d_factory: ID2D1Factory1,
  dc: ID2D1DeviceContext,
  comp: IDCompositionDevice,
  write: IDWriteFactory,
  family: String,
  icon_family: String,
  mono_family: String,
  round: ID2D1StrokeStyle,
  layouts: RefCell<HashMap<LayoutKey, Shaped>>,
  images: RefCell<HashMap<u64, (Weak<Image>, ID2D1Bitmap1)>>,
  shadows: RefCell<HashMap<u32, Rc<Image>>>,
  frame: std::cell::Cell<u64>,
}

struct Buffer {
  chain: IDXGISwapChain1,
  visual: IDCompositionVisual,
  back: Option<ID2D1Bitmap1>,
  w: u32,
  h: u32,
}

pub struct Surface {
  _target: IDCompositionTarget,
  main: Buffer,
  small: Option<(Buffer, Option<(i32, i32)>)>,
}

impl Surface {
  pub fn has_small(&self) -> bool {
    self.small.as_ref().is_some_and(|s| s.1.is_some())
  }
}

pub struct Early(std::thread::JoinHandle<Result<ID3D11Device>>);

pub const SNOW: char = '\u{2744}';
pub const PIN: char = '\u{E718}';
pub const PINNED: char = '\u{E841}';
pub const PAGE: f32 = 60_000.0;

pub struct Canvas<'a> {
  gpu: &'a Gpu,
  pub scale: f32,
  base: (f32, f32),
  clips: Vec<Rect>,
}

fn d2d(c: Color) -> D2D1_COLOR_F {
  D2D1_COLOR_F { r: c.r, g: c.g, b: c.b, a: c.a }
}

fn point(x: f32, y: f32) -> Vector2 {
  Vector2 { X: x, Y: y }
}

impl<'a> Canvas<'a> {
  pub fn gpu(&self) -> &'a Gpu {
    self.gpu
  }

  fn aim(&self) {
    let k = self.scale;
    let m = Matrix3x2 { M11: k, M12: 0.0, M21: 0.0, M22: k, M31: self.base.0 * k, M32: self.base.1 * k };
    unsafe { self.gpu.dc.SetTransform(&m) };
  }

  fn seen(&self, r: Rect) -> bool {
    self.clips.last().is_none_or(|c| c.meets(&r.shift(self.base.0, self.base.1)))
  }

  fn snap(&self, v: f32) -> f32 {
    (v * self.scale).round() / self.scale
  }

  fn native(&self, r: Rect) -> D2D_RECT_F {
    D2D_RECT_F { left: r.x, top: r.y, right: r.r(), bottom: r.b() }
  }

  fn rounded(&self, r: Rect, q: f32) -> D2D1_ROUNDED_RECT {
    let q = q.min(r.w / 2.0).min(r.h / 2.0).max(0.0);
    D2D1_ROUNDED_RECT { rect: self.native(r), radiusX: q, radiusY: q }
  }

  fn ink(&self, c: Color) -> Option<ID2D1SolidColorBrush> {
    unsafe { self.gpu.dc.CreateSolidColorBrush(&d2d(c), None).ok() }
  }

  pub fn fill(&self, r: Rect, q: f32, c: Color) {
    if c.a <= 0.002 || r.w <= 0.0 || r.h <= 0.0 || !self.seen(r) {
      return;
    }
    self.aim();
    if let Some(b) = self.ink(c) {
      unsafe { self.gpu.dc.FillRoundedRectangle(&self.rounded(r, q), &b) };
    }
  }

  pub fn sweep(&self, r: Rect, q: f32, (x, w): (f32, f32), c: Color) {
    if x >= r.r() || x + w <= r.x || !self.seen(r) {
      return;
    }
    self.aim();
    let stop = |position: f32, a: f32| D2D1_GRADIENT_STOP { position, color: d2d(c.fade(a)) };
    let line = D2D1_LINEAR_GRADIENT_BRUSH_PROPERTIES { startPoint: point(x, 0.0), endPoint: point(x + w, 0.0) };
    unsafe {
      let stops = self.gpu.dc.CreateGradientStopCollection(&[stop(0.0, 0.0), stop(0.5, 1.0), stop(1.0, 0.0)], D2D1_COLOR_SPACE_SRGB, D2D1_COLOR_SPACE_SRGB, D2D1_BUFFER_PRECISION_8BPC_UNORM, D2D1_EXTEND_MODE_CLAMP, D2D1_COLOR_INTERPOLATION_MODE_PREMULTIPLIED);
      if let Ok(b) = stops.and_then(|s| self.gpu.dc.CreateLinearGradientBrush(&line, None, &s)) {
        self.gpu.dc.FillRoundedRectangle(&self.rounded(r, q), &b);
      }
    }
  }

  pub fn outline(&self, r: Rect, q: f32, width: f32, c: Color) {
    if c.a <= 0.002 || r.w <= 0.0 || !self.seen(r) {
      return;
    }
    self.aim();
    if let Some(b) = self.ink(c) {
      unsafe { self.gpu.dc.DrawRoundedRectangle(&self.rounded(r.pad(width / 2.0), q - width / 2.0), &b, width, None) };
    }
  }

  pub fn dot(&self, at: (f32, f32), q: f32, c: Color) {
    self.fill(rect(at.0 - q, at.1 - q, q * 2.0, q * 2.0), q, c);
  }

  pub fn line(&self, a: (f32, f32), b: (f32, f32), width: f32, c: Color) {
    self.aim();
    if let Some(ink) = self.ink(c) {
      unsafe { self.gpu.dc.DrawLine(point(a.0, a.1), point(b.0, b.1), &ink, width, &self.gpu.round) };
    }
  }

  pub fn ring(&self, at: (f32, f32), radius: f32, width: f32, part: f32, c: Color, track: Color) {
    if !self.seen(rect(at.0 - radius, at.1 - radius, radius * 2.0, radius * 2.0)) {
      return;
    }
    self.aim();
    let whole = D2D1_ELLIPSE { point: point(at.0, at.1), radiusX: radius, radiusY: radius };
    if let Some(b) = self.ink(track) {
      unsafe { self.gpu.dc.DrawEllipse(&whole, &b, width, None) };
    }
    self.arc(at, radius, width, 0.0, part.clamp(0.0, 1.0), true, c);
  }

  pub fn arc(&self, at: (f32, f32), radius: f32, width: f32, from: f32, to: f32, round: bool, c: Color) {
    let part = to - from;
    if part < 0.004 || !self.seen(rect(at.0 - radius, at.1 - radius, radius * 2.0, radius * 2.0)) {
      return;
    }
    self.aim();
    let Some(b) = self.ink(c) else { return };
    if part > 0.996 {
      let whole = D2D1_ELLIPSE { point: point(at.0, at.1), radiusX: radius, radiusY: radius };
      unsafe { self.gpu.dc.DrawEllipse(&whole, &b, width, None) };
      return;
    }
    let spot = |turn: f32| {
      let turn = turn * std::f32::consts::TAU;
      point(at.0 + turn.sin() * radius, at.1 - turn.cos() * radius)
    };
    let drawn = (|| -> Result<ID2D1PathGeometry1> {
      unsafe {
        let g = self.gpu.d2d_factory.CreatePathGeometry()?;
        let sink = g.Open()?;
        sink.BeginFigure(spot(from), D2D1_FIGURE_BEGIN_HOLLOW);
        sink.AddArc(&D2D1_ARC_SEGMENT {
          point: spot(to),
          size: D2D_SIZE_F { width: radius, height: radius },
          rotationAngle: 0.0,
          sweepDirection: D2D1_SWEEP_DIRECTION_CLOCKWISE,
          arcSize: if part > 0.5 { D2D1_ARC_SIZE_LARGE } else { D2D1_ARC_SIZE_SMALL },
        });
        sink.EndFigure(D2D1_FIGURE_END_OPEN);
        sink.Close()?;
        Ok(g)
      }
    })();
    if let Ok(g) = drawn {
      unsafe {
        if round {
          self.gpu.dc.DrawGeometry(&g, &b, width, &self.gpu.round);
        } else {
          self.gpu.dc.DrawGeometry(&g, &b, width, None);
        }
      }
    }
  }

  pub fn curve(&self, r: Rect, points: &[f32], (lo, hi): (f32, f32), width: f32, fill: f32, c: Color) {
    if points.len() < 2 || !self.seen(r) {
      return;
    }
    self.aim();
    let step = r.w / (points.len() - 1) as f32;
    let y = |v: f32| r.b() - (v - lo) / (hi - lo).max(f32::EPSILON) * r.h;
    let spot = |i: usize| point(r.x + step * i as f32, y(points[i]));
    let made = |closed: bool| -> Result<ID2D1PathGeometry1> {
      unsafe {
        let g = self.gpu.d2d_factory.CreatePathGeometry()?;
        let sink = g.Open()?;
        sink.BeginFigure(spot(0), if closed { D2D1_FIGURE_BEGIN_FILLED } else { D2D1_FIGURE_BEGIN_HOLLOW });
        for i in 1..points.len() {
          let (a, b) = (spot(i - 1), spot(i));
          let mid = a.X + step / 2.0;
          sink.AddBezier(&D2D1_BEZIER_SEGMENT { point1: point(mid, a.Y), point2: point(mid, b.Y), point3: b });
        }
        if closed {
          sink.AddLine(point(r.r(), y(0.0)));
          sink.AddLine(point(r.x, y(0.0)));
        }
        sink.EndFigure(if closed { D2D1_FIGURE_END_CLOSED } else { D2D1_FIGURE_END_OPEN });
        sink.Close()?;
        Ok(g)
      }
    };
    unsafe {
      if fill > 0.0 {
        if let (Ok(g), Some(b)) = (made(true), self.ink(c.fade(fill))) {
          self.gpu.dc.FillGeometry(&g, &b, None);
        }
      }
      if let (Ok(g), Some(b)) = (made(false), self.ink(c)) {
        self.gpu.dc.DrawGeometry(&g, &b, width, &self.gpu.round);
      }
    }
  }

  pub fn plot(&self, r: Rect, points: &[f32], (lo, hi): (f32, f32), slid: Option<f32>, width: f32, c: Color) {
    if points.len() < 2 || !self.seen(r) {
      return;
    }
    self.aim();
    let span = (hi - lo).max(f32::EPSILON);
    let step = r.w / (points.len() - 1 - slid.is_some() as usize).max(1) as f32;
    let from = r.x - step * slid.unwrap_or(0.0);
    let spot = |i: usize| point(from + step * i as f32, r.b() - (points[i] - lo) / span * r.h);
    let made = |closed: bool| -> Result<ID2D1PathGeometry1> {
      unsafe {
        let g = self.gpu.d2d_factory.CreatePathGeometry()?;
        let sink = g.Open()?;
        sink.BeginFigure(spot(0), if closed { D2D1_FIGURE_BEGIN_FILLED } else { D2D1_FIGURE_BEGIN_HOLLOW });
        for i in 1..points.len() {
          sink.AddLine(spot(i));
        }
        if closed {
          sink.AddLine(point(r.r(), r.b() + 4.0));
          sink.AddLine(point(r.x, r.b() + 4.0));
        }
        sink.EndFigure(if closed { D2D1_FIGURE_END_CLOSED } else { D2D1_FIGURE_END_OPEN });
        sink.Close()?;
        Ok(g)
      }
    };
    unsafe {
      if let (Ok(g), Some(b)) = (made(true), self.ink(c.fade(0.14))) {
        self.gpu.dc.FillGeometry(&g, &b, None);
      }
      if let (Ok(g), Some(b)) = (made(false), self.ink(c)) {
        self.gpu.dc.DrawGeometry(&g, &b, width, &self.gpu.round);
      }
    }
  }

  pub fn text(&self, s: &str, r: Rect, f: Font, c: Color) {
    if s.is_empty() || r.w < 1.0 || c.a <= 0.002 || !self.seen(r) {
      return;
    }
    self.aim();
    let (Some(l), Some(b)) = (self.gpu.shaped(s, f, r.w, r.h), self.ink(c)) else { return };
    let options = D2D1_DRAW_TEXT_OPTIONS_CLIP | D2D1_DRAW_TEXT_OPTIONS_ENABLE_COLOR_FONT;
    unsafe { self.gpu.dc.DrawTextLayout(point(self.snap(r.x), self.snap(r.y)), &l, &b, options) };
  }

  pub fn tinted(&self, s: &str, r: Rect, f: Font, c: Color, spans: impl Iterator<Item = (std::ops::Range<usize>, Color, bool)>) {
    if s.is_empty() || !self.seen(r) {
      return;
    }
    self.aim();
    let (Some(l), Some(b)) = (self.gpu.shaped(s, f, r.w, r.h), self.ink(c)) else { return };
    let units = |s: &str| s.encode_utf16().count() as u32;
    unsafe {
      let all = DWRITE_TEXT_RANGE { startPosition: 0, length: units(s) };
      let _ = l.SetDrawingEffect(None, all);
      let _ = l.SetFontWeight(DWRITE_FONT_WEIGHT(f.weight as i32), all);
      for (at, ink, strong) in spans {
        let range = DWRITE_TEXT_RANGE { startPosition: units(&s[..at.start]), length: units(&s[at]) };
        if let Some(b) = self.ink(ink) {
          let _ = l.SetDrawingEffect(&b, range);
        }
        if strong {
          let _ = l.SetFontWeight(DWRITE_FONT_WEIGHT(700), range);
        }
      }
      self.gpu.dc.DrawTextLayout(point(self.snap(r.x), self.snap(r.y)), &l, &b, D2D1_DRAW_TEXT_OPTIONS_CLIP | D2D1_DRAW_TEXT_OPTIONS_ENABLE_COLOR_FONT);
    }
  }

  pub fn icon(&self, glyph: char, r: Rect, size: f32, c: Color) {
    if glyph == SNOW {
      let ((x, y), a) = (r.mid(), size * 0.46);
      for i in 0..3 {
        let (sin, cos) = (i as f32 * std::f32::consts::FRAC_PI_3).sin_cos();
        self.line((x - sin * a, y - cos * a), (x + sin * a, y + cos * a), (size / 13.0).max(1.0), c);
      }
      return;
    }
    if glyph == PINNED {
      self.icon(PIN, r, size, c);
    }
    let f = Font { icon: true, ..font(size, 400).mid() };
    self.text(glyph.encode_utf8(&mut [0; 4]), r.boxed(r.w.max(size * 2.0), r.h.max(size * 2.0)), f, c);
  }

  pub fn image(&self, image: &Rc<Image>, r: Rect, q: f32, opacity: f32, cover: bool) {
    if !self.seen(r) || opacity <= 0.002 || r.w <= 0.0 || r.h <= 0.0 {
      return;
    }
    let Some(b) = self.gpu.upload(image) else { return };
    self.aim();
    let (kx, ky) = (r.w / image.w as f32, r.h / image.h as f32);
    let k = if cover { kx.max(ky) } else { kx.min(ky) };
    let at = r.boxed(image.w as f32 * k, image.h as f32 * k);
    unsafe {
      if q <= 0.0 && !cover {
        self.gpu.dc.DrawBitmap(&b, Some(&self.native(at)), opacity, D2D1_INTERPOLATION_MODE_HIGH_QUALITY_CUBIC, None, None);
        return;
      }
      let brush = D2D1_BITMAP_BRUSH_PROPERTIES1 { extendModeX: D2D1_EXTEND_MODE_CLAMP, extendModeY: D2D1_EXTEND_MODE_CLAMP, interpolationMode: D2D1_INTERPOLATION_MODE_HIGH_QUALITY_CUBIC };
      let place = D2D1_BRUSH_PROPERTIES { opacity, transform: Matrix3x2 { M11: k, M12: 0.0, M21: 0.0, M22: k, M31: at.x, M32: at.y } };
      if let Ok(paint) = self.gpu.dc.CreateBitmapBrush(&b, Some(&brush), Some(&place)) {
        self.gpu.dc.FillRoundedRectangle(&self.rounded(if cover { r } else { at }, q), &paint);
      }
    }
  }

  pub fn sheet(&self, s: &Sheet, r: Rect, q: f32, opacity: f32) {
    if !self.seen(r) || opacity <= 0.002 {
      return;
    }
    self.aim();
    let look = D2D1_BITMAP_BRUSH_PROPERTIES1 { extendModeX: D2D1_EXTEND_MODE_CLAMP, extendModeY: D2D1_EXTEND_MODE_CLAMP, interpolationMode: D2D1_INTERPOLATION_MODE_LINEAR };
    let k = 1.0 / self.scale;
    let place = D2D1_BRUSH_PROPERTIES { opacity, transform: Matrix3x2 { M11: k, M12: 0.0, M21: 0.0, M22: k, M31: r.x, M32: r.y } };
    unsafe {
      if let Ok(paint) = self.gpu.dc.CreateBitmapBrush(&s.bitmap, Some(&look), Some(&place)) {
        self.gpu.dc.FillRoundedRectangle(&self.rounded(r, q), &paint);
      }
    }
  }

  pub fn shadow(&self, r: Rect, q: f32, reach: f32, opacity: f32) {
    let unit = 24u32;
    let image = self.gpu.shadow_image(unit);
    let Some(b) = self.gpu.upload(&image) else { return };
    self.aim();
    let q = q.min(r.w / 2.0).min(r.h / 2.0);
    let out = rect(r.x - reach, r.y - reach * 0.6, r.w + reach * 2.0, r.h + reach * 2.0);
    let corner = (reach + q).min(out.w / 2.0).min(out.h / 2.0);
    let n = image.w as f32;
    let half = n / 2.0;
    let xs = [out.x, out.x + corner, out.r() - corner, out.r()];
    let ys = [out.y, out.y + corner, out.b() - corner, out.b()];
    let cut = [0.0, half - 0.5, half + 0.5, n];
    for iy in 0..3 {
      for ix in 0..3 {
        let to = D2D_RECT_F { left: xs[ix], top: ys[iy], right: xs[ix + 1], bottom: ys[iy + 1] };
        if to.right - to.left < 0.01 || to.bottom - to.top < 0.01 {
          continue;
        }
        let from = D2D_RECT_F { left: cut[ix], top: cut[iy], right: cut[ix + 1], bottom: cut[iy + 1] };
        unsafe { self.gpu.dc.DrawBitmap(&b, Some(&to), opacity, D2D1_INTERPOLATION_MODE_LINEAR, Some(&from), None) };
      }
    }
  }

  pub fn clipped(&mut self, r: Rect, q: f32, opacity: f32, draw: impl FnOnce(&mut Canvas)) {
    let world = r.shift(self.base.0, self.base.1);
    if opacity <= 0.002 || !self.seen(r) {
      return;
    }
    self.aim();
    let before = *self.clips.last().unwrap_or(&world);
    let (x, y) = (world.x.max(before.x), world.y.max(before.y));
    self.clips.push(rect(x, y, (world.r().min(before.r()) - x).max(0.0), (world.b().min(before.b()) - y).max(0.0)));
    let layered = q > 0.0 || opacity < 0.998;
    unsafe {
      if layered {
        let shape = self.gpu.d2d_factory.CreateRoundedRectangleGeometry(&self.rounded(r, q)).ok().and_then(|g| g.cast::<ID2D1Geometry>().ok());
        let mut layer = D2D1_LAYER_PARAMETERS1 {
          contentBounds: self.native(r),
          geometricMask: std::mem::ManuallyDrop::new(shape),
          maskAntialiasMode: D2D1_ANTIALIAS_MODE_PER_PRIMITIVE,
          maskTransform: Matrix3x2::identity(),
          opacity,
          opacityBrush: std::mem::ManuallyDrop::new(None),
          layerOptions: D2D1_LAYER_OPTIONS1_NONE,
        };
        self.gpu.dc.PushLayer(&layer, None);
        std::mem::ManuallyDrop::drop(&mut layer.geometricMask);
      } else {
        self.gpu.dc.PushAxisAlignedClip(&self.native(r), D2D1_ANTIALIAS_MODE_PER_PRIMITIVE);
      }
    }
    draw(self);
    self.aim();
    unsafe {
      if layered {
        self.gpu.dc.PopLayer();
      } else {
        self.gpu.dc.PopAxisAlignedClip();
      }
    }
    self.clips.pop();
  }

  pub fn moved(&mut self, x: f32, y: f32, draw: impl FnOnce(&mut Canvas)) {
    let old = self.base;
    self.base = (old.0 + x, old.1 + y);
    draw(self);
    self.base = old;
  }
}

pub fn wide(s: &str) -> Vec<u16> {
  s.encode_utf16().chain(Some(0)).collect()
}

pub fn pcw(s: &[u16]) -> PCWSTR {
  PCWSTR(s.as_ptr())
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::theme::WHITE;

  #[test]
  fn draws_and_reads_back() {
    let gpu = Gpu::new().unwrap();
    let px = gpu
      .picture(80, 40, 2.0, |c| {
        c.shadow(rect(4.0, 13.0, 6.0, 4.0), 2.0, 3.0, 0.5);
        c.fill(rect(0.0, 0.0, 10.0, 10.0), 0.0, WHITE);
        c.clipped(rect(20.0, 0.0, 10.0, 20.0), 4.0, 0.5, |c| c.fill(rect(0.0, 0.0, 40.0, 20.0), 0.0, WHITE));
      })
      .unwrap();
    let at = |x: usize, y: usize| px[(y * 80 + x) * 4 + 3];
    assert_eq!(at(10, 10), 255);
    assert!((at(50, 20) as i32 - 128).abs() < 4);
    assert_eq!(at(70, 20), 0);
  }

  #[test]
  fn text_measures_and_wraps() {
    let gpu = Gpu::new().unwrap();
    let f = font(13.0, 400);
    assert!(gpu.width("wider text", f) > gpu.width("wide", f));
    assert_eq!(gpu.width("", f), 0.0);
    let long = "word ".repeat(40);
    let (one, three) = (gpu.height(&long, f, 100.0), gpu.height(&long, f.lines(3), 100.0));
    assert!(three > one * 2.5 && three < one * 3.5);
    assert_eq!(gpu.hit_text("abc", f, 1000.0), 3);
    assert_eq!(gpu.hit_text("abc", f, -5.0), 0);
  }
}
