use crate::canvas::{pcw, wide, Image};
use crate::config::write_whole;
use crate::sys::{pictures, text, windows as wins};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Sender};
use std::thread::JoinHandle;
use windows::core::w;
use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL, HWND, POINT};
use windows::Win32::System::DataExchange::*;
use windows::Win32::System::Memory::*;
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::Shell::{DragQueryFileW, DROPFILES, HDROP};

const CF_UNICODETEXT: u32 = 13;
const CF_HDROP: u32 = 15;
const CF_DIB: u32 = 8;
const EFFECT: windows::core::PCWSTR = w!("Preferred DropEffect");
const KEEP: usize = 200;
const BIGGEST: usize = 64 << 20;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum What {
  Text { text: String },
  Files { files: Vec<String> },
  Picture { file: String, w: u32, h: u32 },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Clip {
  pub id: u64,
  pub at: i64,
  #[serde(default)]
  pub kept: bool,
  #[serde(default)]
  pub from: String,
  #[serde(flatten)]
  pub what: What,
}

impl Clip {
  pub fn colour(&self) -> Option<u32> {
    let What::Text { text } = &self.what else { return None };
    let h = text.trim().strip_prefix('#')?;
    let v = u32::from_str_radix(h, 16).ok()?;
    match h.len() {
      6 => Some(v),
      3 => Some([(v >> 8) & 15, (v >> 4) & 15, v & 15].iter().fold(0, |a, d| a << 8 | d * 17)),
      _ => None,
    }
  }

  pub fn matches(&self, find: &str, filter: u8) -> bool {
    let kind = match self.what {
      What::Text { .. } => 2,
      What::Picture { .. } => 1,
      What::Files { .. } => 3,
    };
    if filter != 0 && filter != kind {
      return false;
    }
    let find = find.trim().to_lowercase();
    find.is_empty()
      || match &self.what {
        What::Text { text } => text.to_lowercase().contains(&find),
        What::Files { files } => files.iter().any(|f| f.to_lowercase().contains(&find)),
        What::Picture { w, h, .. } => "picture image".contains(&find) || format!("{w}x{h}").contains(&find),
      }
      || self.from.to_lowercase().contains(&find)
  }
}

pub struct History {
  dir: PathBuf,
  pub clips: Vec<Clip>,
  next: u64,
  saver: Option<(Sender<Vec<Clip>>, JoinHandle<()>)>,
}

fn write(dir: &Path, clips: &[Clip]) {
  if let Ok(b) = serde_json::to_vec(clips) {
    let _ = write_whole(&dir.join("clips.json"), &b);
  }
}

impl History {
  pub fn load(dir: &Path) -> History {
    let raw = std::fs::read(dir.join("clips.json")).unwrap_or_default();
    let list: Vec<serde_json::Value> = serde_json::from_slice(&raw).unwrap_or_default();
    let clips: Vec<Clip> = list.into_iter().filter_map(|v| serde_json::from_value(v).ok()).filter(|c: &Clip| !matches!(&c.what, What::Picture { file, .. } if !dir.join(file).exists())).collect();
    let next = clips.iter().map(|c| c.id).max().unwrap_or(0) + 1;
    History { dir: dir.into(), clips, next, saver: None }
  }

  pub fn save(&mut self) {
    if self.saver.is_none() {
      let ((tx, rx), dir) = (channel::<Vec<Clip>>(), self.dir.clone());
      let work = move || {
        while let Ok(first) = rx.recv() {
          write(&dir, &rx.try_iter().last().unwrap_or(first));
        }
      };
      self.saver = std::thread::Builder::new().name("clips".into()).spawn(work).ok().map(|t| (tx, t));
    }
    match &self.saver {
      Some((tx, _)) => _ = tx.send(self.clips.clone()),
      None => write(&self.dir, &self.clips),
    }
  }

  pub fn flush(&mut self) {
    self.save();
    if let Some((tx, t)) = self.saver.take() {
      drop(tx);
      let _ = t.join();
    }
  }

  pub fn path(&self, file: &str) -> PathBuf {
    self.dir.join(file)
  }

  pub fn new_id(&mut self) -> u64 {
    self.next += 1;
    self.next - 1
  }

  pub fn add(&mut self, id: u64, at: i64, from: String, what: What) {
    let same = self.clips.iter().position(|c| match (&c.what, &what) {
      (What::Text { text: a }, What::Text { text: b }) => a == b,
      (What::Files { files: a }, What::Files { files: b }) => a == b,
      _ => false,
    });
    let old = same.map(|i| self.clips.remove(i));
    let kept = old.as_ref().is_some_and(|c| c.kept);
    let from = if from.is_empty() { old.map(|c| c.from).unwrap_or_default() } else { from };
    self.clips.insert(0, Clip { id, at, kept, from, what });
    let mut n = 0;
    let dir = self.dir.clone();
    self.clips.retain(|c| {
      n += !c.kept as usize;
      let stay = c.kept || n <= KEEP;
      if !stay {
        forget(&dir, c);
      }
      stay
    });
  }

  pub fn remove(&mut self, id: u64) {
    if let Some(i) = self.clips.iter().position(|c| c.id == id) {
      forget(&self.dir, &self.clips.remove(i));
    }
  }

  pub fn clear(&mut self) {
    let dir = self.dir.clone();
    self.clips.retain(|c| {
      if !c.kept {
        forget(&dir, c);
      }
      c.kept
    });
  }
}

fn forget(dir: &Path, c: &Clip) {
  if let What::Picture { file, .. } = &c.what {
    let _ = std::fs::remove_file(dir.join(file));
  }
}

struct Open;

impl Open {
  fn new(w: HWND) -> Option<Open> {
    for i in 0..8 {
      if unsafe { OpenClipboard(Some(w)) }.is_ok() {
        return Some(Open);
      }
      std::thread::sleep(std::time::Duration::from_millis(5 << i.min(4)));
    }
    None
  }
}

impl Drop for Open {
  fn drop(&mut self) {
    let _ = unsafe { CloseClipboard() };
  }
}

fn bytes(format: u32) -> Option<Vec<u8>> {
  unsafe {
    let h = HGLOBAL(GetClipboardData(format).ok()?.0);
    let n = GlobalSize(h);
    let p = GlobalLock(h) as *const u8;
    if p.is_null() || n > BIGGEST {
      return None;
    }
    let out = std::slice::from_raw_parts(p, n).to_vec();
    let _ = GlobalUnlock(h);
    Some(out)
  }
}

fn private() -> bool {
  unsafe {
    let has = |n| IsClipboardFormatAvailable(RegisterClipboardFormatW(n)).is_ok();
    if has(w!("ExcludeClipboardContentFromMonitorProcessing")) || has(w!("Clipboard Viewer Ignore")) {
      return true;
    }
    [w!("CanIncludeInClipboardHistory"), w!("CanUploadToCloudClipboard")].into_iter().take(1).any(|n| bytes(RegisterClipboardFormatW(n)).is_some_and(|b| b.iter().take(4).all(|v| *v == 0)))
  }
}

pub enum Got {
  Text(String),
  Files(Vec<String>),
  Picture(Image),
}

pub fn read(w: HWND) -> Option<(Got, String)> {
  look(w, false)
}

fn look(w: HWND, record: bool) -> Option<(Got, String)> {
  let _open = Open::new(w)?;
  if record && private() {
    return None;
  }
  let from = unsafe { GetClipboardOwner() }.map(|o| wins::exe_of(wins::process_of(o))).unwrap_or_default();
  let from = Path::new(&from).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
  unsafe {
    if IsClipboardFormatAvailable(CF_HDROP).is_ok() {
      let files = dropped(HDROP(GetClipboardData(CF_HDROP).ok()?.0));
      return (!files.is_empty()).then_some((Got::Files(files), from));
    }
    if IsClipboardFormatAvailable(CF_UNICODETEXT).is_ok() {
      let b = bytes(CF_UNICODETEXT)?;
      let u: Vec<u16> = b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
      let t = text(&u);
      return (!t.trim().is_empty() && t.len() < 1 << 20).then_some((Got::Text(t), from));
    }
    let png = RegisterClipboardFormatW(w!("PNG"));
    if IsClipboardFormatAvailable(png).is_ok() {
      if let Some(i) = bytes(png).and_then(|b| pictures::from_bytes(&b, u32::MAX).ok()) {
        return Some((Got::Picture(i), from));
      }
    }
    if IsClipboardFormatAvailable(CF_DIB).is_ok() {
      let i = pictures::from_bytes(&with_file_header(&bytes(CF_DIB)?)?, u32::MAX).ok()?;
      return Some((Got::Picture(i), from));
    }
  }
  None
}

fn has(format: u32) -> bool {
  unsafe { IsClipboardFormatAvailable(format) }.is_ok()
}

pub fn has_files() -> bool {
  has(CF_HDROP)
}

pub fn has_text() -> bool {
  has(CF_UNICODETEXT)
}

pub fn has_picture() -> bool {
  has(CF_DIB) || has(unsafe { RegisterClipboardFormatW(w!("PNG")) })
}

pub enum Copied {
  Text(String),
  Png(Vec<u8>),
  Picture(Image),
}

pub fn copied() -> Option<Copied> {
  let _open = Open::new(HWND::default())?;
  if has_text() {
    let u: Vec<u16> = bytes(CF_UNICODETEXT)?.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
    return Some(text(&u)).filter(|t| !t.is_empty()).map(Copied::Text);
  }
  let png = bytes(unsafe { RegisterClipboardFormatW(w!("PNG")) }).filter(|b| b.starts_with(b"\x89PNG"));
  png.map(Copied::Png).or_else(|| pictures::from_bytes(&with_file_header(&bytes(CF_DIB)?)?, u32::MAX).ok().map(Copied::Picture))
}

fn with_file_header(dib: &[u8]) -> Option<Vec<u8>> {
  let word = |i: usize| dib.get(i..i + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]));
  let (head, bits, how, used) = (word(0)?, word(12)? >> 16, word(16)?, word(32)?);
  let colours = if used > 0 { used } else if bits <= 8 { 1 << bits } else { 0 };
  let masks = if how == 3 && head == 40 { 12 } else { 0 };
  let start = 14u32.checked_add(head)?.checked_add(masks)?.checked_add(colours.min(256) * 4)?;
  let mut out = Vec::with_capacity(dib.len() + 14);
  out.extend_from_slice(b"BM");
  out.extend_from_slice(&(dib.len() as u32 + 14).to_le_bytes());
  out.extend_from_slice(&[0; 4]);
  out.extend_from_slice(&start.to_le_bytes());
  out.extend_from_slice(dib);
  Some(out)
}

