use super::act::{Cmd, Do, Field, Seen};
use super::app::{App, Over, Running, Win};
use super::drives::{Drive, Kind as DriveKind, Known};
use super::icons::Icons;
use super::fresh::{self, What};
use super::holders::{Held, Holder, Stage};
use super::list::{self, By, Fail, Listing};
use super::luna::Luna;
use super::menu::Do as Pick;
use super::look::View;
use super::engine::{Hooks, Progress};
use super::ops::{Clash, Job, Kind, Side};
use super::peek::{kind::Lang, text, Bad, Body, Of};
use super::place::Place;
use super::sheet::Sheet;
use super::store::Set;
use super::work::{Msg, Post};
use crate::canvas::{Gpu, Image};
use crate::sys::pictures;
use crate::theme::{hex, Theme};
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::mpsc::{channel, Receiver};
use std::sync::Arc;
use std::time::{Duration, Instant};
use windows::Win32::Foundation::HWND;

const NAMES: &[(&str, bool, u64, i64)] = &[
  ("Archive", true, 0, 40), ("Course work", true, 0, 3), ("Invoices 2026", true, 0, 9), (".config", true, 0, 12), ("Budget.xlsx", false, 48_200, 1), ("Cover letter.docx", false, 21_400, 2),
  ("Lecture 12 notes.pdf", false, 3_400_000, 0), ("main.rs", false, 12_700, 0), ("holiday.jpg", false, 4_812_000, 6), ("index.html", false, 900, 15), ("package.json", false, 1_204, 15),
  ("Presentation.pptx", false, 8_120_000, 20), ("recording.mp4", false, 184_000_000, 33), ("song.mp3", false, 7_400_000, 90), ("todo.txt", false, 312, 0), ("setup.exe", false, 64_000_000, 200), ("photos.zip", false, 922_000_000, 400), ("README.md", false, 2_048, 1),
];
const LONG: &str = "A very long file name that does not fit in the column at all and keeps going until somebody finally stops typing.docx";

fn long() -> Listing {
  let names: Vec<String> = (0..14).map(|i| format!("{i} {LONG}")).collect();
  list::tests::made(&names.iter().enumerate().map(|(i, n)| (n.as_str(), i < 3, 1u64 << (i * 3), i as i64)).collect::<Vec<_>>())
}

fn many(n: usize) -> Listing {
  let names: Vec<String> = (0..n).map(|i| format!("file {i:06}.{}", ["txt", "jpg", "pdf", "rs"][i % 4])).collect();
  list::tests::made(&names.iter().enumerate().map(|(i, n)| (n.as_str(), false, i as u64 * 731, (i % 900) as i64)).collect::<Vec<_>>())
}

struct Shot {
  a: App,
  rx: Receiver<Msg>,
  s: Sheet,
  _dir: tempfile::TempDir,
}

impl Shot {
  fn new(size: (f32, f32), scale: f32, l: Listing) -> Shot {
    let dir = tempfile::tempdir().unwrap();
    let (tx, rx) = channel();
    let post = Post { tx, wake: 0 };
    let mut a = App::new(post.clone(), dir.path().into(), Icons::start(&post), false);
    let gb = |n: u64| n << 30;
    a.drives = vec![
      Drive { root: "C:\\".into(), name: "Windows".into(), kind: DriveKind::Fixed, free: gb(96), all: gb(476) },
      Drive { root: "D:\\".into(), name: "Data".into(), kind: DriveKind::Fixed, free: gb(4), all: gb(900) },
      Drive { root: "E:\\".into(), name: "USB stick".into(), kind: DriveKind::Usb, free: gb(20), all: gb(32) },
    ];
    let known = |n: &str, icon, p: &str| Known { name: n.into(), icon, path: p.into() };
    a.know(vec![known("Desktop", '\u{E8FC}', "C:\\Users\\joe\\Desktop"), known("Downloads", '\u{E896}', "C:\\Users\\joe\\Downloads"), known("Documents", '\u{E8A5}', "C:\\Users\\joe\\Documents"), known("Pictures", '\u{E8B9}', "C:\\Users\\joe\\Pictures")], vec![known("OneDrive", '\u{E753}', "C:\\Users\\joe\\OneDrive")]);
    a.state.recent = ["C:\\Work\\luna", "C:\\Users\\joe\\Downloads\\Course"].map(PathBuf::from).to_vec();
    a.state.sets = vec![Set { name: "School".into(), tabs: vec![] }];
    a.wins.push(Win::new(1));
    for p in ["C:\\Users\\joe\\Documents", "C:\\Users\\joe\\Downloads"] {
      a.new_tab(0, p.into());
    }
    a.act(0, Do::Tab(0), (0.0, 0.0));
    let mut s = Sheet::new(HWND::default(), scale);
    s.size = ((size.0 * scale) as u32, (size.1 * scale) as u32);
    let mut shot = Shot { a, rx, s, _dir: dir };
    shot.fill(l);
    shot
  }

