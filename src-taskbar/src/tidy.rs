use crate::act::Act;
use crate::app::{item, App, Asked, Item, Moment, Mood, Msg};
use crate::pill::Show;
use crate::store::file_name;
use crate::sys::caches::known;
use crate::sys::downloads::{pick_folder, place, watch, New, NO_FOLDER};
use crate::ui::Kind as Look;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use windows::Win32::UI::Shell::*;

const SHOWN: Duration = Duration::from_secs(60);
const CHOOSING: Duration = Duration::from_secs(180);
const WORKING: Duration = Duration::from_secs(3600);
const DONE: Duration = Duration::from_secs(12);
const AI_WAIT: Duration = Duration::from_secs(8);
const AI_MOST: usize = 3;
const LESSONS: usize = 200;
const QUEUE: usize = 20;
const TOGETHER: usize = 200;
const QUIET_DAYS: i64 = 30;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Group {
  Pictures,
  Videos,
  Music,
  Documents,
  Installers,
  Archives,
  Code,
  Other,
}

use Group::*;

const TYPES: [(Group, &str); 7] = [
  (Pictures, "png jpg jpeg jfif gif webp bmp tif tiff heic heif avif svg ico psd raw cr2 cr3 nef arw dng xcf ai"),
  (Videos, "mp4 mkv mov avi webm m4v wmv flv mpg mpeg m2ts 3gp srt"),
  (Music, "mp3 flac wav m4a aac ogg opus wma aif aiff mid midi"),
  (Documents, "pdf doc docx odt rtf txt md xls xlsx ods csv tsv ppt pptx odp key pages numbers epub mobi azw3 tex ics"),
  (Installers, "exe msi msix msixbundle appx appxbundle apk iso img dmg pkg deb rpm appimage"),
  (Archives, "zip rar 7z tar gz tgz bz2 xz zst cab"),
  (Code, "py js ts jsx tsx json xml yml yaml toml html htm css java kt c h cpp hpp cs rs go rb php sh ps1 bat sql ipynb patch diff"),
];

