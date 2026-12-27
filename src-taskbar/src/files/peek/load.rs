use super::hold::Hold;
use super::kind::{self, Kind, Lang};
use super::text::{self, Doc};
use super::{pages, play, Bad};
use crate::canvas::{pcw, wide, Image};
use crate::files::list;
use crate::files::work::{Msg, Post};
use crate::sys::pictures;
use std::os::windows::fs::MetadataExt;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};
use windows::core::{Interface, GUID};
use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapDecoder, BitmapInterpolationMode, BitmapPixelFormat, BitmapTransform, ColorManagementMode, ExifOrientationMode, IBitmapFrame};
use windows::Storage::Streams::IRandomAccessStream;
use windows::Win32::Graphics::Imaging::{IWICBitmapDecoder, IWICMetadataQueryReader, WICDecodeMetadataCacheOnDemand};
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
use windows::Win32::System::Variant::{VT_FILETIME, VT_LPWSTR, VT_UI1, VT_UI2};
use windows::Win32::System::WinRT::{CreateRandomAccessStreamOverStream, BSOS_DEFAULT};

pub type Fact = (&'static str, String);

pub const MOST_PIXELS: u64 = 200_000_000;
const MOST_MOVING: u64 = 16_000_000;
const AHEAD: usize = 2;
const LOOK: Duration = Duration::from_millis(100);

pub enum Part {
  About(Vec<Fact>),
  Still { image: Image, full: (u32, u32) },
  Moving { full: (u32, u32), on: bool },
  Pages(u32),
  Page { n: u32, image: Option<Image> },
  Text(Doc),
  Media { video: bool, full: (u32, u32), long: f64 },
  Frame(Image),
  Clock { at: f64, on: bool },
  Plain,
  Failed(Bad),
}

#[derive(Debug)]
pub enum Say {
  Play(bool),
  Seek(f64),
  Sound(f64, bool),
  Size(u32),
  Page(u32, u32),
  Event(u32),
  Free,
}

pub struct Ask {
  pub path: PathBuf,
  pub ext: String,
  pub need: u32,
  pub fetch: bool,
  pub calm: bool,
  pub sound: (f64, bool),
}

pub struct Link {
  pub gen: u64,
  pub post: Post,
  pub hold: Arc<Hold>,
  pub ahead: Arc<AtomicUsize>,
  pub _ticket: Arc<()>,
  pub back: Sender<Say>,
}

impl Link {
  pub fn send(&self, p: Part) {
    if !self.hold.gone() {
      self.post.send(Msg::Peek(self.gen, p));
    }
  }

  pub fn busy(&self) -> bool {
    self.ahead.load(Ordering::Relaxed) >= AHEAD
  }

  pub fn frame(&self, i: Image) {
    if !self.hold.gone() {
      self.ahead.fetch_add(1, Ordering::Relaxed);
      self.post.send(Msg::Peek(self.gen, Part::Frame(i)));
    }
  }

  pub fn wait<T: Send + 'static>(&self, start: impl FnOnce(Sender<windows::core::Result<T>>) -> windows::core::Result<()>) -> Result<T, Bad> {
    let (tx, rx) = channel();
    start(tx)?;
    loop {
      match rx.recv_timeout(LOOK) {
        Ok(r) => return Ok(r?),
        Err(RecvTimeoutError::Timeout) if !self.hold.gone() => {}
        _ => return Err(Bad::Unreadable),
      }
    }
  }

  pub fn stream(&self) -> Result<IRandomAccessStream, Bad> {
    Ok(unsafe { CreateRandomAccessStreamOverStream(&self.hold.stream(), BSOS_DEFAULT)? })
  }
}

pub fn start(ask: Ask, link: Link, rx: Receiver<Say>) {
  let _ = std::thread::Builder::new().name("preview".into()).stack_size(4 << 20).spawn(move || {
    crate::sys::com_worker();
    if let Err(why) = run(&ask, &link, &rx) {
      link.send(Part::Failed(why));
    }
  });
}

