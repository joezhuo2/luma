use crate::act::{Act, Field, Panel, Tab, TABS};
use crate::app::{App, Asked, Msg, Open, Slot, Want, Work};
use crate::canvas::{Gpu, Image};
use crate::geom::rect;
use crate::lens::Scene;
use crate::pane::Pane;
use crate::sys::{self, pictures, windows as win};
use crate::theme::{hex, Theme};
use serde_json::{json, Value};
use std::rc::Rc;
use windows::Win32::Foundation::{HWND, RECT};

fn wallpaper(w: usize, h: usize, light: bool) -> Vec<u8> {
  let mut px = vec![255u8; w * h * 4];
  for y in 0..h {
    for x in 0..w {
      let (u, v) = (x as f32 / w as f32, y as f32 / h as f32);
      let s = ((u * 9.0 + (v * 7.0).sin()).sin() * 0.5 + 0.5) * if light { 1.0 } else { 0.7 };
      let edge = if ((x + y) / 46) % 5 == 0 { 0.35 } else { 0.0 };
      let i = (y * w + x) * 4;
      let base = if light { 0.45 } else { 0.05 };
      let c = |k: f32| ((base + s * k + edge).clamp(0.0, 1.0) * 255.0) as u8;
      (px[i], px[i + 1], px[i + 2]) = (c(0.55 + 0.3 * v), c(0.25 + 0.2 * u), c(0.6 * u));
    }
  }
  px
}

pub fn demo(dir: &std::path::Path, long: bool) -> App {
  let mut a = App::new(Work::quiet(), dir.join("a"), dir.join("b"));
  let now = a.now * 1000;
  let name = |s: &str| if long { format!("{s} {}", "with a very long name that never seems to stop ".repeat(4)) } else { s.to_string() };
  a.cfg.items = crate::config::ITEMS.map(String::from).to_vec();
  a.luna_up = true;
  if long {
    a.set_text(Field::NoteText, &"A longer note that wraps over the edge of the area\nand has many lines\n".repeat(5));
  }
  a.nova_up = true;
  for (i, n) in ["Explorer", "Visual Studio Code", "Nova", "Spotify", "Discord", "Chrome", "Steam"].iter().enumerate() {
    let id = format!("C:\\{n}.exe");
    a.installed.push(sys::apps::App { id: id.clone(), name: name(n) });
    let windows: Vec<isize> = (0..[1, 2, 1, 0, 1, 3, 0][i]).map(|k| (i * 10 + k + 1) as isize).collect();
    for w in &windows {
      a.windows.push(win::Win { id: *w, title: name(&format!("{n} window {w}")), app: id.clone(), exe: id.clone(), screen: 1, minimized: false });
    }
    a.slots.push(Slot { id, name: name(n), windows, pinned: i < 5 });
  }
  a.front = 11;
  a.loud.insert(41);
  a.preview = Some("C:\\Chrome.exe".into());
  a.networks = long;
  a.net = sys::net::Net { wifi: Some(true), bluetooth: Some(true), online: true, wired: false, ssid: name("Home"), signal: 80, networks: ["Home", "Cafe", "eduroam"].iter().enumerate().map(|(i, s)| sys::net::Wifi { ssid: name(s), signal: 90 - i as u32 * 30, lock: [sys::net::Lock::Wpa2, sys::net::Lock::Open, sys::net::Lock::Work][i], known: i == 0, current: i == 0, bands: "2.4 GHz, 5 GHz".into() }).collect(), devices: vec![name("Headphones")], refused: if long { name("Home") } else { String::new() }, speed: 866, address: "192.168.1.20".into(), ..Default::default() };
  a.saved.reveal = long.then(|| name("Home"));
  a.sound = sys::audio::Sound { volume: 0.42, muted: false, mic_muted: Some(false), outputs: vec![sys::audio::Output { id: "1".into(), name: name("Speakers"), current: true }, sys::audio::Output { id: "2".into(), name: name("Headphones"), current: false }], apps: vec![sys::audio::AppSound { pid: 5, exe: "C:\\Spotify.exe".into(), volume: 0.8, muted: false }] };
  a.light = sys::light::Light { screens: vec![("Built-in screen".into(), 0.6)], power: Some(sys::light::Power::Balanced) };
  a.load = sys::load::Load { cpu: 0.23, ram: 0.81, down: 1_250_000, up: 90_000 };
  a.loads = (0..60).map(|i| sys::load::Load { cpu: ((i as f32 / 6.0).sin() + 1.2) / 3.0, ram: 0.7 + i as f32 / 500.0, down: 0, up: 0 }).collect();
  a.on(crate::app::Msg::Luna(crate::link::Event::Line(json!({ "type": "state", "key": "stocks", "value": { "tickers": ["NVDA", "AAPL", "VFV.TO"], "pinnedTicker": "NVDA", "quoteRange": "1d" } }))));
  for (s, p, c) in [("NVDA", 187.2, 1.84), ("AAPL", 244.1, -0.62)] {
    a.quotes.insert((s.into(), "1d".into()), crate::data::Quote { symbol: s.into(), range: "1d".into(), price: p, change_pct: c, points: (0..40).map(|i| p + (i as f64 / 4.0).sin() * 3.0 + c * i as f64 / 9.0).collect(), at: a.now, ..Default::default() });
  }
  a.luna = crate::data::read(&json!({
    "pomodoro": { "phase": "focus", "running": false, "remaining": 1500, "workDuration": 1500, "breakDuration": 300, "task": null },
    "focusTodaySeconds": 5400, "focusTodaySessions": 3, "vaultReady": true, "noteTags": ["school", "idea", "work", "trading"],
    "upcoming": [{ "kind": "event", "id": "1", "title": name("ECE 250 lecture"), "at": now + 600_000, "end": now + 4_200_000 }, { "kind": "task", "id": "2", "title": name("Send the report"), "at": now + 90_000_000 }],
    "tasks": [{ "id": "a", "title": name("Finish the lab") }, { "id": "b", "title": "Read chapter 4" }]
  }));
  a.claude = crate::data::read(&json!({ "hooksInstalled": true, "sessions": [
    { "id": "s1", "project": "luna", "title": name("Build the taskbar"), "status": "working", "activity": "Editing run.rs", "statusSince": now - 65_000, "contextPct": 41, "agents": [{ "id": "g", "name": "Explore", "task": name("Find callers"), "state": "working", "tool": "Grep" }], "queued": ["then run the tests"] },
    { "id": "s2", "project": "nova", "title": "Release", "status": "approval", "statusSince": now - 5_000, "pending": { "id": 7, "kind": "permission", "tool": "Bash", "detail": name("git push origin main"), "questions": [] } }
  ] }));
  a.picked_session = Some("s1".into());
  a.chats = crate::data::list(&json!([
    { "id": "c1", "title": name("Fix number width"), "project": "nova", "provider": "claude", "model": "Opus 5.6", "status": "needs_permission", "changed_at": now / 1000 - 100, "pending": { "request": "r1", "kind": "question", "tool": "", "summary": "", "questions": [{ "question": name("Which way?"), "header": "Way", "multi": false, "options": [{ "label": "Left", "description": name("The short way") }, { "label": "Right", "description": "" }] }] } },
    { "id": "c2", "title": "Look at logs", "project": "", "provider": "codex", "model": "GPT", "status": "done", "changed_at": now / 1000 - 7000 }
  ]));
  a.nova_limits = crate::data::list(&json!([{ "provider": "claude", "login": "Personal", "windows": [{ "label": "5h", "used": 0.62, "resets_at": a.now + 4000 }, { "label": "7d", "used": 0.93, "resets_at": a.now + 200_000 }] }, { "provider": "codex", "login": "Work", "windows": [{ "label": "7d", "used": 0.1, "resets_at": null }] }]));
  let day = |n: i64| (a.today.plus(n).start() + 36_000) * 1000;
  let events: Vec<_> = (0..12).map(|i| json!({ "id": i.to_string(), "title": name("Lecture"), "at": day(i * 2 - 4), "end": day(i * 2 - 4) + 3_600_000, "kind": "event" })).collect();
  a.today_data = crate::data::read(&json!({
    "at": now, "events": events, "tasks": { "today": 6, "all": 23, "items": [{ "id": "t1", "title": name("Finish the lab"), "detail": "Was due Dec 8", "overdue": true }, { "id": "t2", "title": name("Send the report"), "detail": "12:00 PM" }, { "id": "t3", "title": "Read chapter 4" }] },
    "weather": { "place": "Toronto", "temp": -3.0, "condition": "Light snow", "icon": "snow", "feels": -9.0, "humidity": 71, "wind": "NW 20", "hours": (0..9).map(|i| json!({ "at": now + i * 3_600_000, "temp": -3 - i, "icon": "snow", "rain": i * 10 })).collect::<Vec<_>>(), "days": (0..6).map(|i| json!({ "name": a.today.plus(i).written("dddd"), "high": i, "low": -i - 4, "icon": "partly", "rain": i * 15 })).collect::<Vec<_>>() },
    "github": { "unread": 3, "today": 5, "days": (0..182).map(|i| (i * 7 % 11) as i64 - 3).map(|v| v.max(0)).collect::<Vec<_>>(), "items": [{ "title": name("Crash on start"), "repo": "acme/app", "url": "https://github.com", "kind": "issue" }] },
    "ledger": { "pl": 212.4, "currency": "USD", "symbols": [{ "symbol": "NVDA", "pl": 98.1 }], "fills": [{ "id": "f1", "text": name("Bought 10 NVDA"), "at": now - 60_000 }], "unread": 1, "rules": { "trades": 3, "maxTrades": 2, "losses": 1, "alerts": [{ "id": "trades:1", "text": name("3 trades today, your limit is 2") }, { "id": "loss:1", "text": "You traded again after a loss" }] } },
    "mail": [{ "id": "m1", "title": name("Interview with Acme"), "detail": "Reply by Friday", "kind": "interview", "at": now, "unread": true }],
    "money": { "currency": "CAD", "period": "Past 7 days", "flow": (0..7).map(|i| json!({ "day": format!("Dec {}", 20 + i), "income": if i == 2 { 640.0 } else { 0.0 }, "spent": (i * 53 % 170) as f64 })).collect::<Vec<_>>(), "spending": [{ "name": name("Food"), "value": 212.4, "color": "#f97316" }, { "name": "Transport", "value": 96.0, "color": "#6366f1" }, { "name": "Fun", "value": 41.5, "color": "#ec4899" }], "cards": [{ "name": name("Visa"), "amount": 412.2, "due": day(2) }], "budgets": [{ "name": name("Food"), "used": 0.84 }, { "name": "Fun", "used": 1.1 }] },
    "study": { "exam": { "name": name("MATH 119 final"), "at": day(3) }, "due": 12, "quiz": { "id": "q", "front": "What does the chain rule say?", "back": "d/dx f(g(x)) = f'(g(x)) g'(x)" } },
    "orbit": { "mood": 7, "habits": [{ "id": "h1", "name": name("Read"), "done": true, "streak": 6 }, { "id": "h2", "name": "Gym", "done": false, "streak": 0 }] },
    "gap": { "until": now + 5_400_000, "task": { "id": "t", "title": name("Finish the lab"), "minutes": 45 } }
  }));
  a.notes = (0..4).map(|i| sys::notes::Note { id: i, app: "x".into(), app_name: "Discord".into(), title: name("Alex"), body: name("are you coming tonight?"), at: a.now - 60 * i as i64 }).collect();
  a.playing = Some(sys::media::Playing { app: "x".into(), title: name("Weightless"), artist: name("Marconi Union"), playing: true, at: 74.0, length: 480.0, taken: std::time::Instant::now(), can_seek: true, can_next: true, can_back: true });
  a.wave = [0.3, 0.7, 1.0, 0.6, 0.2];
  a.stats = Some(sys::stats::Stats { cpu: 23.0, cpu_temp: Some(61.0), cpu_mhz: Some(3400), ram: 81.0, ram_used: 13 << 30, ram_total: 16 << 30, gpus: vec![sys::stats::Card { name: "NVIDIA GeForce RTX 4060 Laptop GPU".into(), kind: "discrete".into(), usage: 12.0, temp: Some(48.0), vram_used: Some(2 << 30), vram_total: Some(8 << 30), asleep: false }, sys::stats::Card { name: "AMD Radeon 780M".into(), kind: "integrated".into(), usage: 78.0, temp: Some(70.0), vram_used: Some(1 << 30), vram_total: None, asleep: false }], disk_active: Some(34.0), disks: vec![sys::stats::Disk { name: "C:".into(), mount: "C:\\".into(), used: 380 << 30, total: 476 << 30 }], net_down: 1_250_000, net_up: 90_000, ..Default::default() });
  a.processes = (0..20).map(|i| sys::stats::Process { id: format!("app{i}"), name: name(&format!("app{i}")), count: i % 4 + 1, cpu: 20.0 / (i + 1) as f32, memory: (900 << 20) / (i + 1) as u64, parts: (0..i % 4 + 1).map(|n| sys::stats::Part { pid: i * 10 + n, name: name(&format!("part{n}")), cpu: 5.0 / (i + n + 1) as f32, memory: (200 << 20) / (n + 1) as u64, ..Default::default() }).collect(), ..Default::default() }).collect();
  a.unfolded.insert("app1".into());
  a.startup = Some(Ok((0..14).map(|i| sys::startup::Entry { place: sys::startup::Place::User, key: format!("k{i}"), name: name(&format!("App {i}")), on: i % 3 > 0 }).collect()));
  for i in 0..9 {
    let what = if i == 2 { sys::clip::What::Files { files: vec![format!("C:\\{}.pdf", name("report"))] } } else { sys::clip::What::Text { text: if i == 1 { "#4f8cff".into() } else { name(&format!("copied text {i}")) } } };
    a.clips.add(i, a.now - i as i64 * 400, "C:\\Chrome.exe".into(), what);
  }
  a.saved.put(a.now, vec!["C:\\notes\\report.pdf".into()], String::new());
  a.saved.put(a.now, vec![], name("a link to keep"));
  a.converter = crate::data::read(&json!({ "phase": "running", "waiting": 2, "job": { "id": 1, "name": name("holiday.mov"), "target": "MP4", "index": 1, "total": 3, "fraction": 0.4 } }));
  a.convert_files = vec![format!("C:\\{}.png", name("photo"))];
  a.inspection = Some(crate::data::read(&json!({ "files": [{ "path": "x", "name": "x", "size": 2_400_000 }], "choices": (0..7).map(|i| json!({ "id": i.to_string(), "kind": if i < 5 { "convert" } else { "modify" }, "preset": { "name": name(["JPG", "WebP", "PDF", "ICO", "AVIF", "Half size", "Remove background"][i]) }, "needs": if i == 4 { json!("ffmpeg") } else { json!(null) } })).collect::<Vec<_>>() })));
  a.convert_pick = Some(1);
  a.tray = (0..5).map(|i| sys::tray::Tray { key: format!("9:{i}"), id: i, tip: name("Updater"), ..Default::default() }).collect();
  for i in 0..21 {
    a.clock.front(Some(if i < 16 { "C:\\Chrome.exe" } else { "C:\\Nova.exe" }.into()), a.now - 4000 + i * 200, &a.today.key(), 0);
  }
  a.walls = (Some("C:\\1.jpg".into()), (0..14).map(|i| format!("C:\\{i}.jpg")).collect());
  a.app_menu("C:\\Chrome.exe");
  let px = wallpaper(1280, 800, false);
  a.shot = Some(crate::app::Shot { path: "C:\\s.png".into(), image: Rc::new(Image::new(1280, 800, px).unwrap()), marks: {
    use crate::marks::{Mark, Tool};
    let image = Image::new(1280, 800, wallpaper(1280, 800, false)).unwrap();
    [(Tool::Pen, (100.0, 100.0), (400.0, 300.0)), (Tool::Arrow, (500.0, 120.0), (760.0, 300.0)), (Tool::Box, (80.0, 380.0), (420.0, 560.0)), (Tool::Text, (520.0, 420.0), (520.0, 420.0)), (Tool::Blur, (800.0, 380.0), (1100.0, 470.0)), (Tool::Crop, (40.0, 40.0), (1200.0, 760.0))]
      .into_iter()
      .enumerate()
      .map(|(i, (tool, from, to))| {
        let mut m = Mark::new(tool, from, i, "Look here");
        m.drag(to);
        assert!(m.done(&image));
        m
      })
      .collect()
  }, tool: crate::marks::Tool::Text, drawing: true, zoom: 1.0, pan: (0.0, 0.0), colour: 0 });
  a
}