pub fn is_ours(from: &str) -> bool {
  std::env::current_exe().is_ok_and(|e| e.file_stem().is_some_and(|s| s.to_string_lossy().eq_ignore_ascii_case(from)))
}

pub fn take(dir: &Path) -> Option<(What, String)> {
  let (got, from) = look(HWND::default(), true)?;
  let what = match got {
    Got::Text(text) => What::Text { text },
    Got::Files(files) => What::Files { files },
    Got::Picture(_) if is_ours(&from) => return None,
    Got::Picture(i) => {
      let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
      let file = format!("{ms}.png");
      std::fs::create_dir_all(dir).ok()?;
      super::pictures::save_png(&dir.join(&file), &i).ok()?;
      What::Picture { file, w: i.w, h: i.h }
    }
  };
  Some((what, from))
}

pub fn dropped(h: HDROP) -> Vec<String> {
  unsafe {
    (0..DragQueryFileW(h, u32::MAX, None))
      .map(|i| {
        let mut buf = vec![0u16; DragQueryFileW(h, i, None) as usize + 1];
        DragQueryFileW(h, i, Some(&mut buf));
        text(&buf)
      })
      .filter(|s| !s.is_empty())
      .collect()
  }
}

fn global(b: &[u8]) -> Option<HGLOBAL> {
  unsafe {
    let h = GlobalAlloc(GMEM_MOVEABLE, b.len().max(1)).ok()?;
    let p = GlobalLock(h) as *mut u8;
    if p.is_null() {
      let _ = GlobalFree(Some(h));
      return None;
    }
    std::ptr::copy_nonoverlapping(b.as_ptr(), p, b.len());
    let _ = GlobalUnlock(h);
    Some(h)
  }
}

