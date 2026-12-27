use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Edge {
  #[default]
  Bottom,
  Top,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Hide {
  #[default]
  Never,
  Covered,
  Always,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Tone {
  #[default]
  System,
  Dark,
  Light,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Dictation {
  Off,
  #[default]
  RightCtrl,
  RightAlt,
}

impl Dictation {
  pub fn key(self) -> u16 {
    match self {
      Dictation::Off => 0,
      Dictation::RightCtrl => 0xA3,
      Dictation::RightAlt => 0xA5,
    }
  }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Takeover {
  pub start: bool,
  pub switcher: bool,
  pub same_app: bool,
  pub clipboard: bool,
  pub quick: bool,
  pub copy_text: bool,
}

impl Default for Takeover {
  fn default() -> Self {
    Takeover { start: true, switcher: true, same_app: true, clipboard: true, quick: true, copy_text: true }
  }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Pill {
  pub media: bool,
  pub focus: bool,
  pub events: bool,
  pub notifications: bool,
  pub volume: bool,
  pub privacy: bool,
  pub codes: bool,
  pub claude: bool,
  pub nova: bool,
  pub converter: bool,
  pub stock: bool,
  pub money: bool,
  pub mail: bool,
  pub modes: bool,
}

impl Default for Pill {
  fn default() -> Self {
    Pill { media: true, focus: true, events: true, notifications: true, volume: true, privacy: true, codes: true, claude: true, nova: true, converter: true, stock: true, money: true, mail: true, modes: true }
  }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Config {
  pub enabled: bool,
  pub takeover: Takeover,
  pub dictation: Dictation,
  pub edge: Edge,
  pub hide: Hide,
  pub floating: bool,
  pub all_screens: bool,
  pub own_screen_apps: bool,
  pub tone: Tone,
  pub calm: bool,
  pub pace: f32,
  pub middle_closes: bool,
  pub items: Vec<String>,
  pub bin: bool,
  pub convert: bool,
  pub system: bool,
  pub terminal: bool,
  pub pins: Option<Vec<String>>,
  pub tray_hidden: Vec<String>,
  pub pill: Pill,
  pub sounds: bool,
  pub private: bool,
  pub clipboard_history: bool,
  pub screenshots: bool,
  pub screen_time: bool,
  pub downloads: bool,
  pub downloads_since: i64,
  pub limits_file: String,
}

pub const ITEMS: [&str; 19] = ["mail", "tasks", "trades", "financials", "observatory", "orbit", "weather", "cpu", "ram", "igpu", "gpu", "disk", "network", "limits", "github", "time", "wallpaper", "clock", "calendar"];

impl Default for Config {
  fn default() -> Self {
    Config {
      enabled: false,
      takeover: Takeover::default(),
      dictation: Dictation::RightCtrl,
      edge: Edge::Bottom,
      hide: Hide::Never,
      floating: true,
      all_screens: true,
      own_screen_apps: false,
      tone: Tone::System,
      calm: false,
      pace: 1.0,
      middle_closes: false,
      items: ["mail", "tasks", "trades", "financials", "observatory", "orbit", "weather", "cpu", "ram", "igpu", "gpu", "disk", "network", "limits", "clock", "calendar"].map(String::from).to_vec(),
      bin: true,
      convert: true,
      system: true,
      terminal: true,
      pins: None,
      tray_hidden: vec![],
      pill: Pill::default(),
      sounds: true,
      private: false,
      clipboard_history: true,
      screenshots: true,
      screen_time: true,
      downloads: true,
      downloads_since: 0,
      limits_file: String::new(),
    }
  }
}

impl Config {
  fn tidy(mut self) -> Config {
    self.pace = if self.pace.is_finite() { self.pace.clamp(0.5, 2.0) } else { 1.0 };
    let mut seen = std::collections::HashSet::new();
    self.items.retain(|i| ITEMS.contains(&i.as_str()) && seen.insert(i.clone()));
    if let Some(p) = &mut self.pins {
      let mut seen = std::collections::HashSet::new();
      p.retain(|i| !i.is_empty() && seen.insert(i.to_lowercase()));
    }
    self
  }

  pub fn parse(text: &str) -> Config {
    let Ok(serde_json::Value::Object(map)) = serde_json::from_str(text) else { return Config::default() };
    let whole = serde_json::Value::Object(map.clone());
    if let Ok(c) = serde_json::from_value::<Config>(whole) {
      return c.tidy();
    }
    let mut good = serde_json::to_value(Config::default()).unwrap_or_default();
    for (k, v) in map {
      let old = good[&k].take();
      good[&k] = v;
      if serde_json::from_value::<Config>(good.clone()).is_err() {
        good[&k] = old;
      }
    }
    serde_json::from_value::<Config>(good).unwrap_or_default().tidy()
  }

  pub fn load(dir: &Path) -> Config {
    std::fs::read_to_string(dir.join("taskbar.json")).map(|t| Config::parse(&t)).unwrap_or_default()
  }

  pub fn save(&self, dir: &Path) -> std::io::Result<()> {
    write_whole(&dir.join("taskbar.json"), serde_json::to_string_pretty(self)?.as_bytes())
  }
}

pub fn write_whole(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
  if let Some(dir) = path.parent() {
    std::fs::create_dir_all(dir)?;
  }
  let staging = path.with_extension("new");
  std::fs::write(&staging, bytes)?;
  std::fs::rename(&staging, path)
}

pub fn dir() -> PathBuf {
  if let Some(d) = std::env::var_os("LUNA_BAR_DIR") {
    return d.into();
  }
  PathBuf::from(std::env::var_os("APPDATA").unwrap_or_default()).join("com.luna.desktop")
}

pub fn cache_dir() -> PathBuf {
  if let Some(d) = std::env::var_os("LUNA_BAR_DIR") {
    return PathBuf::from(d).join("cache");
  }
  PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default()).join("com.luna.desktop").join("taskbar")
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn is_off_by_default_and_replaces_the_keys_once_on() {
    let c = Config::default();
    assert!(!c.enabled);
    assert_eq!(c.takeover, Takeover { start: true, switcher: true, same_app: true, clipboard: true, quick: true, copy_text: true });
  }

  #[test]
  fn one_bad_value_keeps_the_rest() {
    let c = Config::parse(r#"{"edge":"top","pace":"fast","floating":false,"items":["clock","clock","nope"],"future":1}"#);
    assert_eq!((c.edge, c.pace, c.floating), (Edge::Top, 1.0, false));
    assert_eq!(c.items, ["clock"]);
  }

  #[test]
  fn broken_files_fall_back() {
    for text in ["", "{", "[]", "null", "\u{0}\u{0}"] {
      assert_eq!(Config::parse(text), Config::default());
    }
  }

  #[test]
  fn survives_a_round_trip() {
    let dir = tempfile::tempdir().unwrap();
    let c = Config { pins: Some(vec!["a".into(), "B".into()]), hide: Hide::Covered, ..Config::default() };
    c.save(dir.path()).unwrap();
    assert_eq!(Config::load(dir.path()), c);
  }
}