pub fn picture(gpu: &Gpu, a: &App, t: Theme, size: (i32, i32), scale: f32, light: bool, prepare: impl FnOnce(&mut Pane)) -> (Pane, Image) {
  let area = RECT { left: 0, top: 0, right: size.0, bottom: size.1 };
  let place = RECT { top: (size.1 - (760.0 * scale) as i32).max(0), ..area };
  let screen = win::Screen { id: 1, area, work: area, scale, main: true };
  let mut p = Pane::new(screen, HWND::default(), HWND::default(), place);
  let px = wallpaper(size.0 as usize, size.1 as usize, light);
  p.set_scene(Scene { w: size.0 as usize, h: size.1 as usize, bgra: px.clone() });
  prepare(&mut p);
  let (w, h) = (size.0 as u32, (place.bottom - place.top) as u32);
  let cut = px[(place.top as usize * w as usize * 4)..].to_vec();
  let back = Rc::new(Image::new(w, h, cut).unwrap());
  let mut out = vec![];
  for _ in 0..7 {
    p.memory.anims.reduced = true;
    p.memory.anims.begin(0.1);
    p.memory.hits.clear();
    p.memory.thumbs.clear();
    out = gpu.picture(w, h, scale, |c| {
      c.image(&back, rect(0.0, 0.0, w as f32 / scale, h as f32 / scale), 0.0, 1.0, false);
      p.paint(gpu, a, t, c);
    }).unwrap();
    p.memory.anims.end();
  }
  (p, Image::new(w, h, out).unwrap())
}

fn glance(gpu: &Gpu, a: &App, t: Theme, size: (i32, i32), scale: f32, prepare: impl FnOnce(&mut Pane)) -> Pane {
  picture(gpu, a, t, (size.0 / 4, size.1 / 4), scale / 4.0, false, prepare).0
}

