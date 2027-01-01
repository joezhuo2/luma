use super::home::pomodoro;
use super::*;
use crate::act::{Field, Tab};
use crate::anim::QUICK;
use crate::app::RANGES;
use crate::canvas::{PIN, PINNED};
use crate::data::{Chat, Session};
use crate::store::file_name;
use crate::when;
use serde_json::json;

fn state_look(u: &Ui, status: &str) -> (char, Color, &'static str) {
  match status {
    "working" | "thinking" => ('\u{E895}', u.t.text, "Working"),
    "approval" | "needs_permission" | "waiting" => ('\u{E7BA}', u.t.warn, "Needs you"),
    "error" => ('\u{E783}', u.t.bad, "Stopped"),
    _ => ('\u{E73E}', u.t.good, "Done"),
  }
}

pub fn agents(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let sessions = a.shown_sessions();
  let chats = a.other_chats();
  let picked = a.session();
  let foot = if picked.is_some() && a.luna_up { ROW + S16 } else { 0.0 };
  u.scroll("list", rect(r.x, r.y, r.w, r.h - foot), |u, r| {
    let mut c = Col::new(r);
    if sessions.is_empty() && chats.is_empty() {
      let at = c.take(180.0);
      if !a.luna_up && !a.nova_up {
        u.error("open-luna", at, "Open Luna or Nova to see agents", Some(("Open Luna", Act::OpenLuna(""))));
      } else if a.luna_up && !a.claude.hooks_installed {
        u.error("hooks", at, "Claude Code is not connected yet", Some(("Connect it", Act::Call("claude_hooks", json!({ "install": true })))));
      } else {
        u.empty(at, '\u{E99A}', "No agents running", "Claude Code sessions and Nova chats show here.");
      }
    }
    if !sessions.is_empty() {
      section(u, &mut c, "Claude Code");
    }
    for s in &sessions {
      session(u, a, &mut c, s, picked.is_some_and(|p| p.id == s.id));
    }
    if !chats.is_empty() {
      section(u, &mut c, "Nova");
    }
    for n in chats.iter().take(30) {
      chat(u, a, &mut c, n);
    }
    c.used()
  });
  if let Some(s) = picked.filter(|_| foot > 0.0) {
    let at = rect(r.x, r.b() - ROW, r.w - BUTTON - S8, ROW);
    let name = if s.title.is_empty() { &s.project } else { &s.title };
    u.field(Field::ClaudeMessage, at, &format!("Message {name}"), None);
    let on = !a.text(Field::ClaudeMessage).trim().is_empty();
    u.button("send", rect(r.r() - BUTTON, at.y + 4.0, BUTTON, BUTTON), b('\u{E724}', "Send").kind(Kind::Main).when(on), Act::ClaudeSend);
  }
  u.full("list") + foot
}

fn session(u: &mut Ui, a: &App, c: &mut Col, s: &Session, picked: bool) {
  let at = c.take(TALL_ROW);
  let (icon, ink, word) = state_look(u, &s.status);
  let title = if s.title.is_empty() { &s.project } else { &s.title };
  let busy = matches!(s.status.as_str(), "working" | "thinking");
  let what = if s.status == "error" { s.error.clone().unwrap_or(word.into()) } else if busy && !s.activity.is_empty() { s.activity.clone() } else { word.into() };
  let age = when::ago(s.status_since / 1000, a.now);
  let room = s.context_pct.map(|p| format!(" · {p:.0}% context")).unwrap_or_default();
  if picked {
    u.card(at);
  }
  row_to(u, a, &format!("s{}", s.id), at, BUTTON, Front::Icon(icon, ink), title, &format!("{what} · {age}{room}"), Act::ClaudePick(s.id.clone()));
  if u.visible(at.y, at.h) {
    u.button(&format!("o{}", s.id), rect(at.r() - BUTTON - S8, at.y + 12.0, BUTTON, BUTTON), b('\u{E8A7}', "Open this session"), Act::Call("claude_open", json!({ "session": s.id })));
  }
  if picked {
    for (i, g) in s.agents.iter().enumerate() {
      let at = c.take(ROW).after(S32);
      row(u, a, &format!("sub{}{i}", s.id), at, Front::Icon('\u{E99A}', u.t.soft), if g.task.is_empty() { &g.name } else { &g.task }, &if g.tool.is_empty() { g.state.clone() } else { g.tool.clone() }, Act::None);
    }
    for (i, q) in s.queued.iter().enumerate() {
      let at = c.take(ROW).after(S32);
      row(u, a, &format!("q{}{i}", s.id), at.before(BUTTON), Front::Icon('\u{E823}', u.t.soft), q, "Waiting to be sent", Act::None);
      if i + 1 == s.queued.len() {
        u.button(&format!("uq{}", s.id), rect(at.r() - BUTTON - S8, at.y + 4.0, BUTTON, BUTTON), b('\u{E711}', "Take this message back"), Act::Call("claude_unqueue", json!({ "session": s.id })));
      }
    }
  }
  if let Some(p) = &s.pending {
    let id = p.id.to_string();
    let waiting = a.sending.contains(&id);
    if p.kind == "question" {
      let qs: Vec<Question> = p.questions.iter().map(|q| Question { text: &q.question, multi: q.multi_select, options: q.options.iter().map(|o| (o.as_str(), "")).collect() }).collect();
      questions(u, a, c, &id, &qs, |q, o| Act::ClaudeAnswer(id.clone(), q, o.into()), Act::ClaudeSubmit(id.clone()));
    } else {
      let act = |allow: bool| Act::Call("claude_decide", json!({ "request": p.id, "allow": allow }));
      permission(u, c, &id, &p.tool, &p.detail, act(true), act(false), waiting);
    }
  }
}

