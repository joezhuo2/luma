use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::Value;

macro_rules! parts {
  ($($name:ident { $($field:ident: $kind:ty),* $(,)? })*) => {
    $(#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
    #[serde(rename_all = "camelCase", default)]
    pub struct $name { $(#[serde(deserialize_with = "gentle")] pub $field: $kind),* })*
  };
}

fn gentle<'de, D: serde::Deserializer<'de>, T: DeserializeOwned + Default>(d: D) -> Result<T, D::Error> {
  let v = Value::deserialize(d)?;
  Ok(serde_json::from_value(v).unwrap_or_default())
}

pub fn read<T: DeserializeOwned + Default>(v: &Value) -> T {
  serde_json::from_value(v.clone()).unwrap_or_default()
}

pub fn list<T: DeserializeOwned>(v: &Value) -> Vec<T> {
  v.as_array().into_iter().flatten().filter_map(|i| serde_json::from_value(i.clone()).ok()).collect()
}

parts! {
  Pomodoro { phase: String, running: bool, remaining: i64, work_duration: i64, break_duration: i64, ends_at: i64, task: Option<Task> }
  Task { id: String, title: String, due: i64, minutes: i64 }
  Upcoming { kind: String, id: String, title: String, at: i64, end: i64, detail: String }
  Snapshot { pomodoro: Pomodoro, focus_today_seconds: i64, focus_today_sessions: i64, upcoming: Vec<Upcoming>, vault_ready: bool, tasks: Vec<Task>, note_tags: Vec<String> }

  Agent { id: String, name: String, task: String, state: String, tool: String }
  Ask { question: String, header: String, options: Vec<String>, multi_select: bool }
  Pending { id: u64, kind: String, tool: String, detail: String, questions: Vec<Ask> }
  Session { id: String, cwd: String, project: String, title: String, status: String, activity: String, tool: String, agents: Vec<Agent>, updated_at: i64, status_since: i64, context_pct: Option<f64>, error: Option<String>, pending: Option<Pending>, queued: Vec<String> }
  Claude { sessions: Vec<Session>, hooks_installed: bool, error: Option<String> }

  Hour { at: i64, temp: f64, icon: String, rain: Option<f64> }
  Forecast { name: String, high: Option<f64>, low: Option<f64>, icon: String, rain: Option<f64> }
  Weather { place: String, temp: Option<f64>, condition: String, icon: String, feels: Option<f64>, humidity: Option<f64>, wind: String, hours: Vec<Hour>, days: Vec<Forecast>, alert: Option<String> }
  Inbox { title: String, repo: String, url: String, kind: String }
  Github { unread: i64, items: Vec<Inbox>, days: Vec<i64>, today: i64 }
  Event { id: String, title: String, at: i64, end: i64, all_day: bool, kind: String }
  Habit { id: String, name: String, done: bool, streak: i64 }
  Orbit { habits: Vec<Habit>, mood: Option<i64> }
  Holding { symbol: String, pl: f64 }
  Fill { id: String, text: String, at: i64 }
  Ledger { pl: Option<f64>, currency: String, symbols: Vec<Holding>, fills: Vec<Fill>, unread: Option<i64>, rules: Option<Rules> }
  Alert { id: String, text: String }
  Rules { trades: i64, max_trades: i64, losses: i64, alerts: Vec<Alert> }
  Mail { id: String, title: String, detail: String, kind: String, at: i64, unread: bool }
  Card { name: String, amount: Option<f64>, due: i64 }
  Budget { name: String, used: f64 }
  Flow { day: String, income: f64, spent: f64 }
  Share { name: String, value: f64, color: String }
  Money { cards: Vec<Card>, budgets: Vec<Budget>, currency: String, period: String, flow: Vec<Flow>, spending: Vec<Share> }
  Exam { name: String, at: i64 }
  Quiz { id: String, front: String, back: String }
  Study { exam: Option<Exam>, due: i64, quiz: Option<Quiz> }
  Gap { until: i64, task: Option<Task> }
  Page { id: String, name: String, kind: String }
  Due { id: String, title: String, detail: String, overdue: bool }
  Tasks { today: i64, all: i64, upcoming: i64, items: Vec<Due> }
  Today { at: i64, weather: Option<Weather>, github: Option<Github>, events: Vec<Event>, orbit: Option<Orbit>, ledger: Option<Ledger>, mail: Vec<Mail>, money: Option<Money>, study: Option<Study>, gap: Option<Gap>, tasks: Option<Tasks>, packages: Option<Vec<String>>, pages: Vec<Page>, repos: Vec<String> }

  Stocks { tickers: Vec<String>, pinned_ticker: Option<String>, quote_range: Option<String> }
  Quote { symbol: String, range: String, price: f64, change_pct: f64, currency: Option<String>, points: Vec<f64>, at: i64 }

  FileInfo { path: String, name: String, size: u64, category: Option<String> }
  Choice { id: String, kind: String, preset: Value, custom: bool, needs: Option<String> }
  Inspection { files: Vec<FileInfo>, category: Option<String>, skipped: u64, choices: Vec<Choice> }
  Finished { outputs: Vec<String>, failed: Vec<String>, total: u64, message: String, error: Option<String> }
  Converter { phase: String, job: Option<Job>, waiting: u64, result: Option<Finished>, can_undo: bool }
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default)]
pub struct Job {
  pub id: u64,
  pub name: String,
  pub target: String,
  pub index: u64,
  pub total: u64,
  pub fraction: Option<f64>,
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default)]
pub struct Pick {
  pub label: String,
  pub description: String,
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default)]
pub struct ChatQuestion {
  pub question: String,
  pub header: String,
  pub multi: bool,
  pub options: Vec<Pick>,
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default)]
pub struct ChatPending {
  pub request: String,
  pub kind: String,
  pub tool: String,
  pub summary: String,
  pub questions: Vec<ChatQuestion>,
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default)]
pub struct Chat {
  pub id: String,
  pub title: String,
  pub project: String,
  pub provider: String,
  pub model: String,
  pub status: String,
  pub changed_at: i64,
  pub session: String,
  pub pending: Option<ChatPending>,
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize, serde::Serialize)]
#[serde(default)]
pub struct Window {
  pub label: String,
  pub used: f64,
  pub resets_at: Option<i64>,
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize, serde::Serialize)]
#[serde(default)]
pub struct Limit {
  pub provider: String,
  pub login: String,
  pub windows: Vec<Window>,
}

