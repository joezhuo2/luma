use super::*;
use crate::act::{Field, Tile};
use crate::app::volume_icon;

fn tile(u: &mut Ui, k: &str, r: Rect, icon: char, name: &str, more: &str, on: bool, act: Act) {
  let p = u.spring(&format!("{k}~on"), on as u8 as f32, crate::anim::QUICK).clamp(0.0, 1.0);
  u.c.fill(r, ROUND, u.t.tile.toward(u.t.accent, p));
  u.feel(k, r, ROUND, true);
  let ink = if on { u.t.on_accent } else { u.t.text };
  u.icon(icon, rect(r.x + S12, r.y, 20.0, r.h), 16.0, ink);
  let side = r.after(S12 + 20.0 + S12).before(if k == "wifi" && on { BUTTON + S8 } else { S8 });
  let top = r.y + r.h / 2.0;
  if more.is_empty() {
    u.text(name, side, STRONG, ink);
  } else {
    u.text(name, rect(side.x, top - 18.0, side.w, 18.0), STRONG, ink);
    u.text(more, rect(side.x, top + 1.0, side.w, 16.0), SMALL, ink.fade(0.8));
  }
  u.hit(k, r, act, Role::Toggle(on), name);
}

fn more_of(u: &mut Ui, r: Rect, open: bool) {
  let at = r.right(BUTTON + S4).before(S4).pad2(0.0, S12);
  u.feel("more", at, ROUND, true);
  let p = u.spring("more~p", open as u8 as f32, crate::anim::QUICK).clamp(0.0, 1.0);
  u.icon('\u{E70D}', at, 12.0, u.t.on_accent.fade(1.0 - p));
  u.icon('\u{E70E}', at, 12.0, u.t.on_accent.fade(p));
  u.hit("more", at, Act::Networks, Role::Toggle(open), if open { "Hide networks" } else { "Show networks" }).tip = true;
}

fn about(u: &mut Ui, a: &App, c: &mut Col, w: &crate::sys::net::Wifi) {
  let n = &a.net;
  let k = format!("net{}", w.ssid);
  let joining = n.joining == w.ssid;
  let mut facts = vec![("Security", w.lock.name().to_string()), ("Signal", format!("{}%", w.signal))];
  if !w.bands.is_empty() {
    facts.push(("Band", w.bands.clone()));
  }
  if w.current && n.speed > 0 {
    facts.push(("Speed", format!("{} Mbps", n.speed)));
  }
  if w.current && !n.address.is_empty() {
    facts.push(("IP address", n.address.clone()));
  }
  for (name, value) in facts {
    let at = c.take(16.0).pad2(S12, 0.0);
    u.text(name, at.left(88.0), SMALL, u.t.soft);
    u.text(&value, at.after(96.0), SMALL.end(), u.t.text);
  }
  if n.refused == w.ssid {
    paragraph(u, c, if w.lock.password() { "That did not work. Check the password and try again." } else { "That did not work. Try again closer to the router." }, 2, u.t.bad);
  }
  if w.lock.password() {
    let at = c.take(ROW);
    let go = words(if joining { "Connecting" } else if w.known { "Change" } else { "Connect" }).kind(Kind::Main).when(!joining && !a.text(Field::WifiKey).is_empty());
    let wide = u.button_width(&go);
    u.field(Field::WifiKey, at.before(wide + S8), if w.known { "New password" } else { "Wi-Fi password" }, Some('\u{E72E}'));
    u.button(&format!("{k}/join"), rect(at.r() - wide, at.y + (at.h - BUTTON) / 2.0, wide, BUTTON), go, Act::WifiJoin(w.ssid.clone()));
  }
  let mut last = vec![];
  if w.known {
    last.push((words("Forget").kind(Kind::Plain), Act::WifiForget(w.ssid.clone())));
  } else if !w.lock.password() && !w.lock.free() {
    last.push((words("Sign in from Windows settings"), Act::Url("ms-settings:network-wifi".into())));
  }
  if !last.is_empty() {
    let at = c.take(BUTTON);
    u.line_of_buttons(&format!("{k}/last"), at, true, last);
  }
}

