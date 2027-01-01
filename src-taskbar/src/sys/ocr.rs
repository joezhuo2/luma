use super::{pictures, windows as win};
use crate::canvas::Image;
use std::sync::atomic::{AtomicBool, Ordering};
use windows::core::{w, Result};
use windows::Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap};
use windows::Media::Ocr::OcrEngine;
use windows::Storage::Streams::DataWriter;
use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::DwmFlush;
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Input::KeyboardAndMouse::{RegisterHotKey, ReleaseCapture, SetCapture, UnregisterHotKey, MOD_NOREPEAT, VK_ESCAPE, VK_RETURN};
use windows::Win32::UI::WindowsAndMessaging::*;

pub type Problem = (&'static str, &'static str);
const NO_PICTURE: Problem = ("Could not read the screen", "Try again");
const NO_LANGUAGE: Problem = ("Windows cannot read text yet", "Add a language with text recognition in Windows settings");
const CLASS: windows::core::PCWSTR = w!("LunaBarText");
const LEAST: f32 = 6.0;
const MARGIN: u32 = 24;
const SHARP: [f32; 3] = [3.0, 2.0, 4.0];
const ROOMY: f32 = 4096.0;

struct Layer {
  dc: HDC,
  bitmap: HBITMAP,
  before: HGDIOBJ,
  bits: *const u8,
}

impl Layer {
  fn new(w: i32, h: i32) -> Result<Layer> {
    unsafe {
      let head = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, ..Default::default() }, ..Default::default() };
      let mut bits = std::ptr::null_mut();
      let bitmap = CreateDIBSection(None, &head, DIB_RGB_COLORS, &mut bits, None, 0)?;
      let dc = CreateCompatibleDC(None);
      Ok(Layer { dc, bitmap, before: SelectObject(dc, bitmap.into()), bits: bits as _ })
    }
  }
}

impl Drop for Layer {
  fn drop(&mut self) {
    unsafe {
      SelectObject(self.dc, self.before);
      let _ = DeleteDC(self.dc);
      let _ = DeleteObject(self.bitmap.into());
    }
  }
}

pub(super) struct Shot {
  pub(super) at: POINT,
  w: i32,
  h: i32,
  bright: Layer,
  dark: Layer,
}

impl Shot {
  fn new(at: POINT, w: i32, h: i32, fill: impl FnOnce(HDC) -> Result<()>) -> Result<Shot> {
    let s = Shot { at, w, h, bright: Layer::new(w, h)?, dark: Layer::new(w, h)? };
    fill(s.bright.dc)?;
    let dim = BLENDFUNCTION { BlendOp: AC_SRC_OVER as u8, SourceConstantAlpha: 130, ..Default::default() };
    unsafe { GdiAlphaBlend(s.dark.dc, 0, 0, w, h, s.bright.dc, 0, 0, w, h, dim) }.ok()?;
    Ok(s)
  }

  pub(super) fn of_screens() -> Result<Shot> {
    unsafe {
      let [x, y, w, h] = [SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN].map(|m| GetSystemMetrics(m));
      let screen = GetDC(None);
      let shot = Shot::new(POINT { x, y }, w, h, |dc| BitBlt(dc, 0, 0, w, h, Some(screen), x, y, SRCCOPY));
      ReleaseDC(None, screen);
      shot
    }
  }

  fn inside(&self, r: RECT) -> RECT {
    between(POINT { x: r.left - self.at.x, y: r.top - self.at.y }, POINT { x: r.right - self.at.x, y: r.bottom - self.at.y }, self.w, self.h)
  }

  fn paint(&self, dc: HDC, picked: RECT, line: i32) {
    unsafe {
      if picked.right > picked.left && picked.bottom > picked.top {
        let _ = BitBlt(dc, picked.left, picked.top, picked.right - picked.left, picked.bottom - picked.top, Some(self.bright.dc), picked.left, picked.top, SRCCOPY);
        ExcludeClipRect(dc, picked.left, picked.top, picked.right, picked.bottom);
        let edge = around(picked, line);
        FillRect(dc, &edge, HBRUSH(GetStockObject(WHITE_BRUSH).0));
        ExcludeClipRect(dc, edge.left, edge.top, edge.right, edge.bottom);
      }
      let _ = BitBlt(dc, 0, 0, self.w, self.h, Some(self.dark.dc), 0, 0, SRCCOPY);
    }
  }

