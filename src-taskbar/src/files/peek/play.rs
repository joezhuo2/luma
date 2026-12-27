use super::load::{Ask, Link, Part, Say};
use super::Bad;
use crate::canvas::Image;
use crate::sys::pictures;
use std::ffi::c_void;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender};
use std::time::{Duration, Instant};
use windows::core::{implement, w, Error, Interface, Result, BSTR, HRESULT, PCSTR};
use windows::Win32::Foundation::{HMODULE, RECT, S_OK};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
use windows::Win32::Graphics::Imaging::{GUID_WICPixelFormat32bppPBGRA, IWICBitmap, IWICImagingFactory, WICBitmapCacheOnDemand};
use windows::Win32::Media::MediaFoundation::*;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32};

const TURN: Duration = Duration::from_millis(5);
const CLOCK: Duration = Duration::from_millis(250);
const LATE: Duration = Duration::from_millis(600);
const MOST_SIDE: u32 = 1600;

struct Player {
  stop: unsafe extern "system" fn() -> HRESULT,
  engine: Option<IMFMediaEngine>,
}

impl Drop for Player {
  fn drop(&mut self) {
    unsafe {
      if let Some(e) = self.engine.take() {
        let _ = e.Shutdown();
      }
      let _ = (self.stop)();
    }
  }
}

#[implement(IMFMediaEngineNotify)]
struct Tell(Sender<Say>);

impl IMFMediaEngineNotify_Impl for Tell_Impl {
  fn EventNotify(&self, event: u32, _: usize, _: u32) -> Result<()> {
    let _ = self.0.send(Say::Event(event));
    Ok(())
  }
}

impl Player {
  fn new(link: &Link, ext: &str, card: Option<&Card>) -> Result<Player> {
    unsafe {
      let lib = LoadLibraryExW(w!("mfplat.dll"), None, LOAD_LIBRARY_SEARCH_SYSTEM32)?;
      let find = |name: &'static [u8]| GetProcAddress(lib, PCSTR(name.as_ptr())).ok_or(Error::empty());
      let start: unsafe extern "system" fn(u32, u32) -> HRESULT = std::mem::transmute(find(b"MFStartup\0")?);
      let stop: unsafe extern "system" fn() -> HRESULT = std::mem::transmute(find(b"MFShutdown\0")?);
      let attributes: unsafe extern "system" fn(*mut Option<IMFAttributes>, u32) -> HRESULT = std::mem::transmute(find(b"MFCreateAttributes\0")?);
      let over: unsafe extern "system" fn(*mut c_void, *mut Option<IMFByteStream>) -> HRESULT = std::mem::transmute(find(b"MFCreateMFByteStreamOnStream\0")?);
      start(MF_VERSION, MFSTARTUP_LITE).ok()?;
      let mut me = Player { stop, engine: None };
      let mut how = None;
      attributes(&mut how, 3).ok()?;
      let how = how.ok_or(Error::empty())?;
      let tell: IMFMediaEngineNotify = Tell(link.back.clone()).into();
      how.SetUnknown(&MF_MEDIA_ENGINE_CALLBACK, &tell)?;
      how.SetUINT32(&MF_MEDIA_ENGINE_VIDEO_OUTPUT_FORMAT, DXGI_FORMAT_B8G8R8A8_UNORM.0 as u32)?;
      if let Some(c) = card {
        let share: unsafe extern "system" fn(*mut u32, *mut Option<IMFDXGIDeviceManager>) -> HRESULT = std::mem::transmute(find(b"MFCreateDXGIDeviceManager\0")?);
        let (mut token, mut to) = (0, None);
        share(&mut token, &mut to).ok()?;
        let to = to.ok_or(Error::empty())?;
        to.ResetDevice(&c.device, token)?;
        how.SetUnknown(&MF_MEDIA_ENGINE_DXGI_MANAGER, &to)?;
      }
      let maker: IMFMediaEngineClassFactory = CoCreateInstance(&CLSID_MFMediaEngineClassFactory, None, CLSCTX_INPROC_SERVER)?;
      let engine = maker.CreateInstance(0, &how)?;
      me.engine = Some(engine.clone());
      let mut bytes = None;
      over(link.hold.stream().as_raw(), &mut bytes).ok()?;
      engine.SetAutoPlay(false)?;
      engine.cast::<IMFMediaEngineEx>()?.SetSourceFromByteStream(&bytes.ok_or(Error::empty())?, &BSTR::from(format!("preview.{ext}")))?;
      Ok(me)
    }
  }
}