  fn fill(&mut self, l: Listing) {
    let hidden = self.a.set.hidden;
    let p = self.a.wins[0].book.pane();
    let (pane, gen) = (p.id, p.gen);
    let sorted = Arc::new(list::order(&l, &p.look.order(hidden), list::now()));
    self.a.on(Msg::Listed { pane, gen, list: Arc::new(l), sorted, whole: true });
  }

  fn frame(&mut self, gpu: &Gpu, t: Theme) -> Image {
    let (w, h) = self.s.size;
    let mut out = vec![];
    for i in 0..3 {
      self.s.step(&self.a, true);
      out = gpu.picture(w, h, self.s.scale, |c| self.s.paint(c, &mut self.a, 0, t)).unwrap();
      self.s.end();
      let until = Instant::now() + Duration::from_millis(if i == 0 { 900 } else { 60 });
      while let Ok(m) = self.rx.recv_timeout(until.saturating_duration_since(Instant::now())) {
        self.a.on(m);
      }
    }
    Image::new(w, h, out).unwrap()
  }

  fn row(&self, name: &str) -> u32 {
    self.a.wins[0].book.pane().list.find(name).unwrap() as u32
  }
}

fn side(p: &str, size: u64, days: i64) -> Side {
  Side { path: p.into(), size, when: list::now() - days * 864_000_000_000 }
}

fn running(id: u64, part: f32) -> Running {
  let job = Job::Put(Kind::Copy, vec!["C:\\a\\recording.mp4".into(), "C:\\a\\song.mp3".into()], "D:\\Backup".into());
  let since = Instant::now() - Duration::from_secs(8);
  Running { id, window: 1, pane: 0, job: Some(job), hooks: Hooks::quiet(), at: Progress { part, size: (400 << 20, 900 << 20), items: (3, 12) }, since, rename: false, cut: false }
}

fn painted(w: u32, h: u32) -> Rc<Image> {
  let px = (0..w * h).flat_map(|i| {
    let (x, y) = ((i % w) as f32 / w as f32, (i / w) as f32 / h as f32);
    let hill = y > 0.7 - 0.2 * (x * 7.0).sin().abs();
    if hill { [70, 110, 60, 255] } else { [(230.0 - y * 90.0) as u8, (170.0 + y * 40.0) as u8, (110.0 + y * 130.0) as u8, 255] }
  });
  Rc::new(Image::new(w, h, px.collect()).unwrap())
}

const CODE: &str = "use std::fs;\n\n// Reads a folder and counts its files.\nfn count(at: &str) -> std::io::Result<usize> {\n  let mut n = 0;\n  for e in fs::read_dir(at)? {\n    if e?.file_type()?.is_file() {\n      n += 1;\n    }\n  }\n  println!(\"{n} files in {at}, which is a rather long line that has to wrap somewhere\");\n  Ok(n)\n}\n";

