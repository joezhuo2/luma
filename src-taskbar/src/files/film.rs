use crate::act::{Act, Field, Panel, Tab};
use crate::app::App;
use crate::canvas::{Gpu, Image};
use super::act::{Cmd, Do, Field as Typing};
use super::app::{App as Files, Win};
use super::drives::{Drive, Kind as DriveKind, Known};
use super::icons::Icons;
use super::sheet::Sheet;
use super::work::{Msg, Post};
use crate::geom::{rect, Rect};
use crate::lens::Scene;
use crate::looks::demo;
use crate::pane::{Pane, Tip};
use crate::sys::{self, pictures, windows as win};
use crate::theme::{hex, Theme};
use crate::ui::Hit;
use serde_json::json;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::rc::Rc;
use std::sync::mpsc::{channel, Receiver};
use std::time::{Duration, Instant, SystemTime};
use windows::Win32::Foundation::{HWND, RECT};

const WIDE: f32 = 1400.0;
const TALL: f32 = 880.0;
const K: f32 = 2.0;
const DT: f32 = 1.0 / 60.0;
const HOME: &str = "C:\\Home";
const FRAME: Rect = Rect { x: 100.0, y: 30.0, w: 1200.0, h: 776.0 };

fn smoke(w: usize, h: usize) -> Vec<u8> {
  let mut px = vec![255u8; w * h * 4];
  for y in 0..h {
    for x in 0..w {
      let (u, v) = (x as f32 / h as f32, y as f32 / h as f32);
      let bend = (u * 2.1 + (v * 2.6).sin() * 0.7).sin() + (v * 3.3 - u * 1.2 + (u * 1.7).cos()).sin() * 0.7;
      let ribbon = |at: f32, wide: f32| (-((bend - at) / wide).powi(2)).exp();
      let soft = ribbon(0.55, 0.5) * 0.2 + ribbon(-0.7, 0.32) * 0.13 + ribbon(0.62, 0.05) * 0.2 + ribbon(-0.35, 0.03) * 0.13;
      let grain = ((x * 7919 + y * 104_729) % 97) as f32 / 97.0 / 255.0;
      let c = |k: f32| ((0.028 + soft * k + grain).clamp(0.0, 1.0) * 255.0) as u8;
      let i = (y * w + x) * 4;
      (px[i], px[i + 1], px[i + 2]) = (c(1.06), c(0.98), c(0.95));
    }
  }
  px
}

fn view(w: u32, h: u32, n: usize) -> Image {
  let (low, high, hill) = [([246.0, 190.0, 140.0], [72.0, 96.0, 168.0], [36.0, 44.0, 78.0]), ([250.0, 214.0, 170.0], [120.0, 170.0, 206.0], [38.0, 84.0, 82.0]), ([232.0, 120.0, 110.0], [48.0, 36.0, 92.0], [28.0, 20.0, 48.0]), ([214.0, 232.0, 240.0], [104.0, 156.0, 206.0], [52.0, 92.0, 124.0])][n % 4];
  let mut px = Vec::with_capacity((w * h * 4) as usize);
  for y in 0..h {
    for x in 0..w {
      let (u, v) = (x as f32 / w as f32, y as f32 / h as f32);
      let sun = (-((u - 0.3 - n as f32 * 0.09).powi(2) * 2.2 + (v - 0.5).powi(2)) * 60.0).exp();
      let mut c = [0, 1, 2].map(|i: usize| high[i] + (low[i] - high[i]) * (v * 1.5).min(1.0) + 90.0 * sun);
      for layer in 0..4 {
        let l = layer as f32;
        let top = 0.56 + l * 0.1 - 0.07 * (u * (5.0 + l * 2.0) + n as f32 * 1.7 + l * 2.3).sin() - 0.03 * (u * (17.0 + l * 5.0) + l).sin();
        let edge = ((v - top) * h as f32).clamp(0.0, 1.0);
        let haze = 0.62 - l * 0.2;
        c = [0, 1, 2].map(|i| c[i] + (hill[i] + (low[i] - hill[i]) * haze.max(0.0) - c[i]) * edge);
      }
      px.extend([c[2].min(255.0) as u8, c[1].min(255.0) as u8, c[0].min(255.0) as u8, 255]);
    }
  }
  Image::new(w, h, px).unwrap()
}

