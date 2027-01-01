use crate::act::Act;
use crate::sys::apps::App as Installed;
use crate::sys::find::Found;
use crate::sys::settings::Setting;
use crate::{data::Page, sums};
use serde_json::json;
use std::collections::HashMap;

#[derive(Clone, Debug, PartialEq)]
pub struct Hit {
  pub title: String,
  pub detail: String,
  pub picture: Option<String>,
  pub icon: char,
  pub act: Act,
  pub app: Option<String>,
}

pub const SETTINGS: [(&str, &str); 48] = [
  ("Display", "display"), ("Night light", "nightlight"), ("Sound", "sound"), ("Notifications", "notifications"), ("Focus", "quiethours"),
  ("Power and battery", "powersleep"), ("Storage", "storagesense"), ("Multitasking", "multitasking"), ("Clipboard", "clipboard"), ("Remote Desktop", "remotedesktop"),
  ("About this PC", "about"), ("Bluetooth and devices", "bluetooth"), ("Printers and scanners", "printers"), ("Mouse", "mousetouchpad"), ("Touchpad", "devices-touchpad"),
  ("Pen and Windows Ink", "pen"), ("Autoplay", "autoplay"), ("USB", "usb"), ("Network and internet", "network-status"), ("Wi-Fi", "network-wifi"),
  ("Ethernet", "network-ethernet"), ("VPN", "network-vpn"), ("Mobile hotspot", "network-mobilehotspot"), ("Airplane mode", "network-airplanemode"), ("Proxy", "network-proxy"),
  ("Background", "personalization-background"), ("Colours", "personalization-colors"), ("Themes", "themes"), ("Lock screen", "lockscreen"), ("Fonts", "fonts"),
  ("Installed apps", "appsfeatures"), ("Default apps", "defaultapps"), ("Startup apps", "startupapps"), ("Optional features", "optionalfeatures"), ("Your account", "yourinfo"),
  ("Sign-in options", "signinoptions"), ("Date and time", "dateandtime"), ("Language and region", "regionlanguage"), ("Typing", "typing"), ("Game Mode", "gaming-gamemode"),
  ("Text size", "easeofaccess-display"), ("Magnifier", "easeofaccess-magnifier"), ("Contrast themes", "easeofaccess-highcontrast"), ("Narrator", "easeofaccess-narrator"), ("Windows Update", "windowsupdate"),
  ("Recovery", "recovery"), ("Camera privacy", "privacy-webcam"), ("Microphone privacy", "privacy-microphone"),
];

pub fn score(name: &str, find: &str) -> i32 {
  let (name, find) = (name.to_lowercase(), find.trim().to_lowercase());
  if find.is_empty() {
    return 1;
  }
  if name == find {
    return 1000;
  }
  if name.starts_with(&find) {
    return 800 - name.len().min(100) as i32;
  }
  let words: Vec<&str> = name.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect();
  if words.iter().any(|w| w.starts_with(&find)) {
    return 600 - name.len().min(100) as i32;
  }
  let first: String = words.iter().filter_map(|w| w.chars().next()).collect();
  if find.chars().count() > 1 && first.starts_with(&find) {
    return 500;
  }
  if name.contains(&find) {
    return 400 - name.len().min(100) as i32;
  }
  let parts: Vec<&str> = find.split_whitespace().collect();
  if parts.len() > 1 && parts.iter().all(|p| words.iter().any(|w| w.starts_with(p))) {
    return 350;
  }
  let mut rest = name.chars();
  if find.chars().count() > 2 && words.iter().any(|w| w.starts_with(find.chars().next().unwrap_or(' '))) && find.chars().all(|c| c == ' ' || rest.any(|n| n == c)) {
    return 100 - name.len().min(90) as i32;
  }
  0
}

fn plain(title: impl Into<String>, detail: impl Into<String>, icon: char, act: Act) -> Hit {
  Hit { title: title.into(), detail: detail.into(), picture: None, icon, act, app: None }
}

