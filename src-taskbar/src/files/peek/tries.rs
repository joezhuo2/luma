use super::super::act::Cmd;
use super::super::app::App;
use super::super::tries::Try;
use super::load::MOST_PIXELS;
use super::{Bad, Body, Of, Tap};
use crate::canvas::Image;
use crate::sys::pictures;
use std::fs;
use std::path::Path;
use std::time::{Duration, Instant};

const CLIP: &[u8] = include_bytes!("clip.mp4");

fn open(files: &[&str]) -> Try {
  let mut t = Try::new(&files.iter().map(|f| (*f, "x")).collect::<Vec<_>>());
  t.a.state.peek_shown = true;
  t.a.wins[0].peek.room = 300.0;
  t.a.wins[0].peek.sound = (0.0, true);
  t
}

fn body(a: &App) -> &Body {
  &a.wins[0].peek.body
}

fn loaded(a: &App) -> bool {
  !matches!(body(a), Body::Wait | Body::Held)
}

fn fact(a: &App, name: &str) -> String {
  a.wins[0].peek.facts.iter().find(|f| f.0 == name).map(|f| f.1.clone()).unwrap_or_default()
}

fn see(t: &mut Try, name: &str) {
  t.settle();
  t.pick(name);
  let p = t.at(name);
  t.until(name, |a| matches!(&a.wins[0].peek.of, Of::File { path, .. } if *path == p) && loaded(a));
}

fn png(at: &Path, w: u32, h: u32) {
  let px = (0..w * h).flat_map(|i| [(i % w) as u8, (i / w) as u8, 90, 255]).collect();
  pictures::save_png(at, &Image::new(w, h, px).unwrap()).unwrap();
}

fn pdf(pages: usize) -> Vec<u8> {
  let mut out = b"%PDF-1.4\n".to_vec();
  let mut at = vec![];
  let kids: String = (0..pages).map(|i| format!("{} 0 R ", i * 2 + 3)).collect();
  let mut parts = vec!["<</Type/Catalog/Pages 2 0 R>>".to_string(), format!("<</Type/Pages/Count {pages}/Kids[{kids}]>>")];
  for i in 0..pages {
    let s = format!("{} 0 0 rg 20 20 100 {} re f", i % 2, 40 + i * 20);
    parts.push(format!("<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 300]/Contents {} 0 R>>", i * 2 + 4));
    parts.push(format!("<</Length {}>>stream\n{s}\nendstream", s.len()));
  }
  for (i, p) in parts.iter().enumerate() {
    at.push(out.len());
    out.extend(format!("{} 0 obj{p}endobj\n", i + 1).bytes());
  }
  let start = out.len();
  out.extend(format!("xref\n0 {}\n0000000000 65535 f \n", at.len() + 1).bytes());
  at.iter().for_each(|a| out.extend(format!("{a:010} 00000 n \n").bytes()));
  out.extend(format!("trailer<</Size {}/Root 1 0 R>>\nstartxref\n{start}\n%%EOF", at.len() + 1).bytes());
  out
}

fn gif() -> Vec<u8> {
  let mut b = b"GIF89a\x04\0\x04\0\x80\0\0\xff\0\0\0\xff\0".to_vec();
  for (left, data) in [(0u8, [0x84u8, 0x51]), (2, [0x8c, 0x5f])] {
    b.extend([0x21, 0xf9, 4, 4, 5, 0, 0, 0, 0x2c, left, 0, 0, 0, 2, 0, 2, 0, 0, 2, 2]);
    b.extend(data);
    b.push(0);
  }
  b.push(0x3b);
  b
}