pub fn custom_limits(text: &str) -> Option<Vec<Limit>> {
  let v: Value = serde_json::from_str(text).ok()?;
  let all: Vec<Limit> = list(v.get("limits").unwrap_or(&v));
  Some(all.into_iter().filter(|l| !l.provider.is_empty() && !l.windows.is_empty()).take(12).collect())
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;

  #[test]
  fn one_wrong_part_does_not_lose_the_rest() {
    let t: Today = read(&json!({ "weather": { "place": "Markham", "temp": "cold", "hours": 5 }, "ledger": 5, "events": [{ "title": "Exam", "at": 5 }], "new": 1 }));
    assert_eq!(t.weather.as_ref().map(|w| (w.place.as_str(), w.temp)), Some(("Markham", None)));
    assert_eq!((t.ledger, t.events[0].title.as_str()), (None, "Exam"));
  }

  #[test]
  fn an_older_luna_without_rules_or_items_still_reads() {
    let t: Today = read(&json!({ "tasks": { "today": 2, "all": 5 }, "ledger": { "currency": "USD", "fills": [{ "id": "f", "at": 5 }] } }));
    assert_eq!(t.tasks, Some(Tasks { today: 2, all: 5, upcoming: 0, items: vec![] }));
    let l = t.ledger.unwrap();
    assert_eq!((l.unread, l.rules, l.fills.len()), (None, None, 1));
    let new: Ledger = read(&json!({ "unread": 1, "rules": { "trades": 3, "maxTrades": 2, "losses": 1, "alerts": [{ "id": "a", "text": "Too many" }], "more": 1 } }));
    assert_eq!((new.unread, new.rules.map(|r| (r.max_trades, r.alerts[0].text.clone()))), (Some(1), Some((2, "Too many".into()))));
  }

  #[test]
  fn own_limits_take_a_list_or_an_object() {
    let one = json!([{ "provider": "Mine", "windows": [{ "label": "Day", "used": 0.4 }] }, { "provider": "" }, 5]);
    assert_eq!(custom_limits(&one.to_string()).unwrap().len(), 1);
    assert_eq!(custom_limits(&json!({ "limits": one }).to_string()).unwrap()[0].windows[0].used, 0.4);
    assert_eq!(custom_limits("{"), None);
  }
}
