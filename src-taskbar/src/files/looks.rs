use super::act::{Cmd, Do, Field, Seen};
use super::app::{App, Over, Running, Win};
use super::sieve::{Age, Ask as Sift, Kind as Type};
use super::{names, sizes};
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

fn found() -> Listing {
  let mut l = Listing::default();
  for (i, (n, folder, size, days)) in NAMES.iter().enumerate() {
    let one = list::tests::made(&[(*n, *folder, *size, *days)]);
    let up = ["C:\\Users\\joe\\Documents", "C:\\Users\\joe\\Documents\\School\\Term 3\\Circuits\\Lab reports", "D:\\Backup"][i % 3];
    l.push_from(one.raw(0), one.all[0], PathBuf::from(up).into());
  }
  l
}

fn deleted() -> Listing {
  let mut l = Listing::default();
  for (i, (n, folder, size, days)) in NAMES.iter().enumerate() {
    let mut one = list::tests::made(&[(*n, *folder, *size + 5_000 * (i as u64 + 1), *days)]);
    one.all[0].weighed = true;
    l.push_held(one.raw(0), one.all[0], PathBuf::from(["C:\\Users\\joe\\Documents", "C:\\Work\\luna\\src"][i % 2]).into(), format!("C:\\bin\\$R{i}").into());
  }
  l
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
    a.know(vec![known("Desktop", '\u{E8FC}', "C:\\Users\\joe\\Desktop"), known("Downloads", '\u{E896}', "C:\\Users\\joe\\Downloads"), known("Documents", '\u{E8A5}', "C:\\Users\\joe\\Documents"), known("Pictures", '\u{E8B9}', "C:\\Users\\joe\\Pictures")], vec![known("OneDrive", '\u{E753}', "C:\\Users\\joe\\OneDrive")], vec![known("Ubuntu-24.04", '\u{E8B7}', "\\\\wsl.localhost\\Ubuntu-24.04\\")]);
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

  fn columns(&mut self, after: Option<usize>) {
    let hidden = self.a.set.hidden;
    for _ in 0..2 {
      self.a.timers(&mut vec![]);
      let wait: Vec<(u64, u64, Place, super::list::Order)> = self.a.wins[0].book.pane().cols.all().filter(|c| c.fresh).map(|c| (c.id, c.gen, c.place.clone(), c.look.order(hidden))).collect();
      let here = self.a.wins[0].book.pane().place.clone();
      for (pane, gen, place, order) in wait {
        let above = here.folder().starts_with(place.folder());
        let names: &[(&str, bool, u64, i64)] = if above { &[("AppData", true, 0, 3), ("Documents", true, 0, 1), ("Downloads", true, 0, 0), ("joe", true, 0, 0), ("Pictures", true, 0, 40), ("Public", true, 0, 400), ("ntuser.ini", false, 20, 400)] } else { &NAMES[..after.unwrap_or(9)] };
        let l = list::tests::made(names);
        let sorted = Arc::new(list::order(&l, &order, list::now()));
        self.a.on(Msg::Listed { pane, gen, list: Arc::new(l), sorted, whole: true });
      }
      std::thread::sleep(Duration::from_millis(100));
    }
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
  Running { id, window: 1, pane: 0, job: Some(job), hooks: Hooks::quiet(), at: Progress { part, size: (400 << 20, 900 << 20), items: (3, 12) }, since, rename: false, cut: None }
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
    _ => Of::File { path: format!("C:\\Users\\joe\\Documents\\{name}").into(), name: name.into(), ext, size: e.size, when: e.when, folder: false, online: false, packed: false },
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
    "empty" | "small-empty" | "bin-empty" | "search-none" => Listing::default(),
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
    "search" | "small-search" | "search-none" | "search-field" => {
      a.run(0, Cmd::Find);
      a.wins[0].edit(Field::Search).set("report");
      a.typed(0, Field::Search);
      s.fill(if kind == "search-none" { Listing::default() } else { found() });
      if kind == "search" {
        s.a.wins[0].stop_typing();
        let i = s.row("main.rs");
        s.a.wins[0].book.pane_mut().only(i);
      }
    }
    "search-menu" => {
      a.run(0, Cmd::Find);
      a.wins[0].edit(Field::Search).set("main");
      a.typed(0, Field::Search);
      s.fill(found());
      let i = s.row("main.rs");
      s.a.wins[0].stop_typing();
      s.a.wins[0].book.pane_mut().only(i);
      s.a.menu(0, (420.0, 180.0));
    }
    "filter" | "small-filter" | "filter-none" | "filter-menu" | "filter-split" => {
      if kind == "filter-split" {
        a.run(0, Cmd::Split);
      }
      a.run(0, Cmd::Filter);
      let id = a.wins[0].book.pane().id;
      if kind == "filter-split" {
        s.fill(list::tests::made(NAMES));
      }
      let a = &mut s.a;
      a.wins[0].edit(Field::Filter).set(if kind == "filter-none" { "zebra" } else { "e" });
      a.typed(0, Field::Filter);
      a.act(0, Do::Sift(id, Sift::Kind(Some(Type::Documents))), (0.0, 0.0));
      if kind == "filter" {
        a.act(0, Do::Sift(id, Sift::Age(Some(Age::Month))), (0.0, 0.0));
      }
      if kind == "filter-menu" {
        a.act(0, Do::Sift(id, Sift::Kinds), (620.0, 140.0));
      }
    }
    "bin" | "small-bin" | "bin-empty" | "bin-clear" | "bin-delete" | "bin-menu" | "bin-idle" => {
      a.act(0, Do::Go(super::bin::MARKER.into()), (0.0, 0.0));
      if kind != "bin-empty" {
        s.fill(deleted());
      } else {
        s.fill(Listing::default());
      }
      let a = &mut s.a;
      if !matches!(kind, "bin-empty" | "bin-idle") {
        for n in ["main.rs", "holiday.jpg", "todo.txt"] {
          let i = a.wins[0].book.pane().list.find(n).unwrap() as u32;
          a.wins[0].book.pane_mut().picked.set(i, true);
        }
      }
      match kind {
        "bin-clear" => a.run(0, Cmd::Empty),
        "bin-delete" => a.run(0, Cmd::Erase),
        "bin-menu" => a.menu(0, (420.0, 220.0)),
        _ => {}
      }
    }
    "names" | "small-names" | "names-bad" | "names-only" | "names-number" => {
      a.wins[0].book.pane_mut().invert();
      a.run(0, Cmd::Rename);
      let (find, swap) = if kind == "names-bad" || kind == "names-only" { ("Invoices 2026", "Archive") } else { ("e", "E") };
      a.wins[0].edit(Field::Find).set(find);
      a.wins[0].edit(Field::Swap).set(swap);
      a.typed(0, Field::Swap);
      if kind == "names-number" {
        a.act(0, Do::Names(names::Ask::Number(names::Number::Before)), (0.0, 0.0));
        a.act(0, Do::Names(names::Ask::Case(names::Case::Title)), (0.0, 0.0));
        a.wins[0].edit(Field::Start).set("007");
        a.typed(0, Field::Start);
      }
      if kind == "names-only" {
        a.act(0, Do::Names(names::Ask::OnlyBad), (0.0, 0.0));
      }
    }
    "missed" | "small-missed" => {
      let list = [("Budget.xlsx", "A program is using it. Close it and try again"), ("Cover letter.docx", "Windows needs administrator permission"), ("main.rs", "There is already something with this name")].map(|(n, w)| (n.to_string(), w)).to_vec();
      a.wins[0].over = Some(Over::Missed { title: "3 items could not be renamed".into(), list, admin: true, undo: true });
    }
    "sizes" => {
      let mut l = list::tests::made(NAMES);
      let now = crate::when::now();
      let here = PathBuf::from("C:\\Users\\joe\\Documents");
      for (n, size, days) in [("Archive", 7u64 << 30, 3), ("Invoices 2026", 48 << 20, 0)] {
        let i = l.find(n).unwrap();
        (l.all[i].size, l.all[i].weighed) = (size, true);
        a.sizes.lock().unwrap().put(&here.join(n), sizes::Kept { size, at: now - days * 86400, part: false });
      }
      s.fill(l);
      let i = s.row("Archive");
      let new = s.row("Course work");
      s.a.wins[0].book.pane_mut().only(new);
      s.a.run(0, Cmd::Weigh);
      s.a.weighing[0].since = Instant::now() - Duration::from_secs(5);
      s.a.weighing[0].bytes = 900 << 20;
      s.a.wins[0].book.pane_mut().only(i);
    }
    "tags" | "small-tags" | "tags-grid" | "tags-menu" | "tag-name" | "tag-place" => {
      for (n, l) in [("Budget.xlsx", &[0u32, 3][..]), ("main.rs", &[2]), ("Invoices 2026", &[4]), ("holiday.jpg", &[0, 1, 2, 5])] {
        let at = PathBuf::from("C:\\Users\\joe\\Documents").join(n);
        l.iter().for_each(|t| a.tag(&[at.clone()], *t, Some(true)));
      }
      let i = a.wins[0].book.pane().list.find("Budget.xlsx").unwrap() as u32;
      a.wins[0].book.pane_mut().only(i);
      match kind {
        "tags-grid" => a.act(0, Do::View(View::Grid), (0.0, 0.0)),
        "tags-menu" => a.tag_menu(0, (420.0, 220.0)),
        "tag-name" => a.act(0, Do::TagName(3), (0.0, 0.0)),
        "tag-place" => {
          a.wins[0].book.pane_mut().place = Place::tag(0, "Red");
          let mut l = list::tests::made(&NAMES[4..9]);
          l.gone = 2;
          s.fill(l);
        }
        _ => {}
      }
    }
    "git" | "small-git" | "git-grid" | "git-off" => {
      let mut s = super::git::State::sample(&[("main.rs", super::git::Mark::Modified), ("todo.txt", super::git::Mark::New), ("Course work", super::git::Mark::Modified), ("setup.exe", super::git::Mark::Ignored), ("README.md", super::git::Mark::Conflict), ("package.json", super::git::Mark::Added)]);
      if kind == "git-off" {
        s = super::git::State::sample(&[]);
        s.why = Some("Its settings could start other programs, so changes are not shown");
      }
      let i = a.wins[0].book.pane().list.find("main.rs").unwrap() as u32;
      a.wins[0].book.pane_mut().only(i);
      a.wins[0].book.pane_mut().git.state = Some(s);
      a.tag(&["C:\\Users\\joe\\Documents\\main.rs".into()], 4, Some(true));
      if kind == "git-grid" {
        a.act(0, Do::View(View::Grid), (0.0, 0.0));
      }
    }
    "columns" | "small-columns" | "columns-file" | "columns-empty" | "columns-loading" | "columns-failed" | "columns-many" => {
      a.act(0, Do::View(View::Columns), (0.0, 0.0));
      a.wins[0].book.pane_mut().cols.room = if kind == "small-columns" { 2 } else { 4 };
      let pick = if kind == "columns-file" { "holiday.jpg" } else { "Course work" };
      a.tag(&["C:\\Users\\joe\\Documents\\holiday.jpg".into(), "C:\\Users\\joe\\Documents\\Course work".into()], 3, Some(true));
      let i = a.wins[0].book.pane().list.find(pick).unwrap() as u32;
      a.wins[0].book.pane_mut().only(i);
      s.columns(match kind {
        "columns-empty" => Some(0),
        _ => None,
      });
      let after = s.a.wins[0].book.pane().cols.after.as_ref().map(|c| (c.id, c.gen));
      let id = after.map_or(0, |a| a.0);
      match kind {
        "columns-loading" => {
          let c = s.a.wins[0].book.by_id(id).unwrap();
          (c.fresh, c.slow, c.got) = (true, true, super::model::Got::Loading(Instant::now()));
        }
        "columns-failed" => _ = s.a.on(Msg::Failed { pane: id, gen: after.unwrap().1, why: Fail::NoAccess }),
        "columns-many" => {
          let l = many(100_000);
          let sorted = Arc::new(list::order(&l, &super::look::Look::default().order(false), list::now()));
          s.a.on(Msg::Listed { pane: id, gen: after.unwrap().1, list: Arc::new(l), sorted, whole: true });
        }
        _ => {}
      }
    }
    "tag-empty" => {
      a.wins[0].book.pane_mut().place = Place::tag(3, "Green");
      s.fill(Listing::default());
    }
    "archive" | "small-archive" => {
      a.wins[0].book.pane_mut().place = Place::of("C:\\Users\\joe\\Downloads\\photos.zip\\2026".into());
      let i = a.wins[0].book.pane().list.find("holiday.jpg").unwrap() as u32;
      a.wins[0].book.pane_mut().only(i);
    }
    "archive-menu" => {
      a.wins[0].book.pane_mut().place = Place::of("C:\\Users\\joe\\Downloads\\photos.zip".into());
      let i = a.wins[0].book.pane().list.find("holiday.jpg").unwrap() as u32;
      a.wins[0].book.pane_mut().only(i);
      a.menu(0, (420.0, 220.0));
    }
    "archive-locked" => {
      a.wins[0].book.pane_mut().place = Place::of("C:\\Users\\joe\\Downloads\\photos.7z".into());
      let p = a.wins[0].book.pane();
      let m = Msg::Failed { pane: p.id, gen: p.gen, why: Fail::Locked };
      a.on(m);
    }
    _ => {}
  }
  s
}