fn chat(u: &mut Ui, a: &App, c: &mut Col, n: &Chat) {
  let at = c.take(TALL_ROW);
  let (icon, ink, word) = state_look(u, &n.status);
  let title = if n.title.is_empty() { "Untitled chat" } else { &n.title };
  let model = if n.model.is_empty() { &n.provider } else { &n.model };
  let more = [word, &n.project, model, &when::ago(n.changed_at, a.now)].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" · ");
  row(u, a, &format!("c{}", n.id), at, Front::Icon(icon, ink), title, &more, Act::NovaOpen(n.id.clone()));
  let Some(p) = &n.pending else { return };
  let r = &p.request;
  if p.kind == "question" {
    let qs: Vec<Question> = p.questions.iter().map(|q| Question { text: &q.question, multi: q.multi, options: q.options.iter().map(|o| (o.label.as_str(), o.description.as_str())).collect() }).collect();
    questions(u, a, c, r, &qs, |q, o| Act::NovaAnswer(r.clone(), q, o.into()), Act::NovaSubmit(r.clone()));
  } else {
    let act = |allow: bool| Act::NovaDecide(n.id.clone(), r.clone(), allow);
    permission(u, c, r, &p.tool, &p.summary, act(true), act(false), a.sending.contains(r));
  }
}

struct Question<'a> {
  text: &'a str,
  multi: bool,
  options: Vec<(&'a str, &'a str)>,
}

#[allow(clippy::too_many_arguments)]
fn permission(u: &mut Ui, c: &mut Col, id: &str, tool: &str, detail: &str, yes: Act, no: Act, waiting: bool) {
  let w = c.r.w - S32 - S24;
  let f = SMALL.lines(4).mono();
  let h = if detail.is_empty() { 0.0 } else { u.height(detail, f, w) + S8 };
  let at = c.take(h + 20.0 + S12 + BUTTON + S24).after(S32);
  u.card(at);
  let inner = at.pad(S12);
  u.text(&format!("Allow {tool}?"), rect(inner.x, inner.y, w, 20.0), STRONG, u.t.text);
  if h > 0.0 {
    u.text(detail, rect(inner.x, inner.y + 20.0 + S4, w, h - S8), f, u.t.soft);
  }
  let foot = rect(inner.x, inner.b() - BUTTON, w, BUTTON);
  let label = if waiting { "Sending…" } else { "Allow" };
  u.line_of_buttons(&format!("p{id}"), foot, false, vec![(words(label).kind(Kind::Main).when(!waiting), yes), (words("Deny").when(!waiting), no)]);
}

fn questions(u: &mut Ui, a: &App, c: &mut Col, id: &str, qs: &[Question], pick: impl Fn(usize, &str) -> Act, send: Act) {
  let w = c.r.w - S32 - S24;
  let f = STRONG.lines(4);
  let heights: Vec<f32> = qs.iter().map(|q| u.height(q.text, f, w) + S8 + q.options.len() as f32 * (ROW + S4) + S8).collect();
  let at = c.take(heights.iter().sum::<f32>() + BUTTON + S24).after(S32);
  u.card(at);
  let inner = at.pad(S12);
  let mut y = inner.y;
  for (qi, (q, h)) in qs.iter().zip(&heights).enumerate() {
    let head = u.height(q.text, f, w);
    u.text(q.text, rect(inner.x, y, w, head), f, u.t.text);
    let mut oy = y + head + S8;
    for (oi, (label, more)) in q.options.iter().enumerate() {
      let on = a.answers.get(&(id.to_string(), qi)).is_some_and(|x| x.iter().any(|v| v == label));
      let k = format!("a{id}.{qi}.{oi}");
      let r = rect(inner.x, oy, w, ROW);
      u.c.fill(r, ROUND, if on { u.t.accent.fade(0.18) } else { u.t.tile });
      u.feel(&k, r, ROUND, true);
      let icon = match (q.multi, on) {
        (true, true) => '\u{E73A}',
        (true, false) => '\u{E739}',
        (false, true) => '\u{ECCB}',
        (false, false) => '\u{ECCA}',
      };
      u.icon(icon, rect(r.x + S12, r.y, 16.0, r.h), 14.0, if on { u.t.text } else { u.t.soft });
      two_lines(u, r.after(S12 + 16.0 + S12).before(S12), label, more);
      u.hit(&k, r, pick(qi, label), Role::Toggle(on), label);
      oy += ROW + S4;
    }
    y += h;
  }
  let waiting = a.sending.contains(id);
  let ready = !waiting && (0..qs.len()).all(|i| a.answers.get(&(id.to_string(), i)).is_some_and(|v| !v.is_empty()));
  u.line_of_buttons(&format!("send{id}"), rect(inner.x, inner.b() - BUTTON, w, BUTTON), false, vec![(words(if waiting { "Sending…" } else { "Send" }).kind(Kind::Main).when(ready), send)]);
}

