use super::load::{Ask, Link, Part, Say};
use super::Bad;
use crate::canvas::Image;
use std::sync::mpsc::Receiver;
use windows::core::{s, w, Error, IUnknown, Interface, Result as Done, HRESULT};
use windows::Data::Pdf::PdfDocument;
use windows::Win32::Foundation::HMODULE;
use windows::Win32::Graphics::Direct2D::Common::*;
use windows::Win32::Graphics::Direct2D::*;
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_WARP;
use windows::Win32::Graphics::Direct3D11::{D3D11CreateDevice, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_SDK_VERSION};
use windows::Win32::Graphics::Dxgi::Common::DXGI_FORMAT_B8G8R8A8_UNORM;
use windows::Win32::Graphics::Dxgi::IDXGIDevice;
use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32};
use windows::Win32::System::WinRT::Pdf::{IPdfRendererNative, PDF_RENDER_PARAMS};

struct Paper {
  dc: ID2D1DeviceContext,
  pen: IPdfRendererNative,
}

impl Paper {
  fn new() -> Done<Paper> {
    unsafe {
      let lib = LoadLibraryExW(w!("windows.data.pdf.dll"), None, LOAD_LIBRARY_SEARCH_SYSTEM32)?;
      let make = GetProcAddress(lib, s!("PdfCreateRenderer")).ok_or_else(Error::from_thread)?;
      let make: unsafe extern "system" fn(*mut std::ffi::c_void, *mut Option<IPdfRendererNative>) -> HRESULT = std::mem::transmute(make);
      let mut d3d = None;
      D3D11CreateDevice(None, D3D_DRIVER_TYPE_WARP, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT, None, D3D11_SDK_VERSION, Some(&mut d3d), None, None)?;
      let dxgi: IDXGIDevice = d3d.ok_or_else(Error::empty)?.cast()?;
      let f: ID2D1Factory1 = D2D1CreateFactory(D2D1_FACTORY_TYPE_MULTI_THREADED, None)?;
      let dc = f.CreateDevice(&dxgi)?.CreateDeviceContext(D2D1_DEVICE_CONTEXT_OPTIONS_NONE)?;
      let mut pen = None;
      make(dxgi.as_raw(), &mut pen).ok()?;
      Ok(Paper { dc, pen: pen.ok_or_else(Error::empty)? })
    }
  }

  fn page(&self, d: &PdfDocument, n: u32, need: u32) -> Done<Image> {
    let p = d.GetPage(n)?;
    let size = p.Size()?;
    let k = need as f32 / size.Width.max(size.Height).max(1.0);
    let side = |v: f32| ((v * k).round() as u32).clamp(1, need);
    let (w, h) = (side(size.Width), side(size.Height));
    let white = D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 1.0 };
    let how = PDF_RENDER_PARAMS { DestinationWidth: w, DestinationHeight: h, BackgroundColor: D2D_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 1.0 }, IgnoreHighContrast: true, ..Default::default() };
    unsafe {
      let map = |options| {
        let props = D2D1_BITMAP_PROPERTIES1 { pixelFormat: D2D1_PIXEL_FORMAT { format: DXGI_FORMAT_B8G8R8A8_UNORM, alphaMode: D2D1_ALPHA_MODE_PREMULTIPLIED }, dpiX: 96.0, dpiY: 96.0, bitmapOptions: options, ..Default::default() };
        self.dc.CreateBitmap(D2D_SIZE_U { width: w, height: h }, None, 0, &props)
      };
      let (to, read) = (map(D2D1_BITMAP_OPTIONS_TARGET)?, map(D2D1_BITMAP_OPTIONS_CPU_READ | D2D1_BITMAP_OPTIONS_CANNOT_DRAW)?);
      self.dc.SetTarget(&to);
      self.dc.BeginDraw();
      self.dc.Clear(Some(&white));
      let drawn = self.pen.RenderPageToDeviceContext(&p.cast::<IUnknown>()?, &self.dc, Some(&how));
      let done = self.dc.EndDraw(None, None);
      self.dc.SetTarget(None);
      let _ = p.Close();
      drawn.and(done)?;
      read.CopyFromBitmap(None, &to, None)?;
      let m = read.Map(D2D1_MAP_OPTIONS_READ)?;
      let row = w as usize * 4;
      let out = (0..h as usize).flat_map(|y| std::slice::from_raw_parts(m.bits.add(y * m.pitch as usize), row)).copied().collect();
      read.Unmap()?;
      Image::new(w, h, out).ok_or_else(Error::empty)
    }
  }
}

pub fn run(ask: &Ask, link: &Link, rx: &Receiver<Say>) -> Result<(), Bad> {
  let s = link.stream()?;
  let d = link.wait(|tx| PdfDocument::LoadFromStreamAsync(&s)?.when(move |r| _ = tx.send(r)))?;
  let count = d.PageCount()?;
  if count == 0 {
    return Err(Bad::Unreadable);
  }
  link.send(Part::Pages(count));
  let paper = Paper::new();
  let (mut n, mut need) = (0, ask.need);
  loop {
    let image = paper.as_ref().ok().and_then(|p| p.page(&d, n, need).ok());
    link.send(Part::Page { n, image });
    let mut next = rx.recv().ok();
    loop {
      match next {
        Some(Say::Page(to, size)) => (n, need) = (to.min(count - 1), size),
        Some(Say::Size(size)) => need = size,
        Some(Say::Free) | None => return Ok(()),
        Some(_) => {}
      }
      match rx.try_recv() {
        Ok(more) => next = Some(more),
        Err(_) => break,
      }
    }
  }
}