const STATES: [&str; 115] = [
  "search", "search-field", "search-none", "search-menu", "small-search", "filter", "filter-none", "filter-menu", "filter-split", "small-filter", "bin", "bin-idle", "bin-empty", "bin-clear", "bin-delete", "bin-menu", "small-bin", "names", "names-bad", "names-only", "names-number", "small-names", "sizes", "missed", "small-missed",
  "columns", "columns-file", "columns-empty", "columns-loading", "columns-failed", "columns-many", "small-columns",
  "git", "git-grid", "git-off", "small-git",
  "tags", "tags-grid", "tags-menu", "tag-name", "tag-place", "tag-empty", "small-tags",
  "archive", "archive-menu", "archive-locked", "small-archive",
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
    gpu.picture(w / 4, h / 4, 0.25, |c| s.s.paint(c, &mut s.a, 0, t)).unwrap();
    for x in s.s.memory.hits.iter().filter(|x| x.on && !x.key.contains("/r")) {
      assert!(x.at.x >= -1.0 && x.at.r() <= w as f32 + 1.0 && x.at.y >= -1.0 && x.at.b() <= h as f32 + 1.0, "{k}: {} at {:?}", x.key, x.at);
      assert!(!x.name.is_empty() || matches!(x.role, crate::ui::Role::Still), "{k}: {} has no name", x.key);
    }
  }
}