fn run(ask: &Ask, link: &Link, rx: &Receiver<Say>) -> Result<(), Bad> {
  let about = link.hold.open(&ask.path, ask.fetch)?;
  link.send(Part::About(vec![("Created", list::date(about.creation_time() as i64))]));
  let mut kind = kind::of(&ask.ext);
  if kind != Kind::Other && about.len() == 0 {
    return Err(Bad::Empty);
  }
  if kind == Kind::Unknown {
    let head = link.hold.first(4096).ok_or(Bad::Unreadable)?;
    kind = match ask.ext.as_str() {
      "ts" if kind::packets(&head) => Kind::Media,
      "ts" => Kind::Text(Lang::C),
      _ if text::read(&head, true, Lang::None, false).is_some() => Kind::Text(Lang::None),
      _ => Kind::Other,
    };
  }
  let done = match kind {
    Kind::Picture => still(ask, link),
    Kind::Moving => moving(ask, link, rx),
    Kind::Pages => pages::run(ask, link, rx),
    Kind::Media => play::run(ask, link, rx),
    Kind::Text(lang) => words(link, lang),
    Kind::Unknown | Kind::Other => {
      link.send(Part::Plain);
      Ok(())
    }
  };
  done.map_err(|e| match (e, kind) {
    (Bad::Unreadable, Kind::Picture | Kind::Moving) => Bad::Picture,
    (Bad::NoDecoder, _) if matches!(ask.ext.as_str(), "heic" | "heif" | "hif") => Bad::Heif,
    (Bad::Unreadable, Kind::Pages) => Bad::Pdf,
    (Bad::Unreadable | Bad::NoDecoder, Kind::Media) => Bad::Media,
    (e, _) => e,
  })
}

fn words(link: &Link, lang: Lang) -> Result<(), Bad> {
  let mut b = link.hold.first(text::MOST + 1).ok_or(Bad::Unreadable)?;
  link.hold.close();
  let part = b.len() > text::MOST;
  b.truncate(text::MOST);
  match text::read(&b, part, lang, true) {
    Some(d) => link.send(Part::Text(d)),
    None => link.send(Part::Plain),
  }
  Ok(())
}

pub fn scaled((w, h): (u32, u32), need: u32) -> (u32, u32) {
  let k = (need as f64 / w.max(h).max(1) as f64).min(1.0);
  (((w as f64 * k).round() as u32).max(1), ((h as f64 * k).round() as u32).max(1))
}

fn decoded(link: &Link, s: &IRandomAccessStream, need: u32) -> Result<(Image, (u32, u32)), Bad> {
  let d = link.wait(|tx| BitmapDecoder::CreateAsync(s)?.when(move |r| _ = tx.send(r)))?;
  let mut f: IBitmapFrame = d.cast()?;
  if d.DecoderInformation()?.CodecId()? == BitmapDecoder::IcoDecoderId()? {
    for i in 0..d.FrameCount()?.min(64) {
      let x: IBitmapFrame = link.wait(|tx| d.GetFrameAsync(i)?.when(move |r| _ = tx.send(r)))?.cast()?;
      if x.PixelWidth()? > f.PixelWidth()? {
        f = x;
      }
    }
  }
  let full = (f.OrientedPixelWidth()?, f.OrientedPixelHeight()?);
  if full.0 as u64 * full.1 as u64 > MOST_PIXELS {
    return Err(Bad::TooLarge(full.0, full.1));
  }
  let how = BitmapTransform::new()?;
  let own = (f.PixelWidth()?, f.PixelHeight()?);
  let to = scaled(own, need);
  if to != own {
    how.SetScaledWidth(to.0)?;
    how.SetScaledHeight(to.1)?;
    how.SetInterpolationMode(BitmapInterpolationMode::Fant)?;
  }
  let pixels = |colour| link.wait(|tx| f.GetPixelDataTransformedAsync(BitmapPixelFormat::Bgra8, BitmapAlphaMode::Premultiplied, &how, ExifOrientationMode::RespectExifOrientation, colour)?.when(move |r| _ = tx.send(r)));
  let px = pixels(ColorManagementMode::ColorManageToSRgb).or_else(|e| if link.hold.gone() { Err(e) } else { pixels(ColorManagementMode::DoNotColorManage) })?.DetachPixelData()?;
  let (w, h) = if full.0 == own.0 { to } else { (to.1, to.0) };
  let image = Image::new(w, h, px.to_vec()).ok_or(Bad::Unreadable)?;
  Ok((image, full))
}

fn still(ask: &Ask, link: &Link) -> Result<(), Bad> {
  let (image, full) = decoded(link, &link.stream()?, ask.need)?;
  let facts = taken(link).unwrap_or_default();
  link.hold.close();
  if !facts.is_empty() {
    link.send(Part::About(facts));
  }
  link.send(Part::Still { image, full });
  Ok(())
}

fn asked(m: &IWICMetadataQueryReader, name: &str) -> Option<PROPVARIANT> {
  let mut v = PROPVARIANT::default();
  let name = wide(name);
  unsafe { m.GetMetadataByName(pcw(&name), &mut v) }.ok()?;
  Some(v)
}

fn number(m: &IWICMetadataQueryReader, name: &str) -> Option<u32> {
  let v = asked(m, name)?;
  let v = unsafe { &v.Anonymous.Anonymous };
  match v.vt {
    VT_UI1 => Some(unsafe { v.Anonymous.bVal } as u32),
    VT_UI2 => Some(unsafe { v.Anonymous.uiVal } as u32),
    _ => None,
  }
}

