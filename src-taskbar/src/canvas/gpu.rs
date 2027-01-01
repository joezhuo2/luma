use super::*;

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

  pub(super) fn shaped(&self, text: &str, f: Font, w: f32, h: f32) -> Option<IDWriteTextLayout> {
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

  pub(super) fn upload(&self, image: &Rc<Image>) -> Option<ID2D1Bitmap1> {
    if let Some((_, b)) = self.images.borrow().get(&image.id) {
      return Some(b.clone());
    }
    let made = unsafe { self.dc.CreateBitmap(D2D_SIZE_U { width: image.w, height: image.h }, Some(image.bgra.as_ptr().cast()), image.w * 4, &bitmap_props(D2D1_BITMAP_OPTIONS_NONE)) }.ok()?;
    let mut images = self.images.borrow_mut();
    images.retain(|_, (owner, _)| owner.strong_count() > 0);
    images.insert(image.id, (Rc::downgrade(image), made.clone()));
    Some(made)
  }

  pub(super) fn shadow_image(&self, reach: u32) -> Rc<Image> {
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