#[test]
fn tab_reaches_every_part_of_a_small_rename_window() {
  crate::sys::com_worker();
  let gpu = Gpu::new().unwrap();
  let t = Theme::new(true, false, hex(0x4f8cff));
  let mut s = state("small-names", 1.0);
  let draw = |s: &mut Shot| {
    for _ in 0..3 {
      s.s.step(&s.a, true);
      let (w, h) = s.s.size;
      gpu.picture(w / 4, h / 4, 0.25, |c| s.s.paint(c, &mut s.a, 0, t)).unwrap();
      s.s.end();
    }
  };
  for back in [false, true] {
    let mut seen = std::collections::BTreeSet::new();
    for _ in 0..40 {
      draw(&mut s);
      s.a.wins[0].typing = match super::sheet::step_focus(&mut s.s.memory, true, back) {
        Some(crate::act::Act::Edit(crate::act::Field::Files(f))) => Some(f),
        _ => None,
      };
      let k = s.s.memory.focus.clone().unwrap();
      draw(&mut s);
      let h = s.s.memory.hits.iter().find(|h| h.key == k).unwrap();
      assert!(h.on && h.at.h > 23.0, "{back} {k} at {:?}", h.at);
      seen.insert(k);
    }
    assert!(["w/names-number3", "w/names-exact", "w/names-case0"].iter().all(|k| seen.contains(*k)), "{seen:?}");
  }
}

