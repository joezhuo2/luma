use crate::act::{Act, Panel, Tab};
use crate::app::{App, Mood};
use crate::ui::{clock, Kind};
use crate::when;

#[derive(Clone, Debug, PartialEq)]
pub enum Lead {
  Icon(char),
  Picture(String, char),
  Cover,
  Part(f32),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Show {
  pub key: String,
  pub lead: Lead,
  pub text: String,
  pub detail: String,
  pub mood: Mood,
  pub act: Act,
  pub buttons: Vec<(String, Act, Kind)>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
  Market,
  Studying,
  Coding,
  Plain,
}

fn show(key: impl Into<String>, icon: char, text: impl Into<String>, detail: impl Into<String>, act: Act) -> Show {
  Show { key: key.into(), lead: Lead::Icon(icon), text: text.into(), detail: detail.into(), mood: Mood::Plain, act, buttons: vec![] }
}

pub fn tab(t: Tab) -> Act {
  Act::Many(vec![Act::Tab(t), Act::Open(Panel::Home)])
}

const EDITORS: [&str; 16] = ["code.exe", "code - insiders.exe", "cursor.exe", "devenv.exe", "windowsterminal.exe", "nova.exe", "halo.exe", "idea64.exe", "pycharm64.exe", "clion64.exe", "rider64.exe", "webstorm64.exe", "rustrover64.exe", "sublime_text.exe", "zed.exe", "wezterm-gui.exe"];

pub fn mode(a: &App) -> Mode {
  if !a.cfg.pill.modes {
    return Mode::Plain;
  }
  if a.luna.pomodoro.running {
    return Mode::Studying;
  }
  if a.pinned_stock().is_some() && when::market_open(a.now) {
    return Mode::Market;
  }
  let exe = a.window(a.front).map(|w| crate::store::file_name(&w.exe).to_lowercase()).unwrap_or_default();
  if EDITORS.contains(&exe.as_str()) {
    return Mode::Coding;
  }
  Mode::Plain
}

fn asking(a: &App) -> Option<Show> {
  if a.cfg.pill.claude {
    for s in &a.claude.sessions {
      let Some(p) = &s.pending else { continue };
      let id = p.id.to_string();
      if a.sending.contains(&id) {
        continue;
      }
      let open = Act::Many(vec![Act::ClaudePick(s.id.clone()), Act::Tab(Tab::Agents), Act::Open(Panel::Home)]);
      let name = if s.title.is_empty() { &s.project } else { &s.title };
      return Some(if p.kind == "question" {
        let q = p.questions.first().map(|q| q.question.clone()).unwrap_or("Claude has a question".into());
        Show { mood: Mood::Warn, buttons: vec![("Answer".into(), open.clone(), Kind::Main)], ..show(format!("ask:{id}"), '\u{E9CE}', q, name.clone(), open) }
      } else {
        let decide = |allow: bool| Act::Call("claude_decide", serde_json::json!({ "request": p.id, "allow": allow }));
        Show { mood: Mood::Warn, buttons: vec![("Deny".into(), decide(false), Kind::Soft), ("Allow".into(), decide(true), Kind::Main)], ..show(format!("ask:{id}"), '\u{E72E}', format!("Allow {}?", p.tool), if p.detail.is_empty() { name.clone() } else { p.detail.clone() }, open) }
      });
    }
  }
  if a.cfg.pill.nova {
    for c in a.other_chats() {
      let Some(p) = c.pending.as_ref().filter(|p| !a.sending.contains(&p.request)) else { continue };
      return Some(if p.kind == "question" {
        let q = p.questions.first().map(|q| q.question.clone()).unwrap_or(p.summary.clone());
        Show { mood: Mood::Warn, buttons: vec![("Answer".into(), tab(Tab::Agents), Kind::Main)], ..show(format!("ask:{}", p.request), '\u{E9CE}', q, c.title.clone(), tab(Tab::Agents)) }
      } else {
        let decide = |allow: bool| Act::NovaDecide(c.id.clone(), p.request.clone(), allow);
        Show { mood: Mood::Warn, buttons: vec![("Deny".into(), decide(false), Kind::Soft), ("Allow".into(), decide(true), Kind::Main)], ..show(format!("ask:{}", p.request), '\u{E72E}', format!("Allow {}?", p.tool), if p.summary.is_empty() { c.title.clone() } else { p.summary.clone() }, Act::NovaOpen(c.id.clone())) }
      });
    }
  }
  None
}

fn event(a: &App, within: i64) -> Option<Show> {
  let e = a.luna.upcoming.iter().filter(|e| e.at / 1000 > a.now - 300 && e.at / 1000 - a.now < within).min_by_key(|e| e.at)?;
  let wait = e.at / 1000 - a.now;
  let when = if wait <= 60 { "Now".into() } else if wait < 3600 { format!("In {} min", (wait + 59) / 60) } else { when::soon(e.at / 1000, a.now) };
  Some(show(format!("event:{}", e.id), if e.kind == "task" { '\u{E73A}' } else { '\u{E787}' }, e.title.clone(), when, tab(Tab::Now)))
}

fn timer(a: &App) -> Option<Show> {
  let p = &a.luna.pomodoro;
  if !a.cfg.pill.focus || !p.running {
    return None;
  }
  let all = if p.phase == "focus" { p.work_duration } else { p.break_duration }.max(1);
  let what = p.task.as_ref().map(|t| t.title.clone()).filter(|t| !t.is_empty()).unwrap_or_else(|| if p.phase == "focus" { "Focus".into() } else { "Break".into() });
  Some(Show { lead: Lead::Part(1.0 - a.left() as f32 / all as f32), ..show("timer", '\u{E916}', clock(a.left()), what, tab(Tab::Focus)) })
}

fn stock(a: &App) -> Option<Show> {
  let s = a.pinned_stock()?;
  let q = a.quote(s)?;
  let up = q.change_pct >= 0.0;
  let pl = a.today_data.ledger.as_ref().and_then(|l| l.symbols.iter().find(|h| h.symbol == s).map(|h| format!("  {} today", a.gain(h.pl, &l.currency))));
  Some(Show { mood: if up { Mood::Good } else { Mood::Bad }, ..show("stock", if up { '\u{E70E}' } else { '\u{E70D}' }, format!("{s} {:.2}", q.price), format!("{:+.2}%{}", q.change_pct, pl.unwrap_or_default()), tab(Tab::Stocks)) })
}

fn agents(a: &App) -> Option<Show> {
  let n = a.agents_busy();
  if n == 0 || !a.cfg.pill.claude {
    return None;
  }
  let one = a.claude.sessions.iter().find(|s| matches!(s.status.as_str(), "working" | "thinking"));
  let detail = one.map(|s| if s.activity.is_empty() { s.project.clone() } else { s.activity.clone() }).or_else(|| a.other_chats().iter().find(|c| c.status == "working").map(|c| c.title.clone())).unwrap_or_default();
  Some(show("agents", '\u{E99A}', if n == 1 { "1 agent working".into() } else { format!("{n} agents working") }, detail, tab(Tab::Agents)))
}

fn music(a: &App) -> Option<Show> {
  let p = a.playing.as_ref().filter(|p| p.playing && a.cfg.pill.media)?;
  Some(Show { lead: Lead::Cover, ..show("media", '\u{E8D6}', p.title.clone(), p.artist.clone(), tab(Tab::Now)) })
}

fn study(a: &App) -> Option<Show> {
  let s = a.today_data.study.as_ref()?;
  let e = s.exam.as_ref().filter(|e| e.at / 1000 > a.now)?;
  let days = when::local(e.at / 1000).day.number() - a.today.number();
  (days <= 14).then(|| show("exam", '\u{E7BE}', e.name.clone(), match days {
    0 => format!("Today {}", when::time(e.at / 1000)),
    1 => "Tomorrow".into(),
    d => format!("In {d} days"),
  }, tab(Tab::Luna)))
}

fn gap(a: &App) -> Option<Show> {
  let g = a.today_data.gap.as_ref().filter(|g| g.until / 1000 > a.now + 900)?;
  let free = format!("Free until {}", when::soon(g.until / 1000, a.now));
  Some(show("gap", '\u{E823}', free, g.task.as_ref().map(|t| t.title.clone()).unwrap_or_default(), tab(Tab::Luna)))
}

fn luna(a: &App) -> Show {
  Show { lead: Lead::Picture(format!("app:{}", a.luna_app().unwrap_or_default()), '\u{E80F}'), ..show("luna", '\u{E80F}', "", "", tab(Tab::Luna)) }
}

pub fn pick(a: &App) -> Show {
  if let Some(files) = a.dropping {
    let (icon, text, detail) = match (&a.drop_on, files) {
      (Some(Act::Tab(Tab::Convert)), true) => ('\u{E8AB}', "Drop to convert", ""),
      (Some(Act::Tab(Tab::Agents)), true) => ('\u{E99A}', "Drop to add to the chat", ""),
      (Some(Act::NoteAttach), true) => ('\u{E70B}', "Drop to attach to the note", ""),
      (Some(Act::App(_)), true) => ('\u{E8E5}', "Drop to open with this app", ""),
      (Some(Act::BinOpen), true) => ('\u{E74D}', "Drop to move to the Recycle Bin", ""),
      (Some(Act::TerminalOpen), true) => ('\u{E756}', "Drop to open in Luna Terminal", ""),
      (_, true) => ('\u{E7B8}', "Drop to keep in Stash", "or open a tab first"),
      (_, false) => ('\u{E7B8}', "Drop to keep the text", "or open a tab first"),
    };
    return show("drop", icon, text, detail, Act::None);
  }
  if let Some(m) = a.moments.iter().rev().find(|m| m.key == "volume" || m.key.starts_with("talk") || m.key.starts_with("code:")) {
    return moment(m);
  }
  if let Some(s) = asking(a) {
    return s;
  }
  if let Some(m) = a.moments.last() {
    let mut s = moment(m);
    a.dress_tidy(&mut s);
    return s;
  }
  if a.cfg.pill.converter && a.converter.phase == "running" {
    if let Some(j) = &a.converter.job {
      let n = if j.total > 1 { format!("{} of {}", j.index, j.total) } else { j.target.clone() };
      return Show { lead: Lead::Part(j.fraction.unwrap_or(0.0) as f32), ..show("convert", '\u{E8AB}', j.name.clone(), n, tab(Tab::Convert)) };
    }
  }
  let events = |within| a.cfg.pill.events.then(|| event(a, within)).flatten();
  let first = match mode(a) {
    Mode::Studying => timer(a),
    Mode::Market => events(900).or_else(|| a.cfg.pill.stock.then(|| stock(a)).flatten()),
    Mode::Coding => events(900).or_else(|| agents(a)),
    Mode::Plain => events(900),
  };
  first
    .or_else(|| timer(a))
    .or_else(|| music(a))
    .or_else(|| agents(a))
    .or_else(|| a.cfg.pill.events.then(|| study(a)).flatten())
    .or_else(|| a.cfg.pill.modes.then(|| gap(a)).flatten())
    .unwrap_or_else(|| luna(a))
}

fn moment(m: &crate::app::Moment) -> Show {
  Show {
    key: m.key.clone(),
    lead: match &m.picture {
      Some(p) => Lead::Picture(p.clone(), m.icon),
      None => Lead::Icon(m.icon),
    },
    text: m.text.clone(),
    detail: m.detail.lines().next().unwrap_or_default().into(),
    mood: m.mood,
    act: m.act.clone(),
    buttons: m.button.iter().map(|(l, a)| (l.clone(), a.clone(), Kind::Main)).collect(),
  }
}