  pub(super) fn cut(&self, r: RECT) -> Option<Image> {
    let (w, h, row) = ((r.right - r.left) as usize, (r.bottom - r.top) as usize, self.w as usize * 4);
    let _ = unsafe { GdiFlush() };
    let all = unsafe { std::slice::from_raw_parts(self.bright.bits, row * self.h as usize) };
    let mut px: Vec<u8> = all.chunks_exact(row).skip(r.top as usize).take(h).flat_map(|l| &l[r.left as usize * 4..][..w * 4]).copied().collect();
    px.chunks_exact_mut(4).for_each(|p| p[3] = 255);
    Image::new(w as u32, h as u32, px)
  }
}

fn around(r: RECT, by: i32) -> RECT {
  RECT { left: r.left - by, top: r.top - by, right: r.right + by, bottom: r.bottom + by }
}

fn between(a: POINT, b: POINT, w: i32, h: i32) -> RECT {
  let (x, y) = (|v: i32| v.clamp(0, w), |v: i32| v.clamp(0, h));
  RECT { left: x(a.x.min(b.x)), top: y(a.y.min(b.y)), right: x(a.x.max(b.x)), bottom: y(a.y.max(b.y)) }
}

fn meant(r: RECT, scale: f32) -> bool {
  (r.right - r.left).min(r.bottom - r.top) as f32 >= LEAST * scale
}

fn holds(r: &RECT, p: POINT) -> bool {
  p.x >= r.left && p.x < r.right && p.y >= r.top && p.y < r.bottom
}

fn screen_at(screens: &[win::Screen], p: POINT) -> Option<&win::Screen> {
  screens.iter().find(|s| holds(&s.area, p))
}

fn scale_at(screens: &[win::Screen], p: POINT) -> f32 {
  screen_at(screens, p).map_or(1.0, |s| s.scale)
}

struct Over(HWND);

impl Drop for Over {
  fn drop(&mut self) {
    unsafe {
      let _ = UnregisterHotKey(Some(self.0), 1);
      let _ = UnregisterHotKey(Some(self.0), SCREEN_KEY);
      let _ = ReleaseCapture();
      let _ = DestroyWindow(self.0);
    }
  }
}

unsafe extern "system" fn proc(w: HWND, m: u32, a: WPARAM, l: LPARAM) -> LRESULT {
  match m {
    WM_DISPLAYCHANGE | WM_ENDSESSION | WM_CLOSE => PostQuitMessage(0),
    WM_DPICHANGED => {}
    WM_ERASEBKGND => return LRESULT(1),
    _ => return DefWindowProcW(w, m, a, l),
  }
  LRESULT(0)
}

struct Hint {
  layer: Layer,
  at: RECT,
}

impl Hint {
  fn new(shot: &Shot, screens: &[win::Screen], text: &str) -> Result<Hint> {
    let mut p = POINT::default();
    let _ = unsafe { GetCursorPos(&mut p) };
    let screen = screen_at(screens, p).ok_or_else(windows::core::Error::empty)?;
    let k = |v: f32| (v * screen.scale) as i32;
    let mut text: Vec<u16> = text.encode_utf16().collect();
    unsafe {
      let font = CreateFontW(-k(13.0), 0, 0, 0, 400, 0, 0, 0, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, 0, w!("Segoe UI"));
      let probe = Layer::new(1, 1)?;
      let old = SelectObject(probe.dc, font.into());
      let mut r = RECT::default();
      DrawTextW(probe.dc, &mut text, &mut r, DT_CALCRECT | DT_SINGLELINE | DT_NOPREFIX);
      SelectObject(probe.dc, old);
      let (w, h) = (r.right + k(32.0), r.bottom + k(16.0));
      let layer = Layer::new(w, h)?;
      let ground = CreateSolidBrush(COLORREF(0x161414));
      FillRect(layer.dc, &RECT { left: 0, top: 0, right: w, bottom: h }, ground);
      let _ = DeleteObject(ground.into());
      let old = SelectObject(layer.dc, font.into());
      SetBkMode(layer.dc, TRANSPARENT);
      SetTextColor(layer.dc, COLORREF(0xffffff));
      DrawTextW(layer.dc, &mut text, &mut RECT { left: 0, top: 0, right: w, bottom: h }, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
      SelectObject(layer.dc, old);
      let _ = DeleteObject(font.into());
      let left = (screen.area.left + screen.area.right - w) / 2 - shot.at.x;
      let top = screen.area.top + k(24.0) - shot.at.y;
      Ok(Hint { layer, at: RECT { left, top, right: left + w, bottom: top + h } })
    }
  }

  fn paint(&self, dc: HDC) {
    let r = self.at;
    unsafe {
      SelectClipRgn(dc, None);
      let _ = BitBlt(dc, r.left, r.top, r.right - r.left, r.bottom - r.top, Some(self.layer.dc), 0, 0, SRCCOPY);
    }
  }
}

pub(super) struct Offer<'a> {
  pub windows: &'a [RECT],
  pub hint: &'a str,
}