#[test]
fn a_dragged_folder_finds_its_place_while_the_rows_make_room() {
  use super::app::Pinning;
  use super::views::side::pin_spot;
  crate::sys::com_worker();
  let gpu = Gpu::new().unwrap();
  let t = Theme::new(true, false, hex(0x4f8cff));
  let mut s = state("ground", 1.0);
  let pins: Vec<PathBuf> = ["C:\\one", "C:\\two"].map(PathBuf::from).into();
  s.a.state.pins = pins.clone();
  s.a.know(vec![], vec![], vec![Known { name: "Ubuntu".into(), icon: 'x', path: "\\\\wsl.localhost\\Ubuntu\\".into() }]);
  s.frame(&gpu, t);
  let of = |s: &Shot, k: &str| s.s.memory.hits.iter().find(|h| h.key == format!("w/{k}")).unwrap_or_else(|| panic!("no {k}")).clone();
  let (one, two, bin, linux) = (of(&s, "pin:C:\\one"), of(&s, "pin:C:\\two"), of(&s, "pin:bin"), of(&s, "linux:\\\\wsl.localhost\\Ubuntu\\"));
  let (top, mid, low) = (|h: &crate::ui::Hit| h.at.y + 2.0, |h: &crate::ui::Hit| h.at.y + h.at.h / 2.0, |h: &crate::ui::Hit| h.at.b() - 2.0);
  let spot = |h: &crate::ui::Hit, y: f32| pin_spot(&pins, Some(h), y);
  assert_eq!([spot(&one, top(&one)), spot(&one, mid(&one)), spot(&one, low(&one))], [Some(0), None, Some(1)]);
  assert_eq!([spot(&two, top(&two)), spot(&two, low(&two)), spot(&bin, top(&bin)), spot(&bin, mid(&bin))], [Some(1), Some(2), Some(2), None]);
  assert_eq!([spot(&linux, top(&linux)), pin_spot(&pins, None, 0.0)], [None, Some(2)]);
  let edge = of(&s, "side-edge");
  assert!(one.at.r() <= edge.at.r() && (edge.at.y..edge.at.b()).contains(&one.at.y));
  assert!(s.s.memory.scrolls.contains_key("w/side"));

  s.a.wins[0].pinning = Some(Pinning { name: "new".into(), at: 1 });
  s.frame(&gpu, t);
  assert_eq!(s.s.memory.anims.value("w/pin-gap1"), Some(1.0));
  for h in [&one, &two, &bin, &linux] {
    assert_eq!(of(&s, h.key.trim_start_matches("w/")).at, h.at, "{}", h.key);
  }
}