pub fn file_list(files: &[String]) -> Vec<u8> {
  let head = DROPFILES { pFiles: size_of::<DROPFILES>() as u32, pt: POINT::default(), fNC: false.into(), fWide: true.into() };
  let mut out = unsafe { std::slice::from_raw_parts(&head as *const _ as *const u8, size_of::<DROPFILES>()) }.to_vec();
  for f in files {
    wide(f).iter().for_each(|u| out.extend_from_slice(&u.to_le_bytes()));
  }
  out.extend_from_slice(&[0, 0]);
  out
}

fn give(format: u32, b: &[u8]) -> bool {
  let Some(h) = global(b) else { return false };
  if unsafe { SetClipboardData(format, Some(HANDLE(h.0))) }.is_ok() {
    return true;
  }
  let _ = unsafe { GlobalFree(Some(h)) };
  false
}

pub fn write_text(w: HWND, s: &str) -> bool {
  let Some(_open) = Open::new(w) else { return false };
  let _ = unsafe { EmptyClipboard() };
  let b: Vec<u8> = wide(s).iter().flat_map(|u| u.to_le_bytes()).collect();
  give(CF_UNICODETEXT, &b)
}

pub fn write_files(w: HWND, files: &[String]) -> bool {
  let Some(_open) = Open::new(w) else { return false };
  let _ = unsafe { EmptyClipboard() };
  give(CF_HDROP, &file_list(files))
}

