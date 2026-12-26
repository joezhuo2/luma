use crate::config::write_whole;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Drafts {
  pub text: HashMap<String, String>,
  pub tags: Vec<String>,
  pub files: Vec<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Stashed {
  pub id: u64,
  pub at: i64,
  pub files: Vec<String>,
  pub text: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Saved {
  pub drafts: Drafts,
  pub stash: Vec<Stashed>,
  pub used: HashMap<String, u32>,
  pub reveal: Option<String>,
  pub limit: Option<String>,
  pub told: Vec<String>,
}

const MOST: usize = 30;

impl Saved {
  pub fn load(dir: &Path) -> Saved {
    std::fs::read(dir.join("bar-state.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
  }

  pub fn save(&self, dir: &Path) -> bool {
    write_whole(&dir.join("bar-state.json"), &serde_json::to_vec(self).unwrap_or_default()).is_ok()
  }

  pub fn put(&mut self, at: i64, files: Vec<String>, text: String) -> u64 {
    if let Some(i) = self.stash.iter().position(|s| s.files == files && s.text == text) {
      let mut s = self.stash.remove(i);
      s.at = at;
      let id = s.id;
      self.stash.insert(0, s);
      return id;
    }
    let id = self.stash.iter().map(|s| s.id).max().unwrap_or(0) + 1;
    self.stash.insert(0, Stashed { id, at, files, text });
    self.stash.truncate(MOST);
    id
  }
}

impl Stashed {
  pub fn name(&self) -> String {
    match self.files.as_slice() {
      [] => self.text.lines().next().unwrap_or_default().trim().to_string(),
      [one] => file_name(one),
      many => format!("{} files", many.len()),
    }
  }
}

pub fn file_name(path: &str) -> String {
  let p = path.trim_end_matches(['\\', '/']);
  p.rsplit(['\\', '/']).next().filter(|n| !n.is_empty()).unwrap_or(path).to_string()
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn the_same_things_are_stashed_once() {
    let mut s = Saved::default();
    let a = s.put(1, vec!["C:\\a.txt".into()], String::new());
    s.put(2, vec![], "hello\nworld".into());
    assert_eq!(s.put(3, vec!["C:\\a.txt".into()], String::new()), a);
    assert_eq!(s.stash.iter().map(|i| (i.name(), i.at)).collect::<Vec<_>>(), [("a.txt".to_string(), 3), ("hello".to_string(), 2)]);
    for i in 0..60 {
      s.put(i, vec![], i.to_string());
    }
    assert_eq!(s.stash.len(), MOST);
    let dir = tempfile::tempdir().unwrap();
    assert!(s.save(dir.path()));
    assert_eq!(Saved::load(dir.path()), s);
  }
}