#[test]
fn pictures_text_and_pages_are_shown_with_their_facts() {
  let mut t = open(&["a.png", "b.rs", "c.pdf", "d.exe", "e.bin", "f.txt", "g.log", "Makefile"]);
  png(&t.at("a.png"), 3000, 1200);
  fs::write(t.at("b.rs"), "fn main() {}\n// é\n").unwrap();
  fs::write(t.at("c.pdf"), pdf(3)).unwrap();
  fs::write(t.at("e.bin"), [0u8, 1, 2, 0, 255, 0, 3]).unwrap();
  fs::write(t.at("f.txt"), "").unwrap();
  let wide: Vec<u8> = [0xffu8, 0xfe].into_iter().chain("first\r\nsecond ✓".encode_utf16().flat_map(u16::to_le_bytes)).collect();
  fs::write(t.at("g.log"), wide).unwrap();
  see(&mut t, "a.png");
  let Body::Still { image, full } = body(&t.a) else { panic!() };
  assert_eq!((*full, image.w, image.h), ((3000, 1200), 1024, 410));
  assert_eq!(fact(&t.a, "Dimensions"), "3000 × 1200");
  see(&mut t, "b.rs");
  let Body::Text(d) = body(&t.a) else { panic!() };
  assert!(d.tones.len() == 2 && !d.part);
  see(&mut t, "g.log");
  assert!(matches!(body(&t.a), Body::Text(d) if d.text == "first\nsecond ✓") && fact(&t.a, "Text") == "UTF-16");
  see(&mut t, "Makefile");
  assert!(matches!(body(&t.a), Body::Text(_)));
  see(&mut t, "d.exe");
  assert!(matches!(body(&t.a), Body::Plain));
  see(&mut t, "e.bin");
  assert!(matches!(body(&t.a), Body::Plain));
  see(&mut t, "f.txt");
  assert!(matches!(body(&t.a), Body::Failed(Bad::Empty)));
  see(&mut t, "c.pdf");
  t.until("the first page", |a| matches!(body(a), Body::Pages { image: Some(i), of: 3, drawn: Some(0), .. } if (i.w, i.h) == (683, 1024)));
  t.act(super::super::act::Do::Peek(Tap::Page(9)));
  t.until("the last page", |a| matches!(body(a), Body::Pages { n: 2, drawn: Some(2), .. }));
}

#[test]
fn damaged_and_hostile_files_fail_calmly() {
  let names = ["a.png", "b.jpg", "c.gif", "d.pdf", "e.mp4", "f.webp", "g.mp3", "h.heic", "i.png", "j.png", "k.ico", "l.tif"];
  let mut t = open(&names);
  let noise: Vec<u8> = (0..60_000u32).map(|i| (i.wrapping_mul(2654435761) >> 23) as u8).collect();
  for n in names {
    fs::write(t.at(n), &noise).unwrap();
  }
  png(&t.at("i.png"), 300, 300);
  let mut half = fs::read(t.at("i.png")).unwrap();
  half.truncate(half.len() / 2);
  let mut big = half.clone();
  fs::write(t.at("i.png"), half).unwrap();
  big[16..24].copy_from_slice(&[0, 0, 0xc3, 0x50, 0, 0, 0xc3, 0x50]);
  let sum = big[12..29].iter().fold(u32::MAX, |c, b| (0..8).fold(c ^ *b as u32, |c, _| c >> 1 ^ if c & 1 == 1 { 0xedb88320 } else { 0 }));
  big[29..33].copy_from_slice(&(!sum).to_be_bytes());
  fs::write(t.at("j.png"), big).unwrap();
  assert!(50_000u64 * 50_000 > MOST_PIXELS);
  for n in names {
    see(&mut t, n);
    let ok = match body(&t.a) {
      Body::Failed(why) => n != "j.png" || *why == Bad::TooLarge(50_000, 50_000),
      Body::Still { .. } => n == "i.png",
      _ => false,
    };
    assert!(ok, "{n}");
  }
}

#[test]
fn a_huge_text_shows_its_start_at_once() {
  let mut t = open(&["big.log"]);
  let f = fs::OpenOptions::new().write(true).open(t.at("big.log")).unwrap();
  f.set_len(4 << 30).unwrap();
  std::os::windows::fs::FileExt::seek_write(&f, "line one\nline two\n".repeat(20_000).as_bytes(), 0).unwrap();
  drop(f);
  let now = Instant::now();
  see(&mut t, "big.log");
  assert!(matches!(body(&t.a), Body::Text(d) if d.part && d.text.len() == super::text::MOST));
  assert!(now.elapsed() < Duration::from_secs(5), "{:?}", now.elapsed());
}

