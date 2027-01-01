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

impl Early {
  pub fn start() -> Early {
    Early(std::thread::spawn(make_d3d))
  }

  pub fn gpu(self) -> Result<Gpu> {
    Gpu::on(self.0.join().unwrap_or_else(|_| make_d3d())?)
  }
}

fn make_d3d() -> Result<ID3D11Device> {
  let mut last = windows::core::Error::empty();
  let order = if std::env::var_os("LUNA_BAR_SOFTWARE").is_some() { [D3D_DRIVER_TYPE_WARP, D3D_DRIVER_TYPE_HARDWARE] } else { [D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP] };
  let how = D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_PREVENT_INTERNAL_THREADING_OPTIMIZATIONS;
  for driver in order {
    let mut device = None;
    let made = unsafe { D3D11CreateDevice(None, driver, HMODULE::default(), how, None, D3D11_SDK_VERSION, Some(&mut device), None, None) };
    match (made, device) {
      (Ok(()), Some(d)) => return Ok(d),
      (Err(e), _) => last = e,
      _ => {}
    }
  }
  Err(last)
}

const PIXELS: D2D1_PIXEL_FORMAT = D2D1_PIXEL_FORMAT { format: DXGI_FORMAT_B8G8R8A8_UNORM, alphaMode: D2D1_ALPHA_MODE_PREMULTIPLIED };

fn bitmap_props(options: D2D1_BITMAP_OPTIONS) -> D2D1_BITMAP_PROPERTIES1 {
  D2D1_BITMAP_PROPERTIES1 { pixelFormat: PIXELS, dpiX: 96.0, dpiY: 96.0, bitmapOptions: options, ..Default::default() }
}

pub const SNOW: char = '\u{2744}';
pub const PIN: char = '\u{E718}';
pub const PINNED: char = '\u{E841}';
pub const PAGE: f32 = 60_000.0;

fn hit(l: &IDWriteTextLayout, text: &str, at: (f32, f32)) -> usize {
  let (mut trailing, mut inside, mut m) = (Default::default(), Default::default(), DWRITE_HIT_TEST_METRICS::default());
  if unsafe { l.HitTestPoint(at.0, at.1, &mut trailing, &mut inside, &mut m) }.is_err() {
    return 0;
  }
  let unit = m.textPosition as usize + if trailing.as_bool() { m.length as usize } else { 0 };
  let mut seen = 0;
  for (i, c) in text.char_indices() {
    if seen >= unit {
      return i;
    }
    seen += c.len_utf16();
  }
  text.len()
}

impl Gpu {
  pub fn new() -> Result<Gpu> {
    Gpu::on(make_d3d()?)
  }

