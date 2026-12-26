use crate::config::write_whole;
use crate::when;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

const KEEP_DAYS: usize = 60;
const AWAY_AFTER: i64 = 300;
const SAVE_EVERY: i64 = 120;
const ONE_SPAN: i64 = 20 * 60;

#[derive(Default, Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Days(pub BTreeMap<String, BTreeMap<String, i64>>);

type Spans = BTreeMap<String, Vec<(i64, i64)>>;

pub struct Clock {
  file: PathBuf,
  pub days: Days,
  spans_file: PathBuf,
  spans: Spans,
  now: Option<(String, i64)>,
  saved: i64,
  dirty: bool,
}

fn read<T: serde::de::DeserializeOwned + Default>(file: &Path) -> T {
  std::fs::read(file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn mark(spans: &mut Spans, from: i64, until: i64) {
  for list in spans.values_mut() {
    list.retain(|s| s.0 <= from);
  }
  spans.retain(|_, list| !list.is_empty());
  match spans.values_mut().next_back().and_then(|list| list.last_mut()) {
    Some(last) if from - last.1 < ONE_SPAN => last.1 = last.1.max(until),
    _ => spans.entry(when::local(from).day.key()).or_default().push((from, until)),
  }
  while spans.len() > KEEP_DAYS {
    spans.pop_first();
  }
}

impl Clock {
  pub fn load(dir: &Path, at: i64) -> Clock {
    let (file, spans_file) = (dir.join("screen-time.json"), dir.join("active-times.json"));
    Clock { days: read(&file), spans: read(&spans_file), file, spans_file, now: None, saved: at, dirty: false }
  }

  pub fn front(&mut self, app: Option<String>, at: i64, day: &str, idle: i64) {
    self.settle(at, day, idle);
    self.now = app.map(|a| (a, at));
  }

  pub fn settle(&mut self, at: i64, day: &str, idle: i64) {
    let Some((app, since)) = &mut self.now else { return };
    let until = if idle >= AWAY_AFTER { at - idle } else { at };
    let from = std::mem::replace(since, at);
    let spent = if at - from > AWAY_AFTER { 0 } else { until - from };
    let last = self.spans.values_mut().next_back().and_then(|list| list.last_mut());
    if let Some(last) = last.filter(|s| s.0 < until && until < s.1) {
      last.1 = until;
      self.dirty = true;
    }
    if spent > 0 {
      mark(&mut self.spans, from, until);
      *self.days.0.entry(day.into()).or_default().entry(app.clone()).or_default() += spent;
      while self.days.0.len() > KEEP_DAYS {
        self.days.0.pop_first();
      }
      self.dirty = true;
    }
    if self.dirty && at - self.saved >= SAVE_EVERY {
      self.save(at);
    }
  }

  pub fn save(&mut self, at: i64) {
    if self.dirty {
      let done = write_whole(&self.file, &serde_json::to_vec(&self.days).unwrap_or_default()).is_ok();
      self.dirty = !(write_whole(&self.spans_file, &serde_json::to_vec(&self.spans).unwrap_or_default()).is_ok() && done);
    }
    self.saved = at;
  }

  pub fn total(&self, day: &str) -> i64 {
    self.days.0.get(day).map(|d| d.values().sum()).unwrap_or(0)
  }

  pub fn top(&self, day: &str) -> Vec<(String, i64)> {
    let mut list: Vec<_> = self.days.0.get(day).into_iter().flatten().map(|(a, s)| (a.clone(), *s)).collect();
    list.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    list
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn counts_time_and_leaves_out_time_away() {
    let dir = tempfile::tempdir().unwrap();
    let mut c = Clock::load(dir.path(), 0);
    c.front(Some("code".into()), 0, "2026-12-25", 0);
    c.front(Some("web".into()), 100, "2026-12-25", 0);
    c.settle(400, "2026-12-25", 0);
    c.settle(700, "2026-12-25", 299);
    c.settle(1000, "2026-12-25", 599);
    c.front(None, 1100, "2026-12-26", 0);
    assert_eq!(c.top("2026-12-25"), [("web".to_string(), 600), ("code".to_string(), 100)]);
    assert_eq!(c.total("2026-12-26"), 100);
    c.save(1100);
    assert_eq!(Clock::load(dir.path(), 0).days, c.days);
  }

  #[test]
  fn a_night_asleep_is_not_time_in_use() {
    let dir = tempfile::tempdir().unwrap();
    let mut c = Clock::load(dir.path(), 0);
    c.front(Some("code".into()), 0, "2026-12-25", 0);
    c.settle(60, "2026-12-25", 0);
    c.settle(8 * 3600, "2026-12-26", 0);
    c.settle(8 * 3600 + 60, "2026-12-26", 0);
    assert_eq!((c.total("2026-12-25"), c.total("2026-12-26")), (60, 60));
    assert_eq!(c.spans.values().flatten().copied().collect::<Vec<_>>(), [(0, 60), (8 * 3600, 8 * 3600 + 60)]);
  }

  #[test]
  fn active_times_merge_short_breaks_and_stay_under_the_day_they_started() {
    let dir = tempfile::tempdir().unwrap();
    let day = when::Day { y: 2026, m: 12, d: 26 };
    let night = day.start();
    let use_for = |c: &mut Clock, from: i64, until: i64| {
      c.front(Some("code".into()), from, "x", 0);
      (from..=until).step_by(60).for_each(|at| c.settle(at, "x", 0));
    };
    let mut c = Clock::load(dir.path(), 0);
    use_for(&mut c, night - 7200, night - 3600);
    use_for(&mut c, night - 3600 + ONE_SPAN - 60, night + 600);
    use_for(&mut c, night + 600 + ONE_SPAN, night + 7200);
    let away = night + 7200 + 300;
    c.settle(away, "x", 299);
    c.settle(away + 60, "x", 360);
    c.save(away);
    let text = std::fs::read_to_string(dir.path().join("active-times.json")).unwrap();
    let want = serde_json::json!({ "2026-12-25": [[night - 7200, night + 600]], "2026-12-26": [[night + 600 + ONE_SPAN, night + 7200]] });
    assert_eq!(serde_json::from_str::<serde_json::Value>(&text).unwrap(), want);
    assert_eq!(Clock::load(dir.path(), 0).spans, c.spans);
  }

  #[test]
  fn active_times_cut_off_time_away_keep_sixty_days_and_drop_a_wrong_clock() {
    let mut s = Spans::new();
    for d in 0..70 {
      mark(&mut s, d * 86_400 + 43_200, d * 86_400 + 43_260);
    }
    assert_eq!(s.len(), KEEP_DAYS);
    mark(&mut s, 60 * 86_400, 60 * 86_400 + 60);
    assert_eq!(s.values().flatten().last(), Some(&(60 * 86_400, 60 * 86_400 + 60)));
    let dir = tempfile::tempdir().unwrap();
    let mut c = Clock::load(dir.path(), 0);
    c.front(Some("code".into()), 0, "x", 0);
    c.settle(290, "x", 0);
    c.settle(580, "x", 0);
    c.settle(870, "x", 400);
    c.settle(1160, "x", 690);
    assert_eq!(c.spans.values().flatten().copied().collect::<Vec<_>>(), [(0, 470)]);
  }

  #[test]
  fn a_damaged_file_starts_fresh() {
    let dir = tempfile::tempdir().unwrap();
    for file in ["screen-time.json", "active-times.json"] {
      std::fs::write(dir.path().join(file), "{oops").unwrap();
    }
    let c = Clock::load(dir.path(), 0);
    assert_eq!((c.total("x"), c.spans.len()), (0, 0));
  }
}