fn themes() -> [(&'static str, Theme, bool); 3] {
  [("dark", Theme::new(true, false, hex(0x4f8cff)), false), ("light", Theme::new(false, false, hex(0x0067c0)), true), ("contrast", Theme::new(true, true, hex(0x1aebff)), false)]
}

const CARDS: [Panel; 6] = [Panel::Mail, Panel::Tasks, Panel::Trades, Panel::Financials, Panel::Observatory, Panel::Orbit];

pub fn card_state(a: &mut App, state: &str) {
  match state {
    "empty" => a.today_data = crate::data::read(&json!({ "at": a.now * 1000, "tasks": { "today": 0, "all": 4 }, "orbit": { "habits": [] } })),
    "upcoming" => a.today_data = crate::data::read(&json!({ "at": a.now * 1000, "tasks": { "today": 0, "all": 12, "upcoming": 10, "items": [{ "id": "u1", "title": "Finish the lab report on operational amplifiers and hand it in", "detail": "Tomorrow, 9:00 AM" }, { "id": "u2", "title": "Pay rent", "detail": "Sat, Dec 12" }] } })),
    "private" => a.cfg.private = true,
    "closed" => (a.luna_up, a.today_data.at) = (false, a.now * 1000 - 7_200_000),
    "never" => (a.luna_up, a.today_data) = (false, Default::default()),
    "loading" => a.today_data = Default::default(),
    "ticked" => _ = a.sending.insert("task:t1".into()),
    "answer" => a.shown_quiz = true,
    _ => {}
  }
}

const STATES: [&str; 8] = ["empty", "upcoming", "private", "closed", "never", "loading", "ticked", "answer"];

const DISKS: [&str; 13] = ["picked", "sure", "cleaning", "open", "scanning", "first", "delete", "bin", "none", "private", "inside", "inside-scan", "inside-none"];

pub fn disk_state(a: &mut App, state: &str, long: bool) {
  use sys::caches::Kind;
  let home = if long { "C:\\Users\\Me\\Documents\\a folder with a very long name that never seems to stop\\and another one inside it" } else { "C:\\Users\\Me\\Documents" };
  let folder = |n: &str, gb: u64, stays| sys::space::Folder { path: format!("{home}\\{n}"), size: gb << 30, git: n == "luna", stays };
  let mut folders = vec![folder("wsl\\disk", 160, Some("")), folder("Videos\\2025", 45, None), folder("luna", 20, None), folder("Games\\Big\\data", 12, None)];
  folders.insert(1, sys::space::Folder { path: "C:\\$Recycle.Bin".into(), size: 50 << 30, git: false, stays: Some("") });
  let cache = |i: usize| {
    let (n, kind) = [("app\\target", Kind::Rust), ("web\\node_modules", Kind::Node), ("npm-cache", Kind::Npm), ("Temp", Kind::Temp)][i % 4];
    sys::space::Cache { path: format!("{home}\\p{i}\\{n}"), size: (9 << 30) / (i as u64 + 1), touched: a.now - if i < 5 { 40 * 86400 } else { i as i64 * 4000 }, kind, stays: i == 1 }
  };
  let caches = (0..if long { 260 } else { 11 }).map(cache).collect();
  a.stats.iter_mut().for_each(|s| s.gpus = vec![]);
  a.battery = None;
  a.space.open = true;
  a.space.found = Some(sys::space::Found { at: a.now - 700, folders, caches });
  let f = a.space.found.as_mut().unwrap();
  match state {
    "scanning" => a.space.scan = Some((190 << 30, 210_400)),
    "first" => (a.space.scan, a.space.found) = (Some((12 << 30, 4_100)), None),
    "delete" => (f.folders, a.space.asking) = (vec![], Some(f.caches[0].path.clone())),
    "picked" | "sure" => {
      let plan = |path: &str, size, kind| sys::clean::Plan { path: path.into(), size, kind, git: false };
      a.space.picked = vec![plan(&f.folders[3].path, f.folders[3].size, None), plan(&f.caches[0].path, f.caches[0].size, Some(Kind::Rust))];
      a.space.sure = state == "sure";
    }
    "cleaning" => {
      a.space.busy = Some(f.folders[3].path.clone());
      a.space.queue = [sys::clean::Plan { path: f.caches[0].path.clone(), size: 1, kind: Some(Kind::Rust), git: false }].into();
      a.space.batch.all = 2;
    }
    "bin" => a.space.asking = Some(f.folders[3].path.clone()),
    "none" => (f.folders, f.caches) = (vec![], vec![]),
    "inside" => {
      f.folders.truncate(4);
      f.caches.truncate(2);
      a.space.of = Some(home.into());
    }
    "inside-scan" => (a.space.scan, a.space.found, a.space.of) = (Some((12 << 30, 4_100)), None, Some(home.into())),
    "inside-none" => (f.folders, f.caches, a.space.of) = (vec![], vec![], Some("D:\\".into())),
    "private" => a.cfg.private = true,
    _ => {}
  }
}

const APPS: [&str; 22] = ["list", "used", "picked", "last", "search", "empty", "problem", "ask", "ask-many", "run", "open", "stopped", "left", "left-many", "scanning", "sure", "saved", "clean", "done", "undone", "orphans", "private"];

pub fn app_state(a: &mut App, state: &str, long: bool) {
  use crate::uninstall::{Done, Fate, Last, Left, Page, Sort};
  use sys::installed::Program;
  use sys::leftovers::{Gone, Group, Item, Thing};
  use sys::roots::Hive;
  let names = [("Blender", "Blender Foundation"), ("Handy Notes", "Acme"), ("Some Game: The Very Long Subtitle That Goes On, Complete Collector's Edition", "A studio with a remarkably long company name GmbH & Co. KG"), ("OBS Studio", "OBS Project"), ("Old Tool", ""), ("Photo Editor", "Pictures Inc."), ("Terminal", "Acme")];
  let program = |i: usize| {
    let (name, maker) = names[i % names.len()];
    let store = i % names.len() == 5;
    let name = if i < names.len() { name.to_string() } else { format!("{name} {i}") };
    Program { id: format!("p{i}"), key: format!("p{i}"), name, maker: maker.into(), hive: (!store).then_some(Hive::User), size: if i % 5 == 4 { 0 } else { (46u64 << 30) / (i as u64 * i as u64 + 1) }, at: a.now - i as i64 * 9 * 86400, used: if i % 4 == 3 { 0 } else { a.now - i as i64 * 7000 }, broken: i % names.len() == 4, ..Default::default() }
  };
  let list: Vec<Program> = (0..if long { 340 } else { 7 }).map(program).collect();
  let thing = |t: Thing, why: &str, size: u64, group, admin| Item { thing: t, app: list[1].name.clone(), why: why.into(), size, group, admin };
  let folder = |p: &str| Thing::Folder { path: format!("C:\\Users\\Me\\AppData\\{}{p}", if long { "Local\\A folder with a very long name\\and another one that goes on and on inside it\\" } else { "" }) };
  let mut items = vec![
    thing(folder("Local\\Programs\\Handy Notes"), "It was installed here", 340 << 20, Group::Sure, false),
    thing(Thing::Folder { path: "C:\\Program Files\\Handy Notes".into() }, "It was installed here", 12 << 20, Group::Sure, true),
    thing(Thing::Value { hive: Hive::User, path: "Microsoft\\Windows\\CurrentVersion\\Run".into(), name: "Handy Notes".into() }, "Points to notes.exe of this app", 0, Group::Sure, false),
    thing(Thing::Service { name: "HandyNotesUpdater".into() }, "Points to updater.exe of this app", 0, Group::Sure, true),
    thing(Thing::Task { path: "\\Handy Notes update".into() }, "Points to updater.exe of this app", 0, Group::Sure, false),
    thing(folder("Local\\handy-notes-updater"), "Same name as the app", 88 << 20, Group::Guess, false),
    thing(Thing::Key { hive: Hive::Machine, path: "Acme\\Handy Notes".into() }, "Same name, under its maker", 0, Group::Guess, true),
    thing(folder("Roaming\\Handy Notes"), "Same name as the app", 1200 << 20, Group::Saved, false),
    thing(Thing::Key { hive: Hive::User, path: "Handy Notes".into() }, "Its settings, which can hold saves or sign-ins", 0, Group::Saved, false),
  ];
  let gone = |n: usize| list[1..=n].iter().map(Gone::from).collect::<Vec<_>>();
  let now = a.now;
  let u = &mut a.uninstall;
  u.list = Some(list.clone());
  let fates = |f: Vec<Fate>| list.iter().cloned().zip(f).collect::<Vec<_>>();
  let failed = Fate::Failed("Its uninstaller ended, but the app is still installed".into());
  let mut left = Left { gone: gone(1), items: Some(items.clone()), ticked: (0..5).collect(), ..Default::default() };
  match state {
    "used" => (u.sort, u.measuring) = (Sort::Used, true),
    "picked" => u.picked = vec!["p2".into(), "p0".into(), "p5".into()],
    "last" => u.last = Some(Last { path: "x".into(), name: list[2].name.clone(), at: now - 900 }),
    "empty" => u.list = Some(vec![]),
    "problem" => u.problem = Some("Luna does not uninstall Microsoft Visual C++ 2015-2022 Redistributable (x64). Other apps need this to run.".into()),
    "ask" => (u.page, u.picked) = (Page::Ask, vec!["p1".into()]),
    "ask-many" => (u.page, u.picked) = (Page::Ask, list.iter().take(6).map(|p| p.id.clone()).collect()),
    "run" => (u.page, u.queue) = (Page::Run, fates(vec![Fate::Gone, Fate::Running, Fate::Waiting, Fate::Waiting])),
    "open" => (u.page, u.queue) = (Page::Run, fates(vec![Fate::Gone, failed, Fate::StillOpen, Fate::Waiting])),
    "stopped" => (u.page, u.queue) = (Page::Run, fates(vec![failed, Fate::Skipped])),
    "left" => (u.page, u.left) = (Page::Left, left),
    "left-many" => {
      left.gone = gone(3);
      (u.page, u.left, u.queue) = (Page::Left, left, fates(vec![failed, Fate::Gone, Fate::Broken]));
    }
    "scanning" => (u.page, u.left) = (Page::Left, Left { gone: gone(1), ..Default::default() }),
    "sure" => (u.page, u.left, u.asking) = (Page::Left, left, Some(Group::Sure)),
    "saved" => {
      left.ticked.extend([7, 8]);
      (u.page, u.left, u.asking) = (Page::Left, left, Some(Group::Saved));
    }
    "clean" => (u.page, u.left) = (Page::Left, Left { gone: gone(2), items: Some(vec![]), ..Default::default() }),
    "done" => (u.page, u.done) = (Page::Done, Some(Done { count: 5, size: 352 << 20, undo: true, undone: false, failed: vec![(items[0].thing.place(), "notes.exe runs from here. Close it first".into()), (items[3].thing.place(), "You did not allow it".into())] })),
    "undone" => (u.page, u.done) = (Page::Done, Some(Done { count: 5, undone: true, ..Default::default() })),
    "orphans" => {
      items.retain(|i| i.group != Group::Sure);
      items[1].app = String::new();
      (u.page, u.left) = (Page::Left, Left { orphans: true, items: Some(items), ..Default::default() });
    }
    "private" => a.cfg.private = true,
    "search" => a.set_text(Field::Apps, if long { "zzz" } else { "acme" }),
    _ => {}
  }
}

const TIDY: [&str; 5] = ["one", "many", "private", "moved", "menu"];

fn tidy_state(a: &mut App, state: &str) {
  use crate::sys::downloads::New;
  use crate::tidy::{Do, Homes, Told};
  let root = "C:\\Users\\Me\\";
  a.moments.clear();
  a.claude.sessions.clear();
  (a.cfg.pill.nova, a.luna_up) = (false, true);
  a.tidy.homes = Homes { downloads: format!("{root}Downloads"), folders: vec![(crate::tidy::Group::Pictures, format!("{root}Pictures")), (crate::tidy::Group::Documents, format!("{root}Documents")), (crate::tidy::Group::Installers, format!("{root}Downloads\\Installers"))] };
  a.cfg.private = state == "private";
  let names = ["Quarterly report with a very long name for the board.pdf", "b.pdf", "c.pdf"];
  let list = names.iter().take(if state == "many" { 3 } else { 1 }).map(|n| New { path: format!("{root}Downloads\\{n}"), name: n.to_string(), site: String::new() }).collect();
  a.on_tidy(Told::New(list));
  match state {
    "moved" => {
      let o = a.tidy.now.take().unwrap();
      let moved = crate::tidy::Moved { at: format!("{root}Documents\\{}", names[0]), file: o.files[0].clone() };
      a.on_tidy(Told::Moved(o, vec![moved], vec![]));
    }
    "menu" => {
      let id = a.tidy.now.as_ref().unwrap().id;
      a.act(Act::Tidy(Do::Other(id)));
    }
    _ => {}
  }
}

fn panels() -> Vec<(String, Panel, Tab)> {
  let mut all: Vec<_> = TABS.iter().map(|(t, _, n)| (format!("home-{}", n.to_lowercase()), Panel::Home, *t)).collect();
  all.extend([Panel::Start, Panel::Clips, Panel::Quick, Panel::Mail, Panel::Tasks, Panel::Trades, Panel::Financials, Panel::Observatory, Panel::Orbit, Panel::Weather, Panel::Calendar, Panel::Github, Panel::Time, Panel::Limits, Panel::Wallpaper, Panel::Switcher, Panel::Menu, Panel::Preview, Panel::Shot, Panel::Overflow].map(|p| (format!("{p:?}").to_lowercase(), p, Tab::Now)));
  all
}

const RINGS: [&str; 7] = ["cpu", "ram", "igpu", "gpu", "disk", "network", "limits"];

fn hover(p: &mut Pane, ring: &str) {
  hover_on(p, format!("bar/{ring}"));
}

fn hover_on(p: &mut Pane, key: String) {
  p.memory.hot = Some(key.clone());
  p.tip = Some(crate::pane::Tip { key, text: "\n".into(), at: rect(700.0, p.size().1 - 40.0, 30.0, 40.0), since: std::time::Instant::now(), left: None });
  p.tip_shown = true;
}

#[test]
fn the_bar_runs_from_luna_to_the_calendar() {
  sys::com_worker();
  let (gpu, dir) = (Gpu::new().unwrap(), tempfile::tempdir().unwrap());
  let mut a = demo(dir.path(), false);
  let t = Theme::new(true, false, hex(0x4f8cff));
  let p = glance(&gpu, &a, t, (1920, 1080), 1.0, |_| {});
  let at = |k: &str| p.memory.hits.iter().find(|h| h.key == format!("bar/{k}")).unwrap_or_else(|| panic!("{k}")).at.x;
  let order = ["pill", "mail", "tasks", "weather", "start", "cpu", "limits", "bin", "convert", "system", "terminal", "quick", "clock", "calendar"].map(at);
  assert!(order.windows(2).all(|w| w[0] < w[1]), "{order:?}");
  assert_eq!(p.memory.hits.iter().filter(|h| h.key.starts_with("bar/limits")).count(), 1);
  let gpu_ring = |a: &App| crate::views::bar::entries(a, &gpu).iter().any(|e| e.key == "gpu");
  assert!(gpu_ring(&a));
  a.stats.as_mut().unwrap().gpus.iter_mut().filter(|g| g.kind == "discrete").for_each(|g| g.asleep = true);
  assert!(!gpu_ring(&a));
  let shown = |a: &App| a.limit_shown().map(|(l, _)| l.provider.clone()).unwrap();
  assert_eq!(shown(&a), "claude");
  a.act(Act::NextLimit);
  assert_eq!(shown(&a), "codex");
  assert_eq!(a.saved.limit.as_deref(), Some("codex:Work"));
  a.act(Act::NextLimit);
  assert_eq!(shown(&a), "claude");
}

#[test]
fn hovering_a_ring_tells_its_details() {
  sys::com_worker();
  let (gpu, dir) = (Gpu::new().unwrap(), tempfile::tempdir().unwrap());
  let a = demo(dir.path(), false);
  let t = Theme::new(true, false, hex(0x4f8cff));
  for (ring, has) in RINGS.iter().zip([&["CPU\t23%", "Temperature\t61°", "Speed\t3.4 GHz"][..], &["RAM\t81%", "In use\t13.0 GB of 16.0 GB"], &["Integrated GPU\t78%", "Temperature\t70°"], &["GPU\t12%", "Temperature\t48°", "Memory\t2.0 GB of 8.0 GB"], &["Disk\t34% active", "C:\t96.0 GB free of 476 GB"], &["Down\t1.2 MB/s"], &["Claude\tPersonal", "62% used"]]) {
    let p = glance(&gpu, &a, t, (1920, 1080), 1.25, |p| hover(p, ring));
    let text = &p.tip.as_ref().unwrap().text;
    for x in has {
      assert!(text.contains(x), "{ring}: {x:?} not in {text:?}");
    }
  }
}

#[test]
#[ignore]
fn save_every_look() {
  sys::com_worker();
  let out = std::path::PathBuf::from(std::env::var_os("LUNA_LOOKS").expect("LUNA_LOOKS names a folder"));
  let only = std::env::var("LUNA_LOOK").unwrap_or_default();
  std::fs::create_dir_all(&out).unwrap();
  let gpu = Gpu::new().unwrap();
  let dir = tempfile::tempdir().unwrap();
  for (theme, t, light) in themes() {
    for (kind, size, scale) in [("full", (1920, 1080), 1.25f32), ("small", (1366, 768), 1.5)] {
      for (name, panel, tab) in panels() {
        let file = format!("{theme}-{kind}-{name}.png");
        if !file.contains(&only) {
          continue;
        }
        let mut a = demo(dir.path(), kind == "small");
        a.tab = tab;
        a.open = Some(Open { panel, screen: 1, from: "pill".into(), at: (panel == Panel::Menu).then_some((300.0, 500.0)) });
        let (_, i) = picture(&gpu, &a, t, size, scale, light, |_| {});
        pictures::save_png(&out.join(file), &i).unwrap();
      }
      let file = format!("{theme}-{kind}-home-system-apps.png");
      if file.contains(&only) {
        let mut a = demo(dir.path(), kind == "small");
        a.tab = Tab::System;
        a.ending = Some("app2".into());
        a.stats.iter_mut().for_each(|s| (s.gpus, s.disks) = (vec![], vec![]));
        a.battery = None;
        a.open = Some(Open { panel: Panel::Home, screen: 1, from: "pill".into(), at: None });
        let (_, i) = picture(&gpu, &a, t, size, scale, light, |_| {});
        pictures::save_png(&out.join(file), &i).unwrap();
      }
      for state in DISKS {
        let file = format!("{theme}-{kind}-home-system-disks-{state}.png");
        if file.contains(&only) {
          let mut a = demo(dir.path(), kind == "small");
          (a.tab, a.open) = (Tab::System, Some(Open { panel: Panel::Home, screen: 1, from: "pill".into(), at: None }));
          disk_state(&mut a, state, kind == "small");
          let (_, i) = picture(&gpu, &a, t, size, scale, light, |p| _ = p.memory.scrolls.insert("home:System/list".into(), crate::ui::Scroll { to: 150.0, full: 5000.0, ..Default::default() }));
          pictures::save_png(&out.join(file), &i).unwrap();
        }
      }
      for state in APPS {
        let file = format!("{theme}-{kind}-home-apps-{state}.png");
        if file.contains(&only) {
          let mut a = demo(dir.path(), kind == "small");
          (a.tab, a.open) = (Tab::Apps, Some(Open { panel: Panel::Home, screen: 1, from: "pill".into(), at: None }));
          app_state(&mut a, state, kind == "small");
          let (_, i) = picture(&gpu, &a, t, size, scale, light, |_| {});
          pictures::save_png(&out.join(file), &i).unwrap();
        }
      }
      for (state, panel) in STATES.iter().flat_map(|s| CARDS.map(|p| (s, p))) {
        let file = format!("{theme}-{kind}-{}-{state}.png", format!("{panel:?}").to_lowercase());
        if file.contains(&only) {
          let mut a = demo(dir.path(), kind == "small");
          card_state(&mut a, state);
          a.open = Some(Open { panel, screen: 1, from: "pill".into(), at: None });
          let (_, i) = picture(&gpu, &a, t, size, scale, light, |_| {});
          pictures::save_png(&out.join(file), &i).unwrap();
        }
      }
      for state in TIDY {
        let file = format!("{theme}-{kind}-pill-tidy-{state}.png");
        if file.contains(&only) {
          let mut a = demo(dir.path(), kind == "small");
          tidy_state(&mut a, state);
          a.open = (state == "menu").then(|| Open { panel: Panel::Menu, screen: 1, from: "pill".into(), at: Some((210.0, 480.0)) });
          let (_, i) = picture(&gpu, &a, t, size, scale, light, |_| {});
          pictures::save_png(&out.join(file), &i).unwrap();
        }
      }
      for ring in RINGS {
        let file = format!("{theme}-{kind}-ring-{ring}.png");
        if file.contains(&only) {
          let a = demo(dir.path(), kind == "small");
          let (_, i) = picture(&gpu, &a, t, size, scale, light, |p| hover(p, ring));
          pictures::save_png(&out.join(file), &i).unwrap();
        }
      }
    }
  }
}

fn save_a_look(a: &App, name: &str) {
  let Some(out) = std::env::var_os("LUNA_LOOKS") else { return };
  sys::com_worker();
  let (_, i) = picture(&Gpu::new().unwrap(), a, Theme::new(true, false, hex(0x4f8cff)), (1920, 1080), 1.25, false, |_| {});
  pictures::save_png(&std::path::Path::new(&out).join(format!("{name}.png")), &i).unwrap();
}

#[test]
fn loading_rows_shimmer_until_less_motion_is_asked_for() {
  sys::com_worker();
  let (gpu, dir) = (Gpu::new().unwrap(), tempfile::tempdir().unwrap());
  let t = Theme::new(true, false, hex(0x4f8cff));
  let mut a = demo(dir.path(), false);
  (a.tab, a.open) = (Tab::System, Some(Open { panel: Panel::Home, screen: 1, from: "pill".into(), at: None }));
  disk_state(&mut a, "first", false);
  let size = (1920, 1080);
  let (mut p, still) = picture(&gpu, &a, t, size, 1.25, false, |p| _ = p.memory.scrolls.insert("home:System/list".into(), crate::ui::Scroll { to: 150.0, full: 5000.0, ..Default::default() }));
  assert!(!p.memory.anims.busy);
  let (w, h) = (still.w, still.h);
  let mut frame = |dt: f32, reduced: bool| {
    (p.memory.anims.reduced, p.memory.anims.pace) = (reduced, 1.0);
    p.memory.anims.begin(dt);
    let out = gpu.picture(w, h, 1.25, |c| p.paint(&gpu, &a, t, c)).unwrap();
    p.memory.anims.end();
    (out, p.memory.anims.busy)
  };
  let (one, busy) = frame(0.7, false);
  let (two, _) = frame(0.8, false);
  assert!(busy && one != two);
  if let Some(out) = std::env::var_os("LUNA_LOOKS") {
    for (n, px) in [("one", &one), ("two", &two)] {
      pictures::save_png(&std::path::Path::new(&out).join(format!("shimmer-{n}.png")), &Image::new(w, h, px.clone()).unwrap()).unwrap();
    }
  }
  let (one, busy) = frame(0.7, true);
  assert!(!busy && one == frame(0.2, true).0);
}

#[test]
fn panels_survive_every_frame_of_opening_and_closing() {
  sys::com_worker();
  let gpu = Gpu::new().unwrap();
  let dir = tempfile::tempdir().unwrap();
  let t = Theme::new(true, false, hex(0x4f8cff));
  let area = RECT { left: 0, top: 0, right: 200, bottom: 120 };
  for windows in [0, 1, 40] {
    let mut a = if windows == 1 { App::new(Work::quiet(), dir.path().join("c"), dir.path().join("d")) } else { demo(dir.path(), true) };
    a.windows = (0..windows).map(|i| win::Win { id: i + 1, title: format!("Window {i}"), app: format!("a{i}"), exe: String::new(), screen: 1, minimized: false }).collect();
    a.recent = a.windows.iter().map(|w| w.id).collect();
    for (_, panel, tab) in panels() {
      let mut p = Pane::new(win::Screen { id: 1, area, work: area, scale: 0.25, main: true }, HWND::default(), HWND::default(), area);
      p.set_scene(Scene::flat(200, 120, [40, 40, 40]));
      (a.tab, a.pick) = (tab, windows.max(1) as usize - 1);
      for frame in 0..24 {
        a.open = (frame < 16).then(|| Open { panel, screen: 1, from: "pill".into(), at: None });
        p.memory.anims.pace = 1.0;
        p.memory.anims.begin(0.03);
        p.memory.hits.clear();
        p.memory.thumbs.clear();
        gpu.picture(200, 120, 0.25, |c| p.paint(&gpu, &a, t, c)).unwrap();
        p.memory.anims.end();
      }
    }
  }
}

#[test]
fn every_panel_draws_and_stays_inside() {
  sys::com_worker();
  let gpu = Gpu::new().unwrap();
  let dir = tempfile::tempdir().unwrap();
  let t = Theme::new(true, false, hex(0x4f8cff));
  for (name, panel, tab) in panels() {
    for full in [true, false] {
      let mut a = if full { demo(dir.path(), true) } else { App::new(Work::quiet(), dir.path().join("c"), dir.path().join("d")) };
      a.tab = tab;
      a.open = Some(Open { panel, screen: 1, from: "pill".into(), at: None });
      let p = glance(&gpu, &a, t, (1280, 720), 1.5, |_| {});
      let (w, h) = p.size();
      assert!(p.panel_at[0].w > 0.0, "{name} never opened");
      for r in p.pieces.iter().chain([&p.panel_at[0]]) {
        assert!(r.x >= 0.0 && r.r() <= w + 0.5 && r.y >= 0.0 && r.b() <= h + 0.5, "{name} full {full}: {r:?} outside {w} by {h}");
      }
      assert!(p.memory.hits.iter().filter(|h| h.on && h.role != crate::ui::Role::Still).all(|h| !h.name.is_empty()), "{name}: a control has no name");
      let mut keys: Vec<&String> = p.memory.hits.iter().map(|h| &h.key).collect();
      keys.sort();
      keys.windows(2).for_each(|k| assert_ne!(k[0], k[1], "{name}: two controls share a key"));
      assert!(p.memory.scrolls.get(&format!("{panel:?}/panel")).is_some_and(|s| s.full > 0.0), "{name} full {full}: nothing drawn");
      let field = p.memory.hits.iter().find(|h| h.act == Act::Edit(Field::Start));
      assert_eq!(field.is_some(), panel == Panel::Start);
    }
  }
}

#[test]
fn the_cleanup_question_comes_into_view_and_private_mode_offers_none() {
  use crate::space::Do;
  sys::com_worker();
  let (gpu, dir) = (Gpu::new().unwrap(), tempfile::tempdir().unwrap());
  let show = |state: &str| {
    let mut a = demo(dir.path(), true);
    (a.tab, a.open) = (Tab::System, Some(Open { panel: Panel::Home, screen: 1, from: "pill".into(), at: None }));
    disk_state(&mut a, state, true);
    glance(&gpu, &a, Theme::new(true, false, hex(0x4f8cff)), (1366, 768), 1.5, |_| {})
  };
  let p = show("bin");
  let yes = p.memory.hits.iter().find(|h| matches!(&h.act, Act::Space(Do::Clean(p)) if p.kind.is_none())).unwrap();
  let view = p.memory.scrolls["home:System/list"].at;
  assert!(yes.at.h > 25.0 && yes.at.y >= view.y && yes.at.b() <= view.b(), "{:?} is outside {view:?}", yes.at);
  let asks = |p: &Pane| p.memory.hits.iter().filter(|h| matches!(h.act, Act::Space(Do::Ask(_) | Do::Clean(_)))).count();
  assert!(asks(&p) > 0);
  assert_eq!(asks(&show("private")), 0);
}

#[test]
fn every_uninstall_page_is_named_whole_and_private_mode_shows_none() {
  use crate::uninstall::Do;
  sys::com_worker();
  let (gpu, dir) = (Gpu::new().unwrap(), tempfile::tempdir().unwrap());
  for long in [false, true] {
    for state in APPS {
      let mut a = demo(dir.path(), true);
      (a.tab, a.open) = (Tab::Apps, Some(Open { panel: Panel::Home, screen: 1, from: "pill".into(), at: None }));
      app_state(&mut a, state, long);
      let p = glance(&gpu, &a, Theme::new(true, false, hex(0xffffff)), (1366, 768), 1.5, |_| {});
      let hits: Vec<_> = p.memory.hits.iter().filter(|h| h.key.starts_with("home:Apps:")).collect();
      assert!(hits.iter().filter(|h| h.on).all(|h| !h.name.is_empty()), "{state}");
      let mut keys: Vec<&String> = hits.iter().map(|h| &h.key).collect();
      keys.sort();
      keys.windows(2).for_each(|k| assert_ne!(k[0], k[1], "{state}: two controls share a key"));
      let panel = p.memory.hits.iter().find(|h| h.key == "Home/ground").unwrap().at;
      assert!(hits.iter().filter(|h| h.on).all(|h| h.at.x >= panel.x && h.at.r() <= panel.r() + 0.5 && h.at.b() <= panel.b() + 0.5), "{state}");
      if state == "private" {
        assert!(hits.is_empty());
      } else if state != "scanning" {
        assert!(!hits.is_empty(), "{state}");
      }
      if ["sure", "saved"].contains(&state) {
        assert!(hits.iter().any(|h| h.on && h.act == Act::Uninstall(Do::Yes) && h.at.h > 20.0), "{state}");
      }
    }
  }
}

#[test]
fn luna_icons_count_what_is_left_and_follow_the_installed_pages() {
  sys::com_worker();
  let (gpu, dir) = (Gpu::new().unwrap(), tempfile::tempdir().unwrap());
  let mut a = App::new(Work::quiet(), dir.path().join("a"), dir.path().join("b"));
  a.now = a.today.start() + 12 * 3600;
  assert_eq!(crate::pill::pick(&a).key, "luna");
  let seen = |a: &App| -> Vec<(String, Option<(i64, crate::app::Mood)>)> { crate::views::bar::entries(a, &gpu).into_iter().filter(|e| crate::views::bar::LUNA.contains(&e.key.as_str()) || e.key == "calendar").map(|e| (e.key, e.badge)).collect() };
  let count = |a: &App, k: &str| seen(a).into_iter().find(|e| e.0 == k).unwrap().1;
  assert_eq!(seen(&a).len(), 7);
  assert!(seen(&a).iter().all(|e| e.1.is_none()));
  let at = |h: i64| (a.now + h * 3600) * 1000;
  let event = |h: i64| json!({ "id": h.to_string(), "title": "Call", "kind": "event", "at": at(h), "end": at(h + 1) });
  let data = |packages: serde_json::Value, today: i64| crate::data::read(&json!({
    "at": at(0), "packages": packages, "tasks": { "today": today, "all": 9 }, "mail": [{ "id": "m", "title": "Acme", "unread": true }, { "id": "n", "title": "Read" }], "study": { "due": 12 },
    "events": [event(-3), event(0), event(2), event(30), { "id": "t", "title": "Lab", "kind": "task", "at": at(1), "end": at(1) }],
    "orbit": { "habits": [{ "id": "h", "done": true }, { "id": "i" }] }
  }));
  let all = json!(["mail", "tasks", "trades", "financials", "observatory", "orbit"]);
  a.today_data = data(all.clone(), 3);
  assert_eq!([count(&a, "mail"), count(&a, "tasks"), count(&a, "trades"), count(&a, "observatory"), count(&a, "orbit"), count(&a, "calendar")].map(|b| b.map(|b| b.0)), [Some(1), Some(3), None, Some(12), Some(1), Some(2)]);
  let some_left = count(&a, "tasks").unwrap().1;
  a.today_data = data(all, 0);
  let (n, done) = count(&a, "tasks").unwrap();
  assert!(n == 9 && done != some_left);
  a.today_data = data(json!(["tasks"]), 3);
  assert_eq!(seen(&a).into_iter().map(|e| e.0).collect::<Vec<_>>(), ["tasks", "calendar"]);
  a.today_data.at -= 3 * 86_400_000;
  assert_eq!(count(&a, "tasks"), None);
}

#[test]
fn every_luna_icon_opens_its_own_card_and_closes_it_again() {
  sys::com_worker();
  let (gpu, dir) = (Gpu::new().unwrap(), tempfile::tempdir().unwrap());
  let mut a = demo(dir.path(), true);
  let entries = crate::views::bar::entries(&a, &gpu);
  for (item, panel) in crate::views::bar::LUNA.iter().zip(CARDS) {
    let e = entries.iter().find(|e| e.key == *item).unwrap();
    assert_eq!(e.act, Act::Open(panel));
    a.show(panel, 1, item, None);
    assert!(a.is_open(panel));
    a.show(panel, 1, item, None);
    assert!(!a.is_open(panel), "{item}");
  }
}

#[test]
fn cards_stay_inside_in_every_state_and_hide_what_is_private() {
  sys::com_worker();
  let (gpu, dir) = (Gpu::new().unwrap(), tempfile::tempdir().unwrap());
  let t = Theme::new(true, false, hex(0x4f8cff));
  for (state, panel) in STATES.iter().flat_map(|s| CARDS.map(|p| (s, p))) {
    let mut a = demo(dir.path(), true);
    card_state(&mut a, state);
    a.open = Some(Open { panel, screen: 1, from: "pill".into(), at: None });
    let p = glance(&gpu, &a, t, (1366, 768), 1.5, |_| {});
    let hits: Vec<_> = p.memory.hits.iter().filter(|h| h.key.starts_with(&format!("{panel:?}/")) && !h.key.ends_with("/ground")).collect();
    assert!(!hits.is_empty() || *state == "loading", "{state} {panel:?}");
    assert!(hits.iter().all(|h| !h.name.is_empty() && h.at.x >= p.panel_at[0].x && h.at.r() <= p.panel_at[0].r() + 0.5), "{state} {panel:?}");
    if *state == "private" && panel != Panel::Tasks && panel != Panel::Orbit && panel != Panel::Observatory {
      assert!(hits.iter().all(|h| !["NVDA", "Acme", "$"].iter().any(|s| h.name.contains(s))), "{panel:?}");
    }
  }
}

#[test]
fn a_task_is_ticked_once_and_comes_back_when_luna_says_no() {
  sys::com_worker();
  let (gpu, dir) = (Gpu::new().unwrap(), tempfile::tempdir().unwrap());
  let mut a = demo(dir.path(), false);
  a.open = Some(Open { panel: Panel::Tasks, screen: 1, from: "tasks".into(), at: None });
  let ticks = |a: &App| -> Vec<Act> {
    let p = glance(&gpu, a, Theme::new(true, false, hex(0x4f8cff)), (1920, 1080), 1.0, |_| {});
    p.memory.hits.iter().filter(|h| h.key.ends_with("~done")).map(|h| h.act.clone()).collect()
  };
  assert_eq!(ticks(&a)[0], Act::TaskDone("t1".into()));
  a.sending.insert("task:t1".into());
  assert!(!ticks(&a).contains(&Act::TaskDone("t1".into())));
  a.on_state("today", &json!({ "at": a.now * 1000, "tasks": { "today": 1, "items": [{ "id": "t2", "title": "Report" }] } }));
  assert!(a.sending.is_empty());
  assert_eq!(ticks(&a), [Act::TaskDone("t2".into())]);
  a.act(Act::TaskDone("t2".into()));
  assert!(a.sending.is_empty());
}

#[test]
fn the_pill_says_where_a_dragged_file_goes() {
  let dir = tempfile::tempdir().unwrap();
  let mut a = App::new(Work::quiet(), dir.path().join("a"), dir.path().join("b"));
  a.dropping = Some(true);
  assert_eq!(crate::pill::pick(&a).text, "Drop to keep in Stash");
  a.drop_on = Some(Act::Tab(crate::act::Tab::Convert));
  assert_eq!(crate::pill::pick(&a).text, "Drop to convert");
  a.dropping = Some(false);
  assert_eq!(crate::pill::pick(&a).text, "Drop to keep the text");
}

#[test]
fn a_broken_rule_is_told_once_even_after_a_restart() {
  let dir = tempfile::tempdir().unwrap();
  let start = || App::new(Work::quiet(), dir.path().join("a"), dir.path().join("b"));
  let state = |ids: &[&str]| json!({ "at": 1, "ledger": { "currency": "USD", "rules": { "trades": 3, "maxTrades": 2, "losses": 1, "alerts": ids.iter().map(|i| json!({ "id": i, "text": format!("Lost $140 on {i}") })).collect::<Vec<_>>() } } });
  let mut a = start();
  a.on_state("today", &state(&["a"]));
  let m = a.moments.last().unwrap();
  assert_eq!((m.text.as_str(), m.mood, &m.act), ("Lost $140 on a", crate::app::Mood::Warn, &Act::Open(Panel::Trades)));
  assert_eq!(crate::pill::pick(&a).key, "rule:a");
  a.on_state("today", &state(&["a"]));
  assert_eq!(a.moments.len(), 1);
  let mut a = start();
  a.cfg.private = true;
  a.on_state("today", &state(&["a"]));
  assert!(a.moments.is_empty());
  a.on_state("today", &state(&["a", "b", "c"]));
  assert_eq!(a.moments.iter().map(|m| m.key.as_str()).collect::<Vec<_>>(), ["rule:c", "rule:b"]);
  assert!(a.moments.iter().all(|m| !m.text.contains("140")));
  let mut a = start();
  a.cfg.pill.money = false;
  a.on_state("today", &state(&["d"]));
  assert!(a.moments.is_empty());
}

#[test]
fn a_slice_is_hit_only_on_its_part_of_the_ring() {
  let quarter = crate::ui::Arc { at: (50.0, 50.0), inner: 20.0, outer: 40.0, from: 0.0, to: 0.25 };
  assert!(quarter.has((71.0, 29.0)));
  assert!(!quarter.has((50.0, 50.0)) && !quarter.has((29.0, 29.0)) && !quarter.has((71.0, 71.0)) && !quarter.has((95.0, 5.0)));
  assert!(crate::ui::Arc { from: 0.75, to: 1.0, ..quarter }.has((29.0, 29.0)));
}

#[test]
fn the_vault_charts_tell_the_day_and_the_category_under_the_pointer() {
  sys::com_worker();
  let (gpu, dir) = (Gpu::new().unwrap(), tempfile::tempdir().unwrap());
  let mut a = demo(dir.path(), false);
  a.open = Some(Open { panel: Panel::Financials, screen: 1, from: "pill".into(), at: None });
  let t = Theme::new(true, false, hex(0x4f8cff));
  let p = glance(&gpu, &a, t, (1920, 1080), 1.25, |_| {});
  let hit = |k: &str| p.memory.hits.iter().find(|h| h.key.ends_with(k)).unwrap_or_else(|| panic!("{k}"));
  assert_eq!(p.under(hit("/flow2").at.mid()).unwrap().key, hit("/flow2").key);
  for k in ["/spent0", "/spent1", "/spent2"] {
    let x = hit(k).arc.unwrap();
    let (turn, r) = ((x.from + x.to) / 2.0 * std::f32::consts::TAU, (x.inner + x.outer) / 2.0);
    assert_eq!(p.under((x.at.0 + turn.sin() * r, x.at.1 - turn.cos() * r)).unwrap().key, hit(k).key);
    assert!(p.under(x.at).is_none_or(|h| h.key != hit(k).key));
  }
  for (k, has) in [("/flow2", ["Dec 22", "Income\t$640.00", "Expenses\t$106.00"]), ("/spent0", ["Food", "Spent\t$212.40", "Share\t61%"])] {
    let key = hit(k).key.clone();
    let (p, i) = picture(&gpu, &a, t, (1920, 1080), 1.25, false, |p| hover_on(p, key));
    let text = &p.tip.as_ref().unwrap().text;
    assert!(has.iter().all(|x| text.contains(x)), "{text:?}");
    if let Some(out) = std::env::var_os("LUNA_LOOKS") {
      pictures::save_png(&std::path::Path::new(&out).join(format!("tip-{}.png", &k[1..])), &i).unwrap();
    }
  }
}

#[test]
fn only_the_fills_of_today_are_listed() {
  let dir = tempfile::tempdir().unwrap();
  let mut a = demo(dir.path(), false);
  let at = |days: i64| (a.today.plus(days).start() + 36_000) * 1000;
  a.today_data = crate::data::read(&json!({ "at": at(0), "ledger": { "fills": [{ "id": "now", "at": at(0) }, { "id": "before", "at": at(-1) }] } }));
  let l = a.today_data.ledger.as_ref().unwrap();
  assert_eq!(crate::views::luna::fills_today(&a, l).iter().map(|f| f.id.as_str()).collect::<Vec<_>>(), ["now"]);
}

#[test]
fn the_trades_badge_counts_unread_fills() {
  sys::com_worker();
  let (gpu, dir) = (Gpu::new().unwrap(), tempfile::tempdir().unwrap());
  let mut a = demo(dir.path(), false);
  a.now = a.today.start() + 12 * 3600;
  let fills = json!([{ "id": "1", "text": "x", "at": a.now * 1000 }, { "id": "2", "text": "y", "at": a.now * 1000 }]);
  let mut badge = |unread: serde_json::Value| {
    a.today_data = crate::data::read(&json!({ "at": a.now * 1000, "ledger": { "fills": fills, "unread": unread } }));
    crate::views::bar::entries(&a, &gpu).into_iter().find(|e| e.key == "trades").unwrap().badge.map(|b| b.0)
  };
  assert_eq!([badge(json!(null)), badge(json!(1)), badge(json!(0))], [Some(2), Some(1), None]);
}

fn only_music(a: &mut App) {
  a.cfg.pill.modes = false;
  a.claude = Default::default();
  a.moments.clear();
  a.luna.upcoming.clear();
  a.chats.clear();
  a.converter = Default::default();
  assert_eq!(crate::pill::pick(a).key, "media");
}

#[test]
fn a_wave_drawn_apart_looks_the_same() {
  sys::com_worker();
  let (gpu, dir) = (Gpu::new().unwrap(), tempfile::tempdir().unwrap());
  let mut a = demo(dir.path(), false);
  only_music(&mut a);
  let t = Theme::new(true, false, hex(0x4f8cff));
  for scale in [1.0f32, 1.25, 1.5, 2.0] {
    let size = (1920, 1080);
    let (p, whole) = picture(&gpu, &a, t, size, scale, false, |_| {});
    let at = p.memory.wave_at.unwrap();
    assert!(p.memory.waves);
    let (p, mut rest) = picture(&gpu, &a, t, size, scale, false, |p| p.memory.wave_apart = true);
    assert!(!p.memory.waves && p.memory.wave_at == Some(at));
    let (x, y) = ((at.x * scale).floor(), (at.y * scale).floor());
    let (w, h) = (((at.r() * scale).ceil() - x) as u32, ((at.b() * scale).ceil() - y) as u32);
    let mut live = crate::anim::Anims::default();
    let bars = gpu.picture(w, h, scale, |c| c.moved(-x / scale, -y / scale, |c| crate::views::home::bars(c, &mut live, at, &a.wave, t.accent))).unwrap();
    assert_ne!(whole.bgra, rest.bgra);
    for i in 0..(w * h) as usize {
      let to = ((y as usize + i / w as usize) * size.0 as usize + x as usize + i % w as usize) * 4;
      let left = 255 - bars[i * 4 + 3] as u32;
      for k in 0..4 {
        rest.bgra[to + k] = (bars[i * 4 + k] as u32 + (rest.bgra[to + k] as u32 * left + 127) / 255) as u8;
      }
    }
    let most = whole.bgra.iter().zip(&rest.bgra).map(|(a, b)| a.abs_diff(*b)).max().unwrap();
    assert!(most <= 2, "{scale}: {most}");
  }
}

#[test]
#[ignore]
fn what_a_frame_of_music_costs() {
  use windows::core::w;
  use windows::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};
  use windows::Win32::UI::WindowsAndMessaging::{CreateWindowExW, DestroyWindow, WS_EX_NOREDIRECTIONBITMAP, WS_POPUP};
  sys::com_worker();
  unsafe { std::env::remove_var("LUNA_BAR_SOFTWARE") };
  let (gpu, dir) = (Gpu::new().unwrap(), tempfile::tempdir().unwrap());
  let mut a = demo(dir.path(), false);
  only_music(&mut a);
  let (w, h, scale) = (2880, 1520, 2.0);
  let window = unsafe { CreateWindowExW(WS_EX_NOREDIRECTIONBITMAP, w!("STATIC"), None, WS_POPUP, 0, 0, w, h, None, None, None, None) }.unwrap();
  let area = RECT { left: 0, top: 0, right: w, bottom: h };
  let mut p = Pane::new(win::Screen { id: 1, area, work: area, scale, main: true }, HWND::default(), HWND::default(), area);
  p.set_scene(Scene { w: w as usize, h: h as usize, bgra: wallpaper(w as usize, h as usize, false) });
  p.surface = Some(gpu.surface(window, w as u32, h as u32).unwrap());
  let t = Theme::new(true, false, hex(0x4f8cff));
  let cpu = || {
    let mut x = [windows::Win32::Foundation::FILETIME::default(); 4];
    let [a, b, k, u] = &mut x;
    unsafe { GetProcessTimes(GetCurrentProcess(), a, b, k, u) }.unwrap();
    [x[2], x[3]].iter().map(|f| ((f.dwHighDateTime as u64) << 32 | f.dwLowDateTime as u64) as f64 / 10_000.0).sum::<f64>()
  };
  for _ in 0..200 {
    p.draw(&gpu, &a, t, false);
  }
  assert!(!p.dirty && p.memory.waves && !p.surface.as_ref().unwrap().has_small());
  for apart in [false, true, false, true] {
    let (from, began) = (cpu(), std::time::Instant::now());
    for i in 0..1200 {
      a.wave = [0, 1, 2, 3, 4].map(|k| ((i / 10 * 7 + k * 3) % 10) as f32 / 10.0);
      assert!(if apart { p.wave(&gpu, &a, t, false) } else { p.draw(&gpu, &a, t, false) });
      assert_eq!((p.surface.as_ref().unwrap().has_small(), p.memory.waves), (apart, !apart));
    }
    println!("apart {apart}: {:.3} ms CPU a frame, {:.2} ms a frame", (cpu() - from) / 1200.0, began.elapsed().as_secs_f64() * 1000.0 / 1200.0);
  }
  a.open = Some(Open { panel: Panel::Weather, screen: 1, from: "weather".into(), at: None });
  p.draw(&gpu, &a, t, false);
  assert!(p.wave(&gpu, &a, t, false) && !p.surface.as_ref().unwrap().has_small());
  unsafe { DestroyWindow(window) }.unwrap();
}