pub fn write_moving(w: HWND, files: &[String], cut: bool) -> bool {
  let Some(_open) = Open::new(w) else { return false };
  let _ = unsafe { EmptyClipboard() };
  let how: u32 = if cut { 2 } else { 5 };
  give(CF_HDROP, &file_list(files)) && give(unsafe { RegisterClipboardFormatW(EFFECT) }, &how.to_le_bytes())
}

pub fn read_moving(w: HWND) -> Option<(Vec<String>, bool)> {
  let _open = Open::new(w)?;
  let files = dropped(HDROP(unsafe { GetClipboardData(CF_HDROP) }.ok()?.0));
  let cut = bytes(unsafe { RegisterClipboardFormatW(EFFECT) }).is_some_and(|b| b.first().is_some_and(|v| v & 2 != 0));
  (!files.is_empty()).then_some((files, cut))
}

pub fn empty(w: HWND) {
  let Some(_open) = Open::new(w) else { return };
  let _ = unsafe { EmptyClipboard() };
}

pub fn write_picture(w: HWND, path: &Path) -> bool {
  let Ok(i) = pictures::from_file(&path.to_string_lossy(), u32::MAX) else { return false };
  let Some(_open) = Open::new(w) else { return false };
  let _ = unsafe { EmptyClipboard() };
  let mut dib = vec![];
  for v in [40, i.w, i.h, 1 | 32 << 16, 0, i.w * i.h * 4, 0, 0, 0, 0] {
    dib.extend_from_slice(&u32::to_le_bytes(v));
  }
  for row in i.bgra.chunks_exact(i.w as usize * 4).rev() {
    dib.extend_from_slice(row);
  }
  let png = std::fs::read(path).ok().is_some_and(|b| give(unsafe { RegisterClipboardFormatW(pcw(&wide("PNG"))) }, &b));
  give(CF_DIB, &dib) || png
}

fn key(k: VIRTUAL_KEY, up: bool) -> INPUT {
  INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: k, dwFlags: if up { KEYEVENTF_KEYUP } else { Default::default() }, dwExtraInfo: crate::keys::OURS, ..Default::default() } } }
}

fn let_go(keys: &[VIRTUAL_KEY]) -> Vec<INPUT> {
  keys.iter().filter(|k| unsafe { GetAsyncKeyState(k.0 as i32) } < 0).map(|k| key(*k, true)).collect()
}

pub fn type_out(text: &str) {
  let letter = |c: u16, up: bool| INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wScan: c, dwFlags: if up { KEYEVENTF_UNICODE | KEYEVENTF_KEYUP } else { KEYEVENTF_UNICODE }, dwExtraInfo: crate::keys::OURS, ..Default::default() } } };
  let mut keys = let_go(&[VK_LWIN, VK_RWIN, VK_SHIFT, VK_LMENU, VK_RMENU, VK_LCONTROL, VK_RCONTROL]);
  keys.extend(text.encode_utf16().flat_map(|c| [letter(c, false), letter(c, true)]));
  unsafe { SendInput(&keys, size_of::<INPUT>() as i32) };
}