fn pointer() -> Image {
  let shape = [(4.0, 2.0), (19.0, 13.5), (12.3, 14.3), (16.0, 22.0), (13.0, 23.3), (9.4, 15.7), (4.0, 20.0)];
  let (n, zoom) = (56u32, 2.0);
  let far = |x: f32, y: f32| {
    let (mut inside, mut near) = (false, f32::MAX);
    for i in 0..shape.len() {
      let ((ax, ay), (bx, by)): ((f32, f32), (f32, f32)) = (shape[i], shape[(i + 1) % shape.len()]);
      if (ay > y) != (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax {
        inside = !inside;
      }
      let t = (((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax).powi(2) + (by - ay).powi(2))).clamp(0.0, 1.0);
      near = near.min((x - ax - t * (bx - ax)).hypot(y - ay - t * (by - ay)));
    }
    if inside { -near } else { near }
  };
  let px = (0..n * n).flat_map(|i| {
    let d = far(((i % n) as f32 + 0.5) / zoom, ((i / n) as f32 + 0.5) / zoom);
    let (solid, white) = ((0.5 - (d - 0.8) * zoom).clamp(0.0, 1.0), (0.5 - (d + 0.6) * zoom).clamp(0.0, 1.0));
    let ink = ((17.0 + 238.0 * white) * solid) as u8;
    [ink, ink, ink, (255.0 * solid) as u8]
  });
  Image::new(n, n, px.collect()).unwrap()
}

fn page(title: &str, lines: &[&str]) -> String {
  let mut text = format!("BT /F1 26 Tf 64 700 Td ({title}) Tj ET\n");
  for (i, l) in lines.iter().enumerate() {
    text += &format!("BT /F2 13 Tf 64 {} Td ({l}) Tj ET\n", 660 - i * 22);
  }
  let parts = ["<< /Type /Catalog /Pages 2 0 R >>".to_string(), "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".into(), "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>".into(), format!("<< /Length {} >>\nstream\n{text}endstream", text.len()), "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>".into(), "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".into()];
  let (mut out, mut at) = ("%PDF-1.4\n".to_string(), vec![]);
  for (i, p) in parts.iter().enumerate() {
    at.push(out.len());
    out += &format!("{} 0 obj\n{p}\nendobj\n", i + 1);
  }
  let start = out.len();
  out += &format!("xref\n0 {}\n0000000000 65535 f \n", parts.len() + 1);
  at.iter().for_each(|a| out += &format!("{a:010} 00000 n \n"));
  out + &format!("trailer << /Size {} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n", parts.len() + 1)
}

struct Disk;

impl Disk {
  fn new() -> Disk {
    sys::com_worker();
    assert!(!Path::new(HOME).exists(), "{HOME} is in use");
    let put = |name: &str, body: &[u8], days: u64| {
      let p = Path::new(HOME).join(name);
      fs::create_dir_all(p.parent().unwrap()).unwrap();
      fs::write(&p, body).unwrap();
      fs::File::options().write(true).open(&p).unwrap().set_modified(SystemTime::now() - Duration::from_secs(days * 86_400 + days * days * 977)).unwrap();
    };
    let disk = Disk;
    let code = "use std::fs;\n\n/// Counts the files below a folder.\nfn count(at: &str) -> std::io::Result<usize> {\n    let mut n = 0;\n    for entry in fs::read_dir(at)? {\n        let entry = entry?;\n        if entry.file_type()?.is_dir() {\n            n += count(&entry.path().to_string_lossy())?;\n        } else {\n            n += 1;\n        }\n    }\n    Ok(n)\n}\n\nfn main() {\n    match count(\".\") {\n        Ok(n) => println!(\"{n} files\"),\n        Err(e) => eprintln!(\"{e}\"),\n    }\n}\n";
    let sheet = "month,income,spent\nOct,6450,2890\nNov,6450,2861\nDec,6450,2973\n";
    let notes = page("Taylor series", &["A smooth function is the sum of its derivatives at a point,", "scaled by powers of the distance to that point.", "", "1. Write the derivatives at a.", "2. Divide the n-th one by n!.", "3. Multiply it by (x - a) to the n.", "", "The series of e to the x converges for every real x."]);
    for (n, days) in [("Budget 2026.csv", 1), ("Reading list.md", 4), ("Ideas.txt", 0), ("Packing list.txt", 12)] {
      put(&format!("Documents\\{n}"), if n.ends_with("csv") { sheet.as_bytes() } else { b"# Reading list\n\n- The Sample Book\n- Design notes\n- Small programs, big ideas\n" }, days);
    }
    for (n, days) in [("Lecture 11.pdf", 9), ("Lecture 12.pdf", 2)] {
      put(&format!("Documents\\{n}"), notes.as_bytes(), days);
    }
    put("Documents\\count.rs", code.as_bytes(), 0);
    for (n, days) in [("School\\Term 3\\Lab report.md", 3), ("School\\Term 3\\Grades.csv", 6), ("School\\Timetable.txt", 30), ("Invoices\\2026-11.pdf", 26), ("Invoices\\2026-12.pdf", 1), ("Website\\index.html", 5), ("Website\\style.css", 5), ("Website\\src\\main.ts", 5)] {
      put(&format!("Documents\\{n}"), if n.ends_with("pdf") { notes.as_bytes() } else { code.as_bytes() }, days);
    }
    for i in 0..12 {
      let p = Path::new(HOME).join(format!("Pictures\\IMG_{}.png", 4207 + i * 3));
      fs::create_dir_all(p.parent().unwrap()).unwrap();
      pictures::save_png(&p, &view(960, 640, i)).unwrap();
      fs::File::options().write(true).open(&p).unwrap().set_modified(SystemTime::now() - Duration::from_secs(i as u64 * 40_000)).unwrap();
    }
    let zip = |name: &str, from: &str| {
      let done = Command::new("tar").current_dir(Path::new(HOME).join(from)).args(["-a", "-c", "-f", name, "*"]).status().unwrap();
      assert!(done.success());
    };
    zip("..\\Documents\\Holiday photos.zip", "Pictures");
    disk
  }
}

impl Drop for Disk {
  fn drop(&mut self) {
    let _ = fs::remove_dir_all(HOME);
  }
}

struct Film {
  gpu: Gpu,
  t: Theme,
  bar: App,
  pane: Pane,
  files: Files,
  rx: Receiver<Msg>,
  sheet: Sheet,
  shown: f32,
  show: bool,
  back: Rc<Image>,
  arrow: Option<Rc<Image>>,
  at: (f32, f32),
  eye: [f32; 3],
  speed: [f32; 3],
  look: [f32; 3],
  roll: Option<Child>,
  out: PathBuf,
}

fn known() -> (Vec<Known>, Vec<Known>) {
  let known = |n: &str, icon, p: String| Known { name: n.into(), icon, path: p.into() };
  let own = [("Desktop", '\u{E8FC}'), ("Downloads", '\u{E896}'), ("Documents", '\u{E8A5}'), ("Pictures", '\u{E8B9}')];
  (own.iter().map(|(n, i)| known(n, *i, format!("{HOME}\\{n}"))).collect(), vec![known("OneDrive", '\u{E753}', format!("{HOME}\\OneDrive"))])
}

fn dress(a: &mut App) {
  let l = crate::when::local(a.now);
  a.now += (10 * 60 + 30 - l.h as i64 * 60 - l.min as i64) * 60;
  let now = a.now * 1000;
  let apps = [("File Explorer", "C:\\Windows\\explorer.exe"), ("Notepad", "Microsoft.WindowsNotepad_8wekyb3d8bbwe!App"), ("Calculator", "Microsoft.WindowsCalculator_8wekyb3d8bbwe!App"), ("Paint", "Microsoft.Paint_8wekyb3d8bbwe!App"), ("Photos", "Microsoft.Windows.Photos_8wekyb3d8bbwe!App"), ("Snipping Tool", "Microsoft.ScreenSketch_8wekyb3d8bbwe!App"), ("Settings", "windows.immersivecontrolpanel_cw5n1h2txyewy!microsoft.windows.immersivecontrolpanel"), ("Microsoft Store", "Microsoft.WindowsStore_8wekyb3d8bbwe!App"), ("Clock", "Microsoft.WindowsAlarms_8wekyb3d8bbwe!App"), ("Terminal", "Microsoft.WindowsTerminal_8wekyb3d8bbwe!App"), ("Camera", "Microsoft.WindowsCamera_8wekyb3d8bbwe!App")];
  (a.installed, a.slots, a.windows) = (vec![], vec![], vec![]);
  for (i, (n, id)) in apps.iter().enumerate() {
    let found = pictures::from_shell(&if sys::apps::is_path(id) { id.to_string() } else { sys::apps::shell_name(id) }, 64, false);
    let Some(icon) = found else { continue };
    a.pictures.insert(format!("app:{id}"), Some(Rc::new(icon)));
    a.installed.push(sys::apps::App { id: id.to_string(), name: n.to_string() });
    let windows = if [0, 1, 4].contains(&i) { vec![i as isize * 10 + 1] } else { vec![] };
    if i < 7 {
      a.slots.push(crate::app::Slot { id: id.to_string(), name: n.to_string(), windows, pinned: true });
    }
  }
  (a.front, a.preview) = (1, None);
  a.loud.clear();
  a.tray.clear();
  a.chats.clear();
  a.notes.truncate(2);
  for (n, (who, body)) in a.notes.iter_mut().zip([("Mina", "Lunch at noon?"), ("Sam", "The slides look great, thank you!")]) {
    (n.title, n.body, n.app_name) = (who.into(), body.into(), "Messages".into());
  }
  if let Some(s) = a.claude.sessions.iter_mut().find(|s| s.pending.is_some()) {
    (s.pending, s.status) = (None, "done".into());
  }
  a.claude.sessions.truncate(1);
  let words = ["Browser", "Editor", "Music", "Chat", "Terminal", "Mail", "Notes", "Photos", "Calendar", "Recorder"];
  for (i, p) in a.processes.iter_mut().enumerate() {
    p.name = words.get(i).map_or_else(|| format!("Helper {i}"), |w| w.to_string());
    p.cpu *= 0.6;
  }
  let copied = ["Meet at 6 near the station", "npm run build", "Budget for January: 2,900", "https://example.com/tickets", "Lake cabin, second weekend", "#7dd3fc", "Thank you for the notes!", "cargo test --offline"];
  for (c, n) in a.clips.clips.iter_mut().filter(|c| matches!(c.what, sys::clip::What::Text { .. })).zip(copied) {
    c.what = sys::clip::What::Text { text: n.into() };
  }
  a.converter = Default::default();
  a.bin = Some((12, 3_400_000_000));
  if let Some(t) = &mut a.today_data.tasks {
    t.items = crate::data::list(&json!([{ "id": "t1", "title": "Call the landlord about the heater", "detail": "Yesterday", "overdue": true }, { "id": "t2", "title": "Write project status update", "detail": "2:00 PM" }, { "id": "t3", "title": "Review pull requests", "detail": "4:30 PM" }]));
  }
  a.luna = crate::data::read(&json!({
    "pomodoro": { "phase": "focus", "running": false, "remaining": 1500, "workDuration": 1500, "breakDuration": 300, "task": null },
    "focusTodaySeconds": 5400, "focusTodaySessions": 3, "vaultReady": true, "noteTags": ["school", "idea", "work"],
    "upcoming": [{ "kind": "event", "id": "1", "title": "Design review", "at": now + 600_000, "end": now + 4_200_000 }, { "kind": "task", "id": "2", "title": "Prepare demo slides", "at": now + 90_000_000 }],
    "tasks": [{ "id": "a", "title": "Write project status update" }, { "id": "b", "title": "Review pull requests" }]
  }));
}

fn ease(t: f32) -> f32 {
  if t < 0.5 { 4.0 * t.powi(3) } else { 1.0 - (2.0 - 2.0 * t).powi(3) / 2.0 }
}

impl Film {
  fn new(out: PathBuf, dir: &Path, moving: bool) -> Film {
    sys::com_worker();
    fs::create_dir_all(&out).unwrap();
    let mut bar = demo(dir, false);
    dress(&mut bar);
    let (w, h) = ((WIDE * K) as usize, (TALL * K) as usize);
    let area = RECT { left: 0, top: 0, right: w as i32, bottom: h as i32 };
    let mut pane = Pane::new(win::Screen { id: 1, area, work: area, scale: K, main: true }, HWND::default(), HWND::default(), area);
    let px = smoke(w, h);
    pane.set_scene(Scene { w, h, bgra: px.clone() });
    let (tx, rx) = channel();
    let post = Post { tx, wake: 0 };
    let mut files = Files::new(post.clone(), dir.join("files"), Icons::start(&post), true);
    let gb = |n: u64| n << 30;
    let drive = |root: &str, name: &str, kind, free, all| Drive { root: root.into(), name: name.into(), kind, free: gb(free), all: gb(all) };
    files.drives = vec![drive("C:\\", "Windows", DriveKind::Fixed, 196, 476), drive("D:\\", "Data", DriveKind::Fixed, 310, 900), drive("E:\\", "USB stick", DriveKind::Usb, 20, 32)];
    let (own, clouds) = known();
    files.know(own, clouds, vec![]);
    files.wins.push(Win::new(1));
    files.wins[0].front = true;
    let mut sheet = Sheet::new(HWND::default(), K);
    sheet.size = ((FRAME.w * K) as u32, (FRAME.h * K) as u32);
    let roll = moving.then(|| {
      let size = format!("{w}x{h}");
      Command::new("ffmpeg").args(["-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgra", "-s", &size, "-r", "60", "-i", "-", "-c:v", "libx264rgb", "-crf", "0", "-preset", "ultrafast"]).arg(out.join("native.mkv")).stdin(Stdio::piped()).spawn().unwrap()
    });
    let mut f = Film { gpu: Gpu::new().unwrap(), t: Theme::new(true, false, hex(0xffffff)), bar, pane, files, rx, sheet, shown: 0.0, show: false, back: Rc::new(Image::new(w as u32, h as u32, px).unwrap()), arrow: moving.then(|| Rc::new(pointer())), at: (WIDE * 0.62, TALL * 0.55), eye: [1.0, 0.0, 1.0], speed: [0.0; 3], look: [1.0, 0.0, 1.0], roll, out };
    f.visit("Documents");
    f
  }

  fn visit(&mut self, folder: &str) {
    self.files.new_tab(0, Path::new(HOME).join(folder));
    self.rest();
  }

  fn hear(&mut self, wait: Duration) -> bool {
    self.files.timers(&mut vec![]);
    let Ok(m) = self.rx.recv_timeout(wait) else { return false };
    if !matches!(m, Msg::Drives(_) | Msg::Known(..)) {
      self.files.on(m);
    }
    true
  }

  fn rest(&mut self) {
    let end = Instant::now() + Duration::from_millis(1200);
    let mut calm = Instant::now();
    while Instant::now() < end && calm.elapsed() < Duration::from_millis(350) {
      self.draw(0.0);
      if self.hear(Duration::from_millis(30)) {
        calm = Instant::now();
      }
    }
  }

  fn over(&self) -> Option<Hit> {
    let own = (self.at.0 - FRAME.x, self.at.1 - FRAME.y);
    let bar = self.pane.under(self.at).cloned();
    if bar.is_none() && self.show { self.sheet.under(own).cloned() } else { bar }
  }

  fn point(&mut self) {
    let own = (self.at.0 - FRAME.x, self.at.1 - FRAME.y);
    let on_bar = self.pane.under(self.at).cloned();
    self.sheet.memory.mouse = Some(own).filter(|_| on_bar.is_none() && self.arrow.is_some());
    let key = self.sheet.memory.mouse.filter(|_| self.show).and_then(|p| self.sheet.under(p)).map(|h| h.key.clone());
    self.sheet.memory.hot = key;
    if self.arrow.is_none() {
      return;
    }
    self.pane.memory.mouse = Some(self.at);
    let key = on_bar.as_ref().map(|h| h.key.clone());
    if self.pane.memory.hot != key {
      self.pane.memory.hot = key;
      match on_bar.filter(|h| h.tip && h.name.contains('\n')) {
        Some(h) => {
          self.pane.tip = Some(Tip { key: h.key, text: h.name, at: h.at, since: Instant::now() - Duration::from_secs(1), left: None });
          self.pane.tip_shown = true;
        }
        None => self.pane.tip = None,
      }
    }
  }

  fn draw(&mut self, dt: f32) -> Vec<u8> {
    self.point();
    let calm = self.roll.is_none();
    let sheet = (self.show || self.shown > 0.001).then(|| {
      let m = &mut self.sheet.memory;
      (m.anims.reduced, m.anims.pace) = (calm, 1.0);
      m.anims.begin(dt);
      m.hits.clear();
      m.scrolls.values_mut().for_each(|s| s.at = Rect::default());
      let (w, h) = self.sheet.size;
      let px = self.gpu.picture(w, h, K, |c| self.sheet.paint(c, &mut self.files, 0, self.t)).unwrap();
      self.sheet.end();
      Rc::new(Image::new(w, h, px).unwrap())
    });
    let to = self.show as u8 as f32;
    self.shown = if calm { to } else { self.shown + (to - self.shown) * (1.0 - (-dt * 13.0).exp()) };
    let m = &mut self.pane.memory;
    for x in [&mut m.anims, &mut m.live] {
      (x.reduced, x.calm, x.pace) = (calm, false, 1.0);
      x.begin(dt);
    }
    m.hits.clear();
    m.thumbs.clear();
    let (shown, at) = (self.shown.min(1.0), self.at);
    let px = self.gpu.picture((WIDE * K) as u32, (TALL * K) as u32, K, |c| {
      c.image(&self.back, rect(0.0, 0.0, WIDE, TALL), 0.0, 1.0, false);
      if let Some(i) = &sheet {
        let k = 0.96 + 0.04 * shown;
        let r = FRAME.boxed(FRAME.w * k, FRAME.h * k);
        c.shadow(r, 10.0, 34.0, 0.5 * shown);
        c.image(i, r, 10.0 * k, shown, false);
        c.outline(r, 10.0 * k, 1.0, hex(0xffffff).fade(0.12 * shown));
      }
      self.pane.paint(&self.gpu, &self.bar, self.t, c);
      if let Some(p) = &self.arrow {
        c.image(p, rect(at.0 - 4.0, at.1 - 2.0, 28.0, 28.0), 0.0, 1.0, false);
      }
    }).unwrap();
    self.pane.memory.anims.end();
    self.pane.memory.live.end();
    px
  }

  fn zoom(&mut self, px: Vec<u8>) -> Vec<u8> {
    for i in 0..3 {
      self.speed[i] += ((self.look[i] - self.eye[i]) * 36.0 - self.speed[i] * 12.0) * DT;
      self.eye[i] += self.speed[i] * DT;
    }
    let [z, x, y] = self.eye;
    if z < 1.0005 {
      return px;
    }
    let (w, h) = ((WIDE * K) as u32, (TALL * K) as u32);
    let whole = Rc::new(Image::new(w, h, px).unwrap());
    self.gpu.picture(w, h, K, |c| c.image(&whole, rect(-(z - 1.0) * WIDE * x, -(z - 1.0) * TALL * y, WIDE * z, TALL * z), 0.0, 1.0, false)).unwrap()
  }

  fn frames(&mut self, n: usize) {
    for _ in 0..n {
      while self.hear(Duration::ZERO) {}
      let px = self.draw(DT);
      let px = self.zoom(px);
      if let Some(r) = &mut self.roll {
        r.stdin.as_mut().unwrap().write_all(&px).unwrap();
      }
    }
  }

  fn glide(&mut self, to: (f32, f32), n: usize) {
    let from = self.at;
    for i in 1..=n {
      let t = ease(i as f32 / n as f32);
      self.at = (from.0 + (to.0 - from.0) * t, from.1 + (to.1 - from.1) * t);
      self.frames(1);
    }
  }

  fn spot(&self, key: &str) -> (f32, f32) {
    let find = |list: &[Hit]| list.iter().rev().find(|h| h.on && (h.key == key || h.name == key)).map(|h| h.at.mid());
    if let Some(p) = find(&self.pane.memory.hits) {
      return p;
    }
    if let Some(p) = find(&self.sheet.memory.hits).filter(|_| self.show) {
      return (p.0 + FRAME.x, p.1 + FRAME.y);
    }
    let all: Vec<_> = self.pane.memory.hits.iter().chain(&self.sheet.memory.hits).map(|h| format!("{} [{}]", h.key, h.name)).collect();
    panic!("{key} is not on the screen: {all:#?}")
  }

  fn press(&mut self) {
    let Some(h) = self.over() else { panic!("nothing under {:?}", self.at) };
    let on_bar = self.pane.under(self.at).is_some();
    let m = if on_bar { &mut self.pane.memory } else { &mut self.sheet.memory };
    m.down = Some(h.key.clone());
    self.frames(5);
    (self.pane.memory.down, self.sheet.memory.down) = (None, None);
    match h.act {
      Act::Files(Do::Row(_, i)) => {
        let p = self.files.wins[0].book.pane_mut();
        p.only(i);
        (p.focus, p.anchor) = (Some(i), Some(i));
      }
      Act::Files(d) => self.files.act(0, d, (self.at.0 - FRAME.x, self.at.1 - FRAME.y)),
      Act::Open(p) => self.bar.show(p, 1, h.key.trim_start_matches("bar/"), None),
      a => self.bar.act(a),
    }
    if !on_bar {
      self.settle();
    }
  }

  fn settle(&mut self) {
    let end = Instant::now() + Duration::from_millis(1500);
    let mut calm = Instant::now();
    while Instant::now() < end && calm.elapsed() < Duration::from_millis(220) {
      if self.hear(Duration::from_millis(20)) {
        calm = Instant::now();
      }
    }
  }

  fn click(&mut self, key: &str) {
    let to = self.spot(key);
    self.glide(to, 32);
    self.press();
  }

  fn open(&mut self, panel: Panel, from: &str) {
    let to = self.spot(&format!("bar/{from}"));
    self.glide(to, 32);
    self.frames(3);
    self.pane.tip = None;
    self.bar.show(panel, 1, from, None);
  }

  fn go(&mut self, key: &str) {
    let to = self.spot(key);
    self.glide(to, 32);
    self.frames(3);
  }

  fn run(&mut self, c: Cmd) {
    self.files.run(0, c);
    self.settle();
  }

  fn row(&mut self, name: &str) {
    let i = self.files.wins[0].book.pane().list.find(name).unwrap_or_else(|| panic!("{name} is not listed")) as u32;
    let p = self.files.wins[0].book.pane_mut();
    p.only(i);
    (p.focus, p.anchor) = (Some(i), Some(i));
    self.settle();
  }

  fn type_in(&mut self, f: Typing, text: &str, each: usize) {
    for n in 1..=text.chars().count() {
      let part: String = text.chars().take(n).collect();
      self.files.wins[0].edit(f).set(&part);
      self.files.typed(0, f);
      self.frames(each);
    }
    self.settle();
  }

  fn start(&mut self, text: &str, each: usize) {
    for n in 1..=text.chars().count() {
      let part: String = text.chars().take(n).collect();
      self.bar.set_text(Field::Start, &part);
      self.bar.typed(Field::Start);
      self.frames(each);
    }
  }

  fn still(&mut self, name: &str) {
    self.rest();
    let mut px = vec![];
    for _ in 0..8 {
      px = self.draw(0.1);
      while self.hear(Duration::from_millis(5)) {}
    }
    let (wide, w) = ((WIDE * K) as usize, match name {
      "taskbar-system" | "taskbar-apps" => 1120.0,
      n if n.starts_with("files") || n.ends_with("start") => WIDE,
      _ => 1000.0,
    });
    let (w, h) = ((w * K) as usize, (w * TALL / WIDE * K) as usize);
    let px = px.chunks(wide * 4).skip((TALL * K) as usize - h).flat_map(|l| &l[..w * 4]).copied().collect();
    let i = Image::new(w as u32, h as u32, px).unwrap();
    pictures::save_png(&self.out.join(format!("{name}.png")), &i).unwrap();
  }
}

fn money(a: &mut App, week: bool) {
  let (income, food) = if week { (640.0, 212.4) } else { (0.0, 96.0) };
  let flow: Vec<_> = (0..7).map(|i| json!({ "day": format!("Dec {}", 20 + i), "income": if i == 2 { income } else if i == 5 && !week { 910.0 } else { 0.0 }, "spent": if week { (i * 53 % 170) as f64 } else { (i * 97 % 210) as f64 } })).collect();
  let v = json!(flow);
  a.today_data.money.as_mut().unwrap().flow = crate::data::list(&v);
  a.today_data.money.as_mut().unwrap().spending[0].value = food;
}

fn upcoming(a: &mut App) {
  let t = a.today_data.tasks.as_mut().unwrap();
  *t = crate::data::read(&json!({ "today": 0, "all": 12, "upcoming": 10, "items": [{ "id": "u1", "title": "Prepare demo slides", "detail": "Tomorrow, 10:00 AM" }, { "id": "u2", "title": "Dentist appointment", "detail": "Tomorrow, 3:30 PM" }, { "id": "u3", "title": "Quarterly budget check-in", "detail": "Wed, 9:30 AM" }] }));
}

fn apps(a: &mut App) {
  crate::looks::app_state(a, "list", false);
  for p in a.uninstall.list.iter_mut().flatten() {
    if p.name.starts_with("Some Game") {
      (p.name, p.maker) = ("Star Harbour".into(), "Tidewater Games".into());
    }
  }
}

#[test]
#[ignore]
fn save_the_pictures() {
  let out = PathBuf::from(std::env::var_os("LUNA_LOOKS").expect("LUNA_LOOKS names a folder"));
  let only = std::env::var("LUNA_LOOK").unwrap_or_default();
  let dir = tempfile::tempdir().unwrap();
  let _disk = Disk::new();
  for name in ["files", "files-grid", "files-columns", "files-names", "files-search", "files-archive", "files-menu", "taskbar", "taskbar-start", "taskbar-system", "taskbar-apps", "taskbar-vault", "taskbar-tasks", "taskbar-clips"].into_iter().filter(|n| only.is_empty() || only.split(',').any(|o| o == *n)) {
    let mut f = Film::new(out.clone(), &dir.path().join(name), false);
    f.show = name.starts_with("files");
    f.rest();
    match name {
      "files" => {
        f.run(Cmd::PeekPane);
        f.row("Lecture 12.pdf");
      }
      "files-grid" => {
        f.visit("Pictures");
        f.run(Cmd::Grid);
        f.run(Cmd::PeekPane);
        f.row("IMG_4210.png");
      }
      "files-columns" => {
        f.visit("Documents\\School");
        f.run(Cmd::Columns);
        f.files.tag(&[format!("{HOME}\\Documents\\School").into(), format!("{HOME}\\Documents\\School\\Timetable.txt").into()], 3, Some(true));
        f.row("Term 3");
      }
      "files-names" => {
        f.visit("Pictures");
        f.run(Cmd::SelectAll);
        f.run(Cmd::Rename);
        f.type_in(Typing::Find, "IMG_", 0);
        f.type_in(Typing::Swap, "Lake ", 0);
      }
      "files-search" => {
        f.run(Cmd::Find);
        f.type_in(Typing::Search, "le", 0);
      }
      "files-archive" => {
        f.row("Holiday photos.zip");
        f.run(Cmd::Open);
      }
      "files-menu" => {
        f.row("Budget 2026.csv");
        f.files.menu(0, (520.0, 150.0));
      }
      "taskbar" => f.bar.show(Panel::Home, 1, "pill", None),
      "taskbar-start" => {
        f.bar.show(Panel::Start, 1, "start", None);
      }
      "taskbar-system" => {
        crate::looks::disk_state(&mut f.bar, "open", false);
        f.bar.tab = Tab::System;
        f.bar.show(Panel::Home, 1, "pill", None);
      }
      "taskbar-apps" => {
        apps(&mut f.bar);
        f.bar.tab = Tab::Apps;
        f.bar.show(Panel::Home, 1, "pill", None);
      }
      "taskbar-vault" => f.bar.show(Panel::Financials, 1, "financials", None),
      "taskbar-tasks" => {
        upcoming(&mut f.bar);
        f.bar.show(Panel::Tasks, 1, "tasks", None);
      }
      _ => f.bar.show(Panel::Clips, 1, "items", None),
    }
    f.still(name);
  }
}

#[test]
#[ignore]
fn save_the_tour() {
  let out = PathBuf::from(std::env::var_os("LUNA_LOOKS").expect("LUNA_LOOKS names a folder"));
  let dir = tempfile::tempdir().unwrap();
  let _disk = Disk::new();
  let mut f = Film::new(out, dir.path(), true);
  f.rest();
  let arrow = f.arrow.take();
  (0..40).for_each(|_| drop(f.draw(DT)));
  let px = f.draw(DT);
  pictures::save_png(&f.out.join("desk.png"), &Image::new((WIDE * K) as u32, (TALL * K) as u32, px).unwrap()).unwrap();
  f.arrow = arrow;
  f.frames(40);
  f.look = [1.42, 0.0, 1.0];
  f.open(Panel::Home, "pill");
  f.frames(50);
  f.look = [1.24, 0.0, 1.0];
  f.go("System");
  crate::looks::disk_state(&mut f.bar, "open", false);
  (f.bar.space.open, f.bar.tab) = (false, Tab::System);
  for n in 0..4 {
    f.frames(18);
    f.bar.load = sys::load::Load { cpu: [0.62, 0.38, 0.71, 0.3][n], ram: [0.8, 0.74, 0.77, 0.72][n], down: 3_250_000 * (n as u64 + 1), up: 90_000 };
    f.bar.loads.push(f.bar.load);
    f.bar.loads.remove(0);
    let s = f.bar.stats.as_mut().unwrap();
    (s.cpu, s.ram) = (f.bar.load.cpu * 100.0, f.bar.load.ram * 100.0);
  }
  f.go("Largest folders and build caches");
  f.bar.space.open = true;
  f.frames(40);
  for _ in 0..24 {
    let at = f.at;
    f.pane.scroll_by(at, -11.0);
    f.frames(1);
  }
  f.frames(16);
  f.click("Pick 2025");
  f.frames(8);
  f.click("Pick luna");
  f.frames(16);
  f.click("Delete…");
  f.frames(70);
  f.click("Keep");
  f.frames(10);
  f.go("Installed apps");
  apps(&mut f.bar);
  f.bar.tab = Tab::Apps;
  f.frames(40);
  f.click("Select all");
  f.frames(56);
  f.look = [1.16, 0.5, 1.0];
  f.open(Panel::Start, "start");
  f.frames(34);
  f.start("term", 7);
  f.frames(36);
  f.look = [1.6, 0.12, 1.0];
  f.open(Panel::Financials, "financials");
  f.frames(44);
  let card = f.pane.panel_at[0];
  f.glide((card.x + card.w * 0.13, card.y + card.h * 0.38), 30);
  f.glide((card.x + card.w * 0.42, card.y + card.h * 0.4), 50);
  money(&mut f.bar, false);
  f.frames(50);
  f.glide((card.x + card.w * 0.83, card.y + card.h * 0.38), 26);
  f.frames(24);
  money(&mut f.bar, true);
  f.frames(40);
  upcoming(&mut f.bar);
  f.open(Panel::Tasks, "tasks");
  f.frames(54);
  f.look = [1.42, 1.0, 1.0];
  f.bar.open = None;
  f.go("bar/bin");
  f.frames(60);
  f.look = [1.0, 0.12, 1.0];
  f.go("bar/app:C:\\Windows\\explorer.exe");
  f.bar.open = None;
  f.show = true;
  f.frames(40);
  f.click("Lecture 12.pdf");
  f.frames(10);
  f.run(Cmd::PeekPane);
  f.frames(44);
  f.click("count.rs");
  f.frames(44);
  f.click("Pictures");
  f.frames(24);
  f.click("IMG_4213.png");
  f.frames(20);
  f.run(Cmd::Peek);
  f.frames(50);
  f.run(Cmd::Peek);
  f.frames(20);
  f.run(Cmd::PeekPane);
  f.run(Cmd::SelectAll);
  f.frames(20);
  f.run(Cmd::Rename);
  f.frames(26);
  f.type_in(Typing::Find, "IMG_", 6);
  f.frames(10);
  f.type_in(Typing::Swap, "Lake ", 6);
  f.frames(24);
  f.click("Rename");
  f.frames(56);
  f.click("Documents");
  f.frames(20);
  f.click("Holiday photos.zip");
  f.frames(6);
  f.run(Cmd::Open);
  f.frames(44);
  f.run(Cmd::Back);
  f.frames(16);
  f.run(Cmd::Find);
  f.frames(10);
  f.type_in(Typing::Search, "lec", 8);
  f.frames(40);
  f.files.act(0, Do::Go(format!("{HOME}\\Documents\\School").into()), (0.0, 0.0));
  f.settle();
  f.run(Cmd::Columns);
  f.frames(26);
  f.click("Timetable.txt");
  f.files.tag(&[format!("{HOME}\\Documents\\School\\Timetable.txt").into(), format!("{HOME}\\Documents\\School").into()], 3, Some(true));
  f.frames(36);
  let at = (f.at.0 - FRAME.x, f.at.1 - FRAME.y);
  f.files.menu(0, at);
  f.frames(56);
  let mut done = f.roll.take().unwrap();
  drop(done.stdin.take());
  assert!(done.wait().unwrap().success());
}