pub fn draw(u: &mut Ui, a: &App, r: Rect) -> f32 {
  let r = r.pad(PAD);
  u.scroll("list", r, |u, r| {
    let mut c = Col::new(r);
    let n = &a.net;
    let mut tiles: Vec<(&str, char, String, String, bool, Act)> = vec![];
    if let Some(on) = n.wifi {
      let more = if !on { "Off".into() } else if n.ssid.is_empty() { "Not connected".into() } else { n.ssid.clone() };
      tiles.push(("wifi", '\u{E701}', "Wi-Fi".into(), more, on, Act::Tile(Tile::Wifi)));
    }
    if let Some(on) = n.bluetooth {
      let more = if !on { "Off".into() } else { n.devices.first().cloned().unwrap_or("On".into()) };
      tiles.push(("bt", '\u{E702}', "Bluetooth".into(), more, on, Act::Tile(Tile::Bluetooth)));
    }
    if let Some(p) = a.light.power {
      tiles.push(("power", '\u{E945}', "Power mode".into(), p.name().into(), p == crate::sys::light::Power::Fast, Act::Tile(Tile::Power)));
    }
    if let Some(m) = a.sound.mic_muted {
      tiles.push(("mic", if m { '\u{F781}' } else { '\u{E720}' }, "Microphone".into(), if m { "Muted" } else { "On" }.into(), !m, Act::Tile(Tile::MicMute)));
    }
    tiles.push(("night", '\u{E793}', "Night light".into(), "Opens settings".into(), false, Act::Tile(Tile::NightLight)));
    tiles.push(("colour", '\u{EF3C}', "Pick a colour".into(), String::new(), false, Act::Tile(Tile::Colour)));
    tiles.push(("private", '\u{ED1A}', "Privacy mode".into(), "Hides money and mail".into(), a.cfg.private, Act::Toggle("private")));
    for line in tiles.chunks(2) {
      let at = c.take(TALL_ROW);
      for (cell, (k, icon, name, more, on, act)) in at.columns(2, S8).iter().zip(line) {
        tile(u, k, *cell, *icon, name, more, *on, act.clone());
        if *k == "wifi" && *on {
          more_of(u, *cell, a.networks);
        }
      }
    }
    fold(u, &mut c, "networks", a.networks && n.wifi == Some(true), |u, c| {
      section(u, c, "Networks");
      if n.networks.is_empty() {
        paragraph(u, c, "No networks in range yet.", 1, u.t.soft);
      }
      for w in n.networks.iter().take(8) {
        let at = c.take(ROW);
        let k = format!("net{}", w.ssid);
        let icon = match w.signal {
          0..=25 => '\u{E872}',
          26..=50 => '\u{E873}',
          51..=75 => '\u{E874}',
          _ => '\u{E701}',
        };
        let joining = n.joining == w.ssid;
        let more = if joining { "Connecting" } else if n.refused == w.ssid { "Could not connect" } else if w.current { "Connected" } else if w.known { "Saved" } else if w.lock.free() { "Open" } else { "" };
        let open = a.saved.reveal.as_ref() == Some(&w.ssid);
        let quick = if w.current { Some((words("Disconnect"), Act::WifiLeave)) } else if w.known && !joining { Some((words("Connect"), Act::WifiUse(w.ssid.clone()))) } else { None };
        let folds = w.known || w.current || !w.lock.free();
        let turn = if folds { 28.0 } else { 0.0 };
        let tail = turn + quick.as_ref().map_or(0.0, |(s, _)| u.button_width(s) + S8);
        row_to(u, a, &k, at, tail, Front::Icon(icon, u.t.text), &w.ssid, more, Act::Wifi(w.ssid.clone()));
        if folds {
          let p = u.spring(&format!("{k}~turn"), open as u8 as f32, crate::anim::QUICK).clamp(0.0, 1.0);
          u.icon('\u{E70D}', at.right(turn), 11.0, u.t.soft.fade(1.0 - p));
          u.icon('\u{E70E}', at.right(turn), 11.0, u.t.soft.fade(p));
        }
        if let Some(b) = quick {
          u.line_of_buttons(&format!("{k}/use"), at.before(turn), true, vec![b]);
        }
        fold(u, c, &format!("{k}/more"), open, |u, c| about(u, a, c, w));
      }
    });
    if !a.sound.outputs.is_empty() {
      section(u, &mut c, "Sound");
      let at = c.take(ROW);
      let icon = volume_icon(a.sound.volume, a.sound.muted);
      u.button("mute", rect(at.x, at.y + 4.0, BUTTON, BUTTON), b(icon, if a.sound.muted { "Unmute" } else { "Mute" }), Act::Tile(Tile::Mute));
      u.slider("volume", at.after(BUTTON + S12).before(48.0), a.sound.volume, "Volume", Slide::Volume);
      u.text(&format!("{:.0}%", a.sound.volume * 100.0), at, SMALL.end(), u.t.soft);
      if a.sound.outputs.len() > 1 {
        for (i, o) in a.sound.outputs.iter().enumerate() {
          let at = c.take(ROW);
          row(u, a, &format!("out{i}"), at, Front::Icon(if o.current { '\u{ECCB}' } else { '\u{ECCA}' }, if o.current { u.t.text } else { u.t.soft }), &o.name, "", Act::Output(o.id.clone()));
        }
      }
      for x in &a.sound.apps {
        let at = c.take(TALL_ROW);
        let icon = rect(at.x + 2.0, at.y + 14.0, 28.0, 28.0);
        if x.exe.is_empty() { u.icon('\u{E767}', icon, 14.0, u.t.soft) } else { u.picture_or(a.picture(&format!("app:{}", x.exe)), icon, 4.0, '\u{E767}') }
        let name = if x.exe.is_empty() { "System sounds".into() } else { a.name_of(&x.exe) };
        let side = at.after(BUTTON + S12);
        u.text(&name, rect(side.x, at.y + S4, side.w, 20.0), BODY, u.t.text);
        let line = rect(side.x, at.y + 24.0, side.w, 28.0);
        u.slider(&format!("app{}", x.pid), line.before(48.0), x.volume, &name, Slide::AppVolume(x.pid));
        u.text(&if x.muted { "Muted".into() } else { format!("{:.0}%", x.volume * 100.0) }, line, SMALL.end(), u.t.soft);
      }
    }
    if !a.light.screens.is_empty() {
      section(u, &mut c, "Brightness");
      for (i, (name, v)) in a.light.screens.iter().enumerate() {
        let at = c.take(ROW);
        u.icon('\u{E706}', at.left(BUTTON), 15.0, u.t.soft);
        u.slider(&format!("light{i}"), at.after(BUTTON + S12).before(48.0), *v, name, Slide::Brightness(i));
        u.text(&format!("{:.0}%", v * 100.0), at, SMALL.end(), u.t.soft);
      }
    }
    c.used()
  });
  u.full("list") + PAD * 2.0
}