impl Offer<'_> {
  fn under(&self, shot: &Shot, screens: &[win::Screen], at: POINT) -> RECT {
    let p = POINT { x: at.x + shot.at.x, y: at.y + shot.at.y };
    let found = self.windows.iter().find(|r| holds(r, p)).copied().or(screen_at(screens, p).map(|s| s.area)).unwrap_or_default();
    shot.inside(found)
  }
}

const SCREEN_KEY: i32 = 2;

pub(super) fn choose(shot: &Shot, screens: &[win::Screen], offer: Option<Offer>) -> Result<Option<(RECT, f32)>> {
  unsafe {
    let me = GetModuleHandleW(None)?.into();
    RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(proc), hInstance: me, lpszClassName: CLASS, hCursor: LoadCursorW(None, IDC_CROSS)?, ..Default::default() });
    let over = Over(CreateWindowExW(WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, CLASS, w!(""), WS_POPUP, shot.at.x, shot.at.y, shot.w, shot.h, None, None, Some(me), None)?);
    let window = Some(over.0);
    SetLayeredWindowAttributes(over.0, COLORREF(0), 0, LWA_ALPHA)?;
    let _ = ShowWindow(over.0, SW_SHOWNOACTIVATE);
    let (mut from, mut picked, mut scale) = (None, RECT::default(), 1.0f32);
    let mut hint = offer.as_ref().and_then(|o| Hint::new(shot, screens, o.hint).ok());
    if let Some(o) = &offer {
      let mut p = POINT::default();
      let _ = GetCursorPos(&mut p);
      picked = o.under(shot, screens, POINT { x: p.x - shot.at.x, y: p.y - shot.at.y });
      scale = scale_at(screens, p);
    }
    let dc = GetDC(window);
    shot.paint(dc, picked, scale.round() as i32);
    if let Some(h) = &hint {
      h.paint(dc);
    }
    ReleaseDC(window, dc);
    SetLayeredWindowAttributes(over.0, COLORREF(0), 255, LWA_ALPHA)?;
    let _ = RegisterHotKey(window, 1, MOD_NOREPEAT, VK_ESCAPE.0 as u32);
    if offer.is_some() {
      let _ = RegisterHotKey(window, SCREEN_KEY, MOD_NOREPEAT, VK_RETURN.0 as u32);
    }
    let again = |r: RECT, scale: f32| {
      let _ = InvalidateRect(window, Some(&around(r, scale.ceil() as i32)), false);
    };
    let mut m = MSG::default();
    while GetMessageW(&mut m, None, 0, 0).0 > 0 {
      let at = POINT { x: (m.lParam.0 & 0xffff) as i16 as i32, y: (m.lParam.0 >> 16 & 0xffff) as i16 as i32 };
      match (m.message, from) {
        (WM_HOTKEY, _) if m.wParam.0 == SCREEN_KEY as usize => {
          let mut p = POINT::default();
          let _ = GetCursorPos(&mut p);
          return Ok(screen_at(screens, p).map(|s| (shot.inside(s.area), s.scale)));
        }
        (WM_RBUTTONUP | WM_HOTKEY, _) => return Ok(None),
        (WM_LBUTTONDOWN, _) => {
          SetCapture(over.0);
          from = Some(at);
          scale = scale_at(screens, POINT { x: at.x + shot.at.x, y: at.y + shot.at.y });
        }
        (WM_MOUSEMOVE, None) => {
          if let Some(o) = &offer {
            let new = o.under(shot, screens, at);
            if new != picked {
              scale = scale_at(screens, POINT { x: at.x + shot.at.x, y: at.y + shot.at.y });
              again(std::mem::replace(&mut picked, new), scale);
              again(new, scale);
            }
          }
        }
        (WM_MOUSEMOVE, Some(start)) => {
          let new = between(start, at, shot.w, shot.h);
          if offer.is_none() || meant(new, scale) {
            if let Some(h) = hint.take() {
              again(h.at, 0.0);
            }
            again(std::mem::replace(&mut picked, new), scale);
            again(new, scale);
          }
        }
        (WM_LBUTTONUP, Some(start)) if offer.as_ref().is_some_and(|_| !meant(between(start, at, shot.w, shot.h), scale)) => {
          return Ok(offer.map(|o| (o.under(shot, screens, at), scale)).filter(|p| meant(p.0, scale)));
        }
        (WM_LBUTTONUP, Some(start)) => return Ok(Some((between(start, at, shot.w, shot.h), scale)).filter(|p| meant(p.0, scale))),
        (WM_PAINT, _) => {
          let mut p = PAINTSTRUCT::default();
          let dc = BeginPaint(over.0, &mut p);
          shot.paint(dc, picked, scale.round() as i32);
          if let Some(h) = &hint {
            h.paint(dc);
          }
          let _ = EndPaint(over.0, &p);
        }
        _ => {
          DispatchMessageW(&m);
        }
      }
    }
    Ok(None)
  }
}