#[test]
fn a_screenshot_leaves_memory_once_nobody_can_open_it() {
  let dir = tempfile::tempdir().unwrap();
  let mut a = demo(dir.path(), false);
  let wide = |a: &App| a.shot.as_ref().unwrap().image.w;
  a.show(Panel::Shot, 1, "pill", None);
  a.rest();
  assert_eq!(wide(&a), 1280);
  a.back();
  a.rest();
  assert_eq!((wide(&a), a.shot.as_ref().unwrap().path.as_str()), (1, "C:\\s.png"));
}

#[test]
fn a_chrome_profile_is_chrome() {
  let dir = tempfile::tempdir().unwrap();
  let mut a = App::new(Work::quiet(), dir.path().join("a"), dir.path().join("b"));
  a.installed = [("Chrome", "Google Chrome"), ("Chrome.Apps.Mail", "Mail")].map(|(id, name)| sys::apps::App { id: id.into(), name: name.into() }).to_vec();
  assert_eq!(a.known_app("Chrome.UserData.Profile2"), Some("Chrome"));
  assert_eq!(a.known_app("chrome.apps.mail"), Some("Chrome.Apps.Mail"));
  assert_eq!(a.known_app("ChromeBeta"), None);
  assert_eq!(a.known_app("C:\\Chrome.exe"), None);
}

