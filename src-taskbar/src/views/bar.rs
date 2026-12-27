use super::*;
use crate::anim::{BOUNCE, QUICK, SOFT};
use crate::app::{volume_icon, Slot};
use crate::canvas::Gpu;
use crate::config::Edge;
use crate::data::Limit;
use crate::pill::{self, Lead, Show};
use crate::sys::stats;
use crate::theme::{contrast, hex, BLACK, WHITE};
use crate::sys::windows::Screen;
use crate::when;

const CELL: f32 = 40.0;
const RING: f32 = 30.0;
const TRAY_MOST: usize = 10;
pub const LUNA: [&str; 6] = ["mail", "tasks", "trades", "financials", "observatory", "orbit"];
const KEPT: [&str; 2] = ["clock", "calendar"];
const BADGE: crate::canvas::Font = crate::canvas::font(10.0, 700);
const SMALL_STEP: f32 = 0.04;
const PILL_LEAST: f32 = 160.0;
const PILL_MOST: f32 = 420.0;

const HOT: f32 = 105.0;
const CPU: u32 = 0x64d2ff;
const RAM: u32 = 0x7d7aff;
const BUILT_IN: u32 = 0x66d4cf;
const GRAPHICS: u32 = 0x30d158;
const DISK: u32 = 0xbf5af2;
const NETWORK: u32 = 0x409cff;
const CAUTION: u32 = 0xffd60a;

#[derive(Clone, Copy, PartialEq)]
pub enum Tint {
  Load(u32),
  Plain(u32),
  Plan,
}

pub struct Arc {
  pub part: Option<f32>,
  pub tint: Tint,
}

fn arc(part: Option<f32>, ink: u32) -> Arc {
  Arc { part, tint: Tint::Load(ink) }
}