fn grown(w: u32, h: u32, by: f32, most: u32) -> (u32, u32) {
  let long = w.max(h) as f32;
  let k = by.min(ROOMY / long).max(1.0).min(most as f32 / long);
  let to = |v: u32| ((v as f32 * k) as u32).max(1);
  (to(w), to(h))
}

fn with_margin(i: &Image, by: u32) -> Vec<u8> {
  let (w, row) = ((i.w + by * 2) as usize, i.w as usize * 4);
  let mut out = i.bgra[..4].repeat(w * (i.h + by * 2) as usize);
  for (to, from) in out.chunks_exact_mut(w * 4).skip(by as usize).zip(i.bgra.chunks_exact(row)) {
    to[by as usize * 4..][..row].copy_from_slice(from);
  }
  out
}

fn joined(words: &[String]) -> String {
  let tight = |c: Option<char>| c.is_some_and(|c| matches!(c, '\u{2e80}'..='\u{9fff}' | '\u{f900}'..='\u{faff}' | '\u{ff00}'..='\u{ffef}'));
  let mut out = String::new();
  for w in words {
    if !out.is_empty() && !(tight(out.chars().last()) && tight(w.chars().next())) {
      out.push(' ');
    }
    out.push_str(w);
  }
  out
}

fn lines(engine: &OcrEngine, i: &Image, scale: f32) -> Result<String> {
  for sharp in SHARP {
    let found = look(engine, i, sharp / scale)?;
    if !found.is_empty() {
      return Ok(found);
    }
  }
  Ok(String::new())
}

fn look(engine: &OcrEngine, i: &Image, by: f32) -> Result<String> {
  let (w, h) = grown(i.w, i.h, by, OcrEngine::MaxImageDimension()?.saturating_sub(MARGIN * 2));
  let big = with_margin(&pictures::resized(i, w, h)?, MARGIN);
  let writer = DataWriter::new()?;
  writer.WriteBytes(&big)?;
  drop(big);
  let bitmap = SoftwareBitmap::CreateCopyFromBuffer(&writer.DetachBuffer()?, BitmapPixelFormat::Bgra8, (w + MARGIN * 2) as i32, (h + MARGIN * 2) as i32)?;
  let mut out = vec![];
  for line in engine.RecognizeAsync(&bitmap)?.join()?.Lines()? {
    let words: Vec<String> = line.Words()?.into_iter().map(|w| w.Text().map(|t| t.to_string())).collect::<Result<_>>()?;
    out.push(joined(&words));
  }
  Ok(out.join("\r\n"))
}

fn pick_and_read() -> std::result::Result<Option<String>, Problem> {
  let _ = unsafe { DwmFlush() };
  let shot = Shot::of_screens().map_err(|_| NO_PICTURE)?;
  let engine = OcrEngine::TryCreateFromUserProfileLanguages().map_err(|_| NO_LANGUAGE)?;
  let Some((r, scale)) = choose(&shot, &win::screens(), None).map_err(|_| NO_PICTURE)? else { return Ok(None) };
  let image = shot.cut(r).ok_or(NO_PICTURE)?;
  drop(shot);
  lines(&engine, &image, scale).map(Some).map_err(|_| NO_PICTURE)
}

pub fn copy() -> Option<std::result::Result<String, Problem>> {
  static BUSY: AtomicBool = AtomicBool::new(false);
  struct Done;
  impl Drop for Done {
    fn drop(&mut self) {
      BUSY.store(false, Ordering::Release);
    }
  }
  if BUSY.swap(true, Ordering::Acquire) {
    return None;
  }
  let _done = Done;
  pick_and_read().transpose()
}