fn peeked(s: &mut Shot, kind: &str) {
  let what = kind.rsplit('-').next().unwrap();
  let name = match what {
    "picture" | "wait" | "online" => "holiday.jpg",
    "code" => "main.rs",
    "pages" => "Lecture 12 notes.pdf",
    "video" | "failed" => "recording.mp4",
    "song" => "song.mp3",
    _ => "setup.exe",
  };
  if kind.contains("split") {
    s.a.run(0, Cmd::Split);
    s.fill(list::tests::made(NAMES));
  }
  let i = s.row(name);
  let a = &mut s.a;
  a.state.peek_shown = true;
  a.wins[0].book.pane_mut().only(i);
  if kind.contains("over") {
    a.wins[0].over = Some(Over::Peek);
  }
  let e = a.wins[0].book.pane().list.all[i as usize];
  let ext = name.rsplit('.').next().unwrap().to_string();
  let p = &mut a.wins[0].peek;
  p.of = match what {
    "nothing" => Of::Nothing,
    "several" => Of::Many(5, 2, 48_000_000),
    _ => Of::File { path: format!("C:\\Users\\joe\\Documents\\{name}").into(), name: name.into(), ext, size: e.size, when: e.when, folder: false, online: false },
  };
  p.slow = true;
  p.facts = match what {
    "picture" => vec![("Dimensions", "4032 × 3024".into()), ("Taken", "12 Jul 2026, 18:04".into()), ("Camera", "Pixel 9 Pro".into())],
    "pages" => vec![("Pages", "42".into())],
    "video" | "song" => vec![("Length", "3:25".into())],
    "code" => vec![("Lines", "13".into()), ("Text", "UTF-8".into())],
    _ => vec![],
  };
  p.sound = (0.6, false);
  p.body = match what {
    "picture" => Body::Still { image: painted(1024, 768), full: (4032, 3024) },
    "pages" => Body::Pages { image: Some(painted(724, 1024)), n: 2, of: 42, drawn: Some(2) },
    "video" => Body::Media { image: Some(painted(1024, 576)), video: true, full: (1920, 1080), long: 205.0, at: 71.0, on: false },
    "song" => Body::Media { image: None, video: false, full: (0, 0), long: 205.0, at: 12.0, on: true },
    "code" => Body::Text(Rc::new(text::read(CODE.as_bytes(), true, Lang::Rust, false).unwrap())),
    "failed" => Body::Failed(Bad::Media),
    "online" => Body::Failed(Bad::Online),
    "wait" => Body::Wait,
    _ => Body::Plain,
  };
  if what == "code" {
    p.mark = Some((60, 120));
  }
}