fn wic(link: &Link) -> Result<IWICBitmapDecoder, Bad> {
  Ok(unsafe { pictures::wic()?.CreateDecoderFromStream(&link.hold.stream(), std::ptr::null::<GUID>(), WICDecodeMetadataCacheOnDemand)? })
}

fn taken(link: &Link) -> Option<Vec<Fact>> {
  let m = unsafe { wic(link).ok()?.GetFrame(0).ok()?.GetMetadataQueryReader().ok()? };
  let mut out = vec![];
  if let Some(v) = asked(&m, "System.Photo.DateTaken") {
    let v = unsafe { &v.Anonymous.Anonymous };
    if v.vt == VT_FILETIME {
      let t = unsafe { v.Anonymous.filetime };
      out.push(("Taken", list::date((t.dwHighDateTime as i64) << 32 | t.dwLowDateTime as i64)));
    }
  }
  if let Some(v) = asked(&m, "System.Photo.CameraModel") {
    let v = unsafe { &v.Anonymous.Anonymous };
    if v.vt == VT_LPWSTR {
      let name = unsafe { v.Anonymous.pwszVal.to_string() }.unwrap_or_default();
      out.push(("Camera", name.trim().chars().filter(|c| !c.is_control()).take(60).collect()));
    }
  }
  out.retain(|f| !f.1.is_empty());
  Some(out)
}

fn moving(ask: &Ask, link: &Link, rx: &Receiver<Say>) -> Result<(), Bad> {
  let f = pictures::wic()?;
  let d = wic(link)?;
  let (n, m) = unsafe { (d.GetFrameCount()?, d.GetMetadataQueryReader()) };
  let size = m.ok().and_then(|m| Some((number(&m, "/logscrdesc/Width")?, number(&m, "/logscrdesc/Height")?))).unwrap_or_default();
  if n < 2 || size.0 == 0 || size.1 == 0 || size.0 as u64 * size.1 as u64 > MOST_MOVING {
    return still(ask, link);
  }
  let (w, h) = (size.0 as usize, size.1 as usize);
  let mut need = ask.need;
  let mut on = !ask.calm;
  link.send(Part::Moving { full: size, on });
  let mut px = vec![0u8; w * h * 4];
  loop {
    px.fill(0);
    for i in 0..n {
      let due = Instant::now();
      let (frame, m) = unsafe {
        let x = d.GetFrame(i)?;
        let m = x.GetMetadataQueryReader().ok();
        (pictures::pixels(&f, &x.cast()?, u32::MAX, None)?, m)
      };
      let read = |name: &str| m.as_ref().and_then(|m| number(m, name)).unwrap_or(0) as usize;
      let (left, top, after) = (read("/imgdesc/Left"), read("/imgdesc/Top"), read("/grctlext/Disposal"));
      let wait = match read("/grctlext/Delay") as u64 {
        0 | 1 => 100,
        n => n * 10,
      };
      let before = (after == 3).then(|| px.clone());
      let across = (frame.w as usize).min(w.saturating_sub(left));
      let down = if across == 0 { 0 } else { (frame.h as usize).min(h.saturating_sub(top)) };
      for y in 0..down {
        let from = &frame.bgra[y * frame.w as usize * 4..][..across * 4];
        let to = &mut px[((top + y) * w + left) * 4..][..across * 4];
        for (a, b) in to.chunks_exact_mut(4).zip(from.chunks_exact(4)).filter(|x| x.1[3] != 0) {
          a.copy_from_slice(b);
        }
      }
      let to = scaled(size, need);
      let whole = Image::new(size.0, size.1, px.clone()).ok_or(Bad::Unreadable)?;
      link.frame(if to == size { whole } else { pictures::resized(&whole, to.0, to.1)? });
      let until = due + Duration::from_millis(wait);
      loop {
        let left = until.saturating_duration_since(Instant::now());
        let said = if on || link.busy() { rx.recv_timeout(if link.busy() { left.max(LOOK) } else { left }) } else { rx.recv().map_err(|_| RecvTimeoutError::Disconnected) };
        match said {
          Ok(Say::Play(to)) => {
            on = to;
            link.send(Part::Clock { at: 0.0, on });
          }
          Ok(Say::Size(n)) => need = n,
          Ok(Say::Free) | Err(RecvTimeoutError::Disconnected) => return Ok(()),
          Ok(_) => {}
          Err(RecvTimeoutError::Timeout) if on && !link.busy() => break,
          Err(RecvTimeoutError::Timeout) => {}
        }
      }
      match before {
        Some(b) => px = b,
        None if after == 2 => (0..down).for_each(|y| px[((top + y) * w + left) * 4..][..across * 4].fill(0)),
        None => {}
      }
    }
  }
}