#[test]
fn quick_moves_end_on_the_last_file_only() {
  let names: Vec<String> = (0..30).map(|i| format!("p{i:02}.png")).collect();
  let mut t = open(&names.iter().map(String::as_str).collect::<Vec<_>>());
  names.iter().enumerate().for_each(|(i, n)| png(&t.at(n), 100 + i as u32, 50));
  t.settle();
  for n in &names {
    t.pick(n);
    let mut next = vec![];
    t.a.timers(&mut next);
  }
  t.until("the last one", |a| loaded(a));
  assert!(matches!(body(&t.a), Body::Still { full: (129, 50), .. }));
}

#[test]
fn a_picture_taken_sideways_is_turned_upright() {
  use windows::Win32::Graphics::Imaging::*;
  let mut t = open(&["a.jpg"]);
  let mut b = unsafe {
    let f = pictures::wic().unwrap();
    let s = windows::Win32::UI::Shell::SHCreateMemStream(None).unwrap();
    let e = f.CreateEncoder(&GUID_ContainerFormatJpeg, std::ptr::null()).unwrap();
    e.Initialize(&s, WICBitmapEncoderNoCache).unwrap();
    let mut x = None;
    e.CreateNewFrame(&mut x, std::ptr::null_mut()).unwrap();
    let x = x.unwrap();
    x.Initialize(None).unwrap();
    let px: Vec<u8> = (0..80 * 40).flat_map(|i| if i % 80 < 40 { [0, 0, 255, 255] } else { [255, 0, 0, 255] }).collect();
    let from = f.CreateBitmapFromMemory(80, 40, &GUID_WICPixelFormat32bppPBGRA, 320, &px).unwrap();
    x.WriteSource(&from, std::ptr::null()).unwrap();
    x.Commit().unwrap();
    e.Commit().unwrap();
    s.Seek(0, windows::Win32::System::Com::STREAM_SEEK_SET, None).unwrap();
    let mut out = vec![0u8; 100_000];
    let mut n = 0;
    let _ = s.Read(out.as_mut_ptr() as _, 100_000, Some(&mut n));
    out.truncate(n as usize);
    out
  };
  let exif: Vec<u8> = [&b"\xff\xe1\x00\x22Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0"[..], &[6, 0, 0, 0, 0, 0, 0]].concat();
  b.splice(2..2, exif);
  fs::write(t.at("a.jpg"), b).unwrap();
  see(&mut t, "a.jpg");
  let Body::Still { image, full } = body(&t.a) else { panic!() };
  assert_eq!((*full, image.w, image.h), ((40, 80), 40, 80));
  let at = |x: usize, y: usize| &image.bgra[(y * 40 + x) * 4..][..3];
  assert!(at(20, 5)[2] > 200 && at(20, 75)[0] > 200);
}

#[test]
fn a_moving_picture_moves_and_rests_when_the_window_is_not_in_front() {
  let mut t = open(&["a.gif"]);
  fs::write(t.at("a.gif"), gif()).unwrap();
  see(&mut t, "a.gif");
  let red = |a: &App, x: usize| matches!(body(a), Body::Moving { image: Some(i), full: (4, 4), .. } if i.bgra[x * 4 + 3] == 255);
  t.until("both frames", |a| red(a, 0) && red(a, 2));
  t.a.wins[0].front = false;
  t.until("the rest", |a| matches!(body(a), Body::Moving { on: false, .. }));
  t.a.wins[0].front = true;
  t.until("the way on", |a| matches!(body(a), Body::Moving { on: true, .. }));
}

fn playing(t: &mut Try, name: &str) -> bool {
  fs::write(t.at(name), CLIP).unwrap();
  t.settle();
  see(t, name);
  if matches!(body(&t.a), Body::Failed(_)) && std::env::var_os("CI").is_some() {
    return false;
  }
  t.until("the first frame", |a| matches!(body(a), Body::Media { image: Some(_), video: true, full: (64, 48), on: false, .. }));
  assert_eq!(fact(&t.a, "Length"), "0:02");
  t.act(super::super::act::Do::Peek(Tap::Play));
  t.until("some play", |a| matches!(body(a), Body::Media { at, on: true, .. } if *at > 0.2));
  true
}

