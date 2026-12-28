use crate::canvas::{pcw, wide, Image};
use windows::core::{Interface, Result};
use windows::Win32::Foundation::{GENERIC_READ, HWND, SIZE};
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::Graphics::Imaging::*;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_NORMAL;
use windows::Win32::UI::Controls::{IImageList, ILD_TRANSPARENT};
use windows::Win32::UI::Shell::{SHGetFileInfoW, SHGetImageList, SHFILEINFOW, SHGFI_SYSICONINDEX, SHGFI_USEFILEATTRIBUTES, SHIL_EXTRALARGE, SHIL_LARGE, SHIL_SMALL, IShellItem, IShellItemImageFactory, SHCreateItemFromParsingName, SHCreateMemStream, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY, SIIGBF_RESIZETOFIT, SIIGBF_THUMBNAILONLY};
use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetClassLongPtrW, GetIconInfo, SendMessageTimeoutW, GCLP_HICON, GCLP_HICONSM, HICON, ICONINFO, ICON_BIG, SMTO_ABORTIFHUNG, WM_GETICON};

pub fn wic() -> Result<IWICImagingFactory> {
  unsafe { CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER) }
}

pub fn pixels(f: &IWICImagingFactory, source: &IWICBitmapSource, limit: u32, cover: Option<(u32, u32)>) -> Result<Image> {
  unsafe {
    let (mut w, mut h) = (0, 0);
    source.GetSize(&mut w, &mut h)?;
    let (tw, th) = match cover {
      Some(t) => t,
      None => {
        let k = (limit as f32 / w.max(h).max(1) as f32).min(1.0);
        (((w as f32 * k).round() as u32).max(1), ((h as f32 * k).round() as u32).max(1))
      }
    };
    let mut step: IWICBitmapSource = source.clone();
    if (tw, th) != (w, h) {
      let s = f.CreateBitmapScaler()?;
      s.Initialize(&step, tw, th, WICBitmapInterpolationModeFant)?;
      step = s.cast()?;
    }
    let c = f.CreateFormatConverter()?;
    c.Initialize(&step, &GUID_WICPixelFormat32bppPBGRA, WICBitmapDitherTypeNone, None, 0.0, WICBitmapPaletteTypeCustom)?;
    let mut out = vec![0u8; (tw * th * 4) as usize];
    c.CopyPixels(std::ptr::null(), tw * 4, &mut out)?;
    Image::new(tw, th, out).ok_or_else(windows::core::Error::empty)
  }
}

pub fn size_of_file(path: &str) -> Result<(u32, u32)> {
  unsafe {
    let name = wide(path);
    let d = wic()?.CreateDecoderFromFilename(pcw(&name), None, GENERIC_READ, WICDecodeMetadataCacheOnDemand)?;
    let (mut w, mut h) = (0, 0);
    d.GetFrame(0)?.GetSize(&mut w, &mut h)?;
    Ok((w, h))
  }
}

pub fn from_file(path: &str, limit: u32) -> Result<Image> {
  unsafe {
    let f = wic()?;
    let name = wide(path);
    let d = f.CreateDecoderFromFilename(pcw(&name), None, GENERIC_READ, WICDecodeMetadataCacheOnDemand)?;
    pixels(&f, &d.GetFrame(0)?.cast()?, limit, None)
  }
}

pub fn from_file_exact(path: &str, w: u32, h: u32) -> Result<Image> {
  unsafe {
    let f = wic()?;
    let name = wide(path);
    let d = f.CreateDecoderFromFilename(pcw(&name), None, GENERIC_READ, WICDecodeMetadataCacheOnDemand)?;
    pixels(&f, &d.GetFrame(0)?.cast()?, 0, Some((w.max(1), h.max(1))))
  }
}

pub fn from_bytes(bytes: &[u8], limit: u32) -> Result<Image> {
  frame(bytes, limit, |_| 0)
}

pub fn from_ico(bytes: &[u8], limit: u32) -> Result<Image> {
  frame(bytes, limit, |n| n.saturating_sub(1))
}