#[test]
fn a_tab_from_another_window_shows_where_it_will_land() {
  use super::app::Incoming;
  crate::sys::com_worker();
  let gpu = Gpu::new().unwrap();
  let mut s = state("details", 1.0);
  s.a.wins.push(Win::new(2));
  s.a.new_tab(1, "C:\\Work".into());
  let (tab, own) = (s.a.wins[1].book.tab().id, s.a.wins[0].book.tabs.iter().map(|t| t.id).collect::<Vec<_>>());
  s.a.wins[0].incoming = Some(Incoming { tab, x: 300.0, at: 1 });
  s.frame(&gpu, Theme::new(true, false, hex(0x4f8cff)));
  let of = |id: u64| s.s.memory.hits.iter().find(|h| h.key == format!("w/tab{id}")).unwrap();
  let (first, new, last) = (of(own[0]), of(tab), of(own[1]));
  assert_eq!((new.name.as_str(), new.at.x, new.act.clone()), ("Work", 300.0, crate::act::Act::None));
  assert_eq!((first.act.clone(), last.act.clone()), (crate::act::Act::Files(Do::Tab(0)), crate::act::Act::Files(Do::Tab(1))));
  assert!(last.at.x - first.at.x > first.at.w * 1.9);
}

#[test]
fn pinned_folders_land_where_they_are_dropped() {
  let mut s = state("ground", 1.0);
  let p = |n: &str| PathBuf::from(format!("C:\\{n}"));
  s.a.know(vec![Known { name: "Music".into(), icon: 'x', path: p("Music") }], vec![], vec![]);
  s.a.state.off = vec![p("Music")];
  s.a.state.pins = vec![p("a"), p("b"), p("c")];
  s.a.pin_at(0, &[p("x"), p("y")], 1);
  assert_eq!(s.a.state.pins, ["a", "x", "y", "b", "c"].map(p));
  s.a.pin_at(0, &[p("A")], 3);
  assert_eq!(s.a.state.pins, ["x", "y", "A", "b", "c"].map(p));
  s.a.pin_at(0, &[p("Music")], 0);
  assert!(s.a.state.off.is_empty() && s.a.state.pins.len() == 5);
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