pub fn convert(u: &mut Ui, a: &App, r: Rect) -> f32 {
  if !a.luna_up {
    return need_luna(u, r, "Luna does the converting, and it is not running");
  }
  let foot = if a.inspection.is_some() { BUTTON + S16 } else { 0.0 };
  u.scroll("list", rect(r.x, r.y, r.w, r.h - foot), |u, r| {
    let mut c = Col::new(r);
    let v = &a.converter;
    if v.phase == "running" {
      if let Some(j) = &v.job {
        let at = c.take(76.0);
        u.card(at);
        let inner = at.pad(S12);
        let more = if j.total > 1 { format!("{} of {}", j.index, j.total) } else { String::new() };
        u.text(&j.name, inner.left(inner.w - 90.0).pad2(0.0, 0.0).shift(0.0, -14.0), STRONG, u.t.text);
        u.text(&format!("To {}  {more}", j.target), rect(inner.x, inner.y + 20.0, inner.w - 90.0, 16.0), SMALL, u.t.soft);
        u.meter("job", rect(inner.x, inner.b() - 6.0, inner.w, 6.0), j.fraction.unwrap_or(0.0) as f32, u.t.accent);
        u.button("cancel", rect(inner.r() - 80.0, inner.y, 80.0, BUTTON), words("Stop"), Act::Call("converter_cancel", json!({})));
      }
      if v.waiting > 0 {
        let at = c.take(16.0);
        u.text(&format!("{} more waiting", v.waiting), at, SMALL, u.t.soft);
      }
    } else if let Some(done) = v.result.as_ref().filter(|_| a.convert_files.is_empty()) {
      let bad = done.error.is_some() || !done.failed.is_empty();
      let more = done.error.clone().unwrap_or_else(|| done.failed.iter().map(|f| file_name(f)).collect::<Vec<_>>().join(", "));
      let h = if more.is_empty() { 0.0 } else { u.height(&more, SMALL.lines(4), r.w - S24) + S4 };
      let at = c.take(20.0 + h + BUTTON + S12 + S24);
      u.card(at);
      let inner = at.pad(S12);
      u.text(&done.message, rect(inner.x, inner.y, inner.w, 20.0), STRONG, if bad { u.t.bad } else { u.t.text });
      if h > 0.0 {
        u.text(&more, rect(inner.x, inner.y + 20.0 + S4, inner.w, h - S4), SMALL.lines(4), u.t.soft);
      }
      let mut line = vec![];
      if let Some(o) = done.outputs.first() {
        line.push((words("Show the file"), Act::Call("converter_reveal", json!({ "path": o }))));
        line.push((words("Copy"), Act::Call("converter_copy", json!({ "paths": done.outputs }))));
      }
      if v.can_undo {
        line.push((words("Undo"), Act::Call("converter_undo", json!({}))));
      }
      line.push((words("Clear").kind(Kind::Plain), Act::Call("converter_dismiss", json!({}))));
      u.line_of_buttons("done", rect(inner.x, inner.b() - BUTTON, inner.w, BUTTON), false, line);
    }
    if a.convert_files.is_empty() {
      let at = c.take(176.0);
      let glow = u.spring("drop", a.dropping.is_some() as u8 as f32, crate::anim::QUICK);
      u.c.fill(at, ROUND, u.t.tile.toward(u.t.accent.fade(0.2), glow));
      u.empty(rect(at.x, at.y, at.w, at.h - BUTTON - S16), '\u{E8AB}', "Drop files here", "Pictures, video, sound, documents and archives.");
      let s = words("Choose files");
      let w = u.button_width(&s);
      u.button("browse", rect(at.x + (at.w - w) / 2.0, at.b() - BUTTON - S16, w, BUTTON), s, Act::ConvertBrowse);
      u.hit("dropbox", rect(at.x, at.y, at.w, 1.0), Act::Tab(Tab::Convert), Role::Still, "Drop files here");
      return c.used();
    }
    let at = c.take(ROW);
    let name = if a.convert_files.len() == 1 { file_name(&a.convert_files[0]) } else { format!("{} files", a.convert_files.len()) };
    let more = a.inspection.as_ref().map(|i| {
      let size = bytes(i.files.iter().map(|f| f.size).sum());
      if i.skipped > 0 { format!("{size}, {} skipped", i.skipped) } else { size }
    }).unwrap_or_default();
    row_to(u, a, "files", at, BUTTON, Front::Icon('\u{E8A5}', u.t.text), &name, &more, Act::None);
    u.button("clear", rect(at.r() - BUTTON, at.y + 4.0, BUTTON, BUTTON), b('\u{E711}', "Remove these files"), Act::ConvertClear);
    let Some(i) = &a.inspection else {
      let at = c.take(140.0);
      u.loading(at, 3);
      return c.used();
    };
    if i.choices.is_empty() {
      let at = c.take(140.0);
      u.empty(at, '\u{E783}', "These files cannot be converted", "");
      return c.used();
    }
    let both = i.choices.iter().any(|x| x.kind == "convert") && i.choices.iter().any(|x| x.kind == "modify");
    if both {
      let at = c.take(36.0);
      u.tabs("kind", at, &[(' ', "Convert", Act::ConvertKind(true), a.convert_kind), (' ', "Change", Act::ConvertKind(false), !a.convert_kind)], true);
    }
    let list = a.choices();
    let cells = 3;
    for (n, line) in list.chunks(cells).enumerate() {
      let at = c.take(ROW);
      for (m, (index, x)) in line.iter().enumerate() {
        let cell = at.columns(cells, S8)[m];
        let on = a.convert_pick == Some(*index);
        let name = x.preset["name"].as_str().unwrap_or("Preset");
        let k = format!("choice{n}.{m}");
        u.c.fill(cell, ROUND, if on { u.t.accent } else { u.t.tile });
        u.feel(&k, cell, ROUND, x.needs.is_none());
        let ink = if on { u.t.on_accent } else if x.needs.is_some() { u.t.quiet } else { u.t.text };
        u.text(name, cell.pad2(S8, 0.0), BODY.mid(), ink);
        match &x.needs {
          None => {
            u.hit(&k, cell, Act::ConvertPick(*index), Role::Toggle(on), name);
          }
          Some(tool) => u.hit(&k, cell, Act::OpenLuna("settings:converter"), Role::Button, &format!("{name} needs {tool}")).tip = true,
        }
      }
    }
    c.used()
  });
  if foot > 0.0 {
    let ready = a.convert_pick.is_some() && !a.convert_busy;
    let at = rect(r.x, r.b() - BUTTON, r.w, BUTTON);
    u.line_of_buttons("go", at, true, vec![(words(if a.convert_busy { "Starting…" } else { "Convert" }).kind(Kind::Main).when(ready), Act::ConvertStart)]);
  }
  u.full("list") + foot
}

