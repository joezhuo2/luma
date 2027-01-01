mod states;

pub use states::*;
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
fn a_habit_switches_at_once_and_goes_back_when_luna_says_no() {
  let dir = tempfile::tempdir().unwrap();
  let mut a = demo(dir.path(), false);
  let told = json!({ "at": 1, "orbit": { "habits": [{ "id": "h1", "name": "Gym" }, { "id": "h2", "name": "Read" }] } });
  let done = |a: &App| -> Vec<bool> { a.today_data.orbit.iter().flat_map(|o| &o.habits).map(|h| h.done).collect() };
  let tick = |id: &str, on: bool| json!({ "type": "habit", "id": id, "done": on });
  a.on_state("today", &told);
  for (i, (id, on)) in [("h1", true), ("h2", true), ("h2", false)].into_iter().enumerate() {
    a.calls.insert(i as u64, Asked::Seen(tick(id, on)));
    a.foresee(&tick(id, on));
  }
  assert_eq!(done(&a), [true, false]);
  a.on_state("today", &told);
  assert_eq!(done(&a), [true, false]);
  a.on_reply(2, Ok(json!(null)));
  a.on_reply(0, Err("Luna could not save the habit".into()));
  assert_eq!(done(&a), [false, true]);
  a.on_reply(1, Ok(json!(null)));
  assert_eq!(done(&a), [false, true]);
}

#[test]
fn the_timer_starts_and_pauses_at_once() {
  let dir = tempfile::tempdir().unwrap();
  let mut a = demo(dir.path(), false);
  let op = |o: &str| json!({ "type": "pomodoro", "op": o });
  a.on_state("snapshot", &json!({ "pomodoro": { "phase": "focus", "remaining": 1500, "workDuration": 1500 } }));
  a.foresee(&json!({ "type": "pomodoro-duration", "seconds": 600 }));
  a.foresee(&op("start"));
  let p = &a.luna.pomodoro;
  assert_eq!((p.running, p.work_duration, p.ends_at), (true, 600, (a.now + 600) * 1000));
  a.now += 60;
  a.foresee(&op("pause"));
  assert_eq!((a.luna.pomodoro.running, a.luna.pomodoro.remaining, a.left()), (false, 540, 540));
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