fn state(kind: &str, scale: f32) -> Shot {
  let size = if kind.starts_with("small") { (480.0, 360.0) } else { (1080.0, 700.0) };
  let mut s = Shot::new(size, scale, match kind {
    "long" | "small-long" => long(),
    "many" => many(100_000),
    "empty" | "small-empty" => Listing::default(),
    _ => list::tests::made(NAMES),
  });
  let a = &mut s.a;
  match kind {
    "grid" | "small-grid" => {
      a.wins[0].book.pane_mut().look.view = View::Grid;
      let l = list::tests::made(NAMES);
      s.fill(l);
      let i = s.row("holiday.jpg");
      s.a.wins[0].book.pane_mut().only(i);
    }
    "groups" => {
      a.act(0, Do::Group(Some(By::Date)), (0.0, 0.0));
      let l = list::tests::made(NAMES);
      s.fill(l);
    }
    "split" => {
      a.run(0, Cmd::Split);
      a.wins[0].book.tab_mut().panes[1].place = Place::Folder("C:\\Users\\joe\\Downloads".into());
      a.wins[0].book.tab_mut().on = 1;
      s.fill(list::tests::made(&NAMES[4..14]));
    }
    "noaccess" | "failed" => {
      let p = a.wins[0].book.pane();
      let m = Msg::Failed { pane: p.id, gen: p.gen, why: if kind == "failed" { Fail::Offline } else { Fail::NoAccess } };
      a.on(m);
    }
    "ground" | "small-ground" => {
      let id = a.wins[0].book.pane().id;
      a.act(0, Do::GroundMenu(id), (420.0, 160.0));
    }
    "luna" => {
      let i = a.wins[0].book.pane().list.find("Lecture 12 notes.pdf").unwrap() as u32;
      a.wins[0].book.pane_mut().only(i);
      let seen = Seen { luna: Luna { up: true, bar: true }, ..a.seen(0) };
      a.wins[0].over = Some(Over::Menu { at: (420.0, 90.0), lines: a.plan.lines(&seen), pick: None });
    }
    "new-wait" | "new" | "small-new" => {
      a.act(0, Do::Menu(Pick::New), (300.0, 160.0));
      if kind != "new-wait" {
        let k = |name: &str, ext: &str| fresh::Kind { name: name.into(), ext: ext.into(), what: What::Empty };
        a.on(Msg::Kinds(vec![k("Bitmap image", "bmp"), k("Microsoft Excel Worksheet", "xlsx"), k("Microsoft Word Document", "docx"), k("Rich Text Document", "rtf"), k("WinRAR archive", "rar")]));
      }
    }
    "topics-wait" | "topics" => {
      let i = a.wins[0].book.pane().list.find("Lecture 12 notes.pdf").unwrap() as u32;
      a.wins[0].book.pane_mut().only(i);
      a.act(0, Do::Menu(Pick::Topics), (420.0, 160.0));
      if kind == "topics" {
        a.on(Msg::Topics(1, Ok(["ECE 105 Classical Mechanics", "ECE 150 Fundamentals of Programming", "MATH 117 Calculus 1", "A topic with a name that is far too long to fit in this menu"].iter().enumerate().map(|(i, n)| (i.to_string(), n.to_string())).collect())));
      }
    }
    "windows-wait" | "windows" | "windows-in" | "small-windows" => {
      a.act(0, Do::Menu(Pick::Windows), (420.0, 60.0));
      if kind != "windows-wait" {
        a.on(super::shellmenu::tests::sample(a.sub.as_ref().unwrap(), false));
      }
      if kind == "windows-in" {
        a.act(0, Do::Menu(Pick::Into(4)), (0.0, 0.0));
        a.on(super::shellmenu::tests::sample(a.sub.as_ref().unwrap(), true));
      }
    }
    "held-wait" | "held" | "held-many" | "held-fixed" | "held-none" | "held-closing" | "held-forcing" | "held-refused" | "held-sure" | "small-held" => {
      let mut h = Held::new(1, "C:\\Users\\joe\\Documents\\Budget.xlsx".into(), "deleted", Job::Bin(vec![]));
      let app = |name: &str, stays| Holder::sample(name, stays);
      h.list = match kind {
        "held-wait" | "held-none" => vec![],
        "held-fixed" => vec![app("Windows Search", true)],
        "held-many" | "small-held" => ["Microsoft Excel", "Visual Studio Code", "Adobe Acrobat", "OneDrive", "Notion", "Slack"].map(|n| app(n, false)).to_vec(),
        _ => vec![app("Microsoft Excel", false), app("Windows Search", true)],
      };
      h.stage = match kind {
        "held-wait" => Stage::Looking,
        "held-closing" => Stage::Closing,
        "held-forcing" => Stage::Forcing,
        "held-refused" => Stage::Refused,
        "held-sure" => Stage::Sure,
        _ => Stage::Ready,
      };
      a.wins[0].over = Some(Over::Held(h));
    }
    "menu" | "small-menu" => {
      let i = a.wins[0].book.pane().list.find("Budget.xlsx").unwrap() as u32;
      a.wins[0].book.pane_mut().only(i);
      a.menu(0, (420.0, 220.0));
      a.pick(0, 1);
    }
    "views" => a.act(0, Do::Views, (700.0, 92.0)),
    "sets" => a.act(0, Do::Sets, (900.0, 44.0)),
    "clash" | "small-clash" => {
      let (tell, _) = channel();
      a.wins[0].over = Some(Over::Clash { clash: Clash { new: side("C:\\Work\\Budget.xlsx", 48_200, 0), old: side("C:\\Users\\joe\\Documents\\Budget.xlsx", 41_100, 12), merge: false }, every: false, tell });
    }
    "erase" => a.wins[0].over = Some(Over::Erase(vec!["C:\\Users\\joe\\Documents\\Budget.xlsx".into(), "C:\\Users\\joe\\Documents\\main.rs".into()])),
    "jump" | "small-jump" => {
      a.run(0, Cmd::Jump);
      a.wins[0].edit(Field::Jump).set("lu");
      a.on(Msg::Found(1, "lu".into(), vec!["C:\\Work\\luna".into(), "C:\\Users\\joe\\Documents\\CrystalFlux\\projects\\luna".into()]));
    }
    "address" => {
      a.run(0, Cmd::Address);
      a.wins[0].edit(Field::Address).set("C:\\Users\\joe\\Do");
      a.on(Msg::Suggest(1, "C:\\Users\\joe\\Do".into(), vec!["C:\\Users\\joe\\Documents".into(), "C:\\Users\\joe\\Downloads".into()]));
    }
    "rename" => {
      let i = a.wins[0].book.pane().list.find("Budget.xlsx").unwrap() as u32;
      a.wins[0].book.pane_mut().only(i);
      a.run(0, Cmd::Rename);
    }
    "jobs" | "small-jobs" => {
      a.jobs = vec![running(1, 0.44), running(2, 0.1)];
      a.wins[0].say("Moved 3 items to the Recycle Bin.", false, Some(("Undo", Do::Run(Cmd::Undo))));
    }
    "picked" => {
      for n in ["main.rs", "holiday.jpg", "todo.txt"] {
        let i = a.wins[0].book.pane().list.find(n).unwrap() as u32;
        a.wins[0].book.pane_mut().picked.set(i, true);
      }
      a.wins[0].book.pane_mut().focus = Some(6);
    }
    "many" => a.wins[0].book.pane_mut().show = false,
    _ if kind.contains("peek-") => peeked(&mut s, kind),
    _ => {}
  }
  s
}