pub fn stash(u: &mut Ui, a: &App, r: Rect) -> f32 {
  u.scroll("list", r, |u, r| {
    let mut c = Col::new(r);
    if a.saved.stash.is_empty() {
      let at = c.take(180.0);
      u.empty(at, '\u{E7B8}', "The stash is empty", "Drop files or text on the bar, or copy files. Drag them out again anywhere.");
      return c.used();
    }
    let head = c.take(24.0);
    u.heading("Drag anything out to use it", head);
    let s = words("Clear all").kind(Kind::Plain);
    let w = u.button_width(&s);
    u.button("clear", rect(head.r() - w, head.y - 4.0, w, BUTTON), s, Act::StashClear);
    for i in &a.saved.stash {
      let at = c.take(TALL_ROW);
      if !u.visible(at.y, at.h) {
        continue;
      }
      let k = format!("st{}", i.id);
      let picture = i.files.first().map(|f| format!("file:{f}")).unwrap_or_default();
      let front = if i.files.is_empty() { Front::Icon('\u{E8E9}', u.t.text) } else { Front::Picture(&picture, '\u{E8A5}') };
      let mut acts = vec![];
      if !i.files.is_empty() {
        acts.push(('\u{E8AB}', "Convert", "convert"));
      }
      acts.extend([('\u{E70B}', "Save to your vault", "vault"), ('\u{E73A}', "Make a task", "task"), ('\u{E99A}', "Send to Claude", "claude")]);
      let tail = (acts.len() + 1) as f32 * (BUTTON + S4) + S8;
      u.feel(&k, at, ROUND, true);
      row(u, a, &format!("{k}t"), at.before(tail - S12), front, &i.name(), &when::ago(i.at, a.now), Act::None);
      let h = u.hit(&k, at, Act::StashOpen(i.id), Role::Item(false), &i.name());
      if !i.files.is_empty() {
        h.drag = Some(Drag::Files(i.files.clone()));
      }
      let mut x = at.r() - tail;
      for (icon, name, to) in acts {
        u.button(&format!("{k}{to}"), rect(x, at.y + 12.0, BUTTON, BUTTON), b(icon, name), Act::StashSend(i.id, to));
        x += BUTTON + S4;
      }
      u.button(&format!("{k}x"), rect(x, at.y + 12.0, BUTTON, BUTTON), b('\u{E711}', "Remove"), Act::StashDrop(i.id));
    }
    c.used()
  });
  u.full("list")
}