#[cfg(test)]
mod tests {
  use super::*;
  use windows::Win32::System::Threading::GetCurrentThreadId;

  const SCREENS: [win::Screen; 2] = [
    win::Screen { id: 1, area: RECT { left: 0, top: 0, right: 2880, bottom: 1800 }, work: RECT { left: 0, top: 0, right: 0, bottom: 0 }, scale: 2.0, main: true },
    win::Screen { id: 2, area: RECT { left: -1920, top: 200, right: 0, bottom: 1280 }, work: RECT { left: 0, top: 0, right: 0, bottom: 0 }, scale: 1.0, main: false },
  ];

  fn at(x: i32, y: i32) -> POINT {
    POINT { x, y }
  }

  fn written(text: &[&str], size: i32, ink: u32, paper: u32) -> Shot {
    Shot::new(at(-30_000, -30_000), 420, 160, |dc| unsafe {
      let brush = CreateSolidBrush(COLORREF(paper));
      FillRect(dc, &RECT { left: 0, top: 0, right: 420, bottom: 160 }, brush);
      let _ = DeleteObject(brush.into());
      let font = CreateFontW(-size, 0, 0, 0, 400, 0, 0, 0, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, 0, w!("Segoe UI"));
      let before = SelectObject(dc, font.into());
      SetTextColor(dc, COLORREF(ink));
      SetBkMode(dc, TRANSPARENT);
      for (i, t) in text.iter().enumerate() {
        let _ = TextOutW(dc, 4, 4 + i as i32 * size * 2, &t.encode_utf16().collect::<Vec<_>>());
      }
      SelectObject(dc, before);
      let _ = DeleteObject(font.into());
      Ok(())
    })
    .unwrap()
  }

  #[test]
  fn a_drag_in_any_direction_stays_on_the_screens() {
    let r = RECT { left: 10, top: 20, right: 60, bottom: 90 };
    for (a, b) in [(at(10, 20), at(60, 90)), (at(60, 90), at(10, 20)), (at(60, 20), at(10, 90))] {
      assert_eq!(between(a, b, 100, 100), r);
    }
    assert_eq!(between(at(50, 50), at(-9, 400), 100, 100), RECT { left: 0, top: 50, right: 50, bottom: 100 });
    assert!(meant(r, 1.0) && meant(r, 2.0) && !meant(between(at(5, 5), at(90, 9), 100, 100), 1.0));
    assert!(!meant(between(at(5, 5), at(13, 13), 100, 100), 2.0));
  }

  #[test]
  fn every_screen_is_in_the_picture() {
    let Ok(s) = Shot::of_screens() else { return println!("no screen to look at") };
    for a in win::screens().iter().map(|x| x.area) {
      assert!(a.left >= s.at.x && a.top >= s.at.y && a.right <= s.at.x + s.w && a.bottom <= s.at.y + s.h);
    }
  }

  #[test]
  fn each_screen_has_its_own_scale() {
    assert_eq!([at(5, 5), at(-1, 300), at(2879, 1799), at(-1, 10)].map(|p| scale_at(&SCREENS, p)), [2.0, 1.0, 2.0, 1.0]);
    assert_eq!(grown(200, 40, 3.0, 10_000), (600, 120));
    assert_eq!(grown(200, 40, 1.5, 10_000), (300, 60));
    assert_eq!(grown(200, 40, 0.75, 10_000), (200, 40));
    assert_eq!(grown(2048, 1024, 3.0, 10_000), (4096, 2048));
    assert_eq!(grown(5760, 1080, 3.0, 10_000), (5760, 1080));
    assert_eq!(grown(5000, 1000, 3.0, 2500), (2500, 500));
  }

  #[test]
  fn words_of_chinese_and_japanese_need_no_spaces() {
    let words = |s: &str| s.split(' ').map(String::from).collect::<Vec<_>>();
    assert_eq!(joined(&words("Copy this text")), "Copy this text");
    assert_eq!(joined(&words("\u{4f60} \u{597d} Luna \u{4e16} \u{754c}")), "\u{4f60}\u{597d} Luna \u{4e16}\u{754c}");
  }