  fn on(d3d: ID3D11Device) -> Result<Gpu> {
    unsafe {
      let dxgi: IDXGIDevice1 = d3d.cast()?;
      let _ = dxgi.SetMaximumFrameLatency(1);
      let d2d_factory: ID2D1Factory1 = D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, None)?;
      let device = d2d_factory.CreateDevice(&dxgi)?;
      let dc = device.CreateDeviceContext(D2D1_DEVICE_CONTEXT_OPTIONS_NONE)?;
      dc.SetTextAntialiasMode(D2D1_TEXT_ANTIALIAS_MODE_GRAYSCALE);
      let comp: IDCompositionDevice = DCompositionCreateDevice(&dxgi)?;
      let write: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED)?;
      let ends = D2D1_STROKE_STYLE_PROPERTIES { startCap: D2D1_CAP_STYLE_ROUND, endCap: D2D1_CAP_STYLE_ROUND, dashCap: D2D1_CAP_STYLE_ROUND, lineJoin: D2D1_LINE_JOIN_ROUND, miterLimit: 1.0, ..Default::default() };
      let round = d2d_factory.cast::<ID2D1Factory>()?.CreateStrokeStyle(&ends, None)?;
      let mut gpu = Gpu {
        lens: Default::default(),
        d3d,
        d2d_factory,
        dc,
        comp,
        write,
        family: String::new(),
        icon_family: String::new(),
        mono_family: String::new(),
        round,
        layouts: Default::default(),
        images: Default::default(),
        shadows: Default::default(),
        frame: Default::default(),
      };
      gpu.dress();
      gpu.icon_family = gpu.first_font(&["Segoe Fluent Icons", "Segoe MDL2 Assets"]);
      Ok(gpu)
    }
  }

  pub fn dress(&mut self) {
    let (text, mono) = FONTS.lock().map(|f| f.clone()).unwrap_or_default();
    let fixed = if !mono.is_empty() && self.same_widths(&mono) { mono.as_str() } else { MONO };
    let family = self.first_font(&[text.as_str(), "Segoe UI Variable Text", "Segoe UI Variable", "Segoe UI"]);
    let mono_family = self.first_font(&[fixed, MONO]);
    if family != self.family || mono_family != self.mono_family {
      (self.family, self.mono_family) = (family, mono_family);
      self.layouts.borrow_mut().clear();
    }
  }

  fn same_widths(&self, name: &str) -> bool {
    let fixed = || -> Result<bool> {
      unsafe {
        let mut fonts = None;
        self.write.GetSystemFontCollection(&mut fonts, false)?;
        let fonts: IDWriteFontCollection = fonts.ok_or_else(windows::core::Error::empty)?;
        let (mut index, mut exists) = (0u32, windows::core::BOOL(0));
        fonts.FindFamilyName(&HSTRING::from(name), &mut index, &mut exists)?;
        if !exists.as_bool() {
          return Ok(false);
        }
        let font = fonts.GetFontFamily(index)?.GetFirstMatchingFont(DWRITE_FONT_WEIGHT_NORMAL, DWRITE_FONT_STRETCH_NORMAL, DWRITE_FONT_STYLE_NORMAL)?;
        Ok(font.cast::<IDWriteFont1>()?.IsMonospacedFont().as_bool())
      }
    };
    fixed().unwrap_or(false)
  }

  pub fn lens(&self) -> Result<&Lens> {
    if self.lens.get().is_none() {
      let _ = self.lens.set(Lens::new(&self.d3d)?);
    }
    self.lens.get().ok_or_else(windows::core::Error::empty)
  }

  fn first_font(&self, names: &[&str]) -> String {
    let installed = |name: &str| unsafe {
      if name.is_empty() {
        return false;
      }
      let mut fonts = None;
      if self.write.GetSystemFontCollection(&mut fonts, false).is_err() {
        return false;
      }
      let (mut index, mut exists) = (0u32, windows::core::BOOL(0));
      fonts.is_some_and(|f: IDWriteFontCollection| f.FindFamilyName(&HSTRING::from(name), &mut index, &mut exists).is_ok()) && exists.as_bool()
    };
    names.iter().find(|n| installed(n)).or(names.last()).unwrap().to_string()
  }

  pub fn lost(&self) -> bool {
    unsafe { self.d3d.GetDeviceRemovedReason().is_err() }
  }

  pub fn sheet(&self, w: u32, h: u32) -> Result<Sheet> {
    let (texture, view) = self.lens()?.sheet(w, h)?;
    let bitmap = unsafe { self.dc.CreateBitmapFromDxgiSurface(&texture.cast::<IDXGISurface>()?, Some(&bitmap_props(D2D1_BITMAP_OPTIONS_NONE)))? };
    Ok(Sheet { view, bitmap, w, h })
  }

  pub fn glass(&self, from: &Backdrop, shape: Rect, radius: f32, look: Look, to: &Sheet) {
    let _ = unsafe { self.dc.Flush(None, None) };
    if let Ok(lens) = self.lens() {
      lens.draw(from, shape, radius, look, &to.view, (to.w, to.h));
    }
  }

  fn buffer(&self, w: u32, h: u32) -> Result<Buffer> {
    let (w, h) = (w.max(1), h.max(1));
    unsafe {
      let adapter = self.d3d.cast::<IDXGIDevice>()?.GetAdapter()?;
      let factory: IDXGIFactory2 = adapter.GetParent()?;
      let desc = DXGI_SWAP_CHAIN_DESC1 {
        Width: w,
        Height: h,
        Format: DXGI_FORMAT_B8G8R8A8_UNORM,
        SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
        BufferUsage: DXGI_USAGE_RENDER_TARGET_OUTPUT,
        BufferCount: 2,
        Scaling: DXGI_SCALING_STRETCH,
        SwapEffect: DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL,
        AlphaMode: DXGI_ALPHA_MODE_PREMULTIPLIED,
        ..Default::default()
      };
      let chain = factory.CreateSwapChainForComposition(&self.d3d, &desc, None)?;
      let visual = self.comp.CreateVisual()?;
      visual.SetContent(&chain)?;
      Ok(Buffer { chain, visual, back: None, w, h })
    }
  }

  pub fn surface(&self, window: HWND, w: u32, h: u32) -> Result<Surface> {
    unsafe {
      let main = self.buffer(w, h)?;
      let target = self.comp.CreateTargetForHwnd(window, false)?;
      target.SetRoot(&main.visual)?;
      self.comp.Commit()?;
      Ok(Surface { _target: target, main, small: None })
    }
  }

  pub fn resize(&self, s: &mut Surface, w: u32, h: u32) -> Result<()> {
    let (b, w, h) = (&mut s.main, w.max(1), h.max(1));
    if (b.w, b.h) == (w, h) {
      return Ok(());
    }
    b.back = None;
    unsafe {
      let _ = self.dc.Flush(None, None);
      b.chain.ResizeBuffers(0, w, h, DXGI_FORMAT_UNKNOWN, DXGI_SWAP_CHAIN_FLAG(0))?;
    }
    (b.w, b.h) = (w, h);
    Ok(())
  }

  pub fn small(&self, s: &mut Surface, scale: f32, r: Rect, draw: impl FnOnce(&mut Canvas)) -> Result<()> {
    let (x, y) = ((r.x * scale).floor(), (r.y * scale).floor());
    let (w, h) = (((r.r() * scale).ceil() - x) as u32, ((r.b() * scale).ceil() - y) as u32);
    if s.small.as_ref().is_none_or(|(b, _)| (b.w, b.h) != (w, h)) {
      self.hide_small(s)?;
      s.small = Some((self.buffer(w, h)?, None));
    }
    let Some((b, at)) = &mut s.small else { return Ok(()) };
    self.show(b, at.is_some() as u32, scale, |c| c.moved(-x / scale, -y / scale, draw))?;
    let now = Some((x as i32, y as i32));
    if *at != now {
      unsafe {
        b.visual.SetOffsetX2(x)?;
        b.visual.SetOffsetY2(y)?;
        if at.is_none() {
          s.main.visual.AddVisual(&b.visual, true, None)?;
        }
        self.comp.Commit()?;
      }
      *at = now;
    }
    Ok(())
  }

  pub fn hide_small(&self, s: &mut Surface) -> Result<()> {
    if let Some((b, at)) = &mut s.small {
      if at.take().is_some() {
        unsafe {
          s.main.visual.RemoveVisual(&b.visual)?;
          self.comp.Commit()?;
        }
      }
    }
    Ok(())
  }

  pub fn paint(&self, s: &mut Surface, scale: f32, draw: impl FnOnce(&mut Canvas)) -> Result<()> {
    self.show(&mut s.main, 1, scale, draw)?;
    self.tidy();
    Ok(())
  }

  fn show(&self, s: &mut Buffer, wait: u32, scale: f32, draw: impl FnOnce(&mut Canvas)) -> Result<()> {
    unsafe {
      if s.back.is_none() {
        let buffer: IDXGISurface = s.chain.GetBuffer(0)?;
        s.back = Some(self.dc.CreateBitmapFromDxgiSurface(&buffer, Some(&bitmap_props(D2D1_BITMAP_OPTIONS_TARGET | D2D1_BITMAP_OPTIONS_CANNOT_DRAW)))?);
      }
      self.dc.SetTarget(s.back.as_ref().unwrap());
      self.dc.BeginDraw();
      self.dc.Clear(None);
      draw(&mut Canvas { gpu: self, scale, base: (0.0, 0.0), clips: vec![rect(0.0, 0.0, s.w as f32 / scale, s.h as f32 / scale)] });
      let done = self.dc.EndDraw(None, None);
      self.dc.SetTarget(None);
      done?;
      s.chain.Present(wait, DXGI_PRESENT(0)).ok()
    }
  }

  pub fn picture(&self, w: u32, h: u32, scale: f32, draw: impl FnOnce(&mut Canvas)) -> Result<Vec<u8>> {
    unsafe {
      let size = D2D_SIZE_U { width: w, height: h };
      let target = self.dc.CreateBitmap(size, None, 0, &bitmap_props(D2D1_BITMAP_OPTIONS_TARGET))?;
      let read = self.dc.CreateBitmap(size, None, 0, &bitmap_props(D2D1_BITMAP_OPTIONS_CPU_READ | D2D1_BITMAP_OPTIONS_CANNOT_DRAW))?;
      self.dc.SetTarget(&target);
      self.dc.BeginDraw();
      self.dc.Clear(None);
      draw(&mut Canvas { gpu: self, scale, base: (0.0, 0.0), clips: vec![rect(0.0, 0.0, w as f32 / scale, h as f32 / scale)] });
      let done = self.dc.EndDraw(None, None);
      self.dc.SetTarget(None);
      done?;
      read.CopyFromBitmap(None, &target, None)?;
      let map = read.Map(D2D1_MAP_OPTIONS_READ)?;
      let row = w as usize * 4;
      let mut out = vec![0u8; row * h as usize];
      for y in 0..h as usize {
        std::ptr::copy_nonoverlapping(map.bits.add(y * map.pitch as usize), out.as_mut_ptr().add(y * row), row);
      }
      read.Unmap()?;
      Ok(out)
    }
  }

  fn tidy(&self) {
    let frame = self.frame.get() + 1;
    self.frame.set(frame);
    if frame % 240 == 0 || self.layouts.borrow().len() > 1500 {
      self.layouts.borrow_mut().retain(|_, l| l.used + 240 > frame);
      self.images.borrow_mut().retain(|_, (owner, _)| owner.strong_count() > 0);
    }
  }

  pub fn rest(&self) {
    self.layouts.borrow_mut().clear();
    self.images.borrow_mut().retain(|_, (owner, _)| owner.strong_count() > 0);
    if let Ok(d) = self.d3d.cast::<IDXGIDevice3>() {
      unsafe { d.Trim() };
    }
  }

  fn shaped(&self, text: &str, f: Font, w: f32, h: f32) -> Option<IDWriteTextLayout> {
    let key = LayoutKey { text: text.to_string(), size: (f.size * 64.0) as u32, weight: f.weight, align: f.align, lines: f.lines, icon: f.icon, mono: f.mono, w: (w * 8.0) as u32, h: (h * 8.0) as u32 };
    let frame = self.frame.get();
    if let Some(found) = self.layouts.borrow_mut().get_mut(&key) {
      found.used = frame;
      return Some(found.layout.clone());
    }
    let layout = unsafe {
      let family = HSTRING::from(if f.icon { self.icon_family.as_str() } else if f.mono { self.mono_family.as_str() } else { self.family.as_str() });
      let format = self.write.CreateTextFormat(&family, None, DWRITE_FONT_WEIGHT(f.weight as i32), DWRITE_FONT_STYLE_NORMAL, DWRITE_FONT_STRETCH_NORMAL, f.size, windows::core::w!("en-us")).ok()?;
      let utf16: Vec<u16> = text.encode_utf16().collect();
      let l = self.write.CreateTextLayout(&utf16, &format, w.max(0.0), h.max(0.0)).ok()?;
      let _ = l.SetTextAlignment(match f.align {
        Align::Start => DWRITE_TEXT_ALIGNMENT_LEADING,
        Align::Middle => DWRITE_TEXT_ALIGNMENT_CENTER,
        Align::End => DWRITE_TEXT_ALIGNMENT_TRAILING,
      });
      let _ = l.SetWordWrapping(if f.lines > 1 { DWRITE_WORD_WRAPPING_WRAP } else { DWRITE_WORD_WRAPPING_NO_WRAP });
      let _ = l.SetParagraphAlignment(if f.lines > 1 { DWRITE_PARAGRAPH_ALIGNMENT_NEAR } else { DWRITE_PARAGRAPH_ALIGNMENT_CENTER });
      if f.mono {
        let _ = l.SetIncrementalTabStop(f.size * 4.0 * 0.5859375);
      }
      if !f.icon {
        if let Ok(sign) = self.write.CreateEllipsisTrimmingSign(&format) {
          let _ = l.SetTrimming(&DWRITE_TRIMMING { granularity: DWRITE_TRIMMING_GRANULARITY_CHARACTER, delimiter: 0, delimiterCount: 0 }, &sign);
        }
        if let Ok(set) = self.write.CreateTypography() {
          let _ = set.AddFontFeature(DWRITE_FONT_FEATURE { nameTag: DWRITE_FONT_FEATURE_TAG_TABULAR_FIGURES, parameter: 1 });
          let _ = l.SetTypography(&set, DWRITE_TEXT_RANGE { startPosition: 0, length: utf16.len() as u32 });
        }
      }
      l
    };
    self.layouts.borrow_mut().insert(key, Shaped { layout: layout.clone(), used: frame });
    Some(layout)
  }

  pub fn width(&self, text: &str, f: Font) -> f32 {
    if text.is_empty() {
      return 0.0;
    }
    let f = Font { align: Align::Start, lines: 1, ..f };
    let Some(l) = self.shaped(text, f, 8000.0, 100.0) else { return 0.0 };
    let mut m = DWRITE_TEXT_METRICS::default();
    unsafe { l.GetMetrics(&mut m).map(|_| m.widthIncludingTrailingWhitespace.ceil()).unwrap_or(0.0) }
  }

  pub fn height(&self, text: &str, f: Font, w: f32) -> f32 {
    let line = (f.size * 1.36).ceil();
    let Some(l) = self.shaped(text, Font { align: Align::Start, lines: 2, ..f }, w, 4000.0) else { return line };
    let mut m = DWRITE_TEXT_METRICS::default();
    let rows = unsafe { l.GetMetrics(&mut m).map(|_| m.lineCount.max(1)).unwrap_or(1) };
    let one = if rows > 0 { m.height / rows as f32 } else { line };
    (one * rows.min(f.lines.max(1) as u32) as f32).ceil()
  }

  fn page(&self, text: &str, f: Font, w: f32) -> Option<IDWriteTextLayout> {
    self.shaped(text, Font { align: Align::Start, lines: u8::MAX, ..f }, w, PAGE)
  }

  pub fn spot(&self, text: &str, f: Font, w: f32, at: usize) -> Rect {
    let unit = text[..at].encode_utf16().count() as u32;
    let (mut x, mut y, mut m) = (0.0, 0.0, DWRITE_HIT_TEST_METRICS::default());
    let found = self.page(text, f, w).is_some_and(|l| unsafe { l.HitTestTextPosition(unit, false, &mut x, &mut y, &mut m) }.is_ok());
    if found { rect(x, y, 0.0, m.height) } else { rect(0.0, 0.0, 0.0, (f.size * 1.36).ceil()) }
  }

  pub fn marks(&self, text: &str, f: Font, w: f32, r: std::ops::Range<usize>) -> Vec<Rect> {
    let (from, len) = (text[..r.start].encode_utf16().count() as u32, text[r].encode_utf16().count() as u32);
    let Some(l) = self.page(text, f, w).filter(|_| len > 0) else { return vec![] };
    let mut n = 0;
    unsafe {
      let _ = l.HitTestTextRange(from, len, 0.0, 0.0, None, &mut n);
      let mut out = vec![DWRITE_HIT_TEST_METRICS::default(); n as usize];
      if l.HitTestTextRange(from, len, 0.0, 0.0, Some(&mut out), &mut n).is_err() {
        return vec![];
      }
      out.iter().map(|m| rect(m.left, m.top, m.width.max(4.0), m.height)).collect()
    }
  }

  pub fn hit_page(&self, text: &str, f: Font, w: f32, at: (f32, f32)) -> usize {
    self.page(text, f, w).map_or(0, |l| hit(&l, text, at))
  }

  pub fn hit_text(&self, text: &str, f: Font, x: f32) -> usize {
    self.shaped(text, Font { align: Align::Start, lines: 1, ..f }, 8000.0, 100.0).map_or(0, |l| hit(&l, text, (x, 50.0)))
  }

  fn upload(&self, image: &Rc<Image>) -> Option<ID2D1Bitmap1> {
    if let Some((_, b)) = self.images.borrow().get(&image.id) {
      return Some(b.clone());
    }
    let made = unsafe { self.dc.CreateBitmap(D2D_SIZE_U { width: image.w, height: image.h }, Some(image.bgra.as_ptr().cast()), image.w * 4, &bitmap_props(D2D1_BITMAP_OPTIONS_NONE)) }.ok()?;
    let mut images = self.images.borrow_mut();
    images.retain(|_, (owner, _)| owner.strong_count() > 0);
    images.insert(image.id, (Rc::downgrade(image), made.clone()));
    Some(made)
  }

  fn shadow_image(&self, reach: u32) -> Rc<Image> {
    self.shadows
      .borrow_mut()
      .entry(reach)
      .or_insert_with(|| {
        let n = reach * 4;
        let (r, mid) = (reach as f32, n as f32 / 2.0);
        let mut px = vec![0u8; (n * n * 4) as usize];
        for y in 0..n {
          for x in 0..n {
            let (dx, dy) = ((x as f32 + 0.5 - mid).abs(), (y as f32 + 0.5 - mid).abs());
            let out = dx.hypot(dy) / (r * 2.0);
            let a = (1.0 - out).clamp(0.0, 1.0);
            px[((y * n + x) * 4 + 3) as usize] = (a * a * a * 255.0) as u8;
          }
        }
        Rc::new(Image::new(n, n, px).unwrap())
      })
      .clone()
  }
}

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
