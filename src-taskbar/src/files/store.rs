use super::look::Look;
use crate::config::{read_map, write_whole, Tone};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

pub const SETTINGS: &str = "files.json";
pub const STATE: &str = "files-state.json";
const LOOKS: usize = 500;
const RECENT: usize = 30;

#[derive(Clone, Debug, PartialEq)]
pub struct Settings {
  pub enabled: bool,
  pub tone: Tone,
  pub style: crate::theme::Style,
  pub calm: bool,
  pub hidden: bool,
  pub extensions: bool,
}

impl Default for Settings {
  fn default() -> Settings {
    Settings { enabled: false, tone: Tone::System, style: Default::default(), calm: false, hidden: false, extensions: true }
  }
}

fn read<T: for<'a> Deserialize<'a>>(v: &Value, k: &str, or: T) -> T {
  v.get(k).and_then(|x| serde_json::from_value(x.clone()).ok()).unwrap_or(or)
}

impl Settings {
  pub fn load(dir: &Path) -> Settings {
    Settings::again(dir).unwrap_or_default()
  }

  pub fn again(dir: &Path) -> Option<Settings> {
    let (v, d) = (Value::Object(read_map(&dir.join(SETTINGS)).ok()?), Settings::default());
    Some(Settings { enabled: read(&v, "enabled", d.enabled), tone: read(&v, "tone", d.tone), style: read(&v, "style", d.style), calm: read(&v, "calm", d.calm), hidden: read(&v, "hidden", d.hidden), extensions: read(&v, "extensions", d.extensions) })
  }
}