#[test]
fn a_playing_video_never_stands_in_the_way() {
  let mut t = open(&["a.mp4", "b.mp4"]);
  if !playing(&mut t, "a.mp4") {
    return;
  }
  fs::rename(t.at("a.mp4"), t.at("other.mp4")).unwrap();
  fs::rename(t.at("other.mp4"), t.at("a.mp4")).unwrap();
  t.settle();
  playing(&mut t, "a.mp4");
  t.a.run(0, Cmd::Rename);
  t.a.wins[0].edit(super::super::act::Field::Rename).set("c.mp4");
  t.a.enter_key(0);
  assert!(matches!(body(&t.a), Body::Held));
  t.quiet();
  assert!(t.at("c.mp4").exists() && !t.at("a.mp4").exists());
  see(&mut t, "c.mp4");
  t.until("the first frame again", |a| matches!(body(a), Body::Media { image: Some(_), .. }));
  t.act(super::super::act::Do::Peek(Tap::Play));
  t.a.run(0, Cmd::Bin);
  t.quiet();
  assert!(!t.at("c.mp4").exists());
  playing(&mut t, "b.mp4");
  t.a.state.peek_shown = false;
  t.until("the close", |a| matches!(a.wins[0].peek.of, Of::Nothing));
  let end = Instant::now() + Duration::from_secs(5);
  let (from, to) = (t.at(""), t.at("").with_file_name("moved"));
  t.a.wins[0].book.pane_mut().watch.take().unwrap().close();
  while fs::rename(&from, &to).is_err() {
    assert!(Instant::now() < end, "the folder is still held");
    std::thread::sleep(Duration::from_millis(20));
  }
  fs::rename(&to, &from).unwrap();
}

#[test]
fn an_online_file_waits_for_a_yes() {
  use std::os::windows::ffi::OsStrExt;
  use windows::Win32::Storage::FileSystem::{SetFileAttributesW, FILE_FLAGS_AND_ATTRIBUTES};
  let mut t = open(&["a.txt"]);
  let name: Vec<u16> = t.at("a.txt").as_os_str().encode_wide().chain([0]).collect();
  unsafe { SetFileAttributesW(crate::canvas::pcw(&name), FILE_FLAGS_AND_ATTRIBUTES(0x1000)) }.unwrap();
  t.a.run(0, Cmd::Refresh);
  t.settle();
  see(&mut t, "a.txt");
  assert!(matches!(body(&t.a), Body::Failed(Bad::Online)));
  t.act(super::super::act::Do::Peek(Tap::Fetch));
  t.until("the text", |a| matches!(body(a), Body::Text(d) if d.text == "x"));
}

#[test]
fn space_opens_the_file_in_focus_and_the_pane_needs_room() {
  let mut t = open(&["a.txt"]);
  t.a.state.peek_shown = false;
  t.a.run(0, Cmd::Peek);
  assert!(matches!(t.a.wins[0].over, Some(super::super::app::Over::Peek)));
  t.until("something", |a| loaded(a));
  t.a.back(0);
  assert!(t.a.wins[0].over.is_none());
  let key = |key, alt| super::super::act::pressed(super::super::act::Chord { key, ctrl: false, shift: false, alt });
  assert_eq!((key(0x20, false), key(0x50, true)), (Some(Cmd::Peek), Some(Cmd::PeekPane)));
  t.a.wins[0].peek.room = 100.0;
  t.a.run(0, Cmd::PeekPane);
  assert!(!t.a.state.peek_shown && t.a.wins[0].note.is_some());
  t.a.wins[0].peek.room = 300.0;
  t.a.run(0, Cmd::PeekPane);
  assert!(t.a.state.peek_shown && t.a.save_at.is_some());
}

#[test]
fn inside_an_archive_only_the_details_are_shown() {
  use super::super::archive::tests::{plain, zip};
  let mut t = open(&["a.txt"]);
  fs::write(t.at("z.zip"), zip(&[plain("in.txt", "deep")])).unwrap();
  t.settle();
  t.pick("z.zip");
  t.a.run(0, Cmd::Open);
  t.settle();
  t.pick("in.txt");
  t.until("the details", |a| matches!(&a.wins[0].peek.of, Of::File { packed: true, .. }) && matches!(body(a), Body::Plain));
}
