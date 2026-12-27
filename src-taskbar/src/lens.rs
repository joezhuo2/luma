use crate::geom::Rect;
use std::ffi::c_void;
use windows::core::{s, Result, PCSTR};
use windows::Win32::Foundation::E_FAIL;
use windows::Win32::Graphics::Direct3D::Fxc::D3DCompile;
use windows::Win32::Graphics::Direct3D::*;
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::Common::*;

const SHADER: &str = include_str!("lens.hlsl");
const CARD_RIM: f32 = 40.0;
const CARD_FADE: f32 = 20.0;
const FROST_MOST: [f32; 2] = [0.15, 0.12];
const FROST_BLUR: [f32; 2] = [0.5, 0.75];

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
  Bar,
  Panel,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Look {
  pub kind: Kind,
  pub dark: bool,
  pub scale: f32,
}

const BAND: u32 = 128;

pub struct Scene {
  pub w: usize,
  pub h: usize,
  pub bgra: Vec<u8>,
}

impl Scene {
  pub fn flat(w: usize, h: usize, bgr: [u8; 3]) -> Scene {
    Scene { w, h, bgra: [bgr[0], bgr[1], bgr[2], 255].repeat(w * h) }
  }
}

pub struct Backdrop {
  view: ID3D11ShaderResourceView,
  size: (f32, f32),
}

pub struct Lens {
  device: ID3D11Device,
  context: ID3D11DeviceContext,
  cover: ID3D11VertexShader,
  glass: ID3D11PixelShader,
  shape: ID3D11Buffer,
  near_by: ID3D11SamplerState,
}

fn compiled(entry: PCSTR, target: PCSTR) -> Result<ID3DBlob> {
  let mut code = None;
  unsafe { D3DCompile(SHADER.as_ptr() as *const c_void, SHADER.len(), None, None, None, entry, target, 1 << 15, 0, &mut code, None)? };
  code.ok_or_else(|| E_FAIL.into())
}

fn bytes(b: &ID3DBlob) -> &[u8] {
  unsafe { std::slice::from_raw_parts(b.GetBufferPointer() as *const u8, b.GetBufferSize()) }
}

fn texture(device: &ID3D11Device, w: u32, h: u32, bind: D3D11_BIND_FLAG, staging: bool) -> Result<ID3D11Texture2D> {
  let desc = D3D11_TEXTURE2D_DESC {
    Width: w,
    Height: h,
    MipLevels: 1,
    ArraySize: 1,
    Format: DXGI_FORMAT_B8G8R8A8_UNORM,
    SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
    Usage: if staging { D3D11_USAGE_STAGING } else { D3D11_USAGE_DEFAULT },
    BindFlags: bind.0 as u32,
    CPUAccessFlags: if staging { D3D11_CPU_ACCESS_WRITE.0 as u32 } else { 0 },
    MiscFlags: 0,
  };
  let mut made = None;
  unsafe { device.CreateTexture2D(&desc, None, Some(&mut made))? };
  made.ok_or_else(|| E_FAIL.into())
}

impl Lens {
  pub fn new(device: &ID3D11Device) -> Result<Lens> {
    let (cover_code, glass_code) = (compiled(s!("cover"), s!("vs_4_0"))?, compiled(s!("glass"), s!("ps_4_0"))?);
    let buffer = D3D11_BUFFER_DESC { ByteWidth: 64, Usage: D3D11_USAGE_DEFAULT, BindFlags: D3D11_BIND_CONSTANT_BUFFER.0 as u32, ..Default::default() };
    let sampler = D3D11_SAMPLER_DESC { Filter: D3D11_FILTER_MIN_MAG_LINEAR_MIP_POINT, AddressU: D3D11_TEXTURE_ADDRESS_CLAMP, AddressV: D3D11_TEXTURE_ADDRESS_CLAMP, AddressW: D3D11_TEXTURE_ADDRESS_CLAMP, MaxLOD: 0.0, ..Default::default() };
    let (mut cover, mut glass, mut shape, mut near_by) = (None, None, None, None);
    unsafe {
      device.CreateVertexShader(bytes(&cover_code), None, Some(&mut cover))?;
      device.CreatePixelShader(bytes(&glass_code), None, Some(&mut glass))?;
      device.CreateBuffer(&buffer, None, Some(&mut shape))?;
      device.CreateSamplerState(&sampler, Some(&mut near_by))?;
      let none = || windows::core::Error::from(E_FAIL);
      Ok(Lens { device: device.clone(), context: device.GetImmediateContext()?, cover: cover.ok_or_else(none)?, glass: glass.ok_or_else(none)?, shape: shape.ok_or_else(none)?, near_by: near_by.ok_or_else(none)? })
    }
  }