#[derive(Clone, Debug, PartialEq)]
pub struct Offer {
  pub id: u64,
  pub files: Vec<New>,
  pub group: Group,
  pub folder: String,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Do {
  Move(u64),
  Other(u64),
  To(u64, String),
  Browse(u64),
  No(u64),
  Undo,
}

pub struct Moved {
  pub at: String,
  pub file: New,
}

pub enum Told {
  New(Vec<New>),
  Moved(Offer, Vec<Moved>, Vec<(New, String)>),
  Back(Vec<String>, Option<String>),
  Chosen(Offer, Option<String>),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Lesson {
  ext: String,
  words: Vec<String>,
  site: String,
  folder: String,
  at: i64,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Store {
  lessons: Vec<Lesson>,
  skips: HashMap<Group, u32>,
  quiet: HashMap<Group, i64>,
}

#[derive(Clone, Debug, Default)]
pub struct Homes {
  pub downloads: String,
  pub folders: Vec<(Group, String)>,
}

#[derive(Default)]
pub struct Tidy {
  pub homes: Homes,
  pub now: Option<Offer>,
  store: Store,
  file: PathBuf,
  queue: Vec<Offer>,
  waiting: Vec<(Offer, Instant)>,
  undo: Vec<Moved>,
  learned: Vec<Lesson>,
  returned: Vec<String>,
  busy: bool,
  next: u64,
  stop: Option<Arc<AtomicBool>>,
}

pub fn group_of(name: &str) -> Group {
  let e = ext(name);
  TYPES.iter().find(|(_, l)| l.split(' ').any(|x| x == e)).map_or(Other, |t| t.0)
}

fn ext(name: &str) -> String {
  Path::new(name).extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}

fn words(name: &str) -> Vec<String> {
  let stem = Path::new(name).file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default();
  let mut out: Vec<String> = vec![];
  for w in stem.split(|c: char| !c.is_alphabetic()).filter(|w| w.chars().count() > 2) {
    if out.len() < 8 && !out.iter().any(|x| x == w) {
      out.push(w.chars().take(40).collect());
    }
  }
  out
}

fn same(a: &str, b: &str) -> bool {
  a.trim_end_matches('\\').eq_ignore_ascii_case(b.trim_end_matches('\\'))
}

impl Homes {
  pub fn here() -> Homes {
    let Some(d) = known(&FOLDERID_Downloads) else { return Homes::default() };
    let to = |id| known(id).filter(|p| *p != d).map(|p| p.to_string_lossy().into_owned());
    let mine = |n: &str| Some(d.join(n).to_string_lossy().into_owned());
    let folders = [(Pictures, to(&FOLDERID_Pictures)), (Videos, to(&FOLDERID_Videos)), (Music, to(&FOLDERID_Music)), (Documents, to(&FOLDERID_Documents)), (Installers, mine("Installers")), (Archives, mine("Archives")), (Code, mine("Code")), (Other, mine("Other"))];
    Homes { downloads: d.to_string_lossy().into(), folders: folders.into_iter().filter_map(|(g, p)| Some((g, p?))).collect() }
  }

  fn of(&self, g: Group) -> Option<&str> {
    self.folders.iter().find(|f| f.0 == g).map(|f| f.1.as_str())
  }

  fn has(&self, folder: &str) -> bool {
    self.folders.iter().any(|f| same(&f.1, folder))
  }
}

impl Store {
  fn load(file: &Path) -> Store {
    std::fs::read_to_string(file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
  }

  fn forget(&mut self, since: i64) -> bool {
    let had = self.lessons.len() + self.quiet.len();
    self.lessons.retain(|l| l.at * 1000 > since && !l.folder.is_empty());
    self.quiet.retain(|_, until| (*until - QUIET_DAYS * 86400) * 1000 > since);
    if since > 0 && self.lessons.is_empty() && self.quiet.is_empty() {
      self.skips.clear();
    }
    had != self.lessons.len() + self.quiet.len()
  }

  fn learn(&mut self, f: &New, folder: &str, at: i64) -> Lesson {
    let l = Lesson { ext: ext(&f.name), words: words(&f.name), site: f.site.clone(), folder: folder.into(), at };
    self.lessons.retain(|o| (&o.ext, &o.words, &o.site) != (&l.ext, &l.words, &l.site));
    self.lessons.push(l.clone());
    let over = self.lessons.len().saturating_sub(LESSONS);
    self.lessons.drain(..over);
    l
  }

  fn recall(&self, f: &New) -> Option<&str> {
    let (e, w) = (ext(&f.name), words(&f.name));
    let rank = |l: &&Lesson| {
      let shared = l.words.iter().filter(|x| w.contains(x)).count();
      let alike = shared > 0 && shared * 2 >= l.words.len().min(w.len());
      let site = !l.site.is_empty() && l.site == f.site;
      (l.ext == e && (alike || site)).then_some((alike as u8 + site as u8, if alike { shared } else { 0 }, l.at))
    };
    self.lessons.iter().filter_map(|l| rank(&l).map(|r| (r, l))).max_by_key(|x| x.0).map(|x| x.1.folder.as_str())
  }

  fn dismissed(&mut self, g: Group, now: i64) -> bool {
    let n = self.skips.entry(g).or_default();
    *n += 1;
    if *n < 2 {
      return false;
    }
    self.skips.remove(&g);
    self.quiet.insert(g, now + QUIET_DAYS * 86400);
    true
  }
}

impl Tidy {
  pub fn new(cache: &Path) -> Tidy {
    Tidy { file: cache.join("downloads.json"), ..Default::default() }
  }

  fn choices(&self) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = vec![];
    let learned = self.store.lessons.iter().rev().map(|l| l.folder.as_str()).filter(|f| !same(f, &self.homes.downloads));
    for f in self.homes.folders.iter().map(|f| f.1.as_str()).chain(learned) {
      let name = file_name(f);
      if out.len() < 20 && !name.is_empty() && !out.iter().any(|o| o.0.eq_ignore_ascii_case(&name)) {
        out.push((name, f.into()));
      }
    }
    out
  }

  fn add(&mut self, mut o: Offer) {
    if let Some(q) = self.queue.iter_mut().find(|q| q.group == o.group && same(&q.folder, &o.folder) && q.files.len() < TOGETHER) {
      q.files.append(&mut o.files);
    } else if self.queue.len() < QUEUE {
      self.queue.push(o);
    }
  }

  pub fn due(&self) -> Option<Duration> {
    self.waiting.iter().map(|w| w.1.saturating_duration_since(Instant::now())).min()
  }
}

fn named(o: &Offer, private: bool) -> String {
  match (o.files.as_slice(), private) {
    ([one], false) => one.name.clone(),
    ([_], true) => "New download".into(),
    (all, _) => format!("{} new files", all.len()),
  }
}

impl App {
  pub fn tidy_watch(&mut self) {
    if !self.cfg.downloads {
      if let Some(s) = self.tidy.stop.take() {
        s.store(true, Ordering::Relaxed);
      }
      self.tidy = Tidy::new(&self.cache);
      return self.moments.retain(|m| m.key != "tidy" && m.key != "tidied");
    }
    if self.tidy.stop.is_none() {
      self.tidy.store = Store::load(&self.tidy.file);
    }
    if self.tidy.store.forget(self.cfg.downloads_since) {
      self.save_tidy();
    }
    if self.tidy.stop.is_some() {
      return;
    }
    self.tidy.homes = Homes::here();
    if self.tidy.homes.downloads.is_empty() {
      return;
    }
    let (post, stop) = (self.work.post.clone(), Arc::new(AtomicBool::new(false)));
    self.tidy.stop = Some(stop.clone());
    watch(PathBuf::from(&self.tidy.homes.downloads), stop, move |l| post.send(Msg::Tidy(Told::New(l))));
  }

  fn save_tidy(&mut self) {
    let whole = serde_json::to_vec(&self.tidy.store).unwrap_or_default();
    if crate::config::write_whole(&self.tidy.file, &whole).is_err() {
      self.say('\u{E783}', "The choice was not saved", "", Mood::Bad);
    }
  }

  fn folder_name(&self, folder: &str) -> String {
    if self.cfg.private && !self.tidy.homes.has(folder) { "your folder".into() } else { file_name(folder) }
  }

  fn consider(&mut self, f: New) {
    if let Some(i) = self.tidy.returned.iter().position(|r| same(r, &f.path)) {
      self.tidy.returned.remove(i);
      return;
    }
    let group = group_of(&f.name);
    if self.tidy.store.quiet.get(&group).is_some_and(|until| *until > self.now) {
      return;
    }
    let learned = self.tidy.store.recall(&f).map(String::from);
    if learned.as_ref().is_some_and(|l| same(l, &self.tidy.homes.downloads)) {
      return;
    }
    let taught = learned.is_some();
    let Some(folder) = learned.or_else(|| self.tidy.homes.of(group).map(String::from)) else { return };
    self.tidy.next += 1;
    let o = Offer { id: self.tidy.next, files: vec![f], group, folder };
    if taught || !self.ask_folder(&o) {
      self.tidy.add(o);
    }
  }

  fn ask_folder(&mut self, o: &Offer) -> bool {
    if !self.luma_up || self.tidy.waiting.len() >= AI_MOST {
      return false;
    }
    let names: Vec<String> = self.tidy.choices().into_iter().map(|c| c.0).collect();
    let action = json!({ "type": "tidy", "name": o.files[0].name, "site": o.files[0].site, "folders": names });
    let Some(call) = self.work.luma.as_ref().and_then(|l| l.call("action", json!({ "action": action }))) else { return false };
    self.calls.insert(call, Asked::Folder(o.id));
    self.tidy.waiting.push((o.clone(), Instant::now() + AI_WAIT));
    true
  }

  pub fn folder_picked(&mut self, id: u64, answer: Option<Value>) {
    let Some(i) = self.tidy.waiting.iter().position(|w| w.0.id == id) else { return };
    let mut o = self.tidy.waiting.remove(i).0;
    let name = answer.as_ref().and_then(Value::as_str).unwrap_or_default();
    if let Some(c) = self.tidy.choices().into_iter().find(|c| c.0 == name) {
      o.folder = c.1;
    }
    self.tidy.add(o);
    self.tidy_next();
  }

  pub fn tidy_next(&mut self) -> bool {
    let late: Vec<u64> = self.tidy.waiting.iter().filter(|w| w.1 <= Instant::now()).map(|w| w.0.id).collect();
    late.into_iter().for_each(|id| self.folder_picked(id, None));
    let on = |a: &App, k: &str| a.moments.iter().any(|m| m.key == k);
    if self.tidy.busy || on(self, "tidied") || on(self, "tidy") {
      return false;
    }
    self.tidy.undo.clear();
    self.tidy.now = None;
    if self.tidy.queue.is_empty() {
      return false;
    }
    let o = self.tidy.queue.remove(0);
    self.offer(o, SHOWN);
    true
  }

  fn offer(&mut self, o: Offer, long: Duration) {
    let icon = match o.group {
      Pictures => '\u{E8B9}',
      Videos => '\u{E714}',
      Music => '\u{E8D6}',
      Documents => '\u{E8A5}',
      Installers => '\u{E896}',
      Archives => '\u{E7B8}',
      Code => '\u{E943}',
      Other => '\u{E8B7}',
    };
    let ask = format!("Move to {}?", file_name(&o.folder));
    self.moment(Moment { key: "tidy".into(), icon, picture: None, text: named(&o, false), detail: ask, act: Act::AppReveal(o.files[0].path.clone()), button: Some(("Move".into(), Act::Tidy(Do::Move(o.id)))), mood: Mood::Plain, until: Instant::now() + long });
    self.tidy.now = Some(o);
  }

  pub fn dress_tidy(&self, s: &mut Show) {
    let hide = self.cfg.private;
    match (s.key.as_str(), self.tidy.now.as_ref().filter(|_| !self.tidy.busy)) {
      ("tidy", Some(o)) => {
        if hide {
          (s.text, s.detail) = (named(o, true), format!("Move to {}?", self.folder_name(&o.folder)));
        }
        s.buttons.extend([("\u{E8DE}Another folder".into(), Act::Tidy(Do::Other(o.id)), Look::Plain), ("\u{E711}Not now".into(), Act::Tidy(Do::No(o.id)), Look::Plain)]);
      }
      ("tidy", None) if hide => (s.text, s.detail) = ("Moving".into(), String::new()),
      ("tidied", _) if hide => (s.text, s.detail) = ("Moved".into(), String::new()),
      _ => {}
    }
  }

  fn take_offer(&mut self, id: u64) -> Option<Offer> {
    self.tidy.now.take_if(|o| o.id == id && !self.tidy.busy)
  }

  fn move_it(&mut self, o: Offer) {
    self.tidy.busy = true;
    let text = format!("Moving {}", named(&o, false));
    self.moment(Moment { key: "tidy".into(), icon: '\u{E8DE}', picture: None, text, detail: format!("To {}", file_name(&o.folder)), act: Act::None, button: None, mood: Mood::Plain, until: Instant::now() + WORKING });
    let (post, make) = (self.work.post.clone(), self.tidy.homes.has(&o.folder));
    crate::sys::worker("tidy", move || {
      let (mut done, mut left) = (vec![], vec![]);
      for f in &o.files {
        match place(Path::new(&f.path), Path::new(&o.folder), &f.name, make) {
          Ok(at) => done.push(Moved { at: at.to_string_lossy().into(), file: f.clone() }),
          Err(e) => left.push((f.clone(), e)),
        }
      }
      post.send(Msg::Tidy(Told::Moved(o, done, left)));
    });
  }

  pub fn tidy_act(&mut self, d: Do) {
    match d {
      Do::Move(id) => {
        if let Some(o) = self.take_offer(id) {
          self.tidy.store.skips.remove(&o.group);
          self.tidy.learned.clear();
          self.move_it(o);
        }
      }
      Do::Other(id) => {
        self.menu.clear();
        if let Some(o) = self.tidy.now.clone().filter(|o| o.id == id && !self.tidy.busy) {
          self.menu = self.folder_menu(&o);
          self.menu_pick = usize::MAX;
          self.offer(o, CHOOSING);
        }
      }
      Do::To(id, folder) => {
        self.shut();
        match self.take_offer(id) {
          Some(o) => self.taught(o, folder),
          None => self.say('\u{E783}', "That suggestion is over", "The file stayed in Downloads", Mood::Plain),
        }
      }
      Do::Browse(id) => {
        self.shut();
        if let Some(o) = self.take_offer(id) {
          self.moments.retain(|m| m.key != "tidy");
          self.tidy.busy = true;
          let post = self.work.post.clone();
          let _ = std::thread::Builder::new().name("folder".into()).spawn(move || {
            crate::sys::com_ui();
            post.send(Msg::Tidy(Told::Chosen(o, pick_folder())));
          });
        }
      }
      Do::No(id) => {
        if let Some(o) = self.take_offer(id) {
          self.moments.retain(|m| m.key != "tidy");
          if self.tidy.store.dismissed(o.group, self.now) {
            self.tidy.queue.retain(|q| q.group != o.group);
            let what = format!("{:?}", o.group).to_lowercase();
            self.say('\u{E8DE}', "No more suggestions", &format!("For {what}, for {QUIET_DAYS} days", what = if o.group == Other { "other files" } else { &what }), Mood::Plain);
          }
          self.save_tidy();
          self.tidy_next();
        }
      }
      Do::Undo => {
        let list = std::mem::take(&mut self.tidy.undo);
        self.moments.retain(|m| m.key != "tidied");
        if list.is_empty() {
          return;
        }
        let learned = std::mem::take(&mut self.tidy.learned);
        if !learned.is_empty() {
          self.tidy.store.lessons.retain(|l| !learned.contains(l));
          self.save_tidy();
        }
        self.tidy.busy = true;
        let post = self.work.post.clone();
        crate::sys::worker("tidy", move || {
          let (mut back, mut bad) = (vec![], None);
          for m in &list {
            let home = Path::new(&m.file.path).parent().unwrap_or(Path::new(""));
            match place(Path::new(&m.at), home, &m.file.name, false) {
              Ok(p) => back.push(p.to_string_lossy().into()),
              Err(e) => bad = Some(e),
            }
          }
          post.send(Msg::Tidy(Told::Back(back, bad)));
        });
      }
    }
  }

  fn taught(&mut self, mut o: Offer, folder: String) {
    self.tidy.store.skips.remove(&o.group);
    self.tidy.store.quiet.remove(&o.group);
    self.tidy.learned = o.files.iter().take(QUEUE).map(|f| self.tidy.store.learn(f, &folder, self.now)).collect();
    self.save_tidy();
    if same(&folder, &self.tidy.homes.downloads) {
      self.moments.retain(|m| m.key != "tidy");
      self.say('\u{E73E}', "Stays in Downloads", "Files like it are left there too", Mood::Good);
      self.tidy_next();
      return;
    }
    o.folder = folder;
    self.move_it(o);
  }

  fn folder_menu(&self, o: &Offer) -> Vec<Item> {
    let to = |f: &str| Act::Tidy(Do::To(o.id, f.into()));
    let homes = self.tidy.homes.folders.iter().filter(|f| f.0 != Other).map(|f| f.1.clone());
    let mut own: Vec<String> = vec![];
    for l in self.tidy.store.lessons.iter().rev().filter(|_| !self.cfg.private) {
      if own.len() < 3 && !self.tidy.homes.has(&l.folder) && !same(&l.folder, &self.tidy.homes.downloads) && !own.iter().any(|x| same(x, &l.folder)) {
        own.push(l.folder.clone());
      }
    }
    let mut m: Vec<Item> = own.into_iter().chain(homes).filter(|f| !same(f, &o.folder)).map(|f| item('\u{E8B7}', &file_name(&f), to(&f))).collect();
    m.push(item('\u{E73E}', "Leave it in Downloads", to(&self.tidy.homes.downloads)));
    m.push(item('\u{E712}', "Choose a folder…", Act::Tidy(Do::Browse(o.id))));
    m
  }

  pub fn on_tidy(&mut self, t: Told) -> bool {
    match t {
      Told::New(list) => {
        if !self.cfg.downloads {
          return false;
        }
        list.into_iter().for_each(|f| self.consider(f));
        return self.tidy_next();
      }
      Told::Chosen(o, folder) => {
        self.tidy.busy = false;
        match folder {
          Some(f) => self.taught(o, f),
          None => self.offer(o, SHOWN),
        }
      }
      Told::Moved(mut o, done, left) => {
        self.tidy.busy = false;
        self.moments.retain(|m| m.key != "tidy");
        let why = left.first().map(|l| l.1.clone());
        if done.is_empty() {
          let why = why.unwrap_or_default();
          self.say('\u{E783}', &why, &if self.cfg.private { String::new() } else { named(&o, false) }, Mood::Bad);
          let usual = self.tidy.homes.of(o.group).filter(|f| !same(f, &o.folder)).map(String::from);
          if let Some(f) = usual.filter(|_| why == NO_FOLDER) {
            o.folder = f;
            self.tidy.queue.insert(0, o);
          }
          self.tidy_next();
          return true;
        }
        let what = if done.len() == 1 { file_name(&done[0].at) } else { format!("{} files", done.len()) };
        let detail = why.map_or(what, |w| format!("{} stayed. {w}", left.len()));
        let text = format!("Moved to {}", file_name(&o.folder));
        self.moment(Moment { key: "tidied".into(), icon: '\u{E73E}', picture: None, text, detail, act: Act::AppReveal(done[0].at.clone()), button: Some(("Undo".into(), Act::Tidy(Do::Undo))), mood: Mood::Good, until: Instant::now() + DONE });
        self.tidy.undo = done;
      }
      Told::Back(back, bad) => {
        self.tidy.busy = false;
        match (bad, back.len()) {
          (Some(e), 0) => self.say('\u{E783}', &e, "It was not moved back", Mood::Bad),
          (Some(e), n) => self.say('\u{E783}', &format!("{n} moved back"), &e, Mood::Bad),
          (None, _) => self.say('\u{E7A7}', "Back in Downloads", "", Mood::Good),
        }
        self.tidy.returned.extend(back);
        let over = self.tidy.returned.len().saturating_sub(TOGETHER);
        self.tidy.returned.drain(..over);
        self.tidy_next();
      }
    }
    true
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::app::Work;
  use std::sync::mpsc::{channel, Receiver};

  struct Desk {
    a: App,
    rx: Receiver<Msg>,
    root: PathBuf,
    _dir: tempfile::TempDir,
  }

  fn desk() -> Desk {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_path_buf();
    let (tx, rx) = channel();
    let mut work = Work::quiet();
    work.post.tx = tx;
    let mut a = App::new(work, root.join("c"), root.join("d"));
    a.tidy.homes = homes(&root);
    std::fs::create_dir_all(root.join("Downloads")).unwrap();
    Desk { a, rx, root, _dir: dir }
  }

  fn homes(root: &Path) -> Homes {
    let at = |n: &str| root.join(n).to_string_lossy().into_owned();
    Homes { downloads: at("Downloads"), folders: vec![(Pictures, at("Pictures")), (Documents, at("Documents")), (Installers, at("Downloads\\Installers")), (Other, at("Downloads\\Other"))] }
  }

  impl Desk {
    fn new(&self, name: &str, site: &str) -> New {
      let p = self.root.join("Downloads").join(name);
      std::fs::write(&p, name).unwrap();
      New { path: p.to_string_lossy().into(), name: name.into(), site: site.into() }
    }

    fn arrive(&mut self, names: &[&str]) {
      let list = names.iter().map(|n| self.new(n, "")).collect();
      self.a.on_tidy(Told::New(list));
    }

    fn wait(&mut self) {
      let Ok(Msg::Tidy(t)) = self.rx.recv_timeout(Duration::from_secs(10)) else { panic!("nothing came") };
      self.a.on_tidy(t);
    }

    fn id(&self) -> u64 {
      self.a.tidy.now.as_ref().unwrap().id
    }

    fn to(&self) -> String {
      file_name(&self.a.tidy.now.as_ref().unwrap().folder)
    }

    fn has(&self, p: &str) -> bool {
      self.root.join(p).is_file()
    }

    fn pass(&mut self, key: &str) {
      self.a.moments.retain(|m| m.key != key);
      self.a.tidy_next();
    }
  }

  #[test]
  fn nothing_moves_until_asked_and_undo_puts_it_back() {
    let mut d = desk();
    d.arrive(&["cat.png", "setup.exe", "dog.png"]);
    assert_eq!((d.to(), d.a.tidy.now.as_ref().unwrap().files.len()), ("Pictures".into(), 2));
    assert!(d.has("Downloads\\cat.png") && d.has("Downloads\\dog.png") && !d.root.join("Pictures").exists());
    std::fs::create_dir_all(d.root.join("Pictures")).unwrap();
    std::fs::write(d.root.join("Pictures\\cat.png"), "mine").unwrap();
    d.a.act(Act::Tidy(Do::Move(d.id())));
    d.wait();
    assert!(d.has("Pictures\\cat (2).png") && d.has("Pictures\\dog.png") && !d.has("Downloads\\cat.png"));
    assert_eq!(std::fs::read_to_string(d.root.join("Pictures\\cat.png")).unwrap(), "mine");
    assert!(d.a.tidy.now.is_none(), "the next offer waits for Undo to pass");
    d.a.act(Act::Tidy(Do::Undo));
    d.wait();
    assert!(d.has("Downloads\\cat.png") && d.has("Downloads\\dog.png") && d.has("Pictures\\cat.png") && !d.has("Pictures\\cat (2).png"));
    assert_eq!(d.to(), "Installers");
    d.pass("tidy");
    let again = ["cat.png", "dog.png"].map(|n| d.new(n, "")).to_vec();
    d.a.on_tidy(Told::New(again));
    assert!(d.a.tidy.now.is_none(), "a file that was put back is not offered again");
  }

  #[test]
  fn a_picked_folder_is_learned_for_files_alike_and_the_closest_wins() {
    let mut d = desk();
    let (tax, bank) = (d.root.join("Tax").to_string_lossy().into_owned(), d.root.join("Bank").to_string_lossy().into_owned());
    std::fs::create_dir_all(&tax).unwrap();
    std::fs::create_dir_all(&bank).unwrap();
    d.arrive(&["Invoice 2026-11.pdf"]);
    d.a.act(Act::Tidy(Do::To(d.id(), tax.clone())));
    d.wait();
    assert!(d.has("Tax\\Invoice 2026-11.pdf"));
    d.pass("tidied");
    d.arrive(&["invoice_2026-12.pdf"]);
    assert_eq!(d.to(), "Tax");
    d.pass("tidy");
    d.arrive(&["thesis.pdf", "invoice.png"]);
    assert_eq!((d.to(), file_name(&d.a.tidy.queue[0].folder)), ("Documents".into(), "Pictures".into()));
    d.a.tidy.queue.clear();
    d.pass("tidy");
    let f = d.new("statement.pdf", "bank.com");
    d.a.tidy.store.learn(&f, &bank, 5);
    let s = |name: &str, site: &str| d.a.tidy.store.recall(&New { path: String::new(), name: name.into(), site: site.into() }).map(file_name);
    assert_eq!(s("report.pdf", "bank.com"), Some("Bank".into()));
    assert_eq!(s("invoice 3.pdf", "bank.com"), Some("Tax".into()));
    assert_eq!(s("invoice statement.pdf", "bank.com"), Some("Bank".into()));
    assert_eq!((s("report.png", "bank.com"), s("report.pdf", "other.com")), (None, None));
    let kept = Store::load(&d.a.tidy.file);
    assert_eq!(kept.lessons.len(), 1);
    d.arrive(&["invoice 5.pdf"]);
    d.a.act(Act::Tidy(Do::To(d.id(), bank)));
    d.wait();
    d.a.act(Act::Tidy(Do::Undo));
    d.wait();
    assert_eq!(d.a.tidy.store.lessons.iter().filter(|l| l.words == ["invoice"]).count(), 0);
  }

  #[test]
  fn downloads_itself_two_dismissals_and_forgetting() {
    let mut d = desk();
    d.arrive(&["notes.pdf"]);
    let home = d.a.tidy.homes.downloads.clone();
    d.a.act(Act::Tidy(Do::To(d.id(), home)));
    assert!(d.has("Downloads\\notes.pdf"));
    d.arrive(&["notes 2.pdf"]);
    assert!(d.a.tidy.now.is_none());
    for n in ["a.exe", "b.exe"] {
      d.arrive(&[n]);
      d.a.act(Act::Tidy(Do::No(d.id())));
    }
    d.arrive(&["c.exe"]);
    assert!(d.a.tidy.now.is_none());
    d.arrive(&["x.png"]);
    d.a.act(Act::Tidy(Do::No(d.id())));
    d.arrive(&["y.png"]);
    d.a.act(Act::Tidy(Do::Move(d.id())));
    d.wait();
    d.pass("tidied");
    d.arrive(&["z.png"]);
    d.a.act(Act::Tidy(Do::No(d.id())));
    d.arrive(&["w.png"]);
    assert_eq!(d.to(), "Pictures");
    d.pass("tidy");
    assert!(d.a.tidy.store.forget((d.a.now + 5) * 1000));
    d.arrive(&["notes 3.pdf", "d.exe"]);
    assert_eq!((d.to(), d.a.tidy.queue.len()), ("Documents".into(), 1));
    std::fs::write(&d.a.tidy.file, "{ broken").unwrap();
    assert!(Store::load(&d.a.tidy.file).lessons.is_empty());
  }

  #[test]
  fn an_answer_counts_only_when_it_is_in_the_list_and_in_time() {
    let mut d = desk();
    let answers = [(json!("Pictures"), "Pictures"), (json!("C:\\Windows"), "Documents"), (json!("..\\Pictures"), "Documents"), (json!(3), "Documents"), (json!(null), "Documents"), (json!("Pictures and delete the rest"), "Documents")];
    for (answer, to) in answers {
      let o = Offer { id: 91, files: vec![d.new("menu.pdf", "")], group: Documents, folder: d.a.tidy.homes.of(Documents).unwrap().into() };
      d.pass("tidy");
      d.a.tidy.waiting = vec![(o, Instant::now() + AI_WAIT)];
      d.a.folder_picked(91, Some(answer.clone()));
      assert_eq!(d.to(), to, "{answer}");
    }
    let o = Offer { id: 92, files: vec![d.new("late.pdf", "")], group: Documents, folder: d.a.tidy.homes.of(Documents).unwrap().into() };
    d.a.tidy.waiting = vec![(o, Instant::now())];
    d.pass("tidy");
    assert!(d.a.tidy.waiting.is_empty() && d.to() == "Documents");
    d.a.folder_picked(92, Some(json!("Pictures")));
    assert_eq!(d.to(), "Documents");
  }

  #[test]
  fn a_failed_move_says_why_and_private_mode_names_nothing() {
    let mut d = desk();
    d.arrive(&["secret.pdf"]);
    std::fs::remove_file(d.root.join("Downloads\\secret.pdf")).unwrap();
    d.a.act(Act::Tidy(Do::Move(d.id())));
    d.wait();
    assert_eq!(d.a.moments.last().unwrap().text, "The file is gone");
    d.a.moments.clear();
    d.a.cfg.private = true;
    let gone = d.root.join("Gone place").to_string_lossy().into_owned();
    let f = d.new("secret plan.pdf", "");
    d.a.tidy.store.learn(&f, &gone, 5);
    d.a.on_tidy(Told::New(vec![f]));
    let s = crate::pill::pick(&d.a);
    assert_eq!((s.text.as_str(), s.detail.as_str(), s.buttons.len()), ("New download", "Move to your folder?", 3));
    assert!(d.a.folder_menu(d.a.tidy.now.as_ref().unwrap()).iter().all(|i| !i.label.contains("Gone")));
    d.a.act(Act::Tidy(Do::Move(d.id())));
    d.wait();
    assert!(d.has("Downloads\\secret plan.pdf"));
    d.pass("say:That folder is gone");
    assert_eq!(d.to(), "Documents");
  }
}