  #[test]
  fn text_drawn_small_is_read_back_line_by_line() {
    crate::sys::com_worker();
    let Ok(engine) = OcrEngine::TryCreateFromUserProfileLanguages() else { return println!("no OCR language here") };
    let text = ["Meeting moved to Friday", "Bring the signed form"];
    let whole = RECT { left: 0, top: 0, right: 420, bottom: 160 };
    for (size, scale, ink, paper) in [(12, 1.0, 0, 0xffffff), (12, 1.0, 0xffffff, 0x202020), (24, 2.0, 0x404040, 0xf0f0f0)] {
      let shot = written(&text, size, ink, paper);
      assert_eq!(lines(&engine, &shot.cut(whole).unwrap(), scale).unwrap(), text.join("\r\n"), "{size}");
    }
    let word = written(&["Friday"], 12, 0, 0xffffff).cut(RECT { left: 3, top: 5, right: 42, bottom: 21 }).unwrap();
    assert_eq!(lines(&engine, &word, 1.0).unwrap(), "Friday");
    assert_eq!(lines(&engine, &written(&[], 12, 0, 0xffffff).cut(whole).unwrap(), 1.0).unwrap(), "");
  }

  #[test]
  fn the_picked_part_stays_bright_inside_a_white_line() {
    let shot = written(&[], 12, 0, 0x4080c0);
    let to = Layer::new(420, 160).unwrap();
    shot.paint(to.dc, RECT { left: 100, top: 50, right: 200, bottom: 90 }, 2);
    let _ = unsafe { GdiFlush() };
    let px = |x: usize, y: usize| unsafe { std::slice::from_raw_parts(to.bits.add((y * 420 + x) * 4), 3) }.to_vec();
    assert_eq!((px(100, 50), px(199, 89)), (vec![0x40, 0x80, 0xc0], vec![0x40, 0x80, 0xc0]));
    assert_eq!((px(98, 48), px(201, 91), px(150, 49)), (vec![255; 3], vec![255; 3], vec![255; 3]));
    assert!(px(97, 50)[2] < 0x70 && px(0, 0)[2] < 0x70 && px(0, 0)[2] > 0x30);
  }

  #[test]
  fn the_overlay_goes_away_after_a_drag_and_after_every_way_to_cancel() {
    let run = |posts: Vec<(u32, i32, i32)>, offer: bool| {
      let (tx, rx) = std::sync::mpsc::channel();
      let t = std::thread::spawn(move || {
        tx.send(unsafe { GetCurrentThreadId() }).unwrap();
        let r = choose(&written(&[], 12, 0, 0xffffff), &SCREENS, offer.then_some(Offer { windows: &[RECT { left: -29_980, top: -29_980, right: -29_910, bottom: -29_920 }], hint: "Hint" })).unwrap();
        (r, unsafe { FindWindowW(CLASS, None) }.is_err())
      });
      let id = rx.recv().unwrap();
      let window = (0..200).find_map(|_| {
        std::thread::sleep(std::time::Duration::from_millis(10));
        unsafe { FindWindowW(CLASS, None) }.ok().filter(|w| unsafe { GetWindowThreadProcessId(*w, None) } == id && unsafe { IsWindowVisible(*w) }.as_bool())
      });
      for (m, x, y) in posts {
        unsafe { PostMessageW(window, m, WPARAM(0), LPARAM((y as isize) << 16 | x as isize & 0xffff)) }.unwrap();
      }
      t.join().unwrap()
    };
    let drag = |to: (i32, i32)| vec![(WM_MOUSEMOVE, 1, 1), (WM_LBUTTONDOWN, 10, 10), (WM_MOUSEMOVE, 30, 30), (WM_LBUTTONUP, to.0, to.1)];
    assert_eq!(run(drag((110, 60)), false), (Some((RECT { left: 10, top: 10, right: 110, bottom: 60 }, 1.0)), true));
    assert_eq!(run(drag((12, 12)), false), (None, true));
    for m in [WM_RBUTTONUP, WM_HOTKEY, WM_DISPLAYCHANGE, WM_CLOSE] {
      assert_eq!(run(vec![(WM_LBUTTONDOWN, 10, 10), (m, 0, 0)], false), (None, true), "{m}");
    }
    let window = RECT { left: 20, top: 20, right: 90, bottom: 80 };
    assert_eq!(run(vec![(WM_MOUSEMOVE, 40, 40), (WM_LBUTTONDOWN, 40, 40), (WM_LBUTTONUP, 41, 41)], true), (Some((window, 1.0)), true));
    assert_eq!(run(drag((110, 60)), true).0, Some((RECT { left: 10, top: 10, right: 110, bottom: 60 }, 1.0)));
    assert_eq!(run(vec![(WM_HOTKEY, 0, 0)], true), (None, true));
  }
}