pub fn encoded(s: &str) -> String {
  s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

const LINKS: [(&str, &str, &str, &str); 13] = [
  ("gh", "GitHub", "https://github.com", "https://github.com/search?type=repositories&q="),
  ("yt", "YouTube", "https://www.youtube.com", "https://www.youtube.com/results?search_query="),
  ("g", "Google", "https://www.google.com", "https://www.google.com/search?q="),
  ("maps", "Google Maps", "https://www.google.com/maps", "https://www.google.com/maps/search/?api=1&query="),
  ("wiki", "Wikipedia", "https://en.wikipedia.org", "https://en.wikipedia.org/w/index.php?search="),
  ("r", "Reddit", "https://www.reddit.com", "https://www.reddit.com/search/?q="),
  ("x", "X", "https://x.com", "https://x.com/search?q="),
  ("li", "LinkedIn", "https://www.linkedin.com", "https://www.linkedin.com/search/results/all/?keywords="),
  ("npm", "npm", "https://www.npmjs.com", "https://www.npmjs.com/search?q="),
  ("crates", "crates.io", "https://crates.io", "https://crates.io/search?q="),
  ("mdn", "MDN", "https://developer.mozilla.org", "https://developer.mozilla.org/en-US/search?q="),
  ("amazon", "Amazon", "https://www.amazon.ca", "https://www.amazon.ca/s?k="),
  ("translate", "Google Translate", "https://translate.google.com", "https://translate.google.com/?sl=auto&op=translate&text="),
];

fn repo_named(find: &str, repos: &[String]) -> Option<String> {
  let part = |s: &str| !s.is_empty() && s.contains(|c: char| c != '.') && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
  match find.split_once('/') {
    Some((owner, name)) => (part(owner) && part(name)).then(|| find.into()),
    None => repos.iter().find(|r| r.rsplit('/').next().is_some_and(|n| n.eq_ignore_ascii_case(find))).cloned(),
  }
}

fn link(text: &str, repos: &[String]) -> Option<(i32, Hit)> {
  let (word, find) = text.split_once(' ').map_or((text, ""), |(w, f)| (w, f.trim()));
  let (word, name, home, search) = LINKS.into_iter().find(|l| l.0.eq_ignore_ascii_case(word))?;
  if find.is_empty() {
    return Some((if word.len() > 1 { 1000 } else { 700 }, plain(name, "Open website", '\u{E774}', Act::Url(home.into()))));
  }
  if let Some(repo) = repo_named(find, repos).filter(|_| word == "gh") {
    let url = format!("{home}/{repo}");
    return Some((2500, plain(repo, "Open on GitHub", '\u{E774}', Act::Url(url))));
  }
  Some((2500, plain(find, format!("Search {name}"), '\u{E721}', Act::Url(format!("{search}{}", encoded(find))))))
}

fn command(text: &str, luna: bool) -> Option<Hit> {
  let (word, rest) = text.split_once(' ').unwrap_or((text, ""));
  let rest = rest.trim();
  Some(match word.to_lowercase().as_str() {
    _ if text.starts_with('>') && text.len() > 1 => plain(text[1..].trim(), "Run command", '\u{E756}', Act::Run(text[1..].trim().into())),
    "note" if luna && !rest.is_empty() => plain(rest, "Write a note", '\u{E70B}', Act::Luna(json!({ "type": "note", "file": "", "tags": [], "text": rest }))),
    "task" | "todo" if luna && !rest.is_empty() => plain(rest, "Add to Luna", '\u{E73A}', Act::Luna(json!({ "type": "quick-add", "text": rest }))),
    "timer" if luna => {
      let minutes: i64 = rest.trim_end_matches(|c: char| c.is_alphabetic()).trim().parse().ok().filter(|m| (1..=600).contains(m))?;
      plain(format!("{minutes} minute timer"), "Start a focus timer", '\u{E916}', Act::Many(vec![Act::Luna(json!({ "type": "pomodoro-duration", "seconds": minutes * 60 })), Act::Luna(json!({ "type": "pomodoro", "op": "start" }))]))
    }
    _ if text.len() > 4 && "copy text".starts_with(&text.to_lowercase()) => plain("Copy text from the screen", "Drag over the text to copy", '\u{E8C8}', Act::CopyScreen),
    _ if text.len() > 3 && "screenshot".starts_with(&text.to_lowercase()) => plain("Screenshot", "Take a picture of an area, a window or the screen", '\u{E722}', Act::Capture),
    _ if text.len() > 3 && "record screen".starts_with(&text.to_lowercase()) => plain("Record screen", "Record an area, a window or the screen", '\u{E7C8}', Act::Record),
    "lock" => plain("Lock", "Lock this PC", '\u{E72E}', Act::Page("lock")),
    "sleep" => plain("Sleep", "Put this PC to sleep", '\u{E708}', Act::Page("sleep")),
    "restart" => plain("Restart", "Restart this PC", '\u{E777}', Act::Page("restart")),
    "shutdown" => plain("Shut down", "Turn this PC off", '\u{E7E8}', Act::Page("shutdown")),
    _ => return None,
  })
}

pub struct Shelf<'a> {
  pub apps: &'a [Installed],
  pub games: &'a [Installed],
  pub used: &'a HashMap<String, u32>,
  pub files: &'a [Found],
  pub settings: &'a [Setting],
  pub pages: &'a [Page],
  pub repos: &'a [String],
  pub luna: bool,
}

