use crate::act::{Act, Field, Media as Op, Panel, Tab, Tile};
use crate::canvas::Image;
use crate::config::{self, Config, Edge, Hide};
use crate::data::*;
use crate::edit::Edit;
use crate::keys::Pressed;
use crate::link::{Event, Link};
use crate::marks::{Mark, Tool};
use crate::store::{file_name, Saved};
use crate::sys::audio::Chime;
use crate::sys::{apps, audio, capture, clip, film, find, light, load, media, net, notes, ocr, pictures, settings, startup, stats, timing, tray, wallpaper, warnings, windows as win};
use crate::{search, when};
use serde_json::{json, Value};
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::mpsc::Sender;
use std::sync::Arc;
use std::time::{Duration, Instant};

pub enum Msg {
  Key(Pressed),
  Captured(Result<bool, ocr::Problem>),
  FilmArea(Result<windows::Win32::Foundation::RECT, ocr::Problem>),
  Film(film::Told),
  Media(media::Told),
  Sound(audio::Told),
  Notes(notes::Told),
  Net(net::Net),
  Light(light::Light),
  Tray(tray::Told),
  Load(load::Told),
  Private(Vec<String>, Vec<String>),
  Luna(Event),
  Nova(Event),
  Changed(Vec<String>),
  Shots(Vec<String>),
  Installed(Vec<apps::App>, Vec<apps::App>),
  Picture(String, Option<Image>),
  Found(String, Vec<find::Found>),
  Settings(Vec<settings::Setting>),
  Clip(clip::What, String),
  Colour(u32),
  Read(Result<String, ocr::Problem>),
  Scene(isize, u64, crate::lens::Scene),
  Walls(Option<String>, Vec<String>),
  Startup(Option<String>, Result<Vec<startup::Entry>, String>, Option<String>),
  Space(crate::space::Told),
  Tidy(crate::tidy::Told),
  Uninstall(crate::uninstall::Told),
  Say(String, bool),
  Bin((u64, u64)),
}

#[derive(Clone)]
pub struct Post {
  pub tx: Sender<Msg>,
  pub wake: isize,
}

impl Post {
  pub fn send(&self, m: Msg) {
    if self.tx.send(m).is_ok() && self.wake != 0 {
      let _ = unsafe { windows::Win32::UI::WindowsAndMessaging::PostMessageW(Some(win::handle(self.wake)), windows::Win32::UI::WindowsAndMessaging::WM_APP, Default::default(), Default::default()) };
    }
  }

  pub fn with<T: 'static>(&self, f: fn(T) -> Msg) -> impl Fn(T) + Send + 'static {
    let me = self.clone();
    move |t| me.send(f(t))
  }
}

pub struct Work {
  pub post: Post,
  pub media: Sender<media::Ask>,
  pub sound: Sender<audio::Ask>,
  pub notes: Sender<notes::Ask>,
  pub net: Sender<net::Ask>,
  pub light: Sender<light::Ask>,
  pub load: Sender<load::Level>,
  pub find: Sender<String>,
  pub pictures: Sender<String>,
  pub luna: Option<Arc<Link>>,
  pub nova: Option<Arc<Link>>,
}

#[cfg(test)]
impl Work {
  pub fn quiet() -> Work {
    fn dead<T>() -> Sender<T> {
      std::sync::mpsc::channel().0
    }
    Work { post: Post { tx: dead(), wake: 0 }, media: dead(), sound: dead(), notes: dead(), net: dead(), light: dead(), load: dead(), find: dead(), pictures: dead(), luna: None, nova: None }
  }
}