pub fn paste() {
  let mut keys = let_go(&[VK_LWIN, VK_RWIN, VK_SHIFT, VK_MENU]);
  keys.extend([key(VK_CONTROL, false), key(VK_V, false), key(VK_V, true), key(VK_CONTROL, true)]);
  unsafe { SendInput(&keys, size_of::<INPUT>() as i32) };
}

#[cfg(test)]
mod tests {
  use super::*;

  fn t(s: &str) -> What {
    What::Text { text: s.into() }
  }

  #[test]
  fn copying_again_moves_to_the_front_and_keeps_the_pin() {
    let dir = tempfile::tempdir().unwrap();
    let mut h = History::load(dir.path());
    h.add(1, 1, String::new(), t("a"));
    h.clips[0].kept = true;
    h.add(2, 2, String::new(), t("b"));
    h.add(3, 3, String::new(), t("a"));
    assert_eq!(h.clips.iter().map(|c| (c.id, c.kept)).collect::<Vec<_>>(), [(3, true), (2, false)]);
    h.flush();
    assert_eq!(History::load(dir.path()).clips, h.clips);
    h.save();
    h.clear();
    h.save();
    h.flush();
    assert_eq!(History::load(dir.path()).clips.iter().map(|c| c.id).collect::<Vec<_>>(), [3]);
  }

  #[test]
  fn a_clip_that_luna_copies_again_keeps_where_it_came_from() {
    let me = std::env::current_exe().unwrap();
    assert!(is_ours(&me.file_stem().unwrap().to_string_lossy().to_uppercase()) && !is_ours("chrome") && !is_ours(""));
    let dir = tempfile::tempdir().unwrap();
    let mut h = History::load(dir.path());
    h.add(1, 1, "chrome".into(), t("a"));
    h.add(2, 2, String::new(), t("a"));
    assert_eq!((h.clips.len(), h.clips[0].id, h.clips[0].from.as_str()), (1, 2, "chrome"));
  }

  #[test]
  fn old_ones_go_and_kept_ones_stay() {
    let dir = tempfile::tempdir().unwrap();
    let mut h = History::load(dir.path());
    h.add(1, 0, String::new(), t("kept"));
    h.clips[0].kept = true;
    std::fs::write(dir.path().join("p.png"), "x").unwrap();
    h.add(2, 0, String::new(), What::Picture { file: "p.png".into(), w: 1, h: 1 });
    for i in 0..KEEP as u64 {
      h.add(10 + i, 0, String::new(), t(&format!("n{i}")));
    }
    assert_eq!(h.clips.len(), KEEP + 1);
    assert!(h.clips.last().unwrap().kept && !dir.path().join("p.png").exists());
    h.clear();
    assert_eq!(h.clips.len(), 1);
  }

  #[test]
  fn a_damaged_list_keeps_what_can_be_read() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("clips.json"), r#"[{"id":1,"at":0,"kind":"text","text":"ok"},{"id":"x"},{"id":3,"at":0,"kind":"picture","file":"gone.png","w":1,"h":1}]"#).unwrap();
    assert_eq!(History::load(dir.path()).clips.len(), 1);
    std::fs::write(dir.path().join("clips.json"), "[{").unwrap();
    assert!(History::load(dir.path()).clips.is_empty());
  }

  #[test]
  fn knows_links_colours_and_filters() {
    let c = |s: &str| Clip { id: 1, at: 0, kept: false, from: "chrome".into(), what: t(s) };
    assert_eq!((c("#ff8000").colour(), c("#f80").colour(), c("#zz").colour()), (Some(0xff8000), Some(0xff8800), None));
    assert!(c("Hello").matches("hel", 0) && c("Hello").matches("CHROME", 2) && !c("Hello").matches("", 1));
  }

  #[test]
  fn bitmaps_from_the_clipboard_can_be_read() {
    crate::sys::com_worker();
    let mut dib = vec![];
    for v in [40u32, 2, 1, 1 | 32 << 16, 0, 8, 0, 0, 0, 0] {
      dib.extend_from_slice(&v.to_le_bytes());
    }
    dib.extend_from_slice(&[1, 2, 3, 0, 4, 5, 6, 0]);
    let i = pictures::from_bytes(&with_file_header(&dib).unwrap(), 100).unwrap();
    assert_eq!((i.w, i.h), (2, 1));
    assert!(with_file_header(&[1, 2, 3]).is_none());
  }
}