fn frame(bytes: &[u8], limit: u32, pick: fn(u32) -> u32) -> Result<Image> {
  unsafe {
    let f = wic()?;
    let stream = SHCreateMemStream(Some(bytes)).ok_or_else(windows::core::Error::empty)?;
    let d = f.CreateDecoderFromStream(&stream, std::ptr::null(), WICDecodeMetadataCacheOnDemand)?;
    pixels(&f, &d.GetFrame(pick(d.GetFrameCount()?))?.cast()?, limit, None)
  }
}

pub fn resized(i: &Image, w: u32, h: u32) -> Result<Image> {
  unsafe {
    let f = wic()?;
    let source = f.CreateBitmapFromMemory(i.w, i.h, &GUID_WICPixelFormat32bppPBGRA, i.w * 4, &i.bgra)?;
    pixels(&f, &source.cast()?, 0, Some((w, h)))
  }
}

pub fn save_png(path: &std::path::Path, image: &Image) -> Result<()> {
  unsafe {
    let f = wic()?;
    let stream = f.CreateStream()?;
    let name = wide(&path.to_string_lossy());
    stream.InitializeFromFilename(pcw(&name), windows::Win32::Foundation::GENERIC_WRITE.0)?;
    let enc = f.CreateEncoder(&GUID_ContainerFormatPng, std::ptr::null())?;
    enc.Initialize(&stream, WICBitmapEncoderNoCache)?;
    let mut frame = None;
    enc.CreateNewFrame(&mut frame, std::ptr::null_mut())?;
    let frame = frame.ok_or_else(windows::core::Error::empty)?;
    frame.Initialize(None)?;
    let source = f.CreateBitmapFromMemory(image.w, image.h, &GUID_WICPixelFormat32bppPBGRA, image.w * 4, &image.bgra)?;
    frame.WriteSource(&source, std::ptr::null())?;
    frame.Commit()?;
    enc.Commit()
  }
}

fn from_hbitmap(b: HBITMAP) -> Option<Image> {
  unsafe {
    let mut info = BITMAP::default();
    if GetObjectW(b.into(), size_of::<BITMAP>() as i32, Some(&mut info as *mut _ as _)) == 0 {
      return None;
    }
    let (w, h) = (info.bmWidth, info.bmHeight.abs());
    let mut head = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, ..Default::default() }, ..Default::default() };
    let mut px = vec![0u8; (w * h * 4) as usize];
    let dc = CreateCompatibleDC(None);
    let rows = GetDIBits(dc, b, 0, h as u32, Some(px.as_mut_ptr() as _), &mut head, DIB_RGB_COLORS);
    let _ = DeleteDC(dc);
    if rows == 0 {
      return None;
    }
    Image::new(w as u32, h as u32, px)
  }
}

pub fn from_bitmap(b: HBITMAP) -> Option<Image> {
  from_hbitmap(b).map(blend_ready)
}

fn blend_ready(mut i: Image) -> Image {
  if i.bgra.chunks_exact(4).all(|p| p[3] == 0) {
    i.bgra.chunks_exact_mut(4).for_each(|p| p[3] = 255);
  } else if i.bgra.chunks_exact(4).any(|p| p[0].max(p[1]).max(p[2]) > p[3]) {
    for p in i.bgra.chunks_exact_mut(4) {
      let a = p[3] as u32;
      for c in &mut p[..3] {
        *c = (*c as u32 * a / 255) as u8;
      }
    }
  }
  i
}

pub fn from_shell(name: &str, size: i32, thumbnail: bool) -> Option<Image> {
  unsafe {
    let n = wide(name);
    let item: IShellItem = SHCreateItemFromParsingName(pcw(&n), None).ok()?;
    let f: IShellItemImageFactory = item.cast().ok()?;
    let flags = if thumbnail { SIIGBF_THUMBNAILONLY | SIIGBF_RESIZETOFIT } else { SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK };
    let b = f.GetImage(SIZE { cx: size, cy: size }, flags).ok()?;
    let image = from_hbitmap(b);
    let _ = DeleteObject(b.into());
    image.map(blend_ready)
  }
}