#[test]
fn a_tip_travels_to_the_next_piece_and_leaves_after_a_moment() {
  sys::com_worker();
  let (gpu, dir) = (Gpu::new().unwrap(), tempfile::tempdir().unwrap());
  let a = demo(dir.path(), false);
  let t = Theme::new(true, false, hex(0x4f8cff));
  let mut p = glance(&gpu, &a, t, (1920, 1080), 1.0, |p| hover(p, "cpu"));
  let frame = |p: &mut Pane| {
    (p.memory.anims.pace, p.memory.anims.reduced) = (1.0, false);
    p.memory.anims.begin(0.03);
    p.memory.hits.clear();
    gpu.picture(1920, p.size().1 as u32, 1.0, |c| p.paint(&gpu, &a, t, c)).unwrap();
    p.memory.anims.end();
  };
  let from = p.memory.anims.value("tip~x").unwrap();
  p.leave_tip();
  assert!(p.tip.is_some() && p.next_tip().is_some());
  hover(&mut p, "limits");
  frame(&mut p);
  frame(&mut p);
  let on_the_way = p.memory.anims.value("tip~x").unwrap();
  (0..20).for_each(|_| frame(&mut p));
  let there = p.memory.anims.value("tip~x").unwrap();
  assert!(from < on_the_way && on_the_way < there, "{from} {on_the_way} {there}");
  p.leave_tip();
  p.tip.as_mut().unwrap().left = std::time::Instant::now().checked_sub(std::time::Duration::from_secs(1));
  (0..20).for_each(|_| frame(&mut p));
  assert!(p.tip.is_none() && !p.tip_shown);
}