pub fn set(dir: &Path, key: &str, to: bool) -> std::io::Result<()> {
  let at = dir.join(SETTINGS);
  let mut v = match read_map(&at) {
    Err(e) if !matches!(e.kind(), ErrorKind::NotFound | ErrorKind::InvalidData) => return Err(e),
    m => m.unwrap_or_else(|_| Map::new()),
  };
  v.insert(key.into(), to.into());
  write_whole(&at, serde_json::to_string_pretty(&v)?.as_bytes())
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct KeptTab {
  pub panes: Vec<PathBuf>,
  pub on: usize,
  pub part: f32,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct KeptWindow {
  pub place: Option<[i32; 4]>,
  pub max: bool,
  pub tabs: Vec<KeptTab>,
  pub on: usize,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Set {
  pub name: String,
  pub tabs: Vec<KeptTab>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct State {
  pub windows: Vec<KeptWindow>,
  pub sets: Vec<Set>,
  pub pins: Vec<PathBuf>,
  pub off: Vec<PathBuf>,
  pub recent: Vec<PathBuf>,
  pub looks: Vec<(String, Look)>,
  pub side: f32,
  pub side_shown: bool,
  pub peek: f32,
  pub peek_shown: bool,
  pub opening: bool,
}

impl Default for State {
  fn default() -> State {
    State { windows: vec![], sets: vec![], pins: vec![], off: vec![], recent: vec![], looks: vec![], side: 232.0, side_shown: true, peek: super::peek::FIRST, peek_shown: false, opening: false }
  }
}

fn each<T: for<'a> Deserialize<'a>>(v: &Value, k: &str) -> Vec<T> {
  v.get(k).and_then(Value::as_array).into_iter().flatten().filter_map(|x| serde_json::from_value(x.clone()).ok()).collect()
}

pub fn key(p: &Path) -> String {
  p.to_string_lossy().to_lowercase()
}

impl State {
  fn parse(b: &[u8]) -> Option<State> {
    let v: Value = serde_json::from_slice(b).ok().filter(Value::is_object)?;
    let d = State::default();
    let mut s = State {
      windows: each(&v, "windows"),
      sets: each(&v, "sets"),
      pins: each(&v, "pins"),
      off: each(&v, "off"),
      recent: each(&v, "recent"),
      looks: each::<(String, Look)>(&v, "looks").into_iter().map(|(k, l)| (k, l.mend())).collect(),
      side: read(&v, "side", d.side),
      side_shown: read(&v, "side_shown", true),
      peek: read(&v, "peek", d.peek),
      peek_shown: read(&v, "peek_shown", false),
      opening: read(&v, "opening", false),
    };
    s.side = if s.side.is_finite() { s.side.clamp(160.0, 400.0) } else { d.side };
    s.peek = if s.peek.is_finite() { s.peek.clamp(super::peek::LEAST, super::peek::MOST) } else { d.peek };
    s.windows.iter_mut().flat_map(|w| &mut w.tabs).chain(s.sets.iter_mut().flat_map(|w| &mut w.tabs)).for_each(|t| {
      t.panes.truncate(2);
      t.part = if t.part.is_finite() && t.part > 0.0 { t.part.clamp(0.2, 0.8) } else { 0.5 };
    });
    s.windows.iter_mut().for_each(|w| w.tabs.retain(|t| !t.panes.is_empty()));
    s.windows.retain(|w| !w.tabs.is_empty());
    s.sets.iter_mut().for_each(|w| w.tabs.retain(|t| !t.panes.is_empty()));
    s.sets.retain(|w| !w.tabs.is_empty() && !w.name.trim().is_empty());
    Some(s)
  }

  pub fn load(dir: &Path) -> State {
    let at = dir.join(STATE);
    let Ok(b) = std::fs::read(&at) else { return State::default() };
    State::parse(&b).unwrap_or_else(|| {
      let _ = std::fs::rename(&at, dir.join("files-state.broken.json"));
      State::default()
    })
  }

  pub fn save(&self, dir: &Path) -> std::io::Result<()> {
    write_whole(&dir.join(STATE), &serde_json::to_vec(self)?)
  }

  pub fn look(&self, p: &Path) -> Option<&Look> {
    let k = key(p);
    self.looks.iter().find(|l| l.0 == k).map(|l| &l.1)
  }

  pub fn set_look(&mut self, p: &Path, l: &Look) {
    let k = key(p);
    self.looks.retain(|l| l.0 != k);
    self.looks.push((k, l.clone()));
    let extra = self.looks.len().saturating_sub(LOOKS);
    self.looks.drain(..extra);
  }

  pub fn visited(&mut self, p: &Path) {
    let k = key(p);
    self.recent.retain(|r| key(r) != k);
    self.recent.insert(0, p.into());
    self.recent.truncate(RECENT);
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn settings_keep_what_they_do_not_know_and_survive_damage() {
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(Settings::load(dir.path()), Settings::default());
    std::fs::write(dir.path().join(SETTINGS), r#"{"enabled":true,"tone":"purple","hidden":"yes","later":7}"#).unwrap();
    let s = Settings::load(dir.path());
    assert!(s.enabled && !s.hidden && s.tone == Tone::System);
    set(dir.path(), "hidden", true).unwrap();
    assert!(Settings::load(dir.path()).hidden);
    assert_eq!(read_map(&dir.path().join(SETTINGS)).unwrap()["later"], 7);
    std::fs::write(dir.path().join(SETTINGS), "{").unwrap();
    assert_eq!(Settings::load(dir.path()), Settings::default());
    assert_eq!((std::fs::read_to_string(dir.path().join("files.json.damaged")).unwrap().as_str(), Settings::again(dir.path())), ("{", None));
    set(dir.path(), "hidden", true).unwrap();
    assert!(Settings::load(dir.path()).hidden && dir.path().join("files.json.damaged").exists());
  }

  #[test]
  fn a_broken_state_is_put_aside_and_one_bad_part_costs_only_itself() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join(STATE), "nonsense").unwrap();
    assert_eq!(State::load(dir.path()), State::default());
    assert!(dir.path().join("files-state.broken.json").exists());
    let text = r#"{"windows":[{"tabs":[{"panes":["C:\\a","C:\\b","C:\\c"],"part":9.0},{"panes":[]}]},{"tabs":[]},5],"pins":["C:\\p",4],"side":1e9,"peek":-4,"peek_shown":1,"sets":[{"name":" ","tabs":[{"panes":["C:\\"]}]}]}"#;
    let s = State::parse(text.as_bytes()).unwrap();
    assert_eq!((s.windows.len(), s.windows[0].tabs.len(), s.windows[0].tabs[0].panes.len()), (1, 1, 2));
    assert_eq!((s.windows[0].tabs[0].part, s.side, s.sets.len(), s.pins.len()), (0.8, 400.0, 0, 1));
    assert_eq!((s.peek, s.peek_shown), (super::super::peek::LEAST, false));
  }

  #[test]
  fn everything_comes_back_after_a_restart() {
    let dir = tempfile::tempdir().unwrap();
    let mut s = State { peek: 411.0, peek_shown: true, windows: vec![KeptWindow { place: Some([1, 2, 3, 4]), max: true, tabs: vec![KeptTab { panes: vec!["C:\\x".into()], on: 0, part: 0.5 }], on: 0 }], ..State::default() };
    s.visited(Path::new("C:\\A"));
    s.visited(Path::new("C:\\b"));
    s.visited(Path::new("c:\\a"));
    s.set_look(Path::new("C:\\A"), &Look { down: true, ..Look::default() });
    s.save(dir.path()).unwrap();
    let back = State::load(dir.path());
    assert_eq!(back, s);
    assert_eq!((back.recent.len(), back.look(Path::new("c:\\a")).unwrap().down), (2, true));
  }
}