pub enum Want {
  Keyboard,
  LetGo,
  PasteAfter,
  Type(String, isize),
  SaveShot(bool),
  DragOut(Vec<String>),
  Settings,
  Quit,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Open {
  pub panel: Panel,
  pub screen: isize,
  pub from: String,
  pub at: Option<(f32, f32)>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Carried {
  pub id: String,
  pub at: (f32, f32),
  pub to: Option<usize>,
  pub screen: isize,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Slot {
  pub id: String,
  pub name: String,
  pub windows: Vec<isize>,
  pub pinned: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Item {
  pub icon: char,
  pub label: String,
  pub act: Act,
  pub danger: bool,
  pub on: Option<bool>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mood {
  Plain,
  Good,
  Warn,
  Bad,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Moment {
  pub key: String,
  pub icon: char,
  pub picture: Option<String>,
  pub text: String,
  pub detail: String,
  pub act: Act,
  pub button: Option<(String, Act)>,
  pub mood: Mood,
  pub until: Instant,
}

pub struct Shot {
  pub path: String,
  pub image: Rc<Image>,
  pub marks: Vec<Mark>,
  pub tool: Tool,
  pub drawing: bool,
  pub zoom: f32,
  pub pan: (f32, f32),
  pub colour: usize,
}

pub struct App {
  pub cfg: Config,
  pub dir: PathBuf,
  pub cache: PathBuf,
  pub work: Work,
  pub wants: Vec<Want>,
  pub now: i64,
  pub today: when::Day,

  pub screens: Vec<win::Screen>,
  pub windows: Vec<win::Win>,
  pub front: isize,
  pub loud: HashSet<isize>,
  pub slots: Vec<Slot>,
  pub recent: Vec<isize>,
  pub same: Option<String>,
  pub soon: Option<Pressed>,

  pub open: Option<Open>,
  pub over: Option<Open>,
  pub tab: Tab,
  pub fields: HashMap<Field, Edit>,
  pub menu: Vec<Item>,
  pub menu_pick: usize,
  pub preview: Option<String>,
  pub saved: Saved,

  pub installed: Vec<apps::App>,
  pub games: Vec<apps::App>,
  pub found: (String, Vec<find::Found>),
  pub hits: Vec<search::Hit>,
  pub settings: Vec<settings::Setting>,
  pub pick: usize,

  pub pictures: HashMap<String, Option<Rc<Image>>>,
  asked: RefCell<HashSet<String>>,

  pub playing: Option<media::Playing>,
  pub cover: Option<Rc<Image>>,
  pub wave: [f32; 5],
  pub sound: audio::Sound,
  pub net: net::Net,
  pub light: light::Light,
  pub notes: Vec<notes::Note>,
  pub notes_denied: bool,
  pub tray: Vec<tray::Tray>,
  pub load: load::Load,
  pub loads: Vec<load::Load>,
  pub stats: Option<stats::Stats>,
  pub peek: bool,
  pub tray_shown: std::cell::RefCell<Vec<String>>,
  pub net_peak: f32,
  pub processes: Vec<stats::Process>,
  pub sort: u8,
  pub ending: Option<String>,
  pub unfolded: HashSet<String>,
  pub space: crate::space::Space,
  pub tidy: crate::tidy::Tidy,
  pub uninstall: crate::uninstall::Uninstall,
  pub bin: Option<(u64, u64)>,
  pub startup: Option<Result<Vec<startup::Entry>, String>>,
  pub startup_busy: HashSet<String>,
  pub health: Vec<warnings::Warning>,
  pub battery: Option<stats::Battery>,
  pub disks: Vec<stats::Disk>,
  pub mic: Vec<String>,
  pub camera: Vec<String>,

  pub clips: clip::History,
  pub clip_filter: u8,
  pub clock: timing::Clock,
  pub month: i32,
  pub networks: bool,
  pub day: when::Day,
  pub shot: Option<Shot>,
  film: Option<film::Film>,
  filming: bool,
  pub walls: (Option<String>, Vec<String>),

  pub luna_up: bool,
  pub nova_up: bool,
  pub luna: Snapshot,
  pub claude: Claude,
  pub today_data: Today,
  pub stocks: Stocks,
  pub quotes: HashMap<(String, String), Quote>,
  pub quote_failed: HashMap<String, String>,
  pub converter: Converter,
  pub inspection: Option<Inspection>,
  pub convert_files: Vec<String>,
  pub convert_kind: bool,
  pub convert_pick: Option<usize>,
  pub convert_busy: bool,
  pub chats: Vec<Chat>,
  pub nova_limits: Vec<Limit>,
  pub own_limits: Result<Vec<Limit>, String>,
  pub picked_session: Option<String>,
  pub answers: HashMap<(String, usize), Vec<String>>,
  pub shown_quiz: bool,

  pub moments: Vec<Moment>,
  pub seen: HashSet<String>,
  pub calls: HashMap<u64, Asked>,
  pub sending: HashSet<String>,
  pub talk: (u32, bool, isize),
  pub dropping: Option<bool>,
  pub drop_on: Option<Act>,
  pub drag_pin: Option<(String, f32)>,
  pub carried: Option<Carried>,
  pub clicked: String,
  pub clicked_at: windows::Win32::Foundation::RECT,
  pub level: load::Level,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Asked {
  Quiet,
  Tell(String),
  Folder(u64),
  Quote(String, String),
  Inspect,
  Convert,
  Files,
  Clear(Field),
  Mic(u32),
  Written(u32, isize),
}

pub const RANGES: [&str; 6] = ["1d", "5d", "1m", "ytd", "1y", "all"];
const SHORT: Duration = Duration::from_secs(5);
pub const LONG: Duration = Duration::from_secs(9);
const FOREVER: Duration = Duration::from_secs(30 * 24 * 3600);

const NET_FLOOR: f32 = 256.0 * 1024.0;

impl App {
  pub fn new(work: Work, dir: PathBuf, cache: PathBuf) -> App {
    let cfg = Config::load(&dir);
    let now = when::now();
    let saved = Saved::load(&cache);
    let mut fields: HashMap<Field, Edit> = HashMap::new();
    for (f, limit) in [(Field::Start, 300), (Field::Clips, 200), (Field::Switcher, 100), (Field::QuickAdd, 500), (Field::ClaudeMessage, 8000), (Field::NoteText, 20_000), (Field::NoteFile, 200), (Field::Minutes, 3), (Field::Ticker, 12), (Field::Process, 80), (Field::Apps, 80), (Field::WifiKey, 63), (Field::ShotText, 120)] {
      let mut e = Edit::with(saved.drafts.text.get(&format!("{f:?}")).map(String::as_str).unwrap_or(""));
      (e.limit, e.many) = (limit, f == Field::NoteText);
      fields.insert(f, e);
    }
    let clock = timing::Clock::load(&cache, now);
    let clips = clip::History::load(&cache.join("clipboard"));
    let mut a = App {
      cfg, dir, work, wants: vec![], now, today: when::local(now).day,
      screens: vec![], windows: vec![], front: 0, loud: HashSet::new(), slots: vec![], recent: vec![], same: None, soon: None,
      open: None, over: None, tab: Tab::Now, fields, menu: vec![], menu_pick: usize::MAX, preview: None, saved,
      installed: vec![], games: vec![], found: Default::default(), hits: vec![], settings: vec![], pick: 0,
      pictures: HashMap::new(), asked: RefCell::default(),
      playing: None, cover: None, wave: [0.0; 5], sound: Default::default(), net: Default::default(), light: Default::default(), notes: vec![], notes_denied: false, tray: vec![],
      load: Default::default(), loads: vec![], stats: None, peek: false, tray_shown: Default::default(), net_peak: NET_FLOOR, processes: vec![], sort: 0, ending: None, unfolded: Default::default(), space: Default::default(), tidy: crate::tidy::Tidy::new(&cache), uninstall: Default::default(), bin: None, startup: None, startup_busy: Default::default(), health: vec![], battery: None, disks: vec![], mic: vec![], camera: vec![],
      clips, clip_filter: 0, clock, month: 0, networks: false, day: when::local(now).day, shot: None, film: None, filming: false, walls: (None, vec![]),
      luna_up: false, nova_up: false, luna: Default::default(), claude: Default::default(), today_data: Default::default(), stocks: Default::default(), quotes: HashMap::new(), quote_failed: HashMap::new(),
      converter: Default::default(), inspection: None, convert_files: vec![], convert_kind: true, convert_pick: None, convert_busy: false,
      chats: vec![], nova_limits: vec![], own_limits: Ok(vec![]), picked_session: None, answers: HashMap::new(), shown_quiz: false,
      moments: vec![], seen: HashSet::new(), calls: HashMap::new(), sending: HashSet::new(), talk: (0, false, 0), dropping: None, drop_on: None, drag_pin: None, carried: None, clicked: String::new(), clicked_at: Default::default(), level: load::Level::Off, cache,
    };
    a.remembered();
    a.read_limits();
    a
  }

  fn remembered(&mut self) {
    if let Some(v) = std::fs::read(self.cache.join("today.json")).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) {
      self.today_data = read(&v["today"]);
      self.stocks = read(&v["stocks"]);
      self.nova_limits = list(&v["limits"]);
      for q in list::<Quote>(&v["quotes"]) {
        self.quotes.insert((q.symbol.clone(), q.range.clone()), q);
      }
      for f in self.today_data.ledger.iter().flat_map(|l| &l.fills).map(|f| &f.id).chain(self.today_data.mail.iter().map(|m| &m.id)) {
        self.seen.insert(f.clone());
      }
    }
  }

  pub fn remember(&self, key: &str, value: Value) {
    let path = self.cache.join("today.json");
    let mut v = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).filter(Value::is_object).unwrap_or_else(|| json!({}));
    v[key] = value;
    let _ = config::write_whole(&path, v.to_string().as_bytes());
  }

  pub fn read_limits(&mut self) {
    let path = self.cfg.limits_file.trim();
    self.own_limits = if path.is_empty() {
      Ok(vec![])
    } else {
      match std::fs::read_to_string(path) {
        Err(_) => Err(format!("Could not open {}", file_name(path))),
        Ok(t) => custom_limits(&t).ok_or(format!("{} is not a list of limits", file_name(path))),
      }
    };
  }

  pub fn text(&self, f: Field) -> &str {
    self.fields.get(&f).map(|e| e.text.as_str()).unwrap_or("")
  }

  pub fn set_text(&mut self, f: Field, s: &str) {
    if let Some(e) = self.fields.get_mut(&f) {
      e.set(s);
    }
    self.typed(f);
  }

  pub fn picture(&self, key: &str) -> Option<&Rc<Image>> {
    match self.pictures.get(key) {
      Some(i) => i.as_ref(),
      None => {
        if self.asked.borrow_mut().insert(key.into()) {
          let _ = self.work.pictures.send(key.into());
        }
        None
      }
    }
  }

  pub fn luna_app(&self) -> Option<&str> {
    self.installed.iter().find(|a| a.name.eq_ignore_ascii_case("Luna")).map(|a| a.id.as_str())
  }

  pub fn known_app(&self, id: &str) -> Option<&str> {
    let starts = |a: &&apps::App| !apps::is_path(id) && id.get(..a.id.len()).is_some_and(|s| s.eq_ignore_ascii_case(&a.id)) && id[a.id.len()..].starts_with('.');
    let same = self.installed.iter().find(|a| a.id.eq_ignore_ascii_case(id));
    same.or_else(|| self.installed.iter().filter(starts).max_by_key(|a| a.id.len())).map(|a| a.id.as_str())
  }

  fn name_apps(&self, list: &mut [win::Win]) {
    for w in list {
      if let Some(id) = self.known_app(&w.app).filter(|id| *id != w.app) {
        w.app = id.into();
      }
    }
  }

  pub fn name_of(&self, id: &str) -> String {
    let named = self.installed.iter().find(|a| a.id.eq_ignore_ascii_case(id)).map(|a| a.name.clone());
    named.or_else(|| self.windows.iter().find(|w| w.app.eq_ignore_ascii_case(id)).and_then(|w| self.installed.iter().find(|a| a.id.eq_ignore_ascii_case(&w.exe)).map(|a| a.name.clone()))).unwrap_or_else(|| {
      let n = file_name(self.windows.iter().find(|w| w.app.eq_ignore_ascii_case(id) && !w.exe.is_empty()).map_or(id, |w| &w.exe));
      let n = n.strip_suffix(".exe").or(n.strip_suffix(".lnk")).unwrap_or(&n).to_string();
      let n = n.split('!').next().unwrap_or(&n).split('_').next().unwrap_or(&n).to_string();
      let mut c = n.chars();
      c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or(n)
    })
  }

  pub fn pins(&self) -> Vec<String> {
    self.cfg.pins.clone().unwrap_or_default()
  }

  pub fn arrange_slots(&mut self) {
    let mut out: Vec<Slot> = self.pins().into_iter().map(|id| Slot { name: self.name_of(&id), id, windows: vec![], pinned: true }).collect();
    for w in &self.windows {
      let at = out.iter().position(|s| s.id.eq_ignore_ascii_case(&w.app) || s.id.eq_ignore_ascii_case(&w.exe));
      match at {
        Some(i) => out[i].windows.push(w.id),
        None => out.push(Slot { id: w.app.clone(), name: self.name_of(&w.app), windows: vec![w.id], pinned: false }),
      }
    }
    for s in &mut out {
      let old = self.slots.iter().find(|o| o.id == s.id);
      if let Some(old) = old {
        s.windows.sort_by_key(|w| old.windows.iter().position(|o| o == w).unwrap_or(usize::MAX));
      }
    }
    let order = |s: &Slot| self.slots.iter().position(|o| o.id == s.id).unwrap_or(usize::MAX);
    let pins = out.iter().filter(|s| s.pinned).count();
    out[pins..].sort_by_key(order);
    self.slots = out;
  }

  pub fn slots_on(&self, screen: isize) -> Vec<Slot> {
    let mut list = self.slots_here(screen);
    if let Some((c, n)) = self.carried.as_ref().filter(|c| c.screen == screen).and_then(|c| Some((c, c.to?))) {
      let old = list.iter().position(|s| s.id.eq_ignore_ascii_case(&c.id)).map(|i| list.remove(i));
      let s = old.unwrap_or_else(|| Slot { id: c.id.clone(), name: self.name_of(&c.id), ..Default::default() });
      list.insert(n.min(list.len()), Slot { pinned: true, ..s });
    }
    list
  }

  pub fn held(&self, id: &str) -> Option<f32> {
    let pinned = self.drag_pin.as_ref().filter(|d| d.0 == id).map(|d| d.1);
    pinned.or_else(|| self.carried.as_ref().filter(|c| c.to.is_some() && c.id.eq_ignore_ascii_case(id)).map(|c| c.at.0))
  }

  pub fn put_down(&mut self) {
    let Some(c) = self.carried.take() else { return };
    let Some(to) = c.to else { return };
    let mut p: Vec<String> = self.pins().into_iter().filter(|x| !x.eq_ignore_ascii_case(&c.id)).collect();
    p.insert(to.min(p.len()), c.id);
    self.set_pins(p);
  }

  fn slots_here(&self, screen: isize) -> Vec<Slot> {
    if !self.cfg.own_screen_apps {
      return self.slots.clone();
    }
    let here = |w: &isize| self.windows.iter().any(|i| i.id == *w && i.screen == screen);
    self.slots.iter().filter_map(|s| {
      let windows: Vec<isize> = s.windows.iter().copied().filter(here).collect();
      (s.pinned || !windows.is_empty()).then(|| Slot { windows, ..s.clone() })
    }).collect()
  }

  pub fn look_at_windows(&mut self) -> bool {
    let mut list = win::list();
    self.name_apps(&mut list);
    let front = win::front();
    let changed = list != self.windows || front != self.front;
    if !changed {
      return false;
    }
    if self.windows.iter().any(|w| w.id == front) || list.iter().any(|w| w.id == front) {
      self.recent.retain(|w| *w != front);
      self.recent.insert(0, front);
    }
    self.recent.retain(|w| list.iter().any(|l| l.id == *w));
    self.loud.retain(|w| *w != front && list.iter().any(|l| l.id == *w));
    self.renew_windows(list);
    self.front = front;
    self.time_front();
    self.arrange_slots();
    true
  }

  pub fn renew_windows(&mut self, list: Vec<win::Win>) {
    let picked = self.is_open(Panel::Switcher).then(|| self.switcher().get(self.pick).map(|w| w.id)).flatten();
    self.windows = list;
    if let Some(id) = picked {
      let now = self.switcher();
      self.pick = now.iter().position(|w| w.id == id).unwrap_or(self.pick.min(now.len().saturating_sub(1)));
    }
  }

  pub fn time_front(&mut self) {
    let app = self.cfg.screen_time.then(|| self.windows.iter().find(|w| w.id == self.front && !w.minimized).map(|w| w.app.clone())).flatten();
    let now = when::now();
    self.clock.front(app, now, &when::local(now).day.key(), idle_seconds());
  }

  pub fn window(&self, id: isize) -> Option<&win::Win> {
    self.windows.iter().find(|w| w.id == id)
  }

  pub fn quote(&self, symbol: &str) -> Option<&Quote> {
    self.quotes.get(&(symbol.to_string(), self.range().to_string()))
  }

  pub fn range(&self) -> &'static str {
    let r = self.stocks.quote_range.as_deref().unwrap_or("1d");
    RANGES.into_iter().find(|x| *x == r).unwrap_or("1d")
  }

  pub fn pinned_stock(&self) -> Option<&str> {
    self.stocks.pinned_ticker.as_deref().filter(|p| self.stocks.tickers.iter().any(|t| t == p))
  }

  pub fn left(&self) -> i64 {
    let p = &self.luna.pomodoro;
    if p.running && p.ends_at > 0 { (p.ends_at / 1000 - self.now).max(0) } else { p.remaining }
  }

  pub fn limit_shown(&self) -> Option<(&Limit, bool)> {
    let all = || self.nova_limits.iter().chain(self.own_limits.iter().flatten()).filter(|l| !l.windows.is_empty());
    let l = all().find(|l| Some(limit_key(l)) == self.saved.limit).or(all().next())?;
    Some((l, all().count() > 1))
  }

  fn next_limit(&mut self) {
    let keys: Vec<String> = self.limits().iter().filter(|l| !l.windows.is_empty()).map(limit_key).collect();
    let at = keys.iter().position(|k| Some(k) == self.saved.limit.as_ref()).unwrap_or(0);
    self.saved.limit = keys.get((at + 1) % keys.len().max(1)).cloned();
    self.save_state();
  }

  pub fn limits(&self) -> Vec<Limit> {
    self.nova_limits.iter().chain(self.own_limits.iter().flatten()).cloned().collect()
  }

  pub fn gain(&self, v: f64, currency: &str) -> String {
    if v > 0.0 && !self.cfg.private { format!("+{}", self.money(v, currency)) } else { self.money(v, currency) }
  }

  pub fn money(&self, v: f64, currency: &str) -> String {
    if self.cfg.private {
      return "•••".into();
    }
    let sign = if v < 0.0 { "-" } else { "" };
    let mark = match currency {
      "" | "USD" | "CAD" => "$",
      "EUR" => "€",
      "GBP" => "£",
      _ => "",
    };
    format!("{sign}{mark}{:.2}", v.abs())
  }

  pub fn call(&mut self, cmd: &str, args: Value, then: Asked) -> bool {
    match self.work.luna.as_ref().and_then(|l| l.call(cmd, args)) {
      Some(id) => {
        self.calls.insert(id, then);
        true
      }
      None => {
        if then != Asked::Quiet && !matches!(then, Asked::Quote(..)) {
          self.say('\u{E783}', "Luna is not running", "Open Luna and try again", Mood::Bad);
        }
        false
      }
    }
  }

  pub fn to_nova(&mut self, message: Value) {
    match self.work.nova.as_ref().and_then(|n| n.send(message)) {
      Some(_) => {}
      None => self.say('\u{E783}', "Nova is not running", "Open Nova and try again", Mood::Bad),
    }
  }

  pub fn say(&mut self, icon: char, text: &str, detail: &str, mood: Mood) {
    self.moment(Moment { key: format!("say:{text}"), icon, picture: None, text: text.into(), detail: detail.into(), act: Act::Open(Panel::Home), button: None, mood, until: Instant::now() + SHORT });
  }

  pub fn moment(&mut self, m: Moment) {
    self.moments.retain(|o| o.key != m.key);
    self.moments.push(m);
    if self.moments.len() > 8 {
      self.moments.remove(0);
    }
  }

  fn ring(&self, chime: Chime) {
    if self.cfg.sounds {
      crate::sys::audio::chime(chime);
    }
  }

  pub fn want_level(&mut self) {
    let full = self.open.as_ref().is_some_and(|o| o.panel == Panel::Home) && self.tab == Tab::System || self.peek;
    let bar = self.cfg.items.iter().any(|i| ["cpu", "ram", "igpu", "gpu", "disk", "network"].contains(&i.as_str()));
    let level = if full { load::Level::Full } else if bar { load::Level::Bar } else { load::Level::Off };
    if level != self.level {
      self.level = level;
      let _ = self.work.load.send(level);
    }
  }

  pub fn show(&mut self, panel: Panel, screen: isize, from: &str, at: Option<(f32, f32)>) {
    self.over = None;
    if panel == Panel::Menu && self.open.as_ref().is_some_and(|o| o.screen == screen && from.starts_with(&format!("{:?}/", o.panel))) {
      self.over = Some(Open { panel, screen, from: from.into(), at });
      return;
    }
    if self.open.as_ref().is_some_and(|o| o.panel == panel && o.from == from && o.screen == screen) && panel != Panel::Menu {
      return self.shut();
    }
    if self.open.is_some() {
      self.left_panel();
    }
    self.open = Some(Open { panel, screen, from: from.into(), at });
    self.moments.retain(|m| !m.key.starts_with("say:"));
    match panel {
      Panel::Start => {
        self.set_text(Field::Start, "");
        self.load_apps();
      }
      Panel::Clips => self.set_text(Field::Clips, ""),
      Panel::Quick => {
        let _ = self.work.net.send(net::Ask::Full(true));
        let _ = self.work.light.send(light::Ask::Refresh);
        let _ = self.work.sound.send(audio::Ask::Apps(true));
      }
      Panel::Calendar => {
        self.month = 0;
        self.day = self.today;
      }
      Panel::Wallpaper => self.look_at_walls(),
      Panel::Home => self.enter_tab(),
      _ => {}
    }
    self.pick = 0;
    self.want_level();
    if panel != Panel::Preview && panel != Panel::Switcher {
      self.wants.push(Want::Keyboard);
    }
  }

  fn load_startup(&mut self, change: Option<(startup::Entry, bool)>) {
    static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let post = self.work.post.clone();
    crate::sys::worker("startup", move || {
      let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
      let problem = change.as_ref().and_then(|(e, on)| startup::set(e, *on).err());
      post.send(Msg::Startup(change.map(|c| c.0.id()), startup::list(), problem));
    });
  }

  fn enter_tab(&mut self) {
    if self.tab == Tab::Startup {
      self.load_startup(None);
    }
    if self.tab == Tab::Apps {
      self.enter_apps();
    }
    if self.tab == Tab::Stocks {
      self.refresh_quotes(true);
    }
    if self.tab == Tab::Notes {
      self.call_quietly("action", json!({ "action": { "type": "note-tags" } }));
    }
  }

  fn end(&mut self, name: String, run: impl FnOnce() -> Result<(), String> + Send + 'static) {
    self.ending = None;
    let post = self.work.post.clone();
    crate::sys::worker("end", move || {
      let (what, bad) = run().map_or_else(|e| (e, true), |_| (format!("Ended {name}"), false));
      post.send(Msg::Say(what, bad));
    });
  }

  fn call_quietly(&mut self, cmd: &str, args: Value) {
    if self.luna_up {
      self.call(cmd, args, Asked::Quiet);
    }
  }

  fn left_panel(&mut self) {
    match self.open.as_ref().map(|o| o.panel) {
      Some(Panel::Quick) => {
        let _ = self.work.net.send(net::Ask::Full(false));
        (self.networks, self.saved.reveal) = (false, None);
        let _ = self.work.sound.send(audio::Ask::Apps(false));
      }
      Some(Panel::Home) => {
        self.save_state();
        self.space.hide();
        self.uninstall.hide();
      }
      Some(Panel::Start) => {
        let _ = self.work.find.send(String::new());
        self.found = Default::default();
      }
      Some(Panel::Switcher) => self.same = None,
      _ => {}
    }
    self.ending = None;
    self.preview = None;
    let drop: Vec<String> = self.pictures.keys().filter(|k| k.starts_with("file:") || k.starts_with("wall:")).cloned().collect();
    for k in drop {
      self.pictures.remove(&k);
      self.asked.borrow_mut().remove(&k);
    }
  }

  pub fn back(&mut self) {
    if self.over.take().is_none() {
      self.shut();
    }
  }

  pub fn top(&self) -> Option<Panel> {
    self.over.as_ref().or(self.open.as_ref()).map(|o| o.panel)
  }

  pub fn shut(&mut self) {
    self.over = None;
    if self.open.is_none() {
      return;
    }
    self.left_panel();
    let quiet = self.open.as_ref().is_some_and(|o| o.panel == Panel::Preview || o.panel == Panel::Switcher);
    self.open = None;
    self.want_level();
    if !quiet {
      self.wants.push(Want::LetGo);
    }
  }

  pub fn is_open(&self, p: Panel) -> bool {
    self.open.as_ref().is_some_and(|o| o.panel == p)
  }

  pub fn save_state(&mut self) {
    for f in [Field::QuickAdd, Field::ClaudeMessage, Field::NoteText, Field::NoteFile] {
      let t = self.text(f).to_string();
      if t.is_empty() {
        self.saved.drafts.text.remove(&format!("{f:?}"));
      } else {
        self.saved.drafts.text.insert(format!("{f:?}"), t);
      }
    }
    self.saved.save(&self.cache);
  }

  fn load_apps(&mut self) {
    if self.installed.is_empty() {
      self.reload_apps();
    }
    if self.settings.is_empty() {
      let post = self.work.post.clone();
      crate::sys::worker("settings", move || post.send(Msg::Settings(settings::all())));
    }
    self.typed(Field::Start);
  }

  pub fn reload_apps(&self) {
    let post = self.work.post.clone();
    crate::sys::worker("apps", move || post.send(Msg::Installed(apps::installed(), apps::steam_games())));
  }

  fn look_at_walls(&mut self) {
    let Some(area) = self.open.as_ref().and_then(|o| self.screens.iter().find(|s| s.id == o.screen)).map(|s| s.area) else { return };
    let post = self.work.post.clone();
    crate::sys::worker("walls", move || {
      let now = wallpaper::current(area);
      let near = now.as_deref().map(wallpaper::neighbours).unwrap_or_default();
      post.send(Msg::Walls(now, near));
    });
  }

  pub fn typed(&mut self, f: Field) {
    match f {
      Field::Start => {
        let find = self.text(Field::Start).trim().to_string();
        if self.found.0 != find {
          if find.is_empty() {
            self.found = Default::default();
          }
          let _ = self.work.find.send(if find.chars().count() > 1 { find.clone() } else { String::new() });
        }
        self.pick = 0;
        self.search();
      }
      Field::Clips | Field::Switcher => self.pick = 0,
      _ => {}
    }
  }

  fn search(&mut self) {
    let find = self.text(Field::Start).to_string();
    let files = if self.found.0 == find.trim() { &self.found.1[..] } else { &[] };
    self.hits = search::look(&find, &search::Shelf { apps: &self.installed, games: &self.games, used: &self.saved.used, files, settings: &self.settings, pages: &self.today_data.pages, repos: &self.today_data.repos, luna: self.luna_up });
  }

  pub fn clips_shown(&self) -> Vec<&clip::Clip> {
    let find = self.text(Field::Clips);
    let mut list: Vec<&clip::Clip> = self.clips.clips.iter().filter(|c| c.matches(find, self.clip_filter)).collect();
    list.sort_by_key(|c| !c.kept);
    list
  }

  pub fn switcher(&self) -> Vec<&win::Win> {
    let find = self.text(Field::Switcher).to_lowercase();
    let same = self.same.as_ref().map(|id| self.slots.iter().find(|s| s.id == *id).map(|s| &s.windows[..]).unwrap_or_default());
    let here = self.windows.iter().filter(|w| same.is_none_or(|s| s.contains(&w.id)));
    let mut list: Vec<&win::Win> = here.filter(|w| find.is_empty() || w.title.to_lowercase().contains(&find) || self.name_of(&w.app).to_lowercase().contains(&find)).collect();
    list.sort_by_key(|w| self.recent.iter().position(|r| *r == w.id).unwrap_or(usize::MAX));
    list
  }

  pub fn session(&self) -> Option<&Session> {
    let picked = self.picked_session.as_deref();
    self.claude.sessions.iter().find(|s| Some(s.id.as_str()) == picked).or_else(|| self.claude.sessions.iter().find(|s| s.pending.is_some())).or(self.claude.sessions.first())
  }

  pub fn other_chats(&self) -> Vec<&Chat> {
    self.chats.iter().filter(|c| c.session.is_empty() || !self.claude.sessions.iter().any(|s| s.id == c.session)).collect()
  }

  pub fn shown_sessions(&self) -> Vec<&Session> {
    self.claude.sessions.iter().collect()
  }

  pub fn agents_busy(&self) -> usize {
    self.claude.sessions.iter().filter(|s| matches!(s.status.as_str(), "working" | "thinking")).count() + self.other_chats().iter().filter(|c| c.status == "working").count()
  }

  pub fn inspect(&mut self) {
    self.inspection = None;
    self.convert_pick = None;
    if self.convert_files.is_empty() {
      return;
    }
    let paths = self.convert_files.clone();
    self.call("converter_inspect", json!({ "paths": paths }), Asked::Inspect);
  }

  pub fn choices(&self) -> Vec<(usize, &Choice)> {
    let kind = if self.convert_kind { "convert" } else { "modify" };
    self.inspection.iter().flat_map(|i| i.choices.iter().enumerate()).filter(|(_, c)| c.kind == kind).collect()
  }

  pub fn refresh_quotes(&mut self, all: bool) {
    let range = self.range().to_string();
    let list: Vec<String> = if all { self.stocks.tickers.clone() } else { self.pinned_stock().map(String::from).into_iter().collect() };
    for s in list {
      let fresh = self.quotes.get(&(s.clone(), range.clone())).is_some_and(|q| self.now - q.at < 60);
      let waiting = self.calls.values().any(|c| *c == Asked::Quote(s.clone(), range.clone()));
      if !fresh && !waiting && self.luna_up {
        self.call("quote", json!({ "symbol": s, "range": range }), Asked::Quote(s.clone(), range.clone()));
      }
    }
  }

  fn save_stocks(&mut self) {
    let s = json!({ "tickers": self.stocks.tickers, "pinnedTicker": self.stocks.pinned_ticker, "quoteRange": self.stocks.quote_range });
    self.remember("stocks", s.clone());
    self.call("set_stocks", json!({ "stocks": s }), Asked::Tell("Stocks were not saved".into()));
  }

  pub fn save_config(&mut self) {
    if self.cfg.save(&self.dir).is_err() {
      self.say('\u{E783}', "Settings were not saved", "Check that your disk is not full", Mood::Bad);
    }
  }

  pub fn take_files(&mut self, files: Vec<String>, text: String) {
    self.saved.put(self.now, files, text);
    self.save_state();
  }

  pub fn dropped(&mut self, on: Option<Act>, files: Vec<String>, text: String) {
    self.dropping = None;
    match (on, files.is_empty()) {
      (Some(Act::Tab(Tab::Convert)), false) => self.give_converter(files),
      (Some(Act::Tab(Tab::Agents)), false) => self.give_session(&files),
      (Some(Act::NoteAttach), false) => {
        for f in files {
          if !self.saved.drafts.files.contains(&f) {
            self.saved.drafts.files.push(f);
          }
        }
        self.save_state();
      }
      (Some(Act::BinOpen), true) => {}
      (Some(Act::BinOpen), false) => {
        let post = self.work.post.clone();
        crate::sys::worker("recycle", move || {
          let all = files.len();
          let missed = crate::files::recycle(files.into_iter().map(PathBuf::from).collect());
          post.send(match missed.first() {
            None => Msg::Say(format!("Moved {all} item{} to the Recycle Bin", if all == 1 { "" } else { "s" }), false),
            Some(why) => Msg::Say(format!("{} of {all} not deleted. {why}", missed.len()), true),
          });
        });
      }
      (Some(Act::TerminalOpen), true) => {}
      (Some(Act::TerminalOpen), false) => {
        let mut dirs: Vec<PathBuf> = files.iter().map(PathBuf::from).filter_map(|p| if p.is_dir() { Some(p) } else { p.parent().map(|d| d.to_path_buf()) }).collect();
        dirs.sort();
        dirs.dedup();
        dirs.truncate(8);
        for dir in dirs {
          self.terminal(crate::term::Ask { dir: Some(dir), ..Default::default() });
        }
      }
      (Some(Act::App(id)), false) => {
        for f in files {
          let id = id.clone();
          later(move || {
            apps::open(&if apps::is_path(&id) { id } else { apps::shell_name(&id) }, &format!("\"{f}\""), None);
          });
        }
      }
      _ => {
        let n = files.len();
        self.take_files(files, text);
        self.say('\u{E7B8}', "Added to Stash", &if n > 1 { format!("{n} files") } else { String::new() }, Mood::Good);
      }
    }
  }

  pub fn give_converter(&mut self, files: Vec<String>) {
    self.convert_files = files;
    self.tab = Tab::Convert;
    self.inspect();
    self.want_level();
  }

  fn give_session(&mut self, files: &[String]) {
    let list = files.iter().map(|f| format!("\"{f}\"")).collect::<Vec<_>>().join(" ");
    let old = self.text(Field::ClaudeMessage).to_string();
    let t = if old.is_empty() { list } else { format!("{old} {list}") };
    self.set_text(Field::ClaudeMessage, &t);
    self.tab = Tab::Agents;
    self.want_level();
  }

  fn clip_index(&self, id: u64) -> Option<usize> {
    self.clips.clips.iter().position(|c| c.id == id)
  }

  fn copy_clip(&mut self, id: u64) -> bool {
    let Some(i) = self.clip_index(id) else { return false };
    let w = win::handle(self.work.post.wake);
    let done = match &self.clips.clips[i].what {
      clip::What::Text { text } => clip::write_text(w, text),
      clip::What::Files { files } => clip::write_files(w, files),
      clip::What::Picture { file, .. } => clip::write_picture(w, &self.clips.path(file)),
    };
    if !done {
      self.say('\u{E783}', "Could not copy", "Another app is using the clipboard", Mood::Bad);
    }
    done
  }

  pub fn front_screen(&self) -> isize {
    let mut p = Default::default();
    let _ = unsafe { windows::Win32::UI::WindowsAndMessaging::GetCursorPos(&mut p) };
    self.screens.iter().find(|s| p.x >= s.area.left && p.x < s.area.right && p.y >= s.area.top && p.y < s.area.bottom).or(self.screens.first()).map(|s| s.id).unwrap_or(0)
  }

  pub fn show_home(&mut self) {
    if !self.is_open(Panel::Home) {
      self.toggle(Panel::Home, "pill");
    }
  }

  pub fn toggle(&mut self, panel: Panel, from: &str) {
    let screen = self.front_screen();
    let screen = if self.cfg.all_screens { screen } else { self.screens.first().map(|s| s.id).unwrap_or(screen) };
    self.show(panel, screen, from, None);
  }

  fn slot(&mut self, id: &str, new: bool) {
    let Some(s) = self.slots.iter().find(|s| s.id == id).cloned() else { return self.launch(id) };
    if new || s.windows.is_empty() {
      return self.launch(id);
    }
    if let Some(i) = s.windows.iter().position(|w| *w == self.front) {
      if s.windows.len() == 1 {
        return later(move || win::minimize(s.windows[0]));
      }
      let next = s.windows[(i + 1) % s.windows.len()];
      return win::focus(next);
    }
    let last = self.recent.iter().find(|r| s.windows.contains(r)).copied().unwrap_or(s.windows[0]);
    win::focus(last);
  }

  fn terminal(&mut self, ask: crate::term::Ask) {
    let post = self.work.post.clone();
    crate::sys::worker("terminal", move || {
      if !crate::term::open(&ask) {
        post.send(Msg::Say("Luna Terminal could not be opened. Install Luna again".into(), true));
      }
    });
  }

  fn terminal_menu(&self) -> Vec<Item> {
    let n = self.slots.iter().filter(|s| crate::term::is_us(&s.id)).map(|s| s.windows.len()).sum::<usize>();
    let mut m = vec![item('\u{E756}', "Open", Act::TerminalOpen), item('\u{E8A7}', "Open a new window", Act::TerminalNew(None)), item('\u{E7EF}', "New window as administrator", Act::TerminalAdmin)];
    m.extend(crate::term::found(false).into_iter().map(|s| item(s.glyph(), &format!("New {} window", s.name()), Act::TerminalNew(Some(s)))));
    if n > 0 {
      m.push(Item { danger: true, ..item('\u{E711}', "Close", Act::TerminalClose(false)) });
    }
    if n > 1 {
      m.push(Item { danger: true, ..item('\u{E711}', "Close all windows", Act::TerminalClose(true)) });
    }
    m
  }

  fn launch(&mut self, id: &str) {
    *self.saved.used.entry(id.into()).or_default() += 1;
    if crate::term::is_us(id) {
      return self.terminal(crate::term::Ask { window: true, ..Default::default() });
    }
    let (id, name, post) = (id.to_string(), self.name_of(id), self.work.post.clone());
    crate::sys::worker("launch", move || {
      let files = crate::files::is_us(&id);
      if !(files && crate::files::show("")) && !apps::launch(&id) {
        post.send(Msg::Say(if files { crate::files::why_not().into() } else { format!("Could not open {name}") }, true));
      }
    });
  }

  pub fn act(&mut self, act: Act) {
    match act {
      Act::None => {}
      Act::Many(list) => list.into_iter().for_each(|a| self.act(a)),
      Act::Close => self.shut(),
      Act::Open(p) => {
        let screen = self.open.as_ref().map(|o| o.screen).unwrap_or_else(|| self.front_screen());
        let from = if self.clicked.is_empty() { "pill".into() } else { self.clicked.clone() };
        self.show(p, screen, &from, None);
      }
      Act::Tab(t) => {
        self.tab = t;
        self.ending = None;
        if t != Tab::System {
          self.space.hide();
        }
        if t != Tab::Apps {
          self.uninstall.hide();
        }
        self.enter_tab();
        self.want_level();
      }
      Act::Edit(_) => {}
      Act::App(id) => {
        self.shut_for(&[Panel::Start, Panel::Preview, Panel::Menu]);
        self.slot(&id, false);
      }
      Act::AppNew(id) => {
        self.shut();
        self.slot(&id, true);
      }
      Act::AppAdmin(id) => {
        self.shut();
        later(move || {
          apps::launch_as_admin(&id);
        });
      }
      Act::AppReveal(id) => {
        self.shut();
        let exe = if apps::is_path(&id) { id } else { self.windows.iter().find(|w| w.app == id).map(|w| w.exe.clone()).unwrap_or_default() };
        if exe.is_empty() {
          later(|| {
            apps::open("shell:AppsFolder", "", None);
          });
        } else {
          later(move || {
            apps::reveal(&exe);
          });
        }
      }
      Act::AppUninstall(id) => self.uninstall_app(id),
      Act::AppClose(id) => {
        self.shut();
        for w in self.slots.iter().find(|s| s.id == id).map(|s| s.windows.clone()).unwrap_or_default() {
          win::close(w);
        }
      }
      Act::AppMiddle(id) => {
        if self.cfg.middle_closes { self.act(Act::AppClose(id)) } else { self.act(Act::AppNew(id)) }
      }
      Act::Pin(id) => {
        self.back();
        let mut p = self.pins();
        if !p.iter().any(|x| x.eq_ignore_ascii_case(&id)) {
          p.push(id);
        }
        self.set_pins(p);
      }
      Act::Unpin(id) => {
        self.back();
        let p = self.pins().into_iter().filter(|x| !x.eq_ignore_ascii_case(&id)).collect();
        self.set_pins(p);
      }
      Act::AppMenu(id) => self.app_menu(&id),
      Act::Focus(w) => {
        self.shut();
        win::focus(w);
      }
      Act::CloseWindow(w) => win::close(w),
      Act::Run(line) => {
        self.shut();
        let post = self.work.post.clone();
        crate::sys::worker("run", move || {
          let (exe, args) = match line.strip_prefix('"').and_then(|r| r.split_once('"')) {
            Some((e, a)) => (e.to_string(), a.trim().to_string()),
            None => line.split_once(' ').map(|(e, a)| (e.to_string(), a.trim().to_string())).unwrap_or((line.clone(), String::new())),
          };
          if !apps::open(&exe, &args, None) {
            post.send(Msg::Say(format!("Could not run {exe}"), true));
          }
        });
      }
      Act::Url(u) => {
        self.shut();
        let post = self.work.post.clone();
        crate::sys::worker("open", move || {
          if !apps::open(&u, "", None) {
            post.send(Msg::Say(format!("Could not open {}", file_name(&u)), true));
          }
        });
      }
      Act::Folder(p) => {
        self.shut();
        let post = self.work.post.clone();
        crate::sys::worker("folder", move || {
          if !crate::files::open(&p) && !apps::open(&format!("{}\\", p.trim_end_matches('\\')), "", None) {
            post.send(Msg::Say(format!("Could not open {}", file_name(&p)), true));
          }
        });
      }
      Act::RunIndex(i) => {
        if let Some(h) = self.hits.get(i).cloned() {
          self.act(h.act);
          self.shut_for(&[Panel::Start]);
        }
      }
      Act::Media(op) => {
        if let (Op::Toggle, Some(p)) = (op, &mut self.playing) {
          (p.at, p.taken) = (p.now(), Instant::now());
          p.playing = !p.playing;
        }
        let _ = self.work.media.send(media::Ask::Do(op));
      }
      Act::Output(id) => {
        let _ = self.work.sound.send(audio::Ask::Output(id));
      }
      Act::Tile(t) => self.tile(t),
      Act::Wifi(ssid) => {
        let known = self.net.networks.iter().find(|n| n.ssid == ssid);
        if known.is_some_and(|n| !n.known && !n.current && n.lock.free()) {
          let _ = self.work.net.send(net::Ask::Join(ssid, String::new()));
        } else {
          self.set_text(Field::WifiKey, "");
          self.saved.reveal = (self.saved.reveal.as_ref() != Some(&ssid)).then_some(ssid);
        }
      }
      Act::WifiUse(ssid) => {
        let _ = self.work.net.send(net::Ask::Join(ssid, String::new()));
      }
      Act::WifiJoin(ssid) => {
        let key = self.text(Field::WifiKey).to_string();
        if self.net.joining == ssid {
        } else if key.len() < 8 {
          self.say('\u{E783}', "The Wi-Fi password is too short", "It has at least 8 characters", Mood::Bad);
        } else {
          let _ = self.work.net.send(net::Ask::Join(ssid, key));
        }
      }
      Act::Networks => self.networks = !self.networks,
      Act::WifiLeave => {
        let _ = self.work.net.send(net::Ask::Leave);
      }
      Act::WifiForget(ssid) => {
        let _ = self.work.net.send(net::Ask::Forget(ssid));
      }
      Act::Page(p) => self.page(p),
      Act::Dismiss(id) => {
        self.notes.retain(|n| n.id != id);
        let _ = self.work.notes.send(notes::Ask::Remove(id));
      }
      Act::DismissAll => {
        self.notes.clear();
        let _ = self.work.notes.send(notes::Ask::Clear);
      }
      Act::NoteOpen(id) => {
        if let Some(n) = self.notes.iter().find(|n| n.id == id).cloned() {
          self.act(Act::Dismiss(id));
          self.shut();
          if !n.app.is_empty() {
            self.slot(&n.app, false);
          }
        }
      }
      Act::CopyText(s) => {
        let done = clip::write_text(win::handle(self.work.post.wake), &s);
        self.moments.retain(|m| !m.key.starts_with("code:"));
        if done { self.say('\u{E73E}', "Copied", "", Mood::Good) } else { self.say('\u{E783}', "Could not copy", "Another app is using the clipboard", Mood::Bad) }
      }
      Act::CopyScreen => {
        self.shut();
        self.soon = Some(Pressed::CopyText);
      }
      Act::Clip(id) => {
        if self.copy_clip(id) {
          self.shut();
          self.wants.push(Want::PasteAfter);
        }
      }
      Act::ClipCopy(id) => {
        if self.copy_clip(id) {
          self.say('\u{E73E}', "Copied", "", Mood::Good);
        }
      }
      Act::ClipKeep(id) => {
        if let Some(i) = self.clip_index(id) {
          self.clips.clips[i].kept = !self.clips.clips[i].kept;
          self.clips.save();
        }
      }
      Act::ClipDelete(id) => {
        self.clips.remove(id);
        self.clips.save();
        self.pick = self.pick.min(self.clips_shown().len().saturating_sub(1));
      }
      Act::ClipFilter(f) => {
        self.clip_filter = f;
        self.pick = 0;
      }
      Act::ClipClear => {
        self.clips.clear();
        self.clips.save();
      }
      Act::StashDrop(id) => {
        self.saved.stash.retain(|s| s.id != id);
        self.save_state();
      }
      Act::StashOpen(id) => {
        if let Some(s) = self.saved.stash.iter().find(|s| s.id == id).cloned() {
          match s.files.first() {
            Some(f) => self.act(Act::Url(f.clone())),
            None => self.act(Act::CopyText(s.text)),
          }
        }
      }
      Act::StashSend(id, to) => {
        let Some(s) = self.saved.stash.iter().find(|s| s.id == id).cloned() else { return };
        match to {
          "convert" => self.give_converter(s.files),
          "claude" if s.files.is_empty() => {
            self.set_text(Field::ClaudeMessage, &s.text);
            self.act(Act::Tab(Tab::Agents));
          }
          "claude" => self.give_session(&s.files),
          "vault" => {
            self.luna_action(json!({ "type": "note", "file": "", "tags": ["stash"], "text": s.text, "attachments": s.files }), Asked::Tell("Saved to your vault".into()));
          }
          _ => {
            let title = if s.text.is_empty() { s.name() } else { s.text.lines().next().unwrap_or_default().to_string() };
            self.luna_action(json!({ "type": "task", "title": title, "notes": s.files.join("\n") }), Asked::Tell("Task added".into()));
          }
        }
      }
      Act::StashClear => {
        self.saved.stash.clear();
        self.save_state();
      }
      Act::ShotOpen => {
        let screen = self.front_screen();
        self.show(Panel::Shot, screen, "pill", None);
      }
      Act::ShotDraw => {
        if let Some(s) = &mut self.shot {
          s.drawing = !s.drawing;
        }
      }
      Act::ShotUndo => {
        if let Some(s) = &mut self.shot {
          s.marks.pop();
        }
      }
      Act::ShotPen(i) => {
        if let Some(s) = &mut self.shot {
          s.colour = i;
        }
      }
      Act::ShotTool(t) => {
        if let Some(s) = &mut self.shot {
          s.tool = t;
        }
      }
      Act::Capture => {
        self.shut();
        self.soon = Some(Pressed::Capture);
      }
      Act::Record if self.film.is_some() => self.record(),
      Act::Record => {
        self.shut();
        self.soon = Some(Pressed::Record);
      }
      Act::FilmGif(path) => {
        let preset = json!({ "name": "GIF", "wheel": "convert", "format": "gif", "fps": 15, "max_dim": 960 });
        self.moments.retain(|m| m.key != "film");
        if !self.call("converter_start", json!({ "paths": [path], "preset": preset }), Asked::Convert) {
          self.say('\u{E783}', "Luna is not open", "Open it to make a GIF", Mood::Warn);
        }
      }
      Act::ShotSave => self.wants.push(Want::SaveShot(false)),
      Act::ShotCopy => self.wants.push(Want::SaveShot(true)),
      Act::ShotGo => {
        self.shot = None;
        self.shut_for(&[Panel::Shot]);
      }
      Act::Wallpaper(p) => {
        self.walls.0 = Some(p.clone());
        later(move || {
          wallpaper::set(&p);
        });
      }
      Act::WallpaperStep(by) => {
        let (now, list) = &self.walls;
        if !list.is_empty() {
          let i = list.iter().position(|p| Some(p) == now.as_ref()).unwrap_or(0) as i32;
          let p = list[(i + by).rem_euclid(list.len() as i32) as usize].clone();
          self.act(Act::Wallpaper(p));
        }
      }
      Act::Month(by) => self.month += by,
      Act::Day(n) => self.day = when::Day::from_number(n as i64),
      Act::SortProcesses(s) => self.sort = s,
      Act::AskEnd(n) => self.ending = (self.ending.as_ref() != Some(&n)).then_some(n),
      Act::EndProcess(id, name) => self.end(name.clone(), move || stats::end_processes(&id, &name)),
      Act::EndPart(pid, started, name) => self.end(name.clone(), move || stats::end_part(pid, started, &name)),
      Act::OpenProcess(id) => {
        if !self.unfolded.remove(&id) {
          self.unfolded.insert(id);
        }
      }
      Act::Space(d) => self.space_act(d),
      Act::Tidy(d) => self.tidy_act(d),
      Act::Uninstall(d) => self.uninstall_act(d),
      Act::Files(_) | Act::Term(_) => {}
      Act::StartupLoad => {
        self.startup = None;
        self.load_startup(None);
      }
      Act::Startup(id, on) => {
        let found = self.startup.as_mut().and_then(|s| s.as_mut().ok()).and_then(|l| l.iter_mut().find(|e| e.id() == id));
        if let Some(e) = found.filter(|_| !self.startup_busy.contains(&id)) {
          e.on = on;
          let e = e.clone();
          self.startup_busy.insert(id);
          self.load_startup(Some((e, on)));
        }
      }
      Act::StockPin(s) => {
        self.stocks.pinned_ticker = (self.stocks.pinned_ticker.as_ref() != Some(&s)).then_some(s);
        self.save_stocks();
      }
      Act::StockAdd => {
        let s = self.text(Field::Ticker).trim().to_uppercase();
        let good = !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || ".-^=".contains(c));
        if !good {
          return self.say('\u{E783}', "That is not a ticker", "Type a symbol like AAPL", Mood::Bad);
        }
        if !self.stocks.tickers.contains(&s) {
          self.stocks.tickers.push(s);
          self.save_stocks();
        }
        self.set_text(Field::Ticker, "");
        self.refresh_quotes(true);
      }
      Act::StockRemove(s) => {
        self.stocks.tickers.retain(|t| *t != s);
        if self.stocks.pinned_ticker.as_ref() == Some(&s) {
          self.stocks.pinned_ticker = None;
        }
        self.save_stocks();
      }
      Act::StockRange(r) => {
        self.stocks.quote_range = Some(r.into());
        self.save_stocks();
        self.refresh_quotes(true);
      }
      Act::Call(cmd, args) => {
        self.call(cmd, args, Asked::Tell(String::new()));
      }
      Act::Luna(v) => {
        self.luna_action(v, Asked::Tell(String::new()));
      }
      Act::OpenLuna(tab) => {
        self.shut();
        if !self.luna_up || !self.call("open_tab", json!({ "tab": tab }), Asked::Quiet) {
          self.start_luna();
        }
      }
      Act::ClaudePick(id) => self.picked_session = Some(id),
      Act::ClaudeAnswer(request, q, choice) => {
        let multi = self.claude.sessions.iter().filter_map(|s| s.pending.as_ref()).find(|p| p.id.to_string() == request).and_then(|p| p.questions.get(q)).is_some_and(|q| q.multi_select);
        self.choose(request, q, choice, multi);
      }
      Act::ClaudeSubmit(request) => {
        let Some(p) = self.claude.sessions.iter().filter_map(|s| s.pending.clone()).find(|p| p.id.to_string() == request) else { return };
        let answers: serde_json::Map<String, Value> = p.questions.iter().enumerate().map(|(i, q)| (q.question.clone(), json!(self.answers.get(&(request.clone(), i)).map(|a| a.join(", ")).unwrap_or_default()))).collect();
        if answers.values().any(|a| a == "") {
          return self.say('\u{E783}', "Answer every question first", "", Mood::Warn);
        }
        self.sending.insert(request);
        self.call("claude_decide", json!({ "request": p.id, "allow": true, "answers": answers }), Asked::Tell(String::new()));
      }
      Act::ClaudeSend => {
        let text = self.text(Field::ClaudeMessage).trim().to_string();
        let Some(id) = self.session().map(|s| s.id.clone()) else { return };
        if !text.is_empty() {
          self.call("claude_send", json!({ "session": id, "text": text }), Asked::Clear(Field::ClaudeMessage));
        }
      }
      Act::NovaDecide(chat, request, allow) => {
        self.sending.insert(request.clone());
        self.to_nova(json!({ "type": "permission", "chat": chat, "request": request, "allow": allow }));
      }
      Act::NovaAnswer(request, q, choice) => {
        let multi = self.chats.iter().filter_map(|c| c.pending.as_ref()).find(|p| p.request == request).and_then(|p| p.questions.get(q)).is_some_and(|q| q.multi);
        self.choose(request, q, choice, multi);
      }
      Act::NovaSubmit(request) => {
        let Some((chat, n)) = self.chats.iter().find_map(|c| c.pending.as_ref().filter(|p| p.request == request).map(|p| (c.id.clone(), p.questions.len()))) else { return };
        let answers: Vec<Value> = (0..n).map(|i| json!({ "choices": self.answers.get(&(request.clone(), i)).cloned().unwrap_or_default(), "text": "" })).collect();
        if answers.iter().any(|a| a["choices"].as_array().is_none_or(|c| c.is_empty())) {
          return self.say('\u{E783}', "Answer every question first", "", Mood::Warn);
        }
        self.sending.insert(request.clone());
        self.to_nova(json!({ "type": "answer", "chat": chat, "request": request, "answers": answers }));
      }
      Act::NovaOpen(chat) => {
        self.shut();
        win::unlock_focus();
        self.to_nova(json!({ "type": "open", "chat": chat }));
      }
      Act::ConvertBrowse => {
        self.call("converter_browse", json!({}), Asked::Files);
      }
      Act::ConvertClear => {
        self.convert_files.clear();
        self.inspection = None;
        self.convert_pick = None;
      }
      Act::NextLimit => self.next_limit(),
      Act::ConvertPick(i) => self.convert_pick = Some(i),
      Act::ConvertKind(k) => {
        self.convert_kind = k;
        self.convert_pick = None;
      }
      Act::ConvertStart => {
        let Some(c) = self.convert_pick.and_then(|i| self.inspection.as_ref().and_then(|n| n.choices.get(i))) else { return };
        let args = json!({ "paths": self.convert_files, "preset": c.preset });
        if !self.convert_busy {
          self.convert_busy = self.call("converter_start", args, Asked::Convert);
        }
      }
      Act::NoteTag(t) => {
        let tags = &mut self.saved.drafts.tags;
        match tags.iter().position(|x| *x == t) {
          Some(i) => {
            tags.remove(i);
          }
          None => tags.push(t),
        }
      }
      Act::NoteSave => {
        let (text, file) = (self.text(Field::NoteText).trim().to_string(), self.text(Field::NoteFile).trim().to_string());
        let d = &self.saved.drafts;
        if text.is_empty() && d.files.is_empty() {
          return self.say('\u{E783}', "The note is empty", "", Mood::Warn);
        }
        let v = json!({ "type": "note", "file": file, "tags": d.tags, "text": text, "attachments": d.files });
        self.luna_action(v, Asked::Clear(Field::NoteText));
      }
      Act::NoteAttach => {}
      Act::NoteDetach(i) => {
        if i < self.saved.drafts.files.len() {
          self.saved.drafts.files.remove(i);
        }
      }
      Act::QuickAdd => {
        let t = self.text(Field::QuickAdd).trim().to_string();
        if !t.is_empty() {
          let day = self.is_open(Panel::Calendar).then(|| self.day.key());
          self.luna_action(json!({ "type": "quick-add", "text": t, "day": day }), Asked::Clear(Field::QuickAdd));
        }
      }
      Act::TaskDone(id) => {
        let key = format!("task:{id}");
        if self.sending.insert(key.clone()) && !self.call("action", json!({ "action": { "type": "task-done", "id": id } }), Asked::Tell(String::new())) {
          self.sending.remove(&key);
        }
      }
      Act::Reveal(on) => self.shown_quiz = on,
      Act::SwitchTo(i) => {
        let id = self.switcher().get(i).map(|w| w.id);
        self.shut();
        if let Some(id) = id {
          win::focus(id);
        }
      }
      Act::TrayMove(k) => {
        self.shut();
        match self.cfg.tray_hidden.iter().position(|p| *p == k) {
          Some(i) => {
            self.cfg.tray_hidden.remove(i);
          }
          None => self.cfg.tray_hidden.push(k),
        }
        self.save_config();
      }
      Act::Tray(k, right) => {
        if let Some(t) = self.tray.iter().find(|t| t.key == k) {
          tray::click(t, right, self.clicked_at);
        }
      }
      Act::Toggle(what) => self.flip(what),
      Act::BarMenu => self.bar_menu(),
      Act::BinMenu(sure) => self.bin_menu(sure),
      Act::TerminalMenu => {
        self.shut();
        let m = self.terminal_menu();
        self.open_menu(m);
      }
      Act::TerminalOpen => match self.slots.iter().find(|s| crate::term::is_us(&s.id) && !s.windows.is_empty()).map(|s| s.id.clone()) {
        Some(id) => self.act(Act::App(id)),
        None => self.act(Act::TerminalNew(None)),
      },
      Act::TerminalNew(shell) => {
        self.shut();
        self.terminal(crate::term::Ask { shell, window: true, ..Default::default() });
      }
      Act::TerminalAdmin => {
        self.shut();
        let post = self.work.post.clone();
        crate::sys::worker("terminal", move || {
          if !crate::term::open_admin(&crate::files::paths::home()) {
            post.send(Msg::Say("The administrator terminal was not opened".into(), true));
          }
        });
      }
      Act::TerminalClose(all) => {
        self.shut();
        let mine: Vec<isize> = self.slots.iter().filter(|s| crate::term::is_us(&s.id)).flat_map(|s| s.windows.clone()).collect();
        let last = self.recent.iter().find(|r| mine.contains(r)).or(mine.first()).copied();
        mine.iter().filter(|w| all || Some(**w) == last).for_each(|w| win::close(*w));
      }
      Act::BinOpen => {
        self.shut();
        let post = self.work.post.clone();
        crate::sys::worker("bin", move || {
          if !crate::files::open(crate::files::BIN) && !apps::open(crate::files::BIN, "", None) {
            post.send(Msg::Say("Could not open the Recycle Bin".into(), true));
          }
        });
      }
      Act::BinEmpty => {
        self.shut();
        let post = self.work.post.clone();
        crate::sys::worker("empty", move || {
          let done = crate::sys::trash::empty();
          post.send(Msg::Say(if done { "The Recycle Bin is empty" } else { "The Recycle Bin could not be emptied. A program may be using a file in it" }.into(), !done));
        });
      }
      Act::TaskManager => {
        self.shut();
        later(|| {
          apps::open("taskmgr.exe", "", None);
        });
      }
      Act::Quit => {
        self.cfg.enabled = false;
        self.save_config();
        self.wants.push(Want::Quit);
      }
    }
  }

  fn shut_for(&mut self, panels: &[Panel]) {
    if self.open.as_ref().is_some_and(|o| panels.contains(&o.panel)) {
      self.shut();
    }
  }

  fn choose(&mut self, request: String, q: usize, choice: String, multi: bool) {
    let a = self.answers.entry((request, q)).or_default();
    match (a.iter().position(|c| *c == choice), multi) {
      (Some(i), true) => {
        a.remove(i);
      }
      (None, true) => a.push(choice),
      _ => *a = vec![choice],
    }
  }

  pub fn luna_action(&mut self, action: Value, then: Asked) -> bool {
    self.call("action", json!({ "action": action }), then)
  }

  fn start_luna(&mut self) {
    let near = std::env::current_exe().ok().and_then(|e| e.parent().map(|d| d.join("luna.exe"))).filter(|p| p.exists());
    match near {
      Some(p) => later(move || {
        apps::open(&p.to_string_lossy(), "", None);
      }),
      None => match self.luna_app().map(String::from) {
        Some(id) => self.launch(&id),
        None => self.say('\u{E783}', "Luna was not found", "Open it from its folder", Mood::Bad),
      },
    }
  }

  fn set_pins(&mut self, pins: Vec<String>) {
    self.cfg.pins = Some(pins);
    self.save_config();
    self.arrange_slots();
  }

  pub fn move_pin(&mut self, id: &str, to: usize) {
    let mut p = self.pins();
    if let Some(from) = p.iter().position(|x| x == id) {
      let one = p.remove(from);
      p.insert(to.min(p.len()), one);
      self.set_pins(p);
    }
  }

  fn tile(&mut self, t: Tile) {
    match t {
      Tile::Wifi => {
        let _ = self.work.net.send(net::Ask::Wifi);
      }
      Tile::Bluetooth => {
        let _ = self.work.net.send(net::Ask::Bluetooth);
      }
      Tile::NightLight => self.act(Act::Url("ms-settings:nightlight".into())),
      Tile::Power => {
        let _ = self.work.light.send(light::Ask::Power);
      }
      Tile::Colour => {
        self.shut();
        let post = self.work.post.clone();
        crate::sys::worker("colour", move || {
          if let Some(c) = crate::sys::colour::pick() {
            post.send(Msg::Colour(c));
          }
        });
      }
      Tile::Mute => {
        let _ = self.work.sound.send(audio::Ask::Mute);
      }
      Tile::MicMute => {
        let _ = self.work.sound.send(audio::Ask::MicMute);
      }
    }
  }

  fn page(&mut self, p: &'static str) {
    self.shut();
    let post = self.work.post.clone();
    later(move || {
      let run = |exe: &str, args: &str| apps::open(exe, args, None);
      match p {
        "lock" => run("rundll32.exe", "user32.dll,LockWorkStation"),
        "sleep" => {
          let slept = unsafe { windows::Win32::System::Power::SetSuspendState(false, false, false) };
          if !slept {
            post.send(Msg::Say("Windows did not go to sleep. Try it from the Windows Start menu".into(), true));
          }
          slept
        }
        "restart" => run("shutdown.exe", "/r /t 0"),
        "shutdown" => run("shutdown.exe", "/s /t 0"),
        page => run(&format!("ms-settings:{page}"), ""),
      };
    });
  }

  fn flip(&mut self, what: &str) {
    let c = &mut self.cfg;
    match what {
      "floating" => c.floating = !c.floating,
      "calm" => c.calm = !c.calm,
      "private" => c.private = !c.private,
      "sounds" => c.sounds = !c.sounds,
      "ownScreen" => c.own_screen_apps = !c.own_screen_apps,
      "middle" => c.middle_closes = !c.middle_closes,
      "top" => c.edge = if c.edge == Edge::Top { Edge::Bottom } else { Edge::Top },
      "hide" => c.hide = if c.hide == Hide::Always { Hide::Never } else { Hide::Always },
      _ => return,
    }
    self.save_config();
    self.wants.push(Want::Settings);
  }

  fn open_menu(&mut self, menu: Vec<Item>) {
    self.menu = menu;
    self.menu_pick = usize::MAX;
  }

  pub fn app_menu(&mut self, id: &str) {
    let s = self.slots.iter().find(|s| s.id == id).cloned();
    let (pinned, windows) = s.map(|s| (s.pinned, s.windows)).unwrap_or((self.pins().iter().any(|p| p == id), vec![]));
    let id = id.to_string();
    if crate::term::is_us(&id) {
      let mut m = self.terminal_menu();
      m.insert(1, if pinned { item('\u{E77A}', "Unpin from the bar", Act::Unpin(id)) } else { item('\u{E718}', "Pin to the bar", Act::Pin(id)) });
      return self.open_menu(m);
    }
    let mut m = vec![item('\u{E8A7}', if windows.is_empty() { "Open" } else { "Open a new window" }, Act::AppNew(id.clone()))];
    m.push(if pinned { item('\u{E77A}', "Unpin from the bar", Act::Unpin(id.clone())) } else { item('\u{E718}', "Pin to the bar", Act::Pin(id.clone())) });
    m.push(item('\u{E7EF}', "Run as administrator", Act::AppAdmin(id.clone())));
    m.push(item('\u{E838}', "Show the file", Act::AppReveal(id.clone())));
    m.push(item('\u{E74D}', "Uninstall…", Act::AppUninstall(id.clone())));
    if !windows.is_empty() {
      let label = if windows.len() > 1 { format!("Close {} windows", windows.len()) } else { "Close".into() };
      m.push(Item { danger: true, ..item('\u{E711}', &label, Act::AppClose(id)) });
    }
    self.open_menu(m);
  }

  pub fn bin_menu(&mut self, sure: bool) {
    self.shut();
    let n = self.bin.map_or(0, |b| b.0);
    let mut m = if sure {
      let label = if n == 1 { "Delete 1 item for good".into() } else { format!("Delete {n} items for good") };
      vec![Item { danger: true, ..item('\u{E74D}', &label, Act::BinEmpty) }, item('\u{E7A7}', "Keep", Act::Close)]
    } else {
      let mut m = vec![item('\u{E838}', "Open", Act::BinOpen), item('\u{E713}', "Taskbar settings", Act::OpenLuna("settings:taskbar"))];
      if n > 0 {
        m.insert(0, Item { danger: true, ..item('\u{E74D}', "Empty the Recycle Bin…", Act::BinMenu(true)) });
      }
      m
    };
    if sure && self.cfg.edge == Edge::Top {
      m.reverse();
    }
    self.open_menu(m);
  }

  pub fn bar_menu(&mut self) {
    let c = &self.cfg;
    let sw = |label: &str, on: bool, what: &'static str| Item { on: Some(on), ..item('\u{E73E}', label, Act::Toggle(what)) };
    let mut m = vec![
      sw("Privacy mode", c.private, "private"),
      sw("Hide while apps are open", c.hide == Hide::Always, "hide"),
      sw("Bar at the top", c.edge == Edge::Top, "top"),
      sw("Panels float above the bar", c.floating, "floating"),
      item('\u{E9D9}', "Task Manager", Act::TaskManager),
      item('\u{E713}', "Taskbar settings", Act::OpenLuna("settings:taskbar")),
    ];
    m.push(Item { danger: true, ..item('\u{E711}', "Turn the bar off", Act::Many(vec![Act::Close, Act::Quit])) });
    self.open_menu(m);
  }

  pub fn key(&mut self, k: Pressed) {
    match k {
      Pressed::Start => {
        if self.is_open(Panel::Start) { self.shut() } else { self.toggle(Panel::Start, "start") }
      }
      Pressed::Slot(n, new) => {
        if let Some(id) = self.slots.get(n).map(|s| s.id.clone()) {
          self.shut();
          self.slot(&id, new);
        }
      }
      Pressed::Clipboard => {
        if self.is_open(Panel::Clips) { self.shut() } else { self.toggle(Panel::Clips, "pill") }
      }
      Pressed::Quick => {
        if self.is_open(Panel::Quick) { self.shut() } else { self.toggle(Panel::Quick, "quick") }
      }
      Pressed::Tray => {
        if self.is_open(Panel::Overflow) { self.shut() } else { self.toggle(Panel::Overflow, "overflow") }
      }
      Pressed::Switch(by) => {
        if !self.is_open(Panel::Switcher) {
          self.look_at_windows();
          self.set_text(Field::Switcher, "");
          self.toggle(Panel::Switcher, "pill");
          self.pick = 0;
          let n = self.switcher().len();
          if n > 1 && self.recent.first() == Some(&self.front) || by < 0 {
            self.step(by);
          }
        } else {
          self.step(by);
        }
      }
      Pressed::SwitchSame(by) => {
        if self.is_open(Panel::Switcher) {
          return self.step(by);
        }
        self.look_at_windows();
        self.switch_same(by);
      }
      Pressed::CopyText => self.read_screen(),
      Pressed::Capture => self.take_picture(),
      Pressed::Record => self.record(),
      Pressed::Files => {}
      Pressed::Terminal => self.act(Act::TerminalOpen),
      Pressed::SwitchKey(vk, c) if self.is_open(Panel::Switcher) => self.switch_key(vk, c),
      Pressed::SwitchKey(..) => {}
      Pressed::Talk => self.start_talking(crate::sys::windows::front()),
      Pressed::TalkDone => self.stop_talking(true),
      Pressed::TalkStop => self.stop_talking(false),
      Pressed::SwitchDone => {
        if self.is_open(Panel::Switcher) {
          self.act(Act::SwitchTo(self.pick));
        }
      }
    }
  }

  pub fn start_talking(&mut self, to: isize) {
    let turn = self.talk.0 + 1;
    let on = self.luna_action(json!({ "type": "dictate", "op": "start" }), Asked::Mic(turn));
    self.talk = (turn, on, to);
    if on {
      self.talk_pill("Turning the microphone on", "", Mood::Plain, 60);
    }
  }

  fn stop_talking(&mut self, keep: bool) {
    let (turn, true, to) = self.talk else { return };
    self.talk.1 = false;
    self.moments.retain(|m| m.key != "talk");
    if !keep {
      self.luna_action(json!({ "type": "dictate", "op": "cancel" }), Asked::Quiet);
    } else if self.luna_action(json!({ "type": "dictate", "op": "stop" }), Asked::Written(turn, to)) {
      self.talk_pill("Writing", "", Mood::Plain, 150);
    }
  }

  fn talk_pill(&mut self, text: &str, detail: &str, mood: Mood, seconds: u64) {
    self.moment(Moment { key: "talk".into(), icon: '\u{E720}', picture: None, text: text.into(), detail: detail.into(), act: Act::None, button: None, mood, until: Instant::now() + Duration::from_secs(seconds) });
  }

  pub fn written(&mut self, text: &str, there: bool) {
    let head = if there { "Typed" } else { "Not typed" };
    let detail = if !there { "Window changed" } else if self.cfg.private { "" } else { text };
    let mood = if there { Mood::Good } else { Mood::Warn };
    let copy = Act::CopyText(text.into());
    self.moment(Moment { key: "talk:done".into(), icon: '\u{E720}', picture: None, text: head.into(), detail: detail.into(), act: copy.clone(), button: Some(("Copy".into(), copy)), mood, until: Instant::now() + if there { SHORT } else { LONG } });
  }

  fn read_screen(&self) {
    let post = self.work.post.clone();
    crate::sys::worker("text", move || {
      if let Some(r) = ocr::copy() {
        post.send(Msg::Read(r));
      }
    });
  }

  fn take_picture(&self) {
    let post = self.work.post.clone();
    crate::sys::worker("capture", move || {
      if let Some(r) = capture::picture(&shots_dir(), post.wake) {
        post.send(Msg::Captured(r));
      }
    });
  }

  fn record(&mut self) {
    if self.film.take().is_some() {
      self.film_moment('\u{E74E}', "Stopping the recording", "", Act::None, None, Mood::Plain, FOREVER);
    } else if !self.filming {
      let post = self.work.post.clone();
      crate::sys::worker("film", move || {
        if let Some(r) = capture::area() {
          post.send(Msg::FilmArea(r));
        }
      });
    }
  }

  fn start_film(&mut self, area: windows::Win32::Foundation::RECT) {
    if self.filming {
      return;
    }
    let order = film::Order { area, sound: self.cfg.record_sound, mic: self.cfg.record_mic };
    match film::start(order, &films_dir(), self.work.post.with(Msg::Film)) {
      Ok(f) => {
        (self.film, self.filming) = (Some(f), true);
        self.film_moment('\u{E7C8}', "Getting ready to record", "", Act::None, Some(("Cancel".into(), Act::Record)), Mood::Plain, FOREVER);
      }
      Err(_) => self.say('\u{E783}', "The recording did not start", "Try again", Mood::Bad),
    }
  }

  pub fn on_film(&mut self, t: film::Told) {
    match t {
      film::Told::Time(s) if self.film.is_some() => {
        let text = format!("Recording {}", film::clock(s));
        match self.moments.iter_mut().find(|m| m.key == "film" && m.mood == Mood::Bad) {
          Some(m) => m.text = text,
          None => self.film_moment('\u{E7C8}', &text, "", Act::None, Some(("Stop".into(), Act::Record)), Mood::Bad, FOREVER),
        }
      }
      film::Told::Time(_) => {}
      film::Told::Done(path) => {
        (self.film, self.filming) = (None, false);
        let name = file_name(&path);
        self.film_moment('\u{E714}', "Recording saved", &name, Act::AppReveal(path.clone()), Some(("Make GIF".into(), Act::FilmGif(path))), Mood::Good, Duration::from_secs(20));
      }
      film::Told::Failed(why) => {
        (self.film, self.filming) = (None, false);
        if why == film::CANCELLED {
          return self.moments.retain(|m| m.key != "film");
        }
        self.film_moment('\u{E783}', "The recording failed", why, Act::None, None, Mood::Bad, LONG);
      }
    }
  }

  #[allow(clippy::too_many_arguments)]
  fn film_moment(&mut self, icon: char, text: &str, detail: &str, act: Act, button: Option<(String, Act)>, mood: Mood, lasts: Duration) {
    self.moment(Moment { key: "film".into(), icon, picture: None, text: text.into(), detail: detail.into(), act, button, mood, until: Instant::now() + lasts });
  }

  fn on_read(&mut self, r: Result<String, ocr::Problem>) {
    match r {
      Err((what, detail)) => self.say('\u{E783}', what, detail, Mood::Bad),
      Ok(t) if t.is_empty() => self.say('\u{E783}', "No text found", "Drag over the text to copy", Mood::Warn),
      Ok(t) if clip::write_text(win::handle(self.work.post.wake), &t) => self.say('\u{E73E}', "Text copied", &copied(self.cfg.private, &t), Mood::Good),
      Ok(_) => self.say('\u{E783}', "Could not copy", "Another app is using the clipboard", Mood::Bad),
    }
  }

  pub fn switch_same(&mut self, by: i32) {
    let Some(id) = self.slots.iter().find(|s| s.windows.len() > 1 && s.windows.contains(&self.front)).map(|s| s.id.clone()) else { return };
    self.set_text(Field::Switcher, "");
    self.toggle(Panel::Switcher, "pill");
    self.same = Some(id);
    self.step(by);
  }

  fn step(&mut self, by: i32) {
    let n = self.switcher().len() as i32;
    if n > 0 {
      self.pick = (self.pick as i32 + by).rem_euclid(n) as usize;
    }
  }

  fn switch_key(&mut self, vk: u16, c: Option<char>) {
    match vk {
      0x1B => self.shut(),
      0x25 | 0x26 => self.step(-1),
      0x27 | 0x28 => self.step(1),
      0x0D => self.act(Act::SwitchTo(self.pick)),
      0x2E => {
        if let Some(w) = self.switcher().get(self.pick).map(|w| w.id) {
          win::close(w);
        }
      }
      0x08 => {
        let mut t = self.text(Field::Switcher).to_string();
        t.pop();
        self.set_text(Field::Switcher, &t);
      }
      _ => {
        if let Some(d) = c.filter(|_| self.text(Field::Switcher).is_empty()).and_then(|c| c.to_digit(10)).filter(|d| *d > 0) {
          if (d as usize) <= self.switcher().len() {
            self.act(Act::SwitchTo(d as usize - 1));
          }
        } else if let Some(c) = c.filter(|c| !c.is_control()) {
          let t = format!("{}{c}", self.text(Field::Switcher));
          self.set_text(Field::Switcher, &t);
        }
      }
    }
  }

  pub fn on(&mut self, m: Msg) -> bool {
    match m {
      Msg::Key(k) => self.key(k),
      Msg::Media(media::Told::State(p)) => {
        let on = |p: &Option<media::Playing>| p.as_ref().is_some_and(|p| p.playing);
        if on(&p) != on(&self.playing) {
          let _ = self.work.sound.send(audio::Ask::Wave(on(&p)));
        }
        self.playing = p;
      }
      Msg::Media(media::Told::Cover(c)) => self.cover = c.map(Rc::new),
      Msg::Sound(audio::Told::Wave(w)) => {
        self.wave = w;
        return self.playing.as_ref().is_some_and(|p| p.playing);
      }
      Msg::Sound(audio::Told::State(s)) => {
        let first = self.sound == audio::Sound::default();
        let moved = (s.volume - self.sound.volume).abs() > 0.004 || s.muted != self.sound.muted;
        if moved && !first && self.cfg.pill.volume && !self.is_open(Panel::Quick) {
          let icon = volume_icon(s.volume, s.muted);
          let text = if s.muted { "Muted".into() } else { format!("Volume {:.0}%", s.volume * 100.0) };
          self.moment(Moment { key: "volume".into(), icon, picture: None, text, detail: String::new(), act: Act::Open(Panel::Quick), button: None, mood: Mood::Plain, until: Instant::now() + Duration::from_millis(1800) });
        }
        self.sound = s;
      }
      Msg::Notes(n) => self.on_notes(n),
      Msg::Net(n) => {
        if !n.failed.is_empty() && n.failed != self.net.failed {
          self.say('\u{E783}', &n.failed, if n.refused.is_empty() { "" } else { "Check the password and try again" }, Mood::Bad);
        }
        if !n.refused.is_empty() && n.refused != self.net.refused && self.is_open(Panel::Quick) {
          (self.networks, self.saved.reveal) = (true, Some(n.refused.clone()));
        }
        if !self.net.joining.is_empty() && n.joining.is_empty() && n.refused.is_empty() {
          self.set_text(Field::WifiKey, "");
          self.saved.reveal = None;
        }
        self.net = n;
      }
      Msg::Light(l) => self.light = l,
      Msg::Tray(tray::Told::All(list)) => self.tray = list.into_iter().filter(|t| !tray::doubled(&t.key)).collect(),
      Msg::Tray(tray::Told::Icon(key, i)) => {
        self.pictures.insert(format!("tray:{key}"), Some(Rc::new(i)));
      }
      Msg::Load(l) => return self.on_load(l),
      Msg::Private(mic, camera) => {
        let new = |now: &[String], old: &[String]| now.iter().find(|a| !old.contains(a)).cloned();
        if self.cfg.pill.privacy {
          if let Some(a) = new(&camera, &self.camera) {
            self.moment(Moment { key: "camera".into(), icon: '\u{E722}', picture: None, text: "Camera in use".into(), detail: a, act: Act::Page("privacy-webcam"), button: None, mood: Mood::Good, until: Instant::now() + SHORT });
          } else if let Some(a) = new(&mic, &self.mic) {
            self.moment(Moment { key: "mic".into(), icon: '\u{E720}', picture: None, text: "Microphone in use".into(), detail: a, act: Act::Page("privacy-microphone"), button: None, mood: Mood::Warn, until: Instant::now() + SHORT });
          }
        }
        (self.mic, self.camera) = (mic, camera);
      }
      Msg::Luna(e) => self.on_luna(e),
      Msg::Nova(e) => self.on_nova(e),
      Msg::Changed(names) => return self.on_files(&names),
      Msg::Shots(names) => return self.on_shot(&names),
      Msg::Installed(a, g) => {
        (self.installed, self.games) = (a, g);
        self.pictures.retain(|_, p| p.is_some());
        self.asked.borrow_mut().retain(|k| self.pictures.contains_key(k));
        if self.cfg.pins.is_none() {
          let mut pins = apps::windows_pins();
          pins.truncate(12);
          self.cfg.pins = Some(pins);
          self.save_config();
        }
        let mut list = std::mem::take(&mut self.windows);
        self.name_apps(&mut list);
        self.windows = list;
        self.arrange_slots();
        self.search();
      }
      Msg::Picture(k, i) => {
        if self.pictures.len() > 500 {
          self.pictures.clear();
          self.asked.borrow_mut().clear();
        }
        self.pictures.insert(k, i.map(Rc::new));
      }
      Msg::Settings(list) => {
        self.settings = list;
        self.search();
      }
      Msg::Found(words, list) => {
        self.found = (words, list);
        self.search();
      }
      Msg::Clip(g, from) => self.on_clip(g, from),
      Msg::Colour(c) => {
        let c = format!("#{c:06x}");
        self.act(Act::CopyText(c.clone()));
        self.moments.retain(|m| !m.key.starts_with("say:"));
        self.say('\u{EF3C}', &format!("Copied {c}"), "", Mood::Good);
      }
      Msg::Read(r) => self.on_read(r),
      Msg::Captured(Err((what, detail))) | Msg::FilmArea(Err((what, detail))) => self.say('\u{E783}', what, detail, Mood::Bad),
      Msg::Captured(Ok(false)) => self.say('\u{E783}', "Screenshot saved, not copied", "Another app is using the clipboard", Mood::Warn),
      Msg::Captured(Ok(true)) if self.cfg.screenshots => {}
      Msg::Captured(Ok(true)) => self.say('\u{E73E}', "Screenshot copied", "", Mood::Good),
      Msg::FilmArea(Ok(area)) => self.start_film(area),
      Msg::Film(t) => self.on_film(t),
      Msg::Scene(..) => {}
      Msg::Walls(now, list) => self.walls = (now, list),
      Msg::Startup(done, list, problem) => {
        if let Some(id) = done {
          self.startup_busy.remove(&id);
        }
        let shown: Vec<_> = self.startup.iter().flatten().flatten().filter(|e| self.startup_busy.contains(&e.id())).map(|e| (e.id(), e.on)).collect();
        self.startup = Some(list.map(|mut l| {
          for e in &mut l {
            if let Some(s) = shown.iter().find(|s| s.0 == e.id()) {
              e.on = s.1;
            }
          }
          l
        }));
        if let Some(p) = problem {
          self.say('\u{E783}', &p, "", Mood::Bad);
        }
      }
      Msg::Space(t) => return self.on_space(t),
      Msg::Tidy(t) => return self.on_tidy(t),
      Msg::Uninstall(t) => return self.on_uninstall(t),
      Msg::Bin(held) => {
        let new = self.bin != Some(held);
        self.bin = Some(held);
        return new;
      }
      Msg::Say(s, bad) => self.say(if bad { '\u{E783}' } else { '\u{E73E}' }, &s, "", if bad { Mood::Bad } else { Mood::Good }),
    }
    true
  }

  fn on_load(&mut self, l: load::Told) -> bool {
    match l {
      load::Told::Load(l) => {
        let rough = |l: load::Load| ((l.cpu * 100.0).round(), (l.ram * 100.0).round(), crate::ui::bytes(l.down), crate::ui::bytes(l.up));
        let same = rough(l) == rough(self.load);
        self.load = l;
        self.loads.push(l);
        if self.loads.len() > 60 {
          self.loads.remove(0);
        }
        return !same || self.is_open(Panel::Home);
      }
      load::Told::Full(s, p) => {
        let rough = |s: &stats::Stats| {
          let parts = [s.cpu, s.ram, s.cpu_temp.unwrap_or(-1.0), s.disk_active.unwrap_or(-1.0)].into_iter();
          parts.chain(s.gpus.iter().flat_map(|g| [g.usage, g.temp.unwrap_or(-1.0)])).map(|v| v.round() as i32).collect::<Vec<_>>()
        };
        let same = self.stats.as_ref().is_some_and(|o| rough(o) == rough(&s));
        self.net_peak = (self.net_peak * 0.98).max(s.net_down.max(s.net_up) as f32).max(NET_FLOOR);
        self.stats = Some(*s);
        if let Some(p) = p {
          self.processes = p;
          return true;
        }
        return !same;
      }
      load::Told::Health(h, b, d) => {
        self.disks = d;
        let new: Vec<warnings::Warning> = h.iter().filter(|w| !self.health.iter().any(|o| o.kind == w.kind)).cloned().collect();
        for w in new {
          self.moment(Moment { key: format!("health:{}", w.kind), icon: '\u{E7BA}', picture: None, text: w.message, detail: w.detail.unwrap_or_default(), act: Act::Many(vec![Act::Tab(Tab::System), Act::Open(Panel::Home)]), button: None, mood: Mood::Warn, until: Instant::now() + LONG });
        }
        (self.health, self.battery) = (h, b);
      }
    }
    true
  }

  fn on_notes(&mut self, n: notes::Told) {
    match n {
      notes::Told::Denied => self.notes_denied = true,
      notes::Told::Icon(app, i) => {
        self.pictures.insert(format!("note:{app}"), Some(Rc::new(i)));
      }
      notes::Told::All(list) => {
        self.notes_denied = false;
        let first = self.seen.insert("notes".into());
        let new: Vec<notes::Note> = list.iter().filter(|n| !self.notes.iter().any(|o| o.id == n.id)).cloned().collect();
        self.notes = list;
        for n in new.into_iter().rev().filter(|_| !first).take(3) {
          let code = notes::login_code(&format!("{} {}", n.title, n.body)).filter(|_| self.cfg.pill.codes);
          if let Some(c) = code {
            self.moment(Moment { key: format!("code:{c}"), icon: '\u{E8D7}', picture: Some(format!("note:{}", n.app)), text: format!("Code {c}"), detail: n.app_name, act: Act::CopyText(c.clone()), button: Some(("Copy".into(), Act::CopyText(c))), mood: Mood::Plain, until: Instant::now() + Duration::from_secs(45) });
          } else if self.cfg.pill.notifications && !self.quiet() {
            self.moment(Moment { key: format!("note:{}", n.id), icon: '\u{E7E7}', picture: Some(format!("note:{}", n.app)), text: if n.title.is_empty() { n.app_name.clone() } else { n.title }, detail: n.body, act: Act::NoteOpen(n.id), button: None, mood: Mood::Plain, until: Instant::now() + SHORT });
          }
        }
      }
    }
  }

  pub fn quiet(&self) -> bool {
    self.cfg.pill.focus && self.luna.pomodoro.running && self.luna.pomodoro.phase == "focus"
  }

  fn on_clip(&mut self, what: clip::What, from: String) {
    let ours = clip::is_ours(&from);
    if let clip::What::Files { files } = &what {
      if !ours {
        self.take_files(files.clone(), String::new());
      }
    }
    if !self.cfg.clipboard_history {
      return;
    }
    let id = self.clips.new_id();
    self.clips.add(id, when::now(), if ours { String::new() } else { from }, what);
    self.clips.save();
  }

  fn on_files(&mut self, names: &[String]) -> bool {
    let has = |n: &str| names.is_empty() || names.iter().any(|x| x.eq_ignore_ascii_case(n));
    let mut changed = false;
    if has("taskbar-link.json") {
      if let Some(l) = &self.work.luna {
        l.look_again();
      }
    }
    if has("taskbar.json") {
      let new = self.cfg.again(&self.dir);
      if new != self.cfg {
        let pins = new.pins != self.cfg.pins;
        self.cfg = new;
        self.read_limits();
        if pins {
          self.arrange_slots();
        }
        self.want_level();
        self.tidy_watch();
        self.wants.push(Want::Settings);
        changed = true;
      }
    }
    changed
  }

  pub fn rest(&mut self) {
    if let Some(k) = self.soon.take() {
      self.key(k);
    }
    let used = self.is_open(Panel::Shot) || self.moments.iter().any(|m| m.key == "shot");
    if let Some(s) = self.shot.as_mut().filter(|s| !used && s.image.w > 1) {
      s.marks.clear();
      s.image = Rc::new(Image::new(1, 1, vec![0; 4]).unwrap());
    }
  }

  fn on_shot(&mut self, names: &[String]) -> bool {
    let Some(name) = names.iter().rfind(|n| n.to_lowercase().ends_with(".png")) else { return false };
    let path = shots_dir().join(name);
    if !self.cfg.screenshots || self.shot.as_ref().is_some_and(|s| s.path == path.to_string_lossy()) {
      return false;
    }
    let Ok(image) = pictures::from_file(&path.to_string_lossy(), 4096) else { return false };
    let path = path.to_string_lossy().into_owned();
    self.shot = Some(Shot { path, image: Rc::new(image), marks: vec![], tool: Tool::Pen, drawing: false, zoom: 1.0, pan: (0.0, 0.0), colour: 0 });
    self.moment(Moment { key: "shot".into(), icon: '\u{E722}', picture: None, text: "Screenshot".into(), detail: "Drag it out, or click to draw".into(), act: Act::ShotOpen, button: None, mood: Mood::Plain, until: Instant::now() + Duration::from_secs(12) });
    true
  }

  fn on_luna(&mut self, e: Event) {
    match e {
      Event::Up => {
        self.luna_up = true;
        self.refresh_quotes(false);
        if !self.convert_files.is_empty() {
          self.inspect();
        }
      }
      Event::Down => {
        self.luna_up = false;
        self.claude = Default::default();
        self.converter = Default::default();
        self.luna.pomodoro.running = false;
        self.talk.1 = false;
        self.moments.retain(|m| m.key != "talk");
        self.calls.clear();
        self.sending.clear();
        self.convert_busy = false;
      }
      Event::Line(v) if v["type"] == "state" => self.on_state(v["key"].as_str().unwrap_or(""), &v["value"]),
      Event::Line(_) => {}
      Event::Reply(id, r) => self.on_reply(id, r),
    }
  }

  fn on_reply(&mut self, id: u64, r: Result<Value, String>) {
    let Some(asked) = self.calls.remove(&id) else { return };
    match (asked, r) {
      (Asked::Quiet, _) => {}
      (Asked::Folder(id), r) => self.folder_picked(id, r.ok()),
      (Asked::Tell(s), Ok(_)) => {
        if !s.is_empty() && !s.contains("not") {
          self.say('\u{E73E}', &s, "", Mood::Good);
        }
      }
      (Asked::Quote(s, _), Ok(v)) => {
        let mut q: Quote = read(&v);
        q.at = self.now;
        self.quote_failed.remove(&s);
        let r = if q.range.is_empty() { self.range().to_string() } else { q.range.clone() };
        self.quotes.insert((s, r), q);
        let all: Vec<Value> = self.quotes.values().map(|q| json!({ "symbol": q.symbol, "range": q.range, "price": q.price, "changePct": q.change_pct, "currency": q.currency, "points": q.points, "at": q.at })).collect();
        self.remember("quotes", all.into());
      }
      (Asked::Quote(s, _), Err(e)) => {
        self.quote_failed.insert(s, e);
      }
      (Asked::Inspect, Ok(v)) => {
        let i: Inspection = read(&v);
        self.convert_kind = i.choices.iter().any(|c| c.kind == "convert") || i.choices.is_empty();
        self.inspection = Some(i);
      }
      (Asked::Inspect, Err(e)) => {
        self.convert_files.clear();
        self.say('\u{E783}', &e, "", Mood::Bad);
      }
      (Asked::Convert, r) => {
        self.convert_busy = false;
        match r {
          Ok(_) => self.act(Act::ConvertClear),
          Err(e) => self.say('\u{E783}', &e, "", Mood::Bad),
        }
      }
      (Asked::Files, Ok(v)) => {
        let f: Vec<String> = list(&v);
        if !f.is_empty() {
          self.give_converter(f);
          if !self.is_open(Panel::Home) {
            self.toggle(Panel::Home, "pill");
          }
        }
      }
      (Asked::Mic(turn), Ok(_)) => {
        if self.talk.0 == turn && self.talk.1 {
          self.talk_pill("Listening", "Let go to type it", Mood::Good, 300);
        }
      }
      (Asked::Mic(turn), Err(e)) => {
        if self.talk.0 == turn {
          self.talk.1 = false;
          self.moments.retain(|m| m.key != "talk");
        }
        self.say('\u{E720}', &capital(&e), "", Mood::Bad);
      }
      (Asked::Written(turn, to), r) => {
        if self.talk.0 == turn {
          self.moments.retain(|m| m.key != "talk");
        }
        match r.map(|v| v.as_str().unwrap_or_default().trim().to_string()) {
          Ok(t) if t.is_empty() => self.say('\u{E720}', "Nothing was heard", "", Mood::Plain),
          Ok(t) => self.wants.push(Want::Type(t, to)),
          Err(e) => self.say('\u{E720}', &capital(&e), "", Mood::Bad),
        }
      }
      (Asked::Clear(f), Ok(_)) => {
        self.set_text(f, "");
        let done = match f {
          Field::NoteText => {
            self.set_text(Field::NoteFile, "");
            self.saved.drafts = Default::default();
            "Note saved"
          }
          Field::QuickAdd => "Added",
          _ => "Sent",
        };
        self.save_state();
        self.say('\u{E73E}', done, "", Mood::Good);
      }
      (_, Err(e)) => {
        self.sending.clear();
        self.say('\u{E783}', &capital(&e), "", Mood::Bad);
      }
    }
  }

  pub fn on_state(&mut self, key: &str, v: &Value) {
    match key {
      "snapshot" => {
        let was = self.luna.pomodoro.clone();
        self.luna = read(v);
        let p = &self.luna.pomodoro;
        if self.cfg.pill.focus && !was.phase.is_empty() && was.phase != p.phase && was.running {
          let done = was.phase == "focus";
          let text = if done { "Focus done" } else { "Break over" };
          self.moment(Moment { key: "timer".into(), icon: '\u{E916}', picture: None, text: text.into(), detail: if done { "Time for a break".into() } else { "Back to work".into() }, act: Act::Many(vec![Act::Tab(Tab::Focus), Act::Open(Panel::Home)]), button: None, mood: Mood::Good, until: Instant::now() + LONG });
        }
      }
      "claude" => self.on_claude(read(v)),
      "converter" => {
        let was = std::mem::replace(&mut self.converter, read(v));
        if was.phase == "running" && self.converter.phase != "running" && self.cfg.pill.converter {
          if let Some(r) = self.converter.result.clone() {
            let bad = r.error.is_some() || !r.failed.is_empty();
            self.moment(Moment { key: "converted".into(), icon: if bad { '\u{E783}' } else { '\u{E73E}' }, picture: None, text: r.message, detail: r.error.unwrap_or_default(), act: Act::Many(vec![Act::Tab(Tab::Convert), Act::Open(Panel::Home)]), button: r.outputs.first().map(|o| ("Show".into(), Act::Call("converter_reveal", json!({ "path": o })))), mood: if bad { Mood::Bad } else { Mood::Good }, until: Instant::now() + LONG });
          }
        }
      }
      "converter-files" => {
        let f: Vec<String> = list(&v["paths"]);
        if !f.is_empty() {
          self.give_converter(f);
          if !self.is_open(Panel::Home) {
            self.toggle(Panel::Home, "pill");
          }
        }
      }
      "stash-files" => {
        let f: Vec<String> = list(&v["paths"]);
        self.dropped(None, f, String::new());
      }
      "claude-files" => {
        let f: Vec<String> = list(&v["paths"]);
        self.give_session(&f);
        self.show_home();
      }
      "space-of" => {
        if let Some(p) = v["path"].as_str().filter(|p| !p.is_empty()) {
          self.space_of(p.into());
        }
      }
      "stocks" => {
        if !v.is_null() {
          self.stocks = read(v);
          self.remember("stocks", v.clone());
          self.refresh_quotes(false);
        }
      }
      "today" => {
        self.today_data = read(v);
        self.sending.retain(|s| !s.starts_with("task:"));
        self.remember("today", v.clone());
        self.on_today();
        self.search();
      }
      _ => {}
    }
  }

  fn on_today(&mut self) {
    let mut new = vec![];
    if let Some(l) = &self.today_data.ledger {
      for f in l.fills.iter().filter(|f| !self.seen.contains(&f.id) && self.cfg.pill.money) {
        let text = if self.cfg.private { "Order filled".to_string() } else { f.text.clone() };
        new.push((f.id.clone(), '\u{E9D9}', text, "Order filled".to_string(), "trades"));
      }
    }
    for m in self.today_data.mail.iter().filter(|m| !self.seen.contains(&m.id) && self.cfg.pill.mail) {
      let icon = match m.kind.as_str() {
        "interview" => '\u{E77B}',
        "offer" => '\u{E735}',
        "delivery" => '\u{E7B8}',
        _ => '\u{E715}',
      };
      let (title, detail) = if self.cfg.private { ("New mail".to_string(), String::new()) } else { (m.title.clone(), m.detail.clone()) };
      new.push((m.id.clone(), icon, title, detail, "mail"));
    }
    if let Some(m) = self.today_data.money.as_ref().filter(|_| self.cfg.pill.money && !self.cfg.private) {
      let month = self.today.month(0).key();
      for b in &m.budgets {
        for step in [100, 80] {
          let id = format!("budget:{month}:{}:{step}", b.name);
          if b.used * 100.0 >= step as f64 {
            if !self.seen.contains(&id) {
              new.push((id, '\u{E8C7}', format!("{} budget at {:.0}%", b.name, b.used * 100.0), if step == 100 { "Over budget".into() } else { "Close to the limit".into() }, "financials"));
            }
            break;
          }
        }
      }
    }
    let first = self.seen.insert("today".into());
    for (id, icon, text, detail, tab) in new.into_iter().take(4) {
      self.seen.insert(id.clone());
      if !first || tab != "mail" {
        self.moment(Moment { key: format!("today:{id}"), icon, picture: None, text, detail, act: Act::OpenLuna(tab), button: None, mood: Mood::Good, until: Instant::now() + LONG });
      }
    }
    for m in &self.today_data.mail {
      self.seen.insert(m.id.clone());
    }
    self.on_rules();
  }

  fn on_rules(&mut self) {
    let alerts = self.today_data.ledger.iter().flat_map(|l| &l.rules).flat_map(|r| &r.alerts);
    let new: Vec<Alert> = alerts.filter(|x| self.cfg.pill.money && !self.saved.told.contains(&x.id)).take(4).cloned().collect();
    if new.is_empty() {
      return;
    }
    for (i, x) in new.into_iter().enumerate().rev() {
      let text = rule_text(self.cfg.private, &x.text).to_string();
      self.moment(Moment { key: format!("rule:{}", x.id), icon: '\u{E7BA}', picture: None, text, detail: "Trading rules".into(), act: Act::Open(Panel::Trades), button: None, mood: Mood::Warn, until: Instant::now() + LONG * (i as u32 + 1) });
      self.saved.told.push(x.id);
    }
    let old = self.saved.told.len().saturating_sub(100);
    self.saved.told.drain(..old);
    self.save_state();
  }

  fn on_claude(&mut self, new: Claude) {
    let mut told = vec![];
    let mut rings = vec![];
    for s in &new.sessions {
      let Some(was) = self.claude.sessions.iter().find(|o| o.id == s.id) else { continue };
      if was.status == s.status || !self.cfg.pill.claude {
        continue;
      }
      let name = if s.title.is_empty() { s.project.clone() } else { s.title.clone() };
      match s.status.as_str() {
        "done" => told.push((s.id.clone(), '\u{E73E}', name, "Claude finished".to_string(), Mood::Good)),
        "error" => told.push((s.id.clone(), '\u{E783}', name, s.error.clone().unwrap_or("Claude stopped with an error".into()), Mood::Bad)),
        "approval" => rings.push(Chime::Asks),
        _ => {}
      }
    }
    let open: HashSet<String> = new.sessions.iter().filter_map(|s| s.pending.as_ref().map(|p| p.id.to_string())).collect();
    self.answers.retain(|(r, _), _| r.parse::<u64>().is_err() || open.contains(r));
    self.sending.retain(|r| r.parse::<u64>().is_err() || open.contains(r));
    self.claude = new;
    rings.extend(told.iter().map(|t| if t.4 == Mood::Bad { Chime::Error } else { Chime::Done }));
    if let Some(chime) = rings.into_iter().max() {
      self.ring(chime);
    }
    for (id, icon, text, detail, mood) in told {
      self.moment(Moment { key: format!("claude:{id}"), icon, picture: None, text, detail, act: Act::Many(vec![Act::ClaudePick(id), Act::Tab(Tab::Agents), Act::Open(Panel::Home)]), button: None, mood, until: Instant::now() + LONG });
    }
  }

  fn on_nova(&mut self, e: Event) {
    match e {
      Event::Up => self.nova_up = true,
      Event::Down => {
        self.nova_up = false;
        self.chats.clear();
      }
      Event::Reply(_, Err(e)) => {
        self.sending.clear();
        let text = match e.as_str() {
          "stale" => "That was already answered",
          "unknown_chat" => "That chat is closed",
          _ => "Nova could not do that",
        };
        self.say('\u{E783}', text, "", Mood::Bad);
      }
      Event::Reply(..) => {}
      Event::Line(v) => match v["type"].as_str().unwrap_or("") {
        "snapshot" => {
          self.chats = list(&v["chats"]);
          self.set_nova_limits(&v["limits"]);
        }
        "chat" => self.on_chat(read(&v["chat"])),
        "gone" => self.chats.retain(|c| Some(c.id.as_str()) != v["chat"].as_str().or(v["id"].as_str())),
        "limits" => self.set_nova_limits(&v["limits"]),
        _ => {}
      },
    }
  }

  fn set_nova_limits(&mut self, v: &Value) {
    self.nova_limits = list(v);
    self.remember("limits", v.clone());
  }

  fn on_chat(&mut self, c: Chat) {
    if c.id.is_empty() {
      return;
    }
    let both = self.cfg.pill.claude && !c.session.is_empty() && self.claude.sessions.iter().any(|s| s.id == c.session);
    let was = self.chats.iter().position(|o| o.id == c.id);
    let old = was.map(|i| self.chats[i].status.clone()).unwrap_or_default();
    if self.cfg.pill.nova && !both && old != c.status {
      let told = match c.status.as_str() {
        "done" if old == "working" || old == "needs_permission" => Some(('\u{E73E}', "Finished in Nova", Mood::Good)),
        "error" => Some(('\u{E783}', "Stopped with an error", Mood::Bad)),
        _ => None,
      };
      if c.status == "needs_permission" {
        self.ring(Chime::Asks);
      }
      if let Some((icon, detail, mood)) = told {
        self.ring(if mood == Mood::Bad { Chime::Error } else { Chime::Done });
        self.moment(Moment { key: format!("nova:{}", c.id), icon, picture: None, text: c.title.clone(), detail: detail.into(), act: Act::NovaOpen(c.id.clone()), button: None, mood, until: Instant::now() + LONG });
      }
    }
    if let Some(p) = &c.pending {
      self.answers.retain(|(r, _), _| r.parse::<u64>().is_ok() || *r == p.request || self.chats.iter().any(|o| o.id != c.id && o.pending.as_ref().is_some_and(|q| q.request == *r)));
    }
    match was {
      Some(i) => self.chats[i] = c,
      None => self.chats.push(c),
    }
    self.chats.sort_by_key(|c| -c.changed_at);
  }

  pub fn tick(&mut self) -> bool {
    let now = when::now();
    let changed = now / 60 != self.now / 60 || self.moments.iter().any(|m| m.until <= Instant::now()) || self.luna.pomodoro.running;
    let new_day = when::local(now).day != self.today;
    self.now = now;
    self.moments.retain(|m| m.until > Instant::now());
    let offered = self.tidy_next();
    if new_day {
      self.today = when::local(now).day;
    }
    if changed && now % 60 < 2 {
      self.clock.settle(now, &self.today.key(), idle_seconds());
      if when::market_open(now) || self.is_open(Panel::Home) && self.tab == Tab::Stocks {
        self.refresh_quotes(self.is_open(Panel::Home));
      }
    }
    changed || new_day || offered
  }

  pub fn next_tick(&self) -> Duration {
    let mut wait = Duration::from_secs((60 - when::now().rem_euclid(60)) as u64);
    if let Some(m) = self.moments.iter().map(|m| m.until.saturating_duration_since(Instant::now())).min() {
      wait = wait.min(m);
    }
    wait = wait.min(self.tidy.due().unwrap_or(wait));
    let counting = self.luna.pomodoro.running || self.is_open(Panel::Home) && self.tab == Tab::Now && self.playing.as_ref().is_some_and(|p| p.playing);
    if counting {
      wait = wait.min(Duration::from_secs(1));
    }
    wait.max(Duration::from_millis(30))
  }

  pub fn leave(&mut self) {
    self.save_state();
    let now = when::now();
    self.clock.settle(now, &when::local(now).day.key(), idle_seconds());
    self.clock.save(now);
    self.clips.flush();
  }
}

pub fn rule_text(private: bool, text: &str) -> &str {
  if private { "A trading rule was broken" } else { text }
}

pub fn copied(private: bool, text: &str) -> String {
  if private { String::new() } else { text.split_whitespace().take(8).collect::<Vec<_>>().join(" ").chars().take(60).collect() }
}

fn limit_key(l: &Limit) -> String {
  format!("{}:{}", l.provider, l.login)
}

pub fn item(icon: char, label: &str, act: Act) -> Item {
  Item { icon, label: label.into(), act, danger: false, on: None }
}

pub fn later(f: impl FnOnce() + Send + 'static) {
  crate::sys::worker("later", f);
}

pub fn capital(s: &str) -> String {
  let mut c = s.chars();
  c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

pub fn volume_icon(v: f32, muted: bool) -> char {
  match v {
    _ if muted => '\u{E74F}',
    ..=0.0 => '\u{E992}',
    ..=0.33 => '\u{E993}',
    ..=0.66 => '\u{E994}',
    _ => '\u{E995}',
  }
}

fn films_dir() -> PathBuf {
  use windows::Win32::UI::Shell::{FOLDERID_Videos, SHGetKnownFolderPath, KF_FLAG_DEFAULT};
  PathBuf::from(unsafe { SHGetKnownFolderPath(&FOLDERID_Videos, KF_FLAG_DEFAULT, None) }.map(crate::sys::take).unwrap_or_default()).join("Screen Recordings")
}

pub fn shots_dir() -> PathBuf {
  use windows::Win32::UI::Shell::{FOLDERID_Screenshots, SHGetKnownFolderPath, KF_FLAG_DEFAULT};
  PathBuf::from(unsafe { SHGetKnownFolderPath(&FOLDERID_Screenshots, KF_FLAG_DEFAULT, None) }.map(crate::sys::take).unwrap_or_default())
}

pub fn idle_seconds() -> i64 {
  use windows::Win32::System::SystemInformation::GetTickCount;
  use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
  let mut i = LASTINPUTINFO { cbSize: size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
  unsafe {
    if !GetLastInputInfo(&mut i).as_bool() {
      return 0;
    }
    (GetTickCount().wrapping_sub(i.dwTime) / 1000) as i64
  }
}