struct Card {
  device: ID3D11Device,
  c: ID3D11DeviceContext,
  to: Option<(ID3D11Texture2D, ID3D11Texture2D, u32, u32)>,
}

impl Card {
  fn new() -> Option<Card> {
    let (mut device, mut c) = (None, None);
    unsafe {
      D3D11CreateDevice(None, D3D_DRIVER_TYPE_HARDWARE, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT, None, D3D11_SDK_VERSION, Some(&mut device), None, Some(&mut c)).ok()?;
      let device: ID3D11Device = device?;
      let _ = device.cast::<ID3D11Multithread>().ok()?.SetMultithreadProtected(true);
      Some(Card { device, c: c?, to: None })
    }
  }

  fn take(&mut self, e: &IMFMediaEngine, (w, h): (u32, u32)) -> Result<Image> {
    unsafe {
      if self.to.as_ref().is_none_or(|t| (t.2, t.3) != (w, h)) {
        let make = |usage, bind: D3D11_BIND_FLAG, cpu: D3D11_CPU_ACCESS_FLAG| {
          let how = D3D11_TEXTURE2D_DESC { Width: w, Height: h, MipLevels: 1, ArraySize: 1, Format: DXGI_FORMAT_B8G8R8A8_UNORM, SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 }, Usage: usage, BindFlags: bind.0 as u32, CPUAccessFlags: cpu.0 as u32, MiscFlags: 0 };
          let mut t = None;
          self.device.CreateTexture2D(&how, None, Some(&mut t))?;
          t.ok_or(Error::empty())
        };
        self.to = Some((make(D3D11_USAGE_DEFAULT, D3D11_BIND_RENDER_TARGET, D3D11_CPU_ACCESS_FLAG(0))?, make(D3D11_USAGE_STAGING, D3D11_BIND_FLAG(0), D3D11_CPU_ACCESS_READ)?, w, h));
      }
      let (t, read, ..) = self.to.as_ref().ok_or(Error::empty())?;
      e.TransferVideoFrame(t, None, &RECT { left: 0, top: 0, right: w as i32, bottom: h as i32 }, None)?;
      self.c.CopyResource(read, t);
      let mut m = Default::default();
      self.c.Map(read, 0, D3D11_MAP_READ, 0, Some(&mut m))?;
      let row = w as usize * 4;
      let mut out = Vec::with_capacity(row * h as usize);
      (0..h as usize).for_each(|y| out.extend_from_slice(std::slice::from_raw_parts((m.pData as *const u8).add(y * m.RowPitch as usize), row)));
      self.c.Unmap(read, 0);
      Image::new(w, h, solid(out)).ok_or(Error::empty())
    }
  }
}

fn solid(mut b: Vec<u8>) -> Vec<u8> {
  b.chunks_exact_mut(4).for_each(|p| p[3] = 255);
  b
}

struct Screen {
  card: Option<Card>,
  f: IWICImagingFactory,
  to: Option<(IWICBitmap, u32, u32)>,
}

impl Screen {
  fn take(&mut self, e: &IMFMediaEngine, (w, h): (u32, u32)) -> Result<Image> {
    if let Some(c) = &mut self.card {
      return c.take(e, (w, h));
    }
    unsafe {
      if self.to.as_ref().is_none_or(|t| (t.1, t.2) != (w, h)) {
        self.to = Some((self.f.CreateBitmap(w, h, &GUID_WICPixelFormat32bppPBGRA, WICBitmapCacheOnDemand)?, w, h));
      }
      let (b, ..) = self.to.as_ref().ok_or(Error::empty())?;
      e.TransferVideoFrame(b, None, &RECT { left: 0, top: 0, right: w as i32, bottom: h as i32 }, None)?;
      let mut out = vec![0u8; w as usize * h as usize * 4];
      b.CopyPixels(std::ptr::null(), w * 4, &mut out)?;
      Image::new(w, h, solid(out)).ok_or(Error::empty())
    }
  }
}

