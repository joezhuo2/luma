mod agents;
mod clips;
mod luna;
mod moments;
mod panels;
mod shots;
mod slots;
mod stocks;
mod system;
mod terminal;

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

  pub fn save_config(&mut self) {
    if self.cfg.save(&self.dir).is_err() {
      self.say('\u{E783}', "Settings were not saved", "Check that your disk is not full", Mood::Bad);
    }
  }

  pub fn act(&mut self, act: Act) {
    match act {
      Act::None => {}
      Act::Many(list) => list.into_iter().for_each(|a| self.act(a)),
      Act::Close => self.shut(),
      Act::Open(p) => self.open_panel(p),
      Act::Tab(t) => self.set_tab(t),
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
      Act::AppReveal(id) => self.app_reveal(id),
      Act::AppUninstall(id) => self.uninstall_app(id),
      Act::AppClose(id) => self.app_close(id),
      Act::AppMiddle(id) => {
        if self.cfg.middle_closes { self.act(Act::AppClose(id)) } else { self.act(Act::AppNew(id)) }
      }
      Act::Pin(id) => self.pin(id),
      Act::Unpin(id) => self.unpin(id),
      Act::AppMenu(id) => self.app_menu(&id),
      Act::Focus(w) => {
        self.shut();
        win::focus(w);
      }
      Act::CloseWindow(w) => win::close(w),
      Act::Run(line) => self.run_line(line),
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
      Act::Wifi(ssid) => self.wifi(ssid),
      Act::WifiUse(ssid) => {
        let _ = self.work.net.send(net::Ask::Join(ssid, String::new()));
      }
      Act::WifiJoin(ssid) => self.wifi_join(ssid),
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
      Act::NoteOpen(id) => self.note_open(id),
      Act::CopyText(s) => self.copy_text(s),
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
      Act::ClipKeep(id) => self.clip_keep(id),
      Act::ClipDelete(id) => self.clip_delete(id),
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
      Act::StashOpen(id) => self.stash_open(id),
      Act::StashSend(id, to) => self.stash_send(id, to),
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
      Act::FilmGif(path) => self.film_gif(path),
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
      Act::WallpaperStep(by) => self.wallpaper_step(by),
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
      Act::Startup(id, on) => self.set_startup(id, on),
      Act::StockPin(s) => self.stock_pin(s),
      Act::StockAdd => self.stock_add(),
      Act::StockRemove(s) => self.stock_remove(s),
      Act::StockRange(r) => self.stock_range(r),
      Act::Call(cmd, args) => {
        self.call(cmd, args, Asked::Tell(String::new()));
      }
      Act::Luna(v) => {
        self.luna_action(v, Asked::Tell(String::new()));
      }
      Act::OpenLuna(tab) => self.open_luna(tab),
      Act::ClaudePick(id) => self.picked_session = Some(id),
      Act::ClaudeAnswer(request, q, choice) => self.claude_answer(request, q, choice),
      Act::ClaudeSubmit(request) => self.claude_submit(request),
      Act::ClaudeSend => self.claude_send(),
      Act::NovaDecide(chat, request, allow) => {
        self.sending.insert(request.clone());
        self.to_nova(json!({ "type": "permission", "chat": chat, "request": request, "allow": allow }));
      }
      Act::NovaAnswer(request, q, choice) => self.nova_answer(request, q, choice),
      Act::NovaSubmit(request) => self.nova_submit(request),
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
      Act::ConvertStart => self.convert_start(),
      Act::NoteTag(t) => self.note_tag(t),
      Act::NoteSave => self.note_save(),
      Act::NoteAttach => {}
      Act::NoteDetach(i) => {
        if i < self.saved.drafts.files.len() {
          self.saved.drafts.files.remove(i);
        }
      }
      Act::QuickAdd => self.quick_add(),
      Act::TaskDone(id) => self.task_done(id),
      Act::Reveal(on) => self.shown_quiz = on,
      Act::SwitchTo(i) => self.switch_to(i),
      Act::TrayMove(k) => self.tray_move(k),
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
      Act::TerminalAdmin => self.terminal_admin(),
      Act::TerminalClose(all) => self.terminal_close(all),
      Act::BinOpen => {
        self.shut();
        let post = self.work.post.clone();
        crate::sys::worker("bin", move || {
          if !crate::files::open(crate::files::BIN) && !apps::open(crate::files::BIN, "", None) {
            post.send(Msg::Say("Could not open the Recycle Bin".into(), true));
          }
        });
      }
      Act::BinEmpty => self.bin_empty(),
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