fn gauge(u: &mut Ui, k: &str, r: Rect, name: &str, value: f32, more: &str, history: &[f32]) {
  u.card(r);
  let inner = r.pad(S12);
  let ink = if value > 0.9 { u.t.bad } else if value > 0.75 { u.t.warn } else { u.t.accent };
  u.text(name, rect(inner.x, inner.y, inner.w, 16.0), SMALL, u.t.soft);
  u.text(&format!("{:.0}%", value * 100.0), rect(inner.x, inner.y + 18.0, inner.w, 22.0), TITLE, u.t.text);
  u.text(more, rect(inner.x, inner.y + 18.0, inner.w, 22.0), SMALL.end(), u.t.soft);
  let at = rect(inner.x, inner.b() - 24.0, inner.w, 24.0);
  if history.len() > 2 {
    u.plot(k, at, history, ink);
  } else {
    u.meter(k, rect(at.x, at.b() - 6.0, at.w, 6.0), value, ink);
  }
}

pub fn system(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let Some(s) = &a.stats else {
    u.loading(r, 5);
    return 240.0;
  };
  let foot = space::foot(u, a, r);
  u.scroll("list", rect(r.x, r.y, r.w, r.h - foot), |u, r| {
    let mut c = Col::new(r);
    let at = c.take(92.0).columns(2, S8);
    let cpu: Vec<f32> = a.loads.iter().map(|l| l.cpu).collect();
    let ram: Vec<f32> = a.loads.iter().map(|l| l.ram).collect();
    let more = [s.cpu_temp.map(|t| format!("{t:.0}°")), s.cpu_mhz.map(|m| format!("{:.1} GHz", m as f32 / 1000.0))].into_iter().flatten().collect::<Vec<_>>().join("  ");
    gauge(u, "cpu", at[0], "Processor", s.cpu / 100.0, &more, &cpu);
    gauge(u, "ram", at[1], "Memory", s.ram / 100.0, &format!("{} of {}", bytes(s.ram_used), bytes(s.ram_total)), &ram);
    for pair in s.gpus.chunks(2).enumerate() {
      let at = c.take(92.0).columns(pair.1.len(), S8);
      for (i, g) in pair.1.iter().enumerate() {
        let more = [g.temp.map(|t| format!("{t:.0}°")), g.vram_used.zip(g.vram_total).map(|(x, y)| format!("{} of {}", bytes(x), bytes(y)))].into_iter().flatten().collect::<Vec<_>>().join("  ");
        gauge(u, &format!("gpu{}{i}", pair.0), at[i], &g.name, g.usage / 100.0, &more, &[]);
      }
    }
    let at = c.take(ROW).columns(2, S8);
    for (i, (icon, name, v)) in [('\u{E896}', "Download", s.net_down), ('\u{E898}', "Upload", s.net_up)].into_iter().enumerate() {
      u.card(at[i]);
      let x = at[i].pad2(S12, 0.0);
      u.icon(icon, x.left(16.0), 13.0, u.t.text);
      u.text(name, x.after(16.0 + S8), SMALL, u.t.soft);
      u.text(&format!("{}/s", bytes(v)), x, BODY.end(), u.t.text);
    }
    if !s.disks.is_empty() {
      section(u, &mut c, "Disks");
      space::card(u, a, &mut c, &s.disks);
    }
    if let Some(p) = &a.battery {
      section(u, &mut c, "Battery");
      let at = c.take(20.0);
      u.text(if p.charging { "Charging" } else { "On battery" }, at, BODY, u.t.text);
      u.text(&format!("{:.0}%", p.percent), at, BODY.end(), u.t.text);
    }
    section(u, &mut c, "Apps");
    let head = c.take(36.0);
    let tabs = [(' ', "Processor", Act::SortProcesses(0), a.sort == 0), (' ', "Memory", Act::SortProcesses(1), a.sort == 1), (' ', "Graphics", Act::SortProcesses(2), a.sort == 2), (' ', "Disk", Act::SortProcesses(3), a.sort == 3)];
    u.tabs("sort", head, &tabs, true);
    let at = c.take(ROW);
    u.field(Field::Process, at, "Find an app", Some('\u{E721}'));
    let find = a.text(Field::Process).to_lowercase();
    let has = |s: &str| s.to_lowercase().contains(&find);
    let mut list: Vec<_> = a.processes.iter().filter(|p| has(&p.name) || has(&p.id) || p.parts.iter().any(|x| has(&x.name))).collect();
    list.sort_by(|x, y| by_use(a.sort, (x.cpu, x.memory, x.gpu, x.disk), (y.cpu, y.memory, y.gpu, y.disk)));
    if list.is_empty() {
      paragraph(u, &mut c, "No app has that name.", 1, u.t.soft);
    }
    for p in list.iter().take(25) {
      let many = p.count > 1;
      let open = many && a.unfolded.contains(&p.id);
      let at = c.take(ROW);
      if u.visible(at.y, at.h) {
        let (k, name) = (format!("p{}", p.id), if many { format!("{} ({})", p.name, p.count) } else { p.name.clone() });
        if many {
          u.feel(&k, at, ROUND, true);
          let turn = u.spring(&format!("{k}~turn"), open as u8 as f32, QUICK).clamp(0.0, 1.0);
          let arrow = rect(at.x + S8, at.y, 12.0, at.h);
          u.icon('\u{E76C}', arrow, 10.0, u.t.soft.fade(1.0 - turn));
          u.icon('\u{E70D}', arrow, 10.0, u.t.soft.fade(turn));
          u.hit(&k, at, Act::OpenProcess(p.id.clone()), Role::Toggle(open), &name);
        }
        let end = Act::EndProcess(p.id.clone(), p.name.clone());
        process(u, a, at, S16, &p.id, &p.path, &name, used(a.sort, p.cpu, p.memory, p.gpu, p.disk), "End this app", end);
      }
      fold(u, &mut c, &format!("f{}", p.id), open, |u, c| {
        let mut parts: Vec<_> = p.parts.iter().collect();
        parts.sort_by(|x, y| by_use(a.sort, (x.cpu, x.memory, x.gpu, x.disk), (y.cpu, y.memory, y.gpu, y.disk)).then(x.pid.cmp(&y.pid)));
        for x in parts {
          let at = c.take(ROW);
          if u.visible(at.y, at.h) {
            let end = Act::EndPart(x.pid, x.started, x.name.clone());
            process(u, a, at, S32 + S16, &format!("{}:{}", x.pid, x.started), &x.path, &x.name, used(a.sort, x.cpu, x.memory, x.gpu, x.disk), "End this process", end);
          }
        }
      });
    }
    c.used()
  });
  u.full("list") + foot
}