pub fn app_hit(a: &Installed, detail: &str) -> Hit {
  let steam = a.id.starts_with("steam:");
  Hit { title: a.name.clone(), detail: detail.into(), picture: (!steam).then(|| format!("app:{}", a.id)), icon: if steam { '\u{E7FC}' } else { '\u{E71D}' }, act: if steam { Act::Url(a.id.clone()) } else { Act::App(a.id.clone()) }, app: (!steam).then(|| a.id.clone()) }
}

pub fn look(find: &str, s: &Shelf) -> Vec<Hit> {
  let find = find.trim();
  if find.is_empty() {
    return vec![];
  }
  let mut out: Vec<(i32, Hit)> = vec![];
  if let Some(a) = sums::work_out(find) {
    out.push((3000, plain(a.clone(), "Copy the answer", '\u{E8EF}', Act::CopyText(a))));
  }
  if let Some(c) = command(find, s.luna) {
    out.push((2500, c));
  }
  out.extend(link(find, s.repos));
  let used = |id: &str| s.used.get(id).copied().unwrap_or(0).min(60) as i32 * 3;
  for (list, kind) in [(s.apps, "App"), (s.games, "Steam game")] {
    out.extend(list.iter().filter_map(|a| Some(score(&a.name, find)).filter(|n| *n > 0).map(|n| (n + 60 + used(&a.id), app_hit(a, kind)))));
  }
  out.extend(SETTINGS.iter().filter_map(|(name, page)| Some(score(name, find)).filter(|n| *n > 100).map(|n| (n - 40, plain(*name, "Windows settings", '\u{E713}', Act::Url(format!("ms-settings:{page}")))))));
  let low = find.to_lowercase();
  out.extend(s.settings.iter().filter(|x| !SETTINGS.iter().any(|k| k.0.eq_ignore_ascii_case(&x.name))).filter_map(|x| {
    let n = match score(&x.name, find) {
      n if n > 100 => n - 50,
      _ if low.chars().count() > 2 && low.split_whitespace().all(|w| x.words.contains(&format!(" {w}")) || x.name.to_lowercase().split(' ').any(|p| p.starts_with(w))) => 200,
      _ => return None,
    };
    Some((n, plain(x.name.clone(), if matches!(x.act, Act::Run(_)) { "Control Panel" } else { "Windows settings" }, '\u{E713}', x.act.clone())))
  }));
  if s.luna {
    out.extend(s.pages.iter().filter_map(|p| {
      let n = score(&p.name, find);
      let (icon, what) = match p.kind.as_str() {
        "task" => ('\u{E73A}', "Task"),
        "note" => ('\u{E70B}', "Note"),
        _ => ('\u{E735}', "Luna"),
      };
      (n > 100).then(|| (n - 20, plain(p.name.clone(), what, icon, Act::Luna(json!({ "type": "open", "kind": p.kind, "id": p.id })))))
    }));
  }
  out.sort_by_key(|h| -h.0);
  let mut out: Vec<Hit> = out.into_iter().map(|h| h.1).take(14).collect();
  out.extend(s.files.iter().map(|f| Hit {
    title: f.name.clone(),
    detail: std::path::Path::new(&f.path).parent().map(|p| if f.inside { format!("In the text, {}", p.display()) } else { p.display().to_string() }).unwrap_or_default(),
    picture: Some(format!("file:{}", f.path)),
    icon: '\u{E8A5}',
    act: Act::Url(f.path.clone()),
    app: None,
  }));
  let address = !find.contains(' ') && find.split_once('.').is_some_and(|(a, b)| !a.is_empty() && b.len() > 1 && b.chars().next().is_some_and(|c| c.is_ascii_alphabetic())) && !find.contains('\\');
  if address {
    let url = if find.contains("://") { find.into() } else { format!("https://{find}") };
    if url.starts_with("http://") || url.starts_with("https://") {
      out.push(plain(find, "Open website", '\u{E774}', Act::Url(url)));
    }
  }
  out.push(plain(format!("Search the web for “{find}”"), "", '\u{E721}', Act::Url(format!("https://www.google.com/search?q={}", encoded(find)))));
  out
}