#[test]
fn a_panel_over_an_app_is_solid_and_glass_over_the_desktop() {
  sys::com_worker();
  let (gpu, dir) = (Gpu::new().unwrap(), tempfile::tempdir().unwrap());
  let mut a = demo(dir.path(), false);
  a.open = Some(Open { panel: Panel::Quick, screen: 1, from: "quick".into(), at: None });
  let t = Theme::new(true, false, hex(0x4f8cff));
  let area = RECT { left: 0, top: 0, right: 1920, bottom: 1080 };
  let corner = |apps: Vec<crate::geom::Rect>| {
    let mut p = Pane::new(win::Screen { id: 1, area, work: area, scale: 1.0, main: true }, HWND::default(), HWND::default(), area);
    p.set_scene(Scene::flat(1920, 1080, [250, 250, 250]));
    let mut px = vec![];
    for _ in 0..60 {
      p.memory.anims.pace = 1.0;
      p.memory.anims.begin(0.03);
      p.memory.hits.clear();
      px = gpu.picture(1920, 1080, 1.0, |c| p.paint(&gpu, &a, t, c)).unwrap();
      p.memory.anims.end();
      p.apps.clone_from(&apps);
    }
    let at = (p.panel_at[0].x as usize + 6, p.panel_at[0].mid().1 as usize);
    px[(at.1 * 1920 + at.0) * 4]
  };
  assert!(corner(vec![]) > 40);
  assert_eq!(corner(vec![rect(0.0, 0.0, 1920.0, 1032.0)]), 0x16);
  assert!(corner(vec![rect(0.0, 0.0, 300.0, 300.0)]) > 40);
}