type Use = (f32, u64, f32, u64);

fn by_use(sort: u8, x: Use, y: Use) -> std::cmp::Ordering {
  match sort {
    1 => y.1.cmp(&x.1),
    2 => y.2.total_cmp(&x.2),
    3 => y.3.cmp(&x.3),
    _ => y.0.total_cmp(&x.0),
  }
}

fn used(sort: u8, cpu: f32, memory: u64, gpu: f32, disk: u64) -> String {
  match sort {
    1 => bytes(memory),
    2 => format!("{gpu:.0}%"),
    3 => format!("{}/s", bytes(disk)),
    _ => format!("{cpu:.1}%"),
  }
}

#[allow(clippy::too_many_arguments)]
fn process(u: &mut Ui, a: &App, at: Rect, indent: f32, key: &str, path: &Option<String>, name: &str, value: String, tip: &str, end: Act) {
  let asking = a.ending.as_deref() == Some(key);
  let picture = path.as_ref().map(|x| format!("app:{x}")).unwrap_or_default();
  let front = if path.is_some() { Front::Picture(&picture, '\u{E74C}') } else { Front::Icon('\u{E74C}', u.t.soft) };
  row(u, a, key, at.after(indent).before(if asking { 150.0 } else { 110.0 }), front, name, "", Act::None);
  let at = at.before(S4);
  if asking {
    u.line_of_buttons(&format!("e{key}"), at, true, vec![(words("Keep"), Act::AskEnd(key.into())), (words("End").kind(Kind::Danger), end)]);
  } else {
    u.text(&value, at.before(BUTTON + S8), BODY.end(), u.t.soft);
    u.button(&format!("x{key}"), rect(at.r() - BUTTON, at.y + 4.0, BUTTON, BUTTON), b('\u{E711}', tip), Act::AskEnd(key.into()));
  }
}

pub fn startup(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let list = match &a.startup {
    None => {
      u.loading(r, 5);
      return 240.0;
    }
    Some(Err(e)) => {
      u.error("startup-again", rect(r.x, r.y, r.w, 200.0), e, Some(("Try again", Act::StartupLoad)));
      return 200.0;
    }
    Some(Ok(l)) if l.is_empty() => {
      u.empty(rect(r.x, r.y, r.w, 200.0), '\u{E7E8}', "No startup apps", "Apps that open when you sign in show here.");
      return 200.0;
    }
    Some(Ok(l)) => l,
  };
  u.scroll("list", r, |u, r| {
    let mut c = Col::new(r);
    section(u, &mut c, "Startup apps");
    for e in list {
      let at = c.take(ROW);
      if u.visible(at.y, at.h) {
        let id = e.id();
        let k = format!("s{id}");
        u.switch(&k, at.pad2(S12, 0.0), e.on, &e.name, Act::Startup(id, !e.on));
        u.text(&e.name, at.pad2(S12, 0.0).before(40.0 + S12), BODY, u.t.text);
      }
    }
    c.used()
  });
  u.full("list")
}

pub fn disk(u: &mut Ui, c: &mut Col, i: usize, d: &crate::sys::stats::Disk) {
  let at = c.take(32.0);
  let part = if d.total == 0 { 0.0 } else { d.used as f32 / d.total as f32 };
  let line = at.pad2(0.0, 0.0);
  let top = rect(line.x, line.y, line.w, 20.0);
  u.text(&d.name, top, BODY, u.t.text);
  u.text(&format!("{} free", bytes(d.total.saturating_sub(d.used))), top, SMALL.end(), u.t.soft);
  u.meter(&format!("disk{i}"), rect(line.x, line.b() - 6.0, line.w, 6.0), part, if part > 0.9 { u.t.bad } else { u.t.accent });
}