fn plan_rings(l: &Limit) -> Vec<Arc> {
  let named = |n: &str| l.windows.iter().find(|w| w.label == n);
  let shown = match (named("7d"), named("5h")) {
    (Some(week), Some(hours)) => vec![week, hours],
    _ => l.windows.iter().take(2).collect(),
  };
  shown.into_iter().map(|w| Arc { part: Some(w.used as f32), tint: Tint::Plan }).collect()
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Place {
  Pill,
  Rings,
  Tools,
  End,
}

pub fn place(item: &str) -> Place {
  match item {
    "mail" | "tasks" | "trades" | "financials" | "observatory" | "orbit" | "weather" => Place::Pill,
    "cpu" | "ram" | "igpu" | "gpu" | "disk" | "network" | "limits" => Place::Rings,
    "bin" | "github" | "time" | "convert" | "system" | "terminal" => Place::Tools,
    _ => Place::End,
  }
}

pub struct Entry {
  pub key: String,
  pub place: Place,
  pub mark: &'static str,
  pub icon: Option<char>,
  pub badge: Option<(i64, Mood)>,
  pub rings: Vec<Arc>,
  pub text: String,
  pub more: String,
  pub name: String,
  pub act: Act,
  pub w: f32,
}

pub struct Plan {
  pub apps: Rect,
  pub pill: Rect,
  pub tray_at: Rect,
  pub rings: Rect,
  pub tools: Rect,
  pub items: Rect,
  pub slots: Vec<Slot>,
  pub cell: f32,
  pub show: Show,
  pub entries: Vec<Entry>,
  pub tray: Vec<String>,
  pub overflow: bool,
  pub quick: f32,
}

fn percent(v: f32) -> String {
  format!("{:.0}%", v * 100.0)
}

fn busiest(a: &App, by: impl Fn(&stats::Process) -> f64, say: impl Fn(&stats::Process) -> String) -> String {
  let mut list: Vec<&stats::Process> = a.processes.iter().filter(|p| by(p) > 0.0).collect();
  list.sort_by(|x, y| by(y).total_cmp(&by(x)));
  list.iter().take(3).map(|p| format!("\n{}\t{}", p.name, say(p))).collect()
}

fn heat(s: &mut String, t: Option<f32>) {
  t.iter().for_each(|t| *s += &format!("\nTemperature\t{t:.0}°"));
}

fn about_cpu(a: &App) -> String {
  let mut s = format!("CPU\t{}", percent(a.load.cpu));
  if let Some(x) = &a.stats {
    heat(&mut s, x.cpu_temp);
    x.cpu_mhz.iter().for_each(|m| s += &format!("\nSpeed\t{:.1} GHz", *m as f32 / 1000.0));
  }
  s + &busiest(a, |p| p.cpu as f64, |p| format!("{:.1}%", p.cpu))
}

fn about_memory(a: &App) -> String {
  let mut s = format!("RAM\t{}", percent(a.load.ram));
  if let Some(x) = &a.stats {
    s += &format!("\nIn use\t{} of {}", bytes(x.ram_used), bytes(x.ram_total));
  }
  s + &busiest(a, |p| p.memory as f64, |p| bytes(p.memory))
}

fn about_graphics(a: &App, g: &stats::Card, word: &str) -> String {
  let mut s = format!("{word}\t{:.0}%", g.usage);
  if !g.name.is_empty() {
    s += &format!("\n{}\t", g.name);
  }
  heat(&mut s, g.temp);
  match (g.vram_used, g.vram_total) {
    (Some(u), Some(t)) => s += &format!("\nMemory\t{} of {}", bytes(u), bytes(t)),
    (Some(u), None) => s += &format!("\nMemory\t{}", bytes(u)),
    _ => {}
  }
  if a.stats.as_ref().is_some_and(|x| x.gpus.len() == 1) { s + &busiest(a, |p| p.gpu as f64, |p| format!("{:.0}%", p.gpu)) } else { s }
}

fn about_disks(a: &App, active: Option<f32>, list: &[stats::Disk]) -> String {
  let mut s = format!("Disk\t{}", active.map(|v| format!("{v:.0}% active")).unwrap_or_default());
  for x in list {
    s += &format!("\n{}\t{} free of {}", x.mount.trim_end_matches('\\'), bytes(x.total.saturating_sub(x.used)), bytes(x.total));
  }
  s + &busiest(a, |p| p.disk as f64, |p| format!("{}/s", bytes(p.disk)))
}

fn about_weather(w: &crate::data::Weather) -> String {
  let mut s = format!("{}\t{}", w.place, w.condition);
  w.feels.iter().for_each(|v| s += &format!("\nFeels like\t{v:.0}°"));
  if let Some(d) = w.days.first() {
    let v = |n: Option<f64>| n.map(|n| format!("{n:.0}°")).unwrap_or("–".into());
    s += &format!("\nHigh and low\t{} and {}", v(d.high), v(d.low));
  }
  w.humidity.iter().for_each(|v| s += &format!("\nHumidity\t{v:.0}%"));
  if !w.wind.is_empty() {
    s += &format!("\nWind\t{}", w.wind);
  }
  s
}

fn about_limit(a: &App, l: &Limit) -> String {
  let mut s = format!("{}\t{}", crate::app::capital(&l.provider), if a.cfg.private { "" } else { &l.login });
  for w in &l.windows {
    s += &format!("\n{}\t{}", w.label, small::used(a, w));
  }
  s
}

fn card(item: &str) -> Panel {
  match item {
    "mail" => Panel::Mail,
    "tasks" => Panel::Tasks,
    "trades" => Panel::Trades,
    "financials" => Panel::Financials,
    "observatory" => Panel::Observatory,
    "orbit" => Panel::Orbit,
    _ => Panel::Calendar,
  }
}

fn about_luna(a: &App, item: &str) -> Option<(char, String, Option<(i64, Mood)>)> {
  let d = &a.today_data;
  if item != "calendar" && (!LUNA.contains(&item) || d.packages.as_ref().is_some_and(|p| !p.iter().any(|p| p == item))) {
    return None;
  }
  let fresh = a.luna_up || when::local(d.at / 1000).day == a.today;
  let count = |n: usize, mood: Mood| Some((n as i64, mood)).filter(|_| n > 0 && fresh);
  let rows = |head: String, list: Vec<String>| if d.at == 0 { head.split('\t').next().unwrap_or_default().into() } else if fresh && !a.cfg.private { list.into_iter().take(3).fold(head, |s, l| s + "\n" + &l) } else { head };
  let day = |at: i64| when::local(at / 1000).day.number() - a.today.number();
  Some(match item {
    "mail" => ('\u{E715}', rows(format!("Courier\t{}", if d.mail.is_empty() { "Nothing needs you".into() } else { format!("{} for you", d.mail.len()) }), d.mail.iter().map(|m| format!("{}\t{}", m.title, m.kind)).collect()), count(d.mail.iter().filter(|m| m.unread).count(), Mood::Plain)),
    "tasks" => {
      let (today, all) = d.tasks.as_ref().map_or((0, 0), |t| (t.today.max(0), t.all.max(0)));
      let list = d.events.iter().filter(|e| e.kind == "task" && day(e.at) == 0).map(|e| format!("{}\t{}", e.title, if e.all_day { String::new() } else { when::time(e.at / 1000) })).collect();
      let badge = if today > 0 { count(today as usize, Mood::Plain) } else { count(all as usize, Mood::Good) };
      ('\u{E9D5}', rows(format!("Tasks\t{}", if today > 0 { format!("{today} left today") } else { format!("Done for today, {all} in all") }), list), badge)
    }
    "trades" => {
      let l = d.ledger.as_ref();
      let pl = l.and_then(|l| l.pl.map(|v| a.gain(v, &l.currency))).unwrap_or("No result yet".into());
      ('\u{E9D9}', rows(format!("Ledger\t{pl}"), l.iter().flat_map(|l| &l.symbols).map(|h| format!("{}\t{}", h.symbol, a.gain(h.pl, &l.unwrap().currency))).collect()), count(l.map_or(0, |l| l.unread.map_or_else(|| l.fills.iter().filter(|f| day(f.at) == 0).count(), |n| n.max(0) as usize)), if l.and_then(|l| l.pl).unwrap_or(0.0) < 0.0 { Mood::Bad } else { Mood::Good }))
    }
    "financials" => {
      let due: Vec<_> = d.money.iter().flat_map(|m| &m.cards).filter(|c| day(c.due) <= 7).collect();
      let soon = due.iter().any(|c| day(c.due) <= 2);
      ('\u{E8C7}', rows(format!("Vault\t{}", match due.len() { 0 => "Nothing due this week".into(), 1 => "1 card due this week".into(), n => format!("{n} cards due this week") }), due.iter().map(|c| format!("{}\t{}", c.name, when::soon(c.due / 1000, a.now))).collect()), count(due.len(), if soon { Mood::Warn } else { Mood::Plain }))
    }
    "observatory" => {
      let s = d.study.as_ref();
      let due = s.map_or(0, |s| s.due.max(0)) as usize;
      let exam = s.and_then(|s| s.exam.as_ref()).filter(|e| day(e.at) >= 0);
      ('\u{E7BE}', rows(format!("Observatory\t{}", if due == 1 { "1 card to review".into() } else { format!("{due} cards to review") }), exam.iter().map(|e| format!("{}\t{}", e.name, when::soon(e.at / 1000, a.now))).collect()), count(due, if exam.is_some_and(|e| day(e.at) <= 3) { Mood::Warn } else { Mood::Plain }))
    }
    "orbit" => {
      let left: Vec<_> = d.orbit.iter().flat_map(|o| &o.habits).filter(|h| !h.done).collect();
      ('\u{E95E}', rows(format!("Habits\t{}", if left.is_empty() { "None left today".into() } else { format!("{} left today", left.len()) }), left.iter().map(|h| format!("{}\t", h.name)).collect()), count(left.len(), Mood::Plain))
    }
    _ => {
      let left: Vec<_> = d.events.iter().filter(|e| e.kind == "event" && e.end.max(e.at) / 1000 > a.now && day(e.at) <= 0).collect();
      ('\u{E787}', rows(format!("Calendar\t{}", match left.len() { 0 => "Nothing more today".into(), 1 => "1 more event today".into(), n => format!("{n} more events today") }), left.iter().map(|e| format!("{}\t{}", e.title, if e.all_day { "All day".into() } else { when::time(e.at / 1000) })).collect()), count(left.len(), Mood::Plain))
    }
  })
}

pub fn entries(a: &App, g: &Gpu) -> Vec<Entry> {
  let mut out: Vec<Entry> = vec![];
  let mut add = |key: &str, icon: Option<char>, rings: Vec<Arc>, text: String, more: String, name: String, act: Act| {
    let lead = if icon.is_none() { 0.0 } else { 18.0 };
    let gap = if lead > 0.0 && !text.is_empty() { 6.0 } else { 0.0 };
    let words = g.width(&text, STRONG).max(if more.is_empty() { 0.0 } else { g.width(&more, SMALL) }).ceil();
    let w = if !rings.is_empty() { RING } else { S8 * 2.0 + lead + gap + words };
    out.push(Entry { key: key.into(), place: place(key), mark: "", icon, badge: None, rings, text, more, name, act, w });
  };
  let mut mark = "";
  let mut badges = vec![];
  let d = &a.today_data;
  let system = pill::tab(crate::act::Tab::System);
  if a.cfg.bin {
    let name = match a.bin {
      Some((n, size)) if n > 0 => format!("Recycle Bin\t{n} item{}\nSize\t{}", if n == 1 { "" } else { "s" }, bytes(size)),
      Some(_) => "Recycle Bin, empty".into(),
      None => "Recycle Bin".into(),
    };
    add("bin", Some('\u{E74D}'), vec![], String::new(), String::new(), name, Act::BinOpen);
  }
  for i in &a.cfg.items {
    if let Some((icon, name, badge)) = about_luna(a, i) {
      add(i, Some(icon), vec![], String::new(), String::new(), name, Act::Open(card(i)));
      badges.push((i, badge));
      continue;
    }
    match i.as_str() {
      "weather" => match &d.weather {
        Some(w) => {
          let t = w.temp.map(|t| format!("{t:.0}°")).unwrap_or_default();
          add("weather", Some(small::sky(&w.icon)), vec![], t.clone(), String::new(), about_weather(w), Act::Open(Panel::Weather));
        }
        None => add("weather", Some('\u{E753}'), vec![], String::new(), String::new(), "Weather".into(), Act::Open(Panel::Weather)),
      },
      "cpu" => add("cpu", None, vec![arc(Some(a.load.cpu), CPU), arc(a.stats.as_ref().and_then(|s| s.cpu_temp).map(|t| t / HOT), CPU)], String::new(), String::new(), about_cpu(a), system.clone()),
      "ram" => add("ram", None, vec![arc(Some(a.load.ram), RAM)], String::new(), String::new(), about_memory(a), system.clone()),
      "igpu" | "gpu" => {
        let (kind, word, ink) = if i == "gpu" { ("discrete", "GPU", GRAPHICS) } else { ("integrated", "Integrated GPU", BUILT_IN) };
        if let Some(x) = a.stats.as_ref().and_then(|s| s.gpus.iter().find(|g| g.kind == kind && !g.asleep)) {
          add(i, None, vec![arc(Some(x.usage / 100.0), ink), arc(x.temp.map(|t| t / HOT), ink)], String::new(), String::new(), about_graphics(a, x, word), system.clone());
        }
      }
      "disk" => {
        let (active, all) = a.stats.as_ref().map(|s| (s.disk_active, s.disks.as_slice())).unwrap_or((None, &[]));
        add("disk", None, vec![arc(active.map(|v| v / 100.0), DISK)], String::new(), String::new(), about_disks(a, active, if all.is_empty() { &a.disks } else { all }), system.clone());
      }
      "network" => {
        let part = |v: u64| Arc { part: Some(v as f32 / a.net_peak), tint: Tint::Plain(NETWORK) };
        let about = format!("Network\t{}\nDown\t{}/s\nUp\t{}/s", a.net.ssid, bytes(a.load.down), bytes(a.load.up));
        add("network", None, vec![part(a.load.down), part(a.load.up)], String::new(), String::new(), about, system.clone());
      }
      "limits" => match a.limit_shown() {
        Some((l, more)) => {
          let about = about_limit(a, l) + if more { "\nClick for the next plan" } else { "" };
          add("limits", None, plan_rings(l), String::new(), String::new(), about, Act::NextLimit);
          mark = match l.provider.as_str() {
            "codex" => "C",
            "kiro" => "K",
            "opencode" => "O",
            _ => "",
          };
        }
        None => add("limits", None, vec![Arc { part: None, tint: Tint::Plan }, Arc { part: None, tint: Tint::Plan }], String::new(), String::new(), "AI plan\tNo data yet".into(), Act::Open(Panel::Limits)),
      },
      "github" => {
        let n = d.github.as_ref().map(|g| g.unread).unwrap_or(0);
        add("github", Some('\u{E943}'), vec![], if n > 0 { n.to_string() } else { String::new() }, String::new(), if n > 0 { format!("{n} waiting on GitHub") } else { "GitHub".into() }, Act::Open(Panel::Github));
      }
      "time" => add("time", Some('\u{E916}'), vec![], span(a.clock.total(&a.today.key())), String::new(), "Screen time today".into(), Act::Open(Panel::Time)),
      "wallpaper" => add("wallpaper", Some('\u{EB9F}'), vec![], String::new(), String::new(), "Wallpaper".into(), Act::Open(Panel::Wallpaper)),
      "clock" => add("clock", None, vec![], when::time(a.now), a.today.short(), a.today.written("dddd d MMMM yyyy"), Act::Open(Panel::Calendar)),
      _ => {}
    }
  }
  for (on, k, icon, name, act) in [(a.cfg.convert, "convert", '\u{E8AB}', "Converter", pill::tab(crate::act::Tab::Convert)), (a.cfg.system, "system", '\u{E9D9}', "Task manager", system), (a.cfg.terminal, "terminal", '\u{E756}', "Luna Terminal", Act::TerminalOpen)] {
    if on {
      add(k, Some(icon), vec![], String::new(), String::new(), name.into(), act);
    }
  }
  if let Some(e) = out.iter_mut().find(|e| e.key == "limits" && !mark.is_empty()) {
    e.mark = mark;
    e.w += S12;
  }
  for (k, badge) in badges {
    out.iter_mut().filter(|e| e.key == *k).for_each(|e| e.badge = badge);
  }
  out
}

fn glyph(label: &str) -> Option<(char, &str)> {
  label.chars().next().filter(|c| ('\u{E000}'..'\u{F8FF}').contains(c)).map(|c| (c, &label[c.len_utf8()..]))
}

fn pill_width(a: &App, g: &Gpu, s: &Show) -> f32 {
  if s.text.is_empty() {
    return S12 + 24.0 + S4 + if a.mic.is_empty() && a.camera.is_empty() { 0.0 } else { S24 };
  }
  let words = g.width(&s.text, STRONG).max(g.width(&s.detail, SMALL)).ceil() + 2.0;
  let buttons: f32 = s.buttons.iter().map(|(l, ..)| if glyph(l).is_some() { BUTTON } else { g.width(l, STRONG) + S24 } + S8).sum();
  let tail = if s.lead == Lead::Cover { 40.0 } else { 0.0 } + if a.mic.is_empty() && a.camera.is_empty() { 0.0 } else { S16 };
  (S12 + 24.0 + S8 + words + S16 + buttons + tail).clamp(PILL_LEAST, PILL_MOST)
}

pub fn plan(a: &App, g: &Gpu, screen: &Screen, w: f32, y: f32) -> Plan {
  let mut slots = a.slots_on(screen.id);
  let mut entries = entries(a, g);
  let show = pill::pick(a);
  let mut pill = pill_width(a, g, &show);
  let icons = a.tray.iter().filter(|t| !t.hidden).count();
  let mut seen: Vec<String> = a.tray.iter().filter(|t| !t.hidden && !a.cfg.tray_hidden.iter().any(|p| p.eq_ignore_ascii_case(&tray_name(t)))).take(TRAY_MOST).map(|t| t.key.clone()).collect();
  let quick = S8 * 2.0 + 18.0 * (1 + a.net.wifi.is_some() as usize + a.battery.is_some() as usize) as f32 + 6.0 * (a.net.wifi.is_some() as usize + a.battery.is_some() as usize) as f32;
  let mut cell = CELL;
  let room = w - S16;
  let tray_wide = |shown: usize| if icons == 0 { 0.0 } else { S8 + shown as f32 * 32.0 + if icons > shown { 32.0 } else { 0.0 } };
  let sum = |e: &[Entry], at: Place| e.iter().filter(|x| x.place == at).map(|x| x.w).sum::<f32>();
  let own_wide = |e: &[Entry], at: Place| if e.iter().any(|x| x.place == at) { S8 + sum(e, at) } else { 0.0 };
  let whole = |cell: f32, n: usize, pill: f32, e: &[Entry], shown: usize| {
    let pieces = [pill + sum(e, Place::Pill), S8 + (n + 1) as f32 * cell, own_wide(e, Place::Rings), own_wide(e, Place::Tools), tray_wide(shown), S8 + sum(e, Place::End) + quick];
    pieces.iter().filter(|w| **w > 0.0).map(|w| w + GAP).sum::<f32>() - GAP
  };
  let over = whole(cell, slots.len(), pill, &entries, seen.len()) - room;
  if over > 0.0 {
    pill = (pill - over).max(pill.min([PILL_LEAST, 240.0, 240.0, 330.0][show.buttons.len().min(3)]));
  }
  while whole(cell, slots.len(), pill, &entries, seen.len()) > room && !seen.is_empty() {
    seen.pop();
  }
  let total = |cell: f32, n: usize, pill: f32, e: &[Entry]| whole(cell, n, pill, e, seen.len());
  while total(cell, slots.len(), pill, &entries) > room && entries.iter().any(|e| !KEPT.contains(&e.key.as_str())) {
    let i = entries.iter().rposition(|e| !KEPT.contains(&e.key.as_str())).unwrap_or(0);
    entries.remove(i);
  }
  while total(cell, slots.len(), pill, &entries) > room && cell > 32.0 {
    cell -= 2.0;
  }
  while total(cell, slots.len(), pill, &entries) > room && slots.len() > 1 {
    let i = slots.iter().rposition(|s| s.windows.is_empty()).unwrap_or(slots.len() - 1);
    slots.remove(i);
  }
  let whole_w = total(cell, slots.len(), pill, &entries);
  let apps_w = S8 + (slots.len() + 1) as f32 * cell;
  let items_w = S8 + sum(&entries, Place::End) + quick;
  let (pill, rings_w) = (pill + sum(&entries, Place::Pill), own_wide(&entries, Place::Rings));
  let tools_w = own_wide(&entries, Place::Tools);
  let mut x = ((w - whole_w) / 2.0).max(S8).round();
  let mut piece = |width: f32| {
    let r = rect(x, y + (BAR - PIECE) / 2.0, width, PIECE);
    x += width + if width > 0.0 { GAP } else { 0.0 };
    r
  };
  let (pill, apps, rings, tools, tray_at, items) = (piece(pill), piece(apps_w), piece(rings_w), piece(tools_w), piece(tray_wide(seen.len())), piece(items_w));
  let overflow = icons > seen.len();
  a.tray_shown.borrow_mut().clone_from(&seen);
  Plan { apps, pill, tray_at, rings, tools, items, slots, cell, show, entries, tray: seen, overflow, quick }
}

pub fn tray_name(t: &crate::sys::tray::Tray) -> String {
  if t.exe.is_empty() { t.key.clone() } else { format!("{}:{}", crate::store::file_name(&t.exe), if t.key.contains(':') { t.id.to_string() } else { t.key.clone() }) }
}

pub fn settle(u: &mut Ui, p: &mut Plan) {
  for (k, r) in [("apps", &mut p.apps), ("pill", &mut p.pill), ("tray", &mut p.tray_at), ("rings", &mut p.rings), ("tools", &mut p.tools), ("items", &mut p.items)] {
    if r.w > 0.0 {
      r.x = u.spring(&format!("{k}~x"), r.x, SOFT);
      r.w = u.spring(&format!("{k}~w"), r.w, SOFT).max(r.h);
    }
  }
}

pub fn draw(u: &mut Ui, a: &App, p: &Plan) {
  apps(u, a, p);
  the_pill(u, a, p);
  group(u, a, p, p.rings, Place::Rings);
  group(u, a, p, p.tools, Place::Tools);
  tray(u, a, p);
  items(u, a, p);
}

fn group(u: &mut Ui, a: &App, p: &Plan, r: Rect, of: Place) {
  if r.w <= 0.0 {
    return;
  }
  let mut x = r.x + S4;
  let (t, off, bounds, alive, fields) = (u.t, u.off, u.bounds, u.alive, u.fields);
  let m = &mut *u.m;
  u.c.clipped(r, r.h / 2.0, 1.0, |c| {
    let u = &mut Ui { c, t, m, fields, off, bounds, alive };
    for e in p.entries.iter().filter(|e| e.place == of) {
      entry(u, a, e, rect(x, r.y, e.w, r.h));
      x += e.w;
    }
  });
}

fn opened(a: &App, key: &str) -> bool {
  a.open.as_ref().is_some_and(|o| o.from == key)
}

fn apps(u: &mut Ui, a: &App, p: &Plan) {
  let r = p.apps;
  let y = r.y;
  let c = p.cell;
  let at = rect(r.x + S4, y, c, r.h);
  let spot = at.boxed(c - S4, r.h - S4);
  if opened(a, "start") {
    u.c.fill(spot, 16.0, u.t.press);
  }
  u.feel("start", spot, 16.0, true);
  u.icon('\u{F0E2}', at, 18.0, u.t.text);
  u.hit("start", at, Act::Open(Panel::Start), Role::Button, "Start").tip = true;
  for (i, s) in p.slots.iter().enumerate() {
    let to = r.x + S4 + (i + 1) as f32 * c;
    let k = format!("app:{}", s.id);
    let held = a.held(&s.id);
    let x = match held {
      Some(x) => {
        let key = u.key(&format!("{k}~x"));
        let x = (x - c / 2.0).min(r.r() - S4 - c).max(r.x + S4 + c);
        u.m.anims.jump(&key, x - r.x);
        x
      }
      None => r.x + u.spring(&format!("{k}~x"), to - r.x, SOFT),
    };
    let at = rect(x, y, c, r.h);
    let spot = at.boxed(c - S4, r.h - S4);
    let front = s.windows.contains(&a.front);
    let loud = s.windows.iter().any(|w| a.loud.contains(w));
    if front || held.is_some() {
      u.c.fill(spot, 12.0, u.t.hover);
    }
    let press = u.feel(&k, spot, 12.0, true);
    let pop = u.spring_from(&format!("{k}~pop"), 0.6, 1.0, BOUNCE);
    let size = 24.0 * pop - press * 2.0;
    let icon = rect(at.x + (at.w - size) / 2.0, at.y + (at.h - size) / 2.0 - 1.0, size, size);
    u.picture_or(a.picture(&format!("app:{}", s.id)).or_else(|| s.windows.first().and_then(|w| a.picture(&format!("win:{w}")))), icon, 0.0, '\u{E71D}');
    let wide = u.spring(&format!("{k}~run"), if s.windows.is_empty() { 0.0 } else if front { 16.0 } else if loud { 10.0 } else { 5.0 }, QUICK);
    if wide > 0.5 {
      let ink = if loud { u.t.warn } else if front { u.t.accent } else { u.t.soft };
      u.c.fill(rect(at.mid().0 - wide / 2.0, at.b() - 5.0, wide, 3.0), 1.5, ink);
    }
    let name = match s.windows.len() {
      0 | 1 => s.name.clone(),
      n => format!("{}, {n} windows", s.name),
    };
    let quiet = s.windows.is_empty();
    let hit = u.hit(&k, at, Act::App(s.id.clone()), Role::Toggle(front), &name);
    hit.tip = quiet;
    hit.menu = Some(Act::AppMenu(s.id.clone()));
    hit.middle = Some(Act::AppMiddle(s.id.clone()));
    hit.drag = Some(Drag::Pin(s.id.clone()));
  }
}

fn the_pill(u: &mut Ui, a: &App, p: &Plan) {
  let (whole, s) = (p.pill, &p.show);
  let side = p.entries.iter().filter(|e| e.place == Place::Pill).map(|e| e.w).sum::<f32>();
  let r = Rect { w: (whole.w - side).max(0.0), ..whole };
  let mut x = r.r() - S4;
  for e in p.entries.iter().filter(|e| e.place == Place::Pill) {
    entry(u, a, e, rect(x, r.y, e.w, r.h));
    x += e.w;
  }
  if a.dropping.is_some() {
    u.c.outline(whole.pad(1.0), r.h / 2.0, 2.0, u.t.accent);
  }
  u.feel("pill", r.pad(2.0), r.h / 2.0 - 2.0, true);
  let idle = s.text.is_empty();
  let hit = u.hit("pill", r, s.act.clone(), Role::Button, &if idle { "Luna".into() } else { format!("{} {}", s.text, s.detail) });
  hit.tip = idle;
  hit.menu = Some(Act::BarMenu);
  if s.key == "shot" {
    if let Some(x) = &a.shot {
      hit.drag = Some(Drag::Files(vec![x.path.clone()]));
    }
  }
  let ink = colour(u, s.mood);
  let new = u.spring_from(&format!("say:{}", s.key), 0.0, 1.0, SOFT).clamp(0.0, 1.0);
  let (t, off, bounds, alive, fields) = (u.t, u.off, u.bounds, u.alive, u.fields);
  let m = &mut *u.m;
  let slide = (1.0 - new) * 8.0;
  u.c.clipped(r.pad(1.0), r.h / 2.0 - 1.0, 0.2 + new * 0.8, |c| {
    let u = &mut Ui { c, t, m, fields, off, bounds, alive };
    let lead = rect(r.x + S12 - 2.0, r.y + (r.h - 24.0) / 2.0 + slide, 24.0, 24.0);
    match &s.lead {
      Lead::Icon(i) => u.icon(*i, lead, 16.0, if s.mood == Mood::Plain { u.t.text } else { ink }),
      Lead::Picture(k, i) => u.picture_or(a.picture(k), lead, 4.0, *i),
      Lead::Cover => u.picture_or(a.cover.as_ref(), lead, 6.0, '\u{E8D6}'),
      Lead::Part(v) => {
        let v = u.spring("part", *v, SOFT);
        u.c.ring(lead.mid(), 10.0, 3.0, v, u.t.accent, u.t.press);
      }
    }
    let mut right = r.r() - S12;
    for (i, (label, act, kind)) in s.buttons.iter().enumerate().rev() {
      let spec = glyph(label).map_or(words(label), |(i, name)| b(i, name)).kind(*kind);
      let w = u.button_width(&spec);
      right -= w;
      u.button(&format!("act{i}"), rect(right, r.y + S4, w, BUTTON), spec, act.clone());
      right -= S8;
    }
    for (list, ink, name) in [(&a.camera, u.t.good, "Camera"), (&a.mic, u.t.warn, "Microphone")] {
      if let Some(who) = list.first() {
        right -= 6.0;
        u.c.dot((right, r.mid().1), 3.0, ink);
        u.hit(&format!("dot{name}"), rect(right - 6.0, r.y, 12.0, r.h), Act::Page(if name == "Camera" { "privacy-webcam" } else { "privacy-microphone" }), Role::Button, &format!("{name} in use by {who}")).tip = true;
        right -= S8;
      }
    }
    if s.lead == Lead::Cover {
      right -= 26.0;
      let at = rect(right, r.y + 11.0, 26.0, 18.0);
      u.m.wave_at = (new >= 1.0).then_some(at);
      if !u.m.wave_apart {
        home::wave(u, at, &a.wave);
      }
      right -= S8;
    }
    let x = lead.r() + S8;
    let line = rect(x, r.y + slide, (right - x).max(0.0), r.h);
    let main = if s.mood == Mood::Bad { ink } else { u.t.text };
    if s.detail.is_empty() {
      u.text(&s.text, line, STRONG, main);
    } else {
      u.text(&s.text, rect(line.x, line.y + 3.0, line.w, 18.0), STRONG, main);
      u.text(&s.detail, rect(line.x, line.y + 20.0, line.w, 16.0), SMALL, u.t.soft);
    }
  });
}

fn tray(u: &mut Ui, a: &App, p: &Plan) {
  let r = p.tray_at;
  if r.w <= 0.0 {
    return;
  }
  let mut x = r.x + S4;
  let (t, off, bounds, alive, fields) = (u.t, u.off, u.bounds, u.alive, u.fields);
  let m = &mut *u.m;
  u.c.clipped(r, r.h / 2.0, 1.0, |c| {
    let u = &mut Ui { c, t, m, fields, off, bounds, alive };
    for k in &p.tray {
      let Some(t) = a.tray.iter().find(|t| t.key == *k) else { continue };
      let at = rect(x, r.y, 32.0, r.h);
      let key = format!("tray:{k}");
      u.feel(&key, at.boxed(30.0, 32.0), 10.0, true);
      u.picture_or(a.picture(&key), at.boxed(16.0, 16.0), 0.0, '\u{E71D}');
      let hit = u.hit(&key, at, Act::Tray(k.clone(), false), Role::Button, if t.tip.is_empty() { "Notification icon" } else { &t.tip });
      hit.tip = true;
      hit.menu = Some(Act::Tray(k.clone(), true));
      hit.middle = Some(Act::TrayMove(tray_name(t)));
      x += 32.0;
    }
    if p.overflow {
      let at = rect(x, r.y, 32.0, r.h);
      if opened(a, "overflow") {
        u.c.fill(at.boxed(30.0, 32.0), 10.0, u.t.press);
      }
      u.feel("overflow", at.boxed(30.0, 32.0), 10.0, true);
      u.icon(if a.cfg.edge == Edge::Top { '\u{E70D}' } else { '\u{E70E}' }, at, 11.0, u.t.soft);
      u.hit("overflow", at, Act::Open(Panel::Overflow), Role::Button, "Hidden icons").tip = true;
    }
  });
}

fn items(u: &mut Ui, a: &App, p: &Plan) {
  let r = p.items;
  let mut x = r.x + S4;
  let (t, off, bounds, alive, fields) = (u.t, u.off, u.bounds, u.alive, u.fields);
  let m = &mut *u.m;
  u.c.clipped(r, r.h / 2.0, 1.0, |c| {
    let u = &mut Ui { c, t, m, fields, off, bounds, alive };
    let (last, first): (Vec<&Entry>, Vec<&Entry>) = p.entries.iter().filter(|e| e.place == Place::End).partition(|e| KEPT.contains(&e.key.as_str()));
    for e in first {
      entry(u, a, e, rect(x, r.y, e.w, r.h));
      x += e.w;
    }
    let at = rect(x, r.y, p.quick, r.h);
    if opened(a, "quick") {
      u.c.fill(at.boxed(at.w, 32.0), 16.0, u.t.press);
    }
    u.feel("quick", at.boxed(at.w, 32.0), 16.0, true);
    let mut icons = vec![];
    if let Some(on) = a.net.wifi {
      icons.push(if a.net.wired { '\u{E839}' } else if on && !a.net.ssid.is_empty() { '\u{E701}' } else { '\u{EB5E}' });
    }
    icons.push(volume_icon(a.sound.volume, a.sound.muted));
    let mut name = format!("Volume {}", percent(a.sound.volume));
    if !a.net.ssid.is_empty() {
      name = format!("{}, {name}", a.net.ssid);
    }
    if let Some(b) = &a.battery {
      let step = (b.percent / 10.0).round().clamp(0.0, 10.0) as u32;
      icons.push(char::from_u32(if b.charging { 0xEBAB } else { 0xEBA0 } + step).unwrap_or('\u{EBAA}'));
      name = format!("{name}, battery {:.0}%", b.percent);
    }
    for (i, g) in icons.iter().enumerate() {
      u.icon(*g, rect(at.x + S8 + i as f32 * 24.0, at.y, 18.0, at.h), 15.0, u.t.text);
    }
    u.hit("quick", at, Act::Open(Panel::Quick), Role::Button, &name).tip = true;
    x += p.quick;
    for e in last {
      entry(u, a, e, rect(x, r.y, e.w, r.h));
      x += e.w;
    }
  });
}

fn badge(u: &mut Ui, (x, y): (f32, f32), n: i64, mood: Mood) {
  let ink = if mood == Mood::Plain { u.t.accent } else { colour(u, mood) };
  let words = if n > 99 { "99+".into() } else { n.to_string() };
  let wide = (u.c.gpu().width(&words, BADGE).ceil() + 6.0).max(14.0);
  let at = rect(x - 7.0, y - 7.0, wide, 14.0);
  u.c.fill(at, 7.0, ink);
  u.text(&words, at, BADGE.mid(), if mood == Mood::Plain { u.t.on_accent } else if contrast(ink, BLACK) > contrast(ink, WHITE) { BLACK } else { WHITE });
}

fn entry(u: &mut Ui, a: &App, e: &Entry, r: Rect) {
  let spot = r.boxed(r.w, 32.0);
  if opened(a, &e.key) {
    u.c.fill(spot, 16.0, u.t.press);
  }
  u.feel(&e.key, spot, 16.0, true);
  let mut line = r.pad2(S8, 0.0);
  if let Some(i) = e.icon {
    let at = line.left(18.0);
    u.icon(i, at, 15.0, u.t.text);
    if let Some((n, mood)) = e.badge {
      badge(u, (at.r() - 1.0, r.mid().1 - 9.0), n, mood);
    }
    line = line.after(24.0);
  }
  let wide = if e.rings.len() > 1 { 2.5 } else { 3.5 };
  let mid = (r.mid().0 + if e.mark.is_empty() { 0.0 } else { 6.0 }, r.mid().1);
  if !e.mark.is_empty() {
    u.text(e.mark, rect(r.x + S4, r.y, S12, r.h), SMALL.mid(), u.t.soft);
  }
  for (i, x) in e.rings.iter().enumerate() {
    let (name, to) = (format!("{}~part{i}", e.key), x.part.unwrap_or(0.0).clamp(0.0, 1.0));
    let key = u.key(&name);
    if u.m.anims.value(&key).is_some_and(|v| (v - to).abs() < SMALL_STEP) {
      u.m.anims.jump(&key, to);
    }
    let v = u.spring(&name, to, SOFT);
    let own = |ink: u32| if u.t.high_contrast { u.t.accent } else if u.t.dark { hex(ink) } else { hex(ink).toward(BLACK, 0.42) };
    let used = x.part.unwrap_or(0.0);
    let ink = match x.tint {
      Tint::Load(_) | Tint::Plan if used > 0.9 => u.t.bad,
      Tint::Load(_) if used > 0.7 => u.t.warn,
      Tint::Plan if used > 0.75 => u.t.warn,
      Tint::Plan if used > 0.6 => own(CAUTION),
      Tint::Plan => u.t.soft,
      Tint::Load(ink) | Tint::Plain(ink) => own(ink),
    };
    u.c.ring(mid, 11.0 - wide / 2.0 - i as f32 * (wide + 1.5), wide, v, ink, u.t.press.fade(if x.part.is_some() { 1.0 } else { 0.5 }));
  }
  if e.more.is_empty() {
    u.text(&e.text, line, STRONG, u.t.text);
  } else {
    u.text(&e.text, rect(line.x, r.y + 3.0, line.w, 18.0), STRONG.end(), u.t.text);
    u.text(&e.more, rect(line.x, r.y + 20.0, line.w, 16.0), SMALL.end(), u.t.soft);
  }
  let hit = u.hit(&e.key, r, e.act.clone(), Role::Button, &e.name);
  hit.tip = true;
  hit.menu = Some(match e.key.as_str() {
    "bin" => Act::BinMenu(false),
    "terminal" => Act::TerminalMenu,
    _ => Act::BarMenu,
  });
}