#[test]
fn the_wheel_moves_the_open_list_and_not_one_from_an_earlier_panel() {
  sys::com_worker();
  let gpu = Gpu::new().unwrap();
  let dir = tempfile::tempdir().unwrap();
  let t = Theme::new(true, false, hex(0x4f8cff));
  let area = RECT { left: 0, top: 0, right: 250, bottom: 175 };
  let mut a = demo(dir.path(), true);
  a.installed = (0..80).map(|i| sys::apps::App { id: format!("a{i}"), name: format!("App {i}"), ..a.installed[0].clone() }).collect();
  let mut p = Pane::new(win::Screen { id: 1, area, work: area, scale: 0.25, main: true }, HWND::default(), HWND::default(), area);
  p.set_scene(Scene::flat(250, 175, [40, 40, 40]));
  let mut open = |p: &mut Pane, panel| {
    a.open = Some(Open { panel, screen: 1, from: "quick".into(), at: None });
    for _ in 0..60 {
      p.memory.anims.pace = 1.0;
      p.memory.anims.begin(0.03);
      p.memory.hits.clear();
      gpu.picture(250, 175, 0.25, |c| p.paint(&gpu, &a, t, c)).unwrap();
      p.memory.anims.end();
    }
  };
  open(&mut p, Panel::Quick);
  open(&mut p, Panel::Start);
  let list = p.memory.scrolls["Start/home"].at;
  assert!(p.memory.scrolls["Start/home"].full > list.h + 100.0);
  for x in 0..10 {
    for y in 0..10 {
      let before = p.memory.scrolls["Start/home"].to;
      let by = if before > 0.0 { 40.0 } else { -40.0 };
      p.scroll_by((list.x + 1.0 + x as f32 * list.w / 10.0, list.y + 1.0 + y as f32 * list.h / 10.0), by);
      assert_ne!(p.memory.scrolls["Start/home"].to, before, "nothing moved at {x}, {y}");
    }
  }
}

#[test]
fn an_app_carried_onto_the_bar_is_pinned_where_it_is_dropped() {
  let dir = tempfile::tempdir().unwrap();
  let mut a = App::new(Work::quiet(), dir.path().join("c"), dir.path().join("d"));
  a.cfg.pins = Some(vec!["one".into(), "two".into()]);
  a.carried = Some(crate::app::Carried { id: "new".into(), at: (50.0, 5.0), to: None, screen: 1 });
  assert!(a.slots_on(1).iter().all(|s| s.id != "new"));
  a.put_down();
  assert_eq!(a.pins(), ["one", "two"]);
  a.carried = Some(crate::app::Carried { id: "new".into(), at: (50.0, 5.0), to: Some(0), screen: 1 });
  assert_eq!(a.slots_on(1).first().map(|s| (s.id.as_str(), s.pinned)), Some(("new", true)));
  assert_eq!(a.held("new"), Some(50.0));
  a.put_down();
  assert_eq!(a.pins(), ["new", "one", "two"]);
  a.carried = Some(crate::app::Carried { id: "TWO".into(), at: (50.0, 5.0), to: Some(1), screen: 1 });
  a.put_down();
  assert_eq!(a.pins(), ["new", "TWO", "one"]);
}

#[test]
fn windows_own_volume_network_and_battery_icons_stay_out_of_the_tray() {
  for n in ["73", "74", "75"] {
    assert!(sys::tray::doubled(&format!("{n}ae2078e323294282c1e41cb67d5b9c")));
  }
  assert!(!sys::tray::doubled("78ae2078e323294282c1e41cb67d5b9c"));
  assert!(!sys::tray::doubled("66958:1"));
}