pub fn stocks(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let add = rect(r.x, r.y, r.w - BUTTON - S8, ROW);
  u.field(Field::Ticker, add, "Add a ticker, like AAPL", Some('\u{E710}'));
  u.button("add", rect(r.r() - BUTTON, r.y + 4.0, BUTTON, BUTTON), b('\u{E710}', "Add").kind(Kind::Main).when(a.luna_up && !a.text(Field::Ticker).trim().is_empty()), Act::StockAdd);
  let bar = rect(r.x, add.b() + S8, r.w, 36.0);
  let list: Vec<_> = RANGES.into_iter().map(|x| (' ', match x {
    "1d" => "Day",
    "5d" => "Week",
    "1m" => "Month",
    "ytd" => "YTD",
    "1y" => "Year",
    _ => "All",
  }, Act::StockRange(x), a.range() == x)).collect();
  u.tabs("range", bar, &list, true);
  let top = bar.b() + S16 - r.y;
  u.scroll("list", rect(r.x, r.y + top, r.w, r.h - top), |u, r| {
    let mut c = Col::new(r);
    if a.stocks.tickers.is_empty() {
      let at = c.take(160.0);
      u.empty(at, '\u{E9D9}', "No stocks yet", "Add a ticker to follow its price.");
      return c.used();
    }
    let ledger = a.today_data.ledger.as_ref();
    for s in &a.stocks.tickers {
      let at = c.take(64.0);
      if !u.visible(at.y, at.h) {
        continue;
      }
      u.card(at);
      let x = at.pad2(S12, S8);
      let pinned = a.pinned_stock() == Some(s.as_str());
      let left = rect(x.x, x.y, 110.0, x.h);
      let q = a.quote(s);
      let mine = ledger.and_then(|l| l.symbols.iter().find(|h| h.symbol == *s).map(|h| (h.pl, a.gain(h.pl, &l.currency))));
      two_lines(u, left, s, &mine.map(|m| format!("{} today", m.1)).unwrap_or_default());
      let tail = x.right(2.0 * BUTTON + S4);
      match (q, a.quote_failed.get(s)) {
        (Some(q), _) => {
          let ink = if q.change_pct < 0.0 { u.t.bad } else { u.t.good };
          let points: Vec<f32> = normal(&q.points);
          u.plot(&format!("quote{s}"), rect(left.r() + S8, x.y + S4, x.w - 110.0 - 90.0 - tail.w - S24, x.h - S8), &points, ink);
          let v = rect(tail.x - 90.0 - S8, x.y, 90.0, x.h);
          u.text(&format!("{:.2}", q.price), rect(v.x, v.y + 6.0, v.w, 18.0), STRONG.end(), u.t.text);
          u.text(&format!("{:+.2}%", q.change_pct), rect(v.x, v.y + 25.0, v.w, 16.0), SMALL.end(), ink);
        }
        (None, Some(e)) => u.text(e, rect(left.r() + S8, x.y, tail.x - left.r() - S16, x.h), SMALL.lines(2), u.t.bad),
        (None, None) if a.luna_up => u.shimmer(rect(left.r() + S8, x.y + S12, tail.x - left.r() - S24, x.h - S24), S8, x),
        (None, None) => u.text("Open Luna for prices", rect(left.r() + S8, x.y, tail.x - left.r() - S16, x.h), SMALL, u.t.soft),
      }
      u.button(&format!("pin{s}"), rect(tail.x, x.y + (x.h - BUTTON) / 2.0, BUTTON, BUTTON), b(if pinned { PINNED } else { PIN }, if pinned { "Unpin from the pill" } else { "Pin to the pill" }).when(a.luna_up), Act::StockPin(s.clone()));
      u.button(&format!("del{s}"), rect(tail.x + BUTTON + S4, x.y + (x.h - BUTTON) / 2.0, BUTTON, BUTTON), b('\u{E711}', "Remove").when(a.luna_up), Act::StockRemove(s.clone()));
    }
    c.used()
  });
  top + u.full("list")
}

pub fn normal(p: &[f64]) -> Vec<f32> {
  let (low, high) = p.iter().fold((f64::MAX, f64::MIN), |(l, h), v| (l.min(*v), h.max(*v)));
  let range = (high - low).max(1e-9);
  p.iter().map(|v| ((v - low) / range) as f32).collect()
}