fn long(v: f64) -> f64 {
  if v.is_finite() && v > 0.0 { v } else { 0.0 }
}

pub fn run(ask: &Ask, link: &Link, rx: &Receiver<Say>) -> std::result::Result<(), Bad> {
  let card = Card::new();
  let had = card.is_some();
  match play(ask, link, rx, card) {
    Err(Bad::Media | Bad::NoDecoder) if had => {
      while rx.try_recv().is_ok() {}
      if link.hold.gone() { Ok(()) } else { play(ask, link, rx, None) }
    }
    done => done,
  }
}

fn play(ask: &Ask, link: &Link, rx: &Receiver<Say>, card: Option<Card>) -> std::result::Result<(), Bad> {
  let mut screen = Screen { card, f: pictures::wic()?, to: None };
  let p = Player::new(link, &ask.ext, screen.card.as_ref()).map_err(|_| Bad::NoDecoder)?;
  let e = p.engine.clone().ok_or(Bad::NoDecoder)?;
  let sound = |(volume, quiet): (f64, bool)| unsafe {
    let _ = e.SetVolume(volume.clamp(0.0, 1.0));
    let _ = e.SetMuted(quiet);
  };
  sound(ask.sound);
  let (mut need, mut full, mut on) = (ask.need.min(MOST_SIDE), (0, 0), false);
  let (mut until, mut told, mut again) = (Instant::now(), Instant::now(), false);
  loop {
    let looking = on || again || Instant::now() < until;
    let said = if looking { rx.recv_timeout(if full.0 > 0 || !on { TURN } else { CLOCK }) } else { rx.recv().map_err(|_| RecvTimeoutError::Disconnected) };
    let mut tell = false;
    unsafe {
      match said {
        Ok(Say::Free) | Err(RecvTimeoutError::Disconnected) => return Ok(()),
        Ok(Say::Play(to)) => {
          if to && e.IsEnded().as_bool() {
            let _ = e.SetCurrentTime(0.0);
          }
          on = to && e.Play().is_ok();
          if !on {
            let _ = e.Pause();
          }
          tell = true;
        }
        Ok(Say::Seek(at)) => {
          let _ = e.SetCurrentTime(at.clamp(0.0, long(e.GetDuration())));
        }
        Ok(Say::Sound(v, q)) => sound((v, q)),
        Ok(Say::Size(n)) => (need, again) = (n.min(MOST_SIDE), full.0 > 0),
        Ok(Say::Event(x)) => match MF_MEDIA_ENGINE_EVENT(x as i32) {
          MF_MEDIA_ENGINE_EVENT_ERROR => return Err(Bad::Media),
          MF_MEDIA_ENGINE_EVENT_LOADEDMETADATA => {
            let _ = e.GetNativeVideoSize(Some(&mut full.0), Some(&mut full.1));
            let video = e.HasVideo().as_bool() && full.0 > 0 && full.1 > 0;
            if !video {
              full = (0, 0);
            }
            link.send(Part::Media { video, full, long: long(e.GetDuration()) });
          }
          MF_MEDIA_ENGINE_EVENT_ENDED => (on, tell) = (false, true),
          MF_MEDIA_ENGINE_EVENT_FIRSTFRAMEREADY | MF_MEDIA_ENGINE_EVENT_SEEKED => (until, tell) = (Instant::now() + LATE, true),
          _ => {}
        },
        Ok(_) | Err(RecvTimeoutError::Timeout) => {}
      }
      if full.0 > 0 && looking && !link.busy() {
        let mut at = 0i64;
        let new = (Interface::vtable(&e).OnVideoStreamTick)(e.as_raw(), &mut at) == S_OK;
        if new || again {
          again = false;
          let i = screen.take(&e, super::load::scaled(full, need)).map_err(|_| Bad::Media)?;
          link.frame(i);
          if !on && new {
            until = Instant::now();
          }
        }
      }
      if tell || on && told.elapsed() >= CLOCK {
        told = Instant::now();
        link.send(Part::Clock { at: long(e.GetCurrentTime()), on });
      }
    }
  }
}