pub fn of_type(ext: &str, size: i32) -> Option<Image> {
  static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
  let _one = ONE.lock();
  unsafe {
    let name = wide(&if ext.is_empty() { "file".into() } else { format!("x.{ext}") });
    let mut info = SHFILEINFOW::default();
    let how = SHGFI_SYSICONINDEX | SHGFI_USEFILEATTRIBUTES;
    if SHGetFileInfoW(pcw(&name), FILE_ATTRIBUTE_NORMAL, Some(&mut info), size_of::<SHFILEINFOW>() as u32, how) == 0 {
      return None;
    }
    let list: IImageList = SHGetImageList(if size <= 16 { SHIL_SMALL } else if size <= 32 { SHIL_LARGE } else { SHIL_EXTRALARGE } as i32).ok()?;
    let icon = list.GetIcon(info.iIcon, ILD_TRANSPARENT.0).ok()?;
    let image = from_icon(icon);
    let _ = DestroyIcon(icon);
    image
  }
}

pub fn from_icon(icon: HICON) -> Option<Image> {
  unsafe {
    let mut info = ICONINFO::default();
    GetIconInfo(icon, &mut info).ok()?;
    let image = if info.hbmColor.is_invalid() { None } else { from_hbitmap(info.hbmColor) };
    let mask = if info.hbmMask.is_invalid() { None } else { from_hbitmap(info.hbmMask) };
    let _ = DeleteObject(info.hbmColor.into());
    let _ = DeleteObject(info.hbmMask.into());
    let mut image = image?;
    if image.bgra.chunks_exact(4).all(|p| p[3] == 0) {
      if let Some(m) = mask.filter(|m| (m.w, m.h) == (image.w, image.h)) {
        for (p, m) in image.bgra.chunks_exact_mut(4).zip(m.bgra.chunks_exact(4)) {
          p[3] = if m[0] > 127 { 0 } else { 255 };
          if p[3] == 0 {
            p[..3].fill(0);
          }
        }
        return Some(image);
      }
    }
    Some(blend_ready(image))
  }
}

pub fn from_window(w: HWND) -> Option<Image> {
  unsafe {
    let mut got = 0usize;
    let _ = SendMessageTimeoutW(w, WM_GETICON, windows::Win32::Foundation::WPARAM(ICON_BIG as usize), Default::default(), SMTO_ABORTIFHUNG, 200, Some(&mut got));
    if got == 0 {
      got = GetClassLongPtrW(w, GCLP_HICON);
    }
    if got == 0 {
      got = GetClassLongPtrW(w, GCLP_HICONSM);
    }
    (got != 0).then(|| from_icon(HICON(got as _))).flatten()
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn png_round_trip_and_scaling() {
    crate::sys::com_worker();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("a.png");
    let px: Vec<u8> = (0..64 * 32).flat_map(|i| [(i % 64) as u8 * 4, 0, 200, 255]).collect();
    save_png(&path, &Image::new(64, 32, px.clone()).unwrap()).unwrap();
    let p = path.to_string_lossy();
    assert_eq!(size_of_file(&p).unwrap(), (64, 32));
    let same = from_file(&p, 500).unwrap();
    assert_eq!((same.w, same.h), (64, 32));
    assert_eq!(same.bgra, px);
    let small = from_file(&p, 16).unwrap();
    assert_eq!((small.w, small.h), (16, 8));
    assert!(from_bytes(b"not a picture", 16).is_err());
    let icon = from_ico(include_bytes!("../../res/luna-files.ico"), 48).unwrap();
    assert_eq!((icon.w, icon.h), (48, 48));
  }

  #[test]
  fn every_type_has_an_icon_without_a_file() {
    let _ = unsafe { windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_APARTMENTTHREADED) };
    for (ext, size) in [("txt", 16), ("", 24), ("zip", 48)] {
      let i = of_type(ext, size).unwrap();
      assert!(i.w as i32 >= size && i.bgra.chunks_exact(4).any(|p| p[3] > 0), "{ext}");
    }
  }

  #[test]
  fn shell_icons_have_pixels() {
    crate::sys::com_worker();
    let i = from_shell("C:\\Windows\\explorer.exe", 48, false).unwrap();
    assert!(i.w >= 48 && i.bgra.chunks(4).any(|p| p[3] > 0));
    assert!(from_shell("C:\\nope\\missing.exe", 48, false).is_none());
  }
}