  pub fn still(&self, s: &Scene) -> Result<Backdrop> {
    let (w, h, row) = (s.w as u32, s.h as u32, s.w * 4);
    if s.bgra.len() != row * s.h {
      return Err(E_FAIL.into());
    }
    let t = texture(&self.device, w, h, D3D11_BIND_SHADER_RESOURCE, false)?;
    let band = texture(&self.device, w, BAND.min(h), D3D11_BIND_FLAG(0), true)?;
    for (i, part) in s.bgra.chunks(row * BAND as usize).enumerate() {
      let mut map = D3D11_MAPPED_SUBRESOURCE::default();
      let shape = D3D11_BOX { right: w, bottom: (part.len() / row) as u32, back: 1, ..Default::default() };
      unsafe {
        self.context.Map(&band, 0, D3D11_MAP_WRITE, 0, Some(&mut map))?;
        for (y, line) in part.chunks_exact(row).enumerate() {
          std::ptr::copy_nonoverlapping(line.as_ptr(), (map.pData as *mut u8).add(y * map.RowPitch as usize), row);
        }
        self.context.Unmap(&band, 0);
        self.context.CopySubresourceRegion(&t, 0, 0, i as u32 * BAND, 0, &band, 0, Some(&shape));
      }
    }
    let mut view = None;
    unsafe { self.device.CreateShaderResourceView(&t, None, Some(&mut view))? };
    Ok(Backdrop { view: view.ok_or(E_FAIL)?, size: (s.w as f32, s.h as f32) })
  }

  pub fn sheet(&self, w: u32, h: u32) -> Result<(ID3D11Texture2D, ID3D11RenderTargetView)> {
    let t = texture(&self.device, w, h, D3D11_BIND_SHADER_RESOURCE | D3D11_BIND_RENDER_TARGET, false)?;
    let mut view = None;
    unsafe { self.device.CreateRenderTargetView(&t, None, Some(&mut view))? };
    Ok((t, view.ok_or(E_FAIL)?))
  }