#[test]
fn a_quick_link_is_the_first_row_and_knows_your_repositories() {
  let dir = tempfile::tempdir().unwrap();
  let mut a = demo(dir.path(), false);
  a.show(Panel::Start, 1, "start", None);
  a.set_text(Field::Start, "gh luna");
  assert_eq!(a.hits[0].detail, "Search GitHub");
  a.on_state("today", &json!({ "at": 1, "repos": ["me/luna"] }));
  assert_eq!((a.hits[0].title.as_str(), &a.hits[0].act), ("me/luna", &Act::Url("https://github.com/me/luna".into())));
  save_a_look(&a, "start-link");
}

#[test]
fn the_pill_tells_what_was_read_unless_it_is_private() {
  let words = "Meeting moved\r\nto Friday, bring the signed form and a pen";
  assert_eq!(crate::app::copied(false, words), "Meeting moved to Friday, bring the signed form");
  assert_eq!(crate::app::copied(false, &"x".repeat(500)).len(), 60);
  assert_eq!(crate::app::copied(true, words), "");
  let dir = tempfile::tempdir().unwrap();
  let mut a = demo(dir.path(), false);
  for (r, text) in [(Ok(String::new()), "No text found"), (Err(("Windows cannot read text yet", "Add a language")), "Windows cannot read text yet")] {
    a.on(crate::app::Msg::Read(r));
    assert_eq!(a.moments.last().unwrap().text, text);
  }
  a.moments.clear();
  a.claude = Default::default();
  a.chats.clear();
  a.say('\u{E73E}', "Text copied", &crate::app::copied(false, words), crate::app::Mood::Good);
  save_a_look(&a, "text-copied");
  a.show(Panel::Start, 1, "start", None);
  a.set_text(Field::Start, "copy text");
  save_a_look(&a, "start-copy-text");
  a.act(a.hits[0].act.clone());
  assert!(a.open.is_none() && a.soon == Some(crate::keys::Pressed::CopyText));
}

#[test]
fn a_right_click_menu_opens_over_the_app_search_and_leaves_it_open() {
  let dir = tempfile::tempdir().unwrap();
  let gpu = Gpu::new().unwrap();
  let mut a = demo(dir.path(), false);
  a.show(Panel::Start, 1, "start", None);
  a.pick = 2;
  a.app_menu("C:\\Chrome.exe");
  a.show(Panel::Menu, 1, "Start/t0", Some((600.0, 300.0)));
  assert!(a.is_open(Panel::Start) && a.top() == Some(Panel::Menu) && a.pick == 2);
  let (p, _) = picture(&gpu, &a, Theme::new(true, false, hex(0x4f8cff)), (1920, 1080), 1.25, false, |_| {});
  assert!(p.panel_at.iter().all(|r| r.w > 0.0));
  assert!(p.under((620.0, 280.0)).is_some_and(|h| h.key.starts_with("Menu/")));
  a.back();
  assert!(a.top() == Some(Panel::Start));
  a.show(Panel::Menu, 1, "bar/app:x", Some((600.0, 700.0)));
  assert!(a.is_open(Panel::Menu) && a.over.is_none());
  a.back();
  assert!(a.top().is_none());
}

#[test]
fn the_window_switcher_is_one_card_wide_for_one_window() {
  let dir = tempfile::tempdir().unwrap();
  let mut a = demo(dir.path(), false);
  let one = a.windows[0].clone();
  a.windows = vec![one.clone()];
  a.recent = vec![one.id];
  let narrow = crate::views::over::switcher_width(&a, 1920.0);
  a.windows.push(win::Win { id: one.id + 1000, ..one.clone() });
  a.recent.push(one.id + 1000);
  assert!(crate::views::over::switcher_width(&a, 1920.0) > narrow * 1.8);
}

#[test]
fn a_window_closes_from_the_switcher_and_the_pick_stays_on_its_window() {
  let dir = tempfile::tempdir().unwrap();
  let gpu = Gpu::new().unwrap();
  let mut a = demo(dir.path(), false);
  a.show(Panel::Switcher, 1, "pill", None);
  let ids: Vec<isize> = a.switcher().iter().map(|w| w.id).collect();
  let (p, _) = picture(&gpu, &a, Theme::new(true, false, hex(0x4f8cff)), (1920, 1080), 1.0, false, |_| {});
  for id in &ids {
    let x = p.memory.hits.iter().find(|h| h.key == format!("Switcher/x{id}")).unwrap();
    assert!(x.act == crate::act::Act::CloseWindow(*id) && x.name == "Close");
  }
  a.pick = 2;
  let left = |a: &App, gone: isize| a.windows.iter().filter(|w| w.id != gone).cloned().collect::<Vec<_>>();
  a.renew_windows(left(&a, ids[0]));
  assert_eq!((a.pick, a.switcher()[a.pick].id), (1, ids[2]));
  a.renew_windows(left(&a, ids[2]));
  assert!(a.pick < a.switcher().len());
  a.renew_windows(Vec::new());
  assert_eq!(a.pick, 0);
}

#[test]
fn the_same_app_switcher_shows_only_the_windows_of_the_app_in_front() {
  let dir = tempfile::tempdir().unwrap();
  let mut a = demo(dir.path(), false);
  let ids = |a: &App| a.switcher().iter().map(|w| w.id).collect::<Vec<_>>();
  let all = ids(&a).len();
  (a.front, a.recent) = (52, vec![52, 11, 51, 53]);
  a.switch_same(1);
  assert!(a.is_open(Panel::Switcher));
  assert_eq!((ids(&a), a.pick), (vec![52, 51, 53], 1));
  a.open.as_mut().unwrap().screen = 1;
  save_a_look(&a, "switcher-one-app");
  a.key(crate::keys::Pressed::SwitchSame(1));
  a.key(crate::keys::Pressed::SwitchSame(1));
  assert_eq!(a.pick, 0);
  a.back();
  assert_eq!(ids(&a).len(), all);
  a.switch_same(-1);
  assert_eq!(a.pick, 2);
  a.back();
  for alone in [21, 999] {
    a.front = alone;
    a.switch_same(1);
    assert!(a.open.is_none() && a.same.is_none(), "{alone}");
  }
}

#[test]
fn dictation_tells_where_it_is_and_types_only_in_the_same_window() {
  use crate::link::Event;
  let dir = tempfile::tempdir().unwrap();
  let mut a = demo(dir.path(), false);
  a.moments.clear();
  a.start_talking(7);
  assert!(!a.talk.1 && a.moments.last().unwrap().text == "Luna is not running");
  a.moments.clear();
  let reply = |a: &mut App, asked: Asked, r: Result<Value, String>| {
    a.calls.insert(900, asked);
    a.on(Msg::Luna(Event::Reply(900, r)));
  };
  a.talk = (3, true, 7);
  reply(&mut a, Asked::Mic(2), Ok(json!("")));
  assert!(a.moments.is_empty());
  reply(&mut a, Asked::Mic(3), Ok(json!("")));
  assert_eq!(crate::pill::pick(&a).text, "Listening");
  save_a_look(&a, "dictation-listening");
  reply(&mut a, Asked::Written(3, 7), Ok(json!(" ")));
  assert_eq!(a.moments.iter().map(|m| m.text.as_str()).collect::<Vec<_>>(), ["Nothing was heard"]);
  assert!(!a.wants.iter().any(|w| matches!(w, Want::Type(..))));
  reply(&mut a, Asked::Written(3, 7), Ok(json!("See you at five.")));
  assert!(matches!(a.wants.pop(), Some(Want::Type(t, 7)) if t == "See you at five."));
  a.written("See you at five.", true);
  assert_eq!(crate::pill::pick(&a).detail, "See you at five.");
  save_a_look(&a, "dictation-typed");
  a.cfg.private = true;
  a.written("See you at five.", true);
  assert!(a.moments.last().unwrap().detail.is_empty());
  a.written("See you at five.", false);
  let m = a.moments.last().unwrap();
  assert_eq!((m.detail.as_str(), m.mood, &m.act), ("Window changed", crate::app::Mood::Warn, &Act::CopyText("See you at five.".into())));
  save_a_look(&a, "dictation-moved");
  a.talk = (4, true, 7);
  reply(&mut a, Asked::Mic(4), Err("No microphone was found".into()));
  assert!(!a.talk.1);
}

#[test]
fn a_saved_blur_shows_nothing_of_what_it_covers() {
  use crate::marks::{draw, Mark, Tool};
  let gpu = Gpu::new().unwrap();
  let (w, h) = (300u32, 120u32);
  let image = Rc::new(Image::new(w, h, (0..w * h).flat_map(|i| if i % w % 2 == 0 { [0, 0, 0, 255] } else { [255, 255, 255, 255] }).collect()).unwrap());
  let mut blur = Mark::new(Tool::Blur, (40.0, 20.0), 0, "");
  blur.drag((260.0, 100.0));
  assert!(blur.done(&image));
  let marks = [blur];
  let px = gpu
    .picture(w, h, 1.0, |c| {
      c.image(&image, crate::geom::rect(0.0, 0.0, w as f32, h as f32), 0.0, 1.0, false);
      draw(c, &marks, &image, (0.0, 0.0), 1.0, false);
    })
    .unwrap();
  let at = |x: u32, y: u32| px[((y * w + x) * 4) as usize];
  assert!((40..260).all(|x| (20..100).all(|y| (120..=135).contains(&at(x, y)))));
  assert_eq!((at(38, 60), at(39, 60)), (0, 255));
}

#[test]
fn a_recording_shows_its_time_and_a_stop_button_then_offers_a_gif() {
  use crate::sys::film::{Told, CANCELLED};
  let dir = tempfile::tempdir().unwrap();
  let mut a = App::new(Work::quiet(), dir.path().join("a"), dir.path().join("b"));
  a.on_film(Told::Time(3));
  assert!(a.moments.is_empty());
  a.on_film(Told::Done("C:\\v\\Recording.mp4".into()));
  let m = a.moments.last().unwrap();
  assert_eq!((m.text.as_str(), m.detail.as_str()), ("Recording saved", "Recording.mp4"));
  assert_eq!(m.button, Some(("Make GIF".into(), Act::FilmGif("C:\\v\\Recording.mp4".into()))));
  a.on_film(Told::Failed(CANCELLED));
  assert!(a.moments.is_empty());
  a.act(Act::Record);
  assert_eq!(a.soon, Some(crate::keys::Pressed::Record));
}