const STATES: [&str; 68] = [
  "details", "grid", "groups", "split", "long", "many", "empty", "noaccess", "failed", "menu", "views", "sets", "clash", "erase", "jump", "address", "rename", "jobs", "picked", "small", "small-long", "small-grid", "small-empty", "small-clash", "small-menu",
  "ground", "luna", "new-wait", "new", "small-new", "topics-wait", "topics", "windows-wait", "windows", "windows-in", "small-windows", "held-wait", "held", "held-many", "held-fixed", "held-none", "held-closing", "held-forcing", "held-refused", "held-sure", "small-held", "small-ground",
  "peek-picture", "peek-code", "peek-pages", "peek-video", "peek-song", "peek-wait", "peek-failed", "peek-online", "peek-plain", "peek-nothing", "peek-several", "peek-split-code", "over-peek-picture", "over-peek-code", "over-peek-video", "over-peek-pages", "over-peek-song", "over-peek-failed", "small-over-peek-video", "small-over-peek-code", "small-peek-code",
];

#[test]
fn every_state_draws_inside_the_window() {
  crate::sys::com_worker();
  let gpu = Gpu::new().unwrap();
  let t = Theme::new(true, false, hex(0x4f8cff));
  for k in STATES {
    let mut s = state(k, 1.0);
    s.s.step(&s.a, true);
    let (w, h) = s.s.size;
    gpu.picture(w, h, 1.0, |c| s.s.paint(c, &mut s.a, 0, t)).unwrap();
    for x in s.s.memory.hits.iter().filter(|x| !x.key.contains("/r")) {
      assert!(x.at.x >= -1.0 && x.at.r() <= w as f32 + 1.0 && x.at.y >= -1.0 && x.at.b() <= h as f32 + 1.0, "{k}: {} at {:?}", x.key, x.at);
      assert!(!x.name.is_empty() || matches!(x.role, crate::ui::Role::Still), "{k}: {} has no name", x.key);
    }
  }
}

#[test]
fn a_big_folder_draws_only_what_is_in_view() {
  crate::sys::com_worker();
  let gpu = Gpu::new().unwrap();
  let mut s = state("many", 1.0);
  s.frame(&gpu, Theme::new(true, false, hex(0x4f8cff)));
  let rows = s.s.memory.hits.iter().filter(|h| matches!(h.act, crate::act::Act::Files(Do::Row(..)))).count();
  assert!((10..40).contains(&rows), "{rows}");
}

#[test]
#[ignore]
fn save_every_files_look() {
  crate::sys::com_worker();
  let out = PathBuf::from(std::env::var_os("LUNA_LOOKS").expect("LUNA_LOOKS names a folder"));
  let only = std::env::var("LUNA_LOOK").unwrap_or_default();
  std::fs::create_dir_all(&out).unwrap();
  let gpu = Gpu::new().unwrap();
  for (theme, t) in [("dark", Theme::new(true, false, hex(0x4f8cff))), ("light", Theme::new(false, false, hex(0x0067c0))), ("contrast", Theme::new(true, true, hex(0x1aebff)))] {
    for scale in [1.0, 1.5] {
      for k in STATES {
        let name = format!("files-{theme}-{}-{k}", (scale * 100.0) as i32);
        if !name.contains(&only) {
          continue;
        }
        let i = state(k, scale).frame(&gpu, t);
        pictures::save_png(&out.join(format!("{name}.png")), &i).unwrap();
      }
    }
  }
}