  pub fn draw(&self, from: &Backdrop, shape: Rect, radius: f32, look: Look, to: &ID3D11RenderTargetView, (w, h): (u32, u32)) {
    let half = (shape.w / 2.0, shape.h / 2.0);
    let card = look.kind == Kind::Panel;
    let short = shape.w.min(shape.h);
    let of = |v: [f32; 2]| v[card as usize];
    let params: [f32; 16] = [
      shape.x + half.0,
      shape.y + half.1,
      half.0,
      half.1,
      from.size.0,
      from.size.1,
      radius.min(half.0).min(half.1),
      if card { short.min(CARD_RIM * look.scale) } else { short },
      half.0.min(half.1).min(CARD_FADE * look.scale),
      card as u8 as f32,
      look.dark as u8 as f32,
      of(FROST_MOST),
      of(FROST_BLUR),
      0.0,
      0.0,
      0.0,
    ];
    let c = &self.context;
    unsafe {
      c.UpdateSubresource(&self.shape, 0, None, params.as_ptr() as *const c_void, 0, 0);
      c.OMSetRenderTargets(Some(&[Some(to.clone())]), None);
      c.OMSetBlendState(None, None, u32::MAX);
      c.OMSetDepthStencilState(None, 0);
      c.RSSetState(None);
      c.RSSetViewports(Some(&[D3D11_VIEWPORT { Width: w as f32, Height: h as f32, MaxDepth: 1.0, ..Default::default() }]));
      c.IASetInputLayout(None);
      c.IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
      c.VSSetShader(&self.cover, None);
      c.GSSetShader(None, None);
      c.PSSetShader(&self.glass, None);
      c.PSSetConstantBuffers(0, Some(&[Some(self.shape.clone())]));
      c.PSSetSamplers(0, Some(&[Some(self.near_by.clone())]));
      c.PSSetShaderResources(0, Some(&[Some(from.view.clone())]));
      c.Draw(3, 0);
      c.PSSetShaderResources(0, Some(&[None]));
      c.OMSetRenderTargets(None, None);
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::geom::rect;

  fn stripes(w: usize, h: usize) -> Scene {
    let px: Vec<u8> = (0..w * h).flat_map(|i| if (i % w) / 8 % 2 == 0 { [240, 240, 240, 255] } else { [20, 20, 20, 255] }).collect();
    Scene { w, h, bgra: px }
  }

  fn look(kind: Kind, dark: bool) -> Look {
    Look { kind, dark, scale: 1.0 }
  }

  fn render(s: &Scene, shape: crate::geom::Rect, radius: f32, look: Look) -> (u32, u32, Vec<u8>) {
    crate::sys::com_worker();
    let gpu = crate::canvas::Gpu::new().unwrap();
    let (w, h) = (shape.w.ceil() as u32, shape.h.ceil() as u32);
    let back = gpu.lens().unwrap().still(s).unwrap();
    let px = gpu.picture(w, h, 1.0, |c| {
      let sheet = c.gpu().sheet(w, h).unwrap();
      c.gpu().glass(&back, shape, radius, look, &sheet);
      c.sheet(&sheet, rect(0.0, 0.0, w as f32, h as f32), 0.0, 1.0);
    });
    (w, h, px.unwrap())
  }

  #[test]
  fn output_matches_the_shape_and_is_opaque() {
    let s = stripes(400, 200);
    for kind in [Kind::Bar, Kind::Panel] {
      let (w, h, px) = render(&s, rect(20.0, 100.0, 300.5, 60.0), 30.0, look(kind, true));
      assert_eq!((w, h, px.len()), (301, 60, 301 * 60 * 4));
      assert!(px.chunks(4).all(|p| p[3] == 255));
    }
  }

  #[test]
  fn light_glass_bends_at_the_rim() {
    let s = stripes(600, 400);
    let (w, h, px) = render(&s, rect(20.0, 20.0, 400.0, 300.0), 26.0, look(Kind::Panel, false));
    let spread = |y: u32| {
      let row: Vec<u8> = (40..w - 40).map(|x| px[((y * w + x) * 4) as usize]).collect();
      row.iter().max().unwrap() - row.iter().min().unwrap()
    };
    assert!(spread(2) > 60, "{}", spread(2));
    assert!(spread(h / 2) < spread(2), "{} {}", spread(h / 2), spread(2));
  }

  fn worst(paper: [u8; 3], dark: bool) -> f32 {
    let s = Scene::flat(600, 400, paper);
    let t = crate::theme::Theme::new(dark, false, crate::theme::hex(0x4f8cff));
    let ink = |c: crate::theme::Color, on: f32| {
      let l = crate::theme::Color { a: 1.0, ..c }.light();
      let back = if on <= 0.0031308 { on * 12.92 } else { 1.055 * on.powf(1.0 / 2.4) - 0.055 };
      let front = if l <= 0.0031308 { l * 12.92 } else { 1.055 * l.powf(1.0 / 2.4) - 0.055 };
      let v = back + (front - back) * c.a;
      let l = if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) };
      (l.max(on) + 0.05) / (l.min(on) + 0.05)
    };
    [(Kind::Bar, 52.0), (Kind::Panel, 300.0)].into_iter().fold(f32::MAX, |least, (kind, h)| {
      let (w, h, px) = render(&s, rect(20.0, 20.0, 400.0, h), 26.0, look(kind, dark));
      let v = px[((h / 2 * w + w / 2) * 4 + 1) as usize] as f32 / 255.0;
      let on = if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) };
      assert!(ink(t.text, on) >= 4.5, "{kind:?} {paper:?} text {}", ink(t.text, on));
      least.min(ink(t.soft, on))
    })
  }

  #[test]
  fn text_stays_readable_on_any_wallpaper() {
    for paper in [[0, 0, 0], [255, 255, 255], [128, 128, 128], [40, 40, 40], [200, 200, 200]] {
      for dark in [true, false] {
        let soft = worst(paper, dark);
        assert!(soft >= 3.0, "{paper:?} dark {dark}: soft text {soft}");
      }
    }
  }

  #[test]
  fn a_dark_wallpaper_shows_through_almost_unchanged() {
    let s = Scene::flat(600, 400, [70, 40, 30]);
    let (w, h, px) = render(&s, rect(20.0, 20.0, 400.0, 52.0), 26.0, look(Kind::Bar, true));
    let mid = &px[((h / 2 * w + w / 2) * 4) as usize..][..3];
    assert!(mid.iter().zip([70u8, 40, 30]).all(|(a, b)| a.abs_diff(b) < 14), "{mid:?}");
  }

  #[test]
  fn a_shape_past_the_screen_edge_is_safe() {
    let s = stripes(100, 100);
    render(&s, rect(-30.0, 80.0, 90.0, 70.0), 40.0, look(Kind::Panel, true));
    render(&s, rect(90.0, 90.0, 1.0, 1.0), 40.0, look(Kind::Bar, false));
  }
}
