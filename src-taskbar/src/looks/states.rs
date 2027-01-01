use super::*;

pub fn wallpaper(w: usize, h: usize, light: bool) -> Vec<u8> {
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

pub fn glance(gpu: &Gpu, a: &App, t: Theme, size: (i32, i32), scale: f32, prepare: impl FnOnce(&mut Pane)) -> Pane {
  picture(gpu, a, t, (size.0 / 4, size.1 / 4), scale / 4.0, false, prepare).0
}

pub fn themes() -> [(&'static str, Theme, bool); 3] {
  [("dark", Theme::new(true, false, hex(0x4f8cff)), false), ("light", Theme::new(false, false, hex(0x0067c0)), true), ("contrast", Theme::new(true, true, hex(0x1aebff)), false)]
}

pub const CARDS: [Panel; 6] = [Panel::Mail, Panel::Tasks, Panel::Trades, Panel::Financials, Panel::Observatory, Panel::Orbit];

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

pub const STATES: [&str; 8] = ["empty", "upcoming", "private", "closed", "never", "loading", "ticked", "answer"];
pub const DISKS: [&str; 13] = ["picked", "sure", "cleaning", "open", "scanning", "first", "delete", "bin", "none", "private", "inside", "inside-scan", "inside-none"];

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

pub const APPS: [&str; 22] = ["list", "used", "picked", "last", "search", "empty", "problem", "ask", "ask-many", "run", "open", "stopped", "left", "left-many", "scanning", "sure", "saved", "clean", "done", "undone", "orphans", "private"];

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

pub const TIDY: [&str; 5] = ["one", "many", "private", "moved", "menu"];

pub fn tidy_state(a: &mut App, state: &str) {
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

pub fn panels() -> Vec<(String, Panel, Tab)> {
  let mut all: Vec<_> = TABS.iter().map(|(t, _, n)| (format!("home-{}", n.to_lowercase()), Panel::Home, *t)).collect();
  all.extend([Panel::Start, Panel::Clips, Panel::Quick, Panel::Mail, Panel::Tasks, Panel::Trades, Panel::Financials, Panel::Observatory, Panel::Orbit, Panel::Weather, Panel::Calendar, Panel::Github, Panel::Time, Panel::Limits, Panel::Wallpaper, Panel::Switcher, Panel::Menu, Panel::Preview, Panel::Shot, Panel::Overflow].map(|p| (format!("{p:?}").to_lowercase(), p, Tab::Now)));
  all
}

pub const RINGS: [&str; 7] = ["cpu", "ram", "igpu", "gpu", "disk", "network", "limits"];

pub fn hover(p: &mut Pane, ring: &str) {
  hover_on(p, format!("bar/{ring}"));
}

pub fn hover_on(p: &mut Pane, key: String) {
  p.memory.hot = Some(key.clone());
  p.tip = Some(crate::pane::Tip { key, text: "\n".into(), at: rect(700.0, p.size().1 - 40.0, 30.0, 40.0), since: std::time::Instant::now(), left: None });
  p.tip_shown = true;
}