#[cfg(test)]
mod tests {
  use super::*;

  fn app(id: &str, name: &str) -> Installed {
    Installed { id: id.into(), name: name.into() }
  }

  fn setting(name: &str, words: &str) -> Setting {
    Setting { name: name.into(), words: words.into(), act: Act::Run("x".into()) }
  }

  fn first(find: &str) -> Hit {
    let apps = [app("code", "Visual Studio Code"), app("vs", "Visual Studio 2026"), app("calc", "Calculator"), app("nova", "Nova"), app("maps", "Maps"), app("git", "Git Bash")];
    let repos = ["me/luna", "me/Site.io"].map(String::from);
    let games = [app("steam://rungameid/620", "Portal 2")];
    let used = HashMap::from([("code".to_string(), 40)]);
    look(find, &Shelf { apps: &apps, games: &games, used: &used, files: &[], settings: &[setting("Desktop icon settings", " show hide recycle bin"), setting("Edit the system environment variables", " path")], pages: &[], repos: &repos, luna: true }).remove(0)
  }

  #[test]
  fn the_likeliest_answer_comes_first() {
    assert_eq!(first("visual").title, "Visual Studio Code");
    assert_eq!(first("vsc").title, "Visual Studio Code");
    assert_eq!(first("nov").act, Act::App("nova".into()));
    assert_eq!(first("portal").act, Act::Url("steam://rungameid/620".into()));
    assert_eq!(first("wi-fi").act, Act::Url("ms-settings:network-wifi".into()));
    for (find, name) in [("desktop icon", "Desktop icon settings"), ("recycle bin", "Desktop icon settings"), ("environment var", "Edit the system environment variables")] {
      assert_eq!(first(find).title, name);
    }
    assert_eq!(first("12*12").title, "144");
    assert_eq!(first("timer 25").title, "25 minute timer");
    assert_eq!((first("Copy text").act, first("copy te").act), (Act::CopyScreen, Act::CopyScreen));
    assert_eq!(first(">ping 1.1.1.1").act, Act::Run("ping 1.1.1.1".into()));
  }

  #[test]
  fn short_words_open_the_right_page() {
    for (find, url) in [
      ("gh luna", "https://github.com/me/luna"),
      ("GH SITE.IO", "https://github.com/me/Site.io"),
      ("gh rust-lang/rust", "https://github.com/rust-lang/rust"),
      ("gh luna fork", "https://github.com/search?type=repositories&q=luna%20fork"),
      ("gh ../x", "https://github.com/search?type=repositories&q=..%2Fx"),
      ("gh a/b/c", "https://github.com/search?type=repositories&q=a%2Fb%2Fc"),
      ("gh", "https://github.com"),
      ("yt lofi & jazz", "https://www.youtube.com/results?search_query=lofi%20%26%20jazz"),
      ("yt luna", "https://www.youtube.com/results?search_query=luna"),
      ("maps caf\u{e9}", "https://www.google.com/maps/search/?api=1&query=caf%C3%A9"),
    ] {
      assert_eq!(first(find).act, Act::Url(url.into()), "{find}");
    }
    assert_eq!((first("gh luna").title.as_str(), first("yt lofi").detail.as_str()), ("me/luna", "Search YouTube"));
    assert_eq!((first("maps").title.as_str(), first("g").title.as_str()), ("Maps", "Git Bash"));
    assert!(link("ghost", &[]).is_none() && link("gh", &[]).is_some());
    assert!(LINKS.iter().all(|l| l.2.starts_with("https://") && l.3.starts_with(l.2)));
  }

  #[test]
  fn anything_else_can_be_searched_or_opened() {
    assert_eq!(first("zzqq & más").act, Act::Url("https://www.google.com/search?q=zzqq%20%26%20m%C3%A1s".into()));
    assert_eq!(first("github.com/x").act, Act::Url("https://github.com/x".into()));
    assert_eq!(score("Nova", "zz"), 0);
  }
}