pub fn focus(u: &mut Ui, a: &App, r: Rect) -> f32 {
  if !a.luna_up {
    return need_luna(u, r, "Luna keeps the timer, and it is not running");
  }
  let p = &a.luna.pomodoro;
  let on_focus = p.phase != "break";
  u.scroll("list", r, |u, r| {
    let mut c = Col::new(r);
    let at = c.take(176.0);
    let all = if on_focus { p.work_duration } else { p.break_duration }.max(1);
    let part = u.spring("ring", a.left() as f32 / all as f32, crate::anim::SOFT);
    let ink = if on_focus { u.t.accent } else { u.t.good };
    u.c.ring(at.mid(), 80.0, 8.0, part, ink, u.t.field);
    let m = at.mid();
    u.text(&clock(a.left()), rect(m.0 - 80.0, m.1 - 28.0, 160.0, 48.0), HUGE.mid(), u.t.text);
    u.text(if on_focus { "Focus" } else { "Break" }, rect(m.0 - 80.0, m.1 + 22.0, 160.0, 16.0), SMALL.mid(), u.t.soft);
    let at = c.take(BUTTON);
    let go = if p.running { words("Pause").icon('\u{E769}') } else { words("Start").icon('\u{E768}') }.kind(Kind::Main);
    let line = vec![(go, pomodoro(if p.running { "pause" } else { "start" })), (words("Skip"), pomodoro("skip")), (words("Reset"), pomodoro("reset"))];
    let w: f32 = line.iter().map(|(s, _)| u.button_width(s)).sum::<f32>() + S16;
    u.line_of_buttons("go", rect(at.x + (at.w - w) / 2.0, at.y, w, at.h), false, line);
    section(u, &mut c, "Length");
    let at = c.take(36.0).columns(5, S8);
    for (i, m) in [15, 25, 45, 60, 90].into_iter().enumerate() {
      let on = p.work_duration == m * 60;
      let label = format!("{m} min");
      u.button(&format!("len{i}"), at[i].boxed(at[i].w, BUTTON), words(&label).kind(if on { Kind::Main } else { Kind::Soft }).when(!p.running || on), Act::Luna(json!({ "type": "pomodoro-duration", "seconds": m * 60 })));
    }
    section(u, &mut c, "Working on");
    let mine = p.task.as_ref().map(|t| t.id.as_str());
    if a.luna.tasks.is_empty() {
      paragraph(u, &mut c, "No open tasks.", 1, u.t.soft);
    }
    for (i, t) in a.luna.tasks.iter().take(12).enumerate() {
      let at = c.take(ROW);
      let on = mine == Some(t.id.as_str());
      let act = Act::Luna(json!({ "type": "pomodoro-task", "task": if on { serde_json::Value::Null } else { json!({ "id": t.id, "title": t.title }) } }));
      row(u, a, &format!("task{i}"), at, Front::Icon(if on { '\u{E73A}' } else { '\u{E739}' }, if on { u.t.text } else { u.t.soft }), &t.title, "", act);
    }
    section(u, &mut c, "Today");
    let at = c.take(20.0);
    u.text(&format!("{} focused", span(a.luna.focus_today_seconds)), at, BODY, u.t.text);
    u.text(&format!("{} sessions", a.luna.focus_today_sessions), at, SMALL.end(), u.t.soft);
    c.used()
  });
  u.full("list")
}

pub fn notes(u: &mut Ui, a: &App, r: Rect) -> f32 {
  if !a.luna_up {
    return need_luna(u, r, "Luna saves notes, and it is not running");
  }
  if !a.luna.vault_ready {
    u.error("vault", rect(r.x, r.y, r.w, 200.0), "No vault is connected", Some(("Connect a vault", Act::OpenLuna("settings:vault"))));
    return 200.0;
  }
  let foot = BUTTON + S16;
  u.scroll("list", rect(r.x, r.y, r.w, r.h - foot), |u, r| {
    let mut c = Col::new(r);
    let at = c.take(u.area_height(Field::NoteText, r.w));
    u.area(Field::NoteText, at, "Write a note");
    let at = c.take(ROW);
    u.field(Field::NoteFile, at, "File name, or leave empty for today", Some('\u{E8A5}'));
    if !a.luna.note_tags.is_empty() {
      section(u, &mut c, "Tags");
      let mut x = r.x;
      let mut line = c.take(BUTTON);
      for (i, t) in a.luna.note_tags.iter().take(24).enumerate() {
        let on = a.saved.drafts.tags.contains(t);
        let s = words(t).kind(if on { Kind::Main } else { Kind::Soft });
        let w = u.button_width(&s).min(r.w);
        if x + w > r.r() {
          x = r.x;
          line = c.take(BUTTON);
        }
        u.button(&format!("tag{i}"), rect(x, line.y, w, BUTTON), s, Act::NoteTag(t.clone()));
        x += w + S8;
      }
    }
    section(u, &mut c, "Attachments");
    for (i, f) in a.saved.drafts.files.iter().enumerate() {
      let at = c.take(ROW);
      row(u, a, &format!("f{i}"), at.before(BUTTON + S8), Front::Picture(&format!("file:{f}"), '\u{E8A5}'), &file_name(f), "", Act::None);
      u.button(&format!("fx{i}"), rect(at.r() - BUTTON, at.y + 4.0, BUTTON, BUTTON), b('\u{E711}', "Remove"), Act::NoteDetach(i));
    }
    let at = c.take(64.0);
    u.card(at);
    u.text("Drop files here to attach them", at, BODY.mid(), u.t.soft);
    u.hit("attach", at, Act::NoteAttach, Role::Still, "Drop files here to attach them");
    c.used()
  });
  let ready = !a.text(Field::NoteText).trim().is_empty() || !a.saved.drafts.files.is_empty();
  u.line_of_buttons("save", rect(r.x, r.b() - BUTTON, r.w, BUTTON), true, vec![(words("Save").kind(Kind::Main).when(ready), Act::NoteSave)]);
  u.full("list") + foot
}
