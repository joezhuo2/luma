use std::sync::mpsc;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::webview::{NewWindowResponse, WebviewBuilder};
use tauri::{AppHandle, Emitter, EventTarget, LogicalPosition, LogicalSize, Manager, Runtime, Webview, WebviewUrl};

use super::{data_dir, parse_home, same_site, PortalState, BACKGROUND, BROWSER_ARGS, MAIN, PARKED_OFFSET};

const MAX_WAIT: Duration = Duration::from_secs(250);
const EVERY: Duration = Duration::from_secs(1);
const MAX_JSON: usize = 16 * 1024 * 1024;
const MAX_POSTS: usize = 5000;
const MAX_TEXT: usize = 30_000;
const MAX_NAME: usize = 400;
const SIGNED_OUT: &str = "signed-out";

const READING: &str = "reading";
const PROGRESS_EVENT: &str = "posts-progress";

const RESULT: &str = "(() => { const r = window.__lunaRead; return r ? { state: r.state, posts: r.state === 'reading' ? [] : r.posts, found: r.found } : null; })()";

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct ReadPost {
  id: String,
  text: String,
  views: Option<u64>,
  likes: Option<u64>,
  comments: Option<u64>,
  #[serde(default)]
  to: Option<String>,
  #[serde(default)]
  parent: Option<String>,
  #[serde(default)]
  from: Option<String>,
  #[serde(default)]
  answered: bool,
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct ReadPage {
  state: String,
  posts: Vec<ReadPost>,
  #[serde(default)]
  found: u32,
}

#[derive(Serialize, Clone)]
struct Progress {
  platform: String,
  what: String,
  found: u32,
}

fn source(platform: &str, what: &str) -> Result<(&'static str, String), String> {
  let (url, script) = match (platform, what) {
    ("x", "posts" | "comments" | "replies") => ("https://x.com/home", include_str!("read_x.js")),
    ("linkedin", "posts" | "replies") => ("https://www.linkedin.com/in/me/recent-activity/all/", include_str!("read_linkedin.js")),
    ("linkedin", "comments") => ("https://www.linkedin.com/in/me/recent-activity/comments/", include_str!("read_linkedin.js")),
    _ => return Err(format!("Luna cannot read {what:?} from {platform:?}")),
  };
  Ok((url, format!("window.__lunaWant = \"{what}\";\n{script}")))
}

fn is_parent(s: &str) -> bool {
  s.split_once(':').is_some_and(|(kind, id)| matches!(kind, "activity" | "ugcPost" | "status") && (10..=24).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit()))
}

/// The page is remote, so nothing it returns is trusted.
fn page_from(json: &str) -> Option<ReadPage> {
  if json.len() > MAX_JSON {
    return None;
  }
  let mut page: ReadPage = serde_json::from_str::<Option<ReadPage>>(json).ok()??;
  page.posts.retain(|p| (10..=24).contains(&p.id.len()) && p.id.bytes().all(|b| b.is_ascii_digit()) && p.text.len() <= MAX_TEXT);
  page.posts.truncate(MAX_POSTS);
  for p in &mut page.posts {
    p.to = p.to.take().filter(|t| t.len() <= MAX_NAME);
    p.from = p.from.take().filter(|t| t.len() <= MAX_NAME);
    p.parent = p.parent.take().filter(|t| is_parent(t));
  }
  Some(page)
}

fn wait<R: Runtime>(webview: &Webview<R>, tell: impl Fn(u32)) -> Result<ReadPage, String> {
  let end = Instant::now() + MAX_WAIT;
  let mut told = 0;
  while Instant::now() < end {
    std::thread::sleep(EVERY);
    let (tx, rx) = mpsc::channel();
    webview.eval_with_callback(RESULT, move |json| drop(tx.send(json))).map_err(|e| e.to_string())?;
    if let Some(page) = rx.recv_timeout(EVERY * 5).ok().and_then(|json| page_from(&json)) {
      if page.state != READING {
        return Ok(page);
      }
      if page.found != told {
        told = page.found;
        tell(told);
      }
    }
  }
  Err("The page took too long to load. Try again.".into())
}

/// Opens the user's own posts page beside the window, signed in through the
/// Portal app of the same id, reads it and closes it again.
#[tauri::command]
pub async fn posts_read<R: Runtime>(app: AppHandle<R>, state: tauri::State<'_, PortalState>, platform: String, what: String) -> Result<ReadPage, String> {
  let (url, script) = source(&platform, &what)?;
  let dir = data_dir(&app, &platform)?;
  if !dir.is_dir() {
    return Ok(ReadPage { state: SIGNED_OUT.into(), posts: vec![], found: 0 });
  }
  let label = format!("reader-{platform}-{what}");
  let home = parse_home(url)?;
  let site = home.clone();
  let webview = {
    let _guard = state.create.lock().unwrap();
    if app.get_webview(&label).is_some() {
      return Err("Your posts are already being read".into());
    }
    let window = app.get_window(MAIN).ok_or("The main window is not available")?;
    let builder = WebviewBuilder::new(&label, WebviewUrl::External(home))
      .data_directory(dir)
      .additional_browser_args(BROWSER_ARGS)
      .background_color(BACKGROUND)
      .initialization_script(script)
      .on_navigation(move |to| same_site(&site, to))
      .on_new_window(|_, _| NewWindowResponse::Deny);
    window.add_child(builder, LogicalPosition::new(PARKED_OFFSET, 0.0), LogicalSize::new(1280.0, 1600.0)).map_err(|e| e.to_string())?
  };
  let page = webview.clone();
  let teller = app.clone();
  let from = platform.clone();
  let tell = move |found| drop(teller.emit_to(EventTarget::webview(MAIN), PROGRESS_EVENT, Progress { platform: from.clone(), what: what.clone(), found }));
  let read = tauri::async_runtime::spawn_blocking(move || wait(&page, tell)).await.map_err(|e| e.to_string());
  if let Err(err) = webview.close() {
    log::warn!("[posts] could not close the {platform} page: {err}");
  }
  read?
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn only_the_two_known_sites_are_read() {
    for name in ["x", "linkedin"] {
      assert!(parse_home(source(name, "posts").unwrap().0).is_ok());
      assert!(source(name, "comments").unwrap().1.starts_with("window.__lunaWant = \"comments\";"));
      assert!(source(name, "replies").is_ok_and(|(url, _)| parse_home(url).is_ok()));
    }
    assert!(source("../x", "posts").is_err() && source("x", "\";alert(1)").is_err());
  }

  #[test]
  fn what_the_page_returns_is_checked() {
    assert_eq!(page_from("null"), None);
    assert_eq!(page_from("{\"state\":1}"), None);
    let long = "a".repeat(MAX_TEXT + 1);
    let json = format!(
      "{{\"state\":\"done\",\"posts\":[{{\"id\":\"1870000000000000000\",\"text\":\"Hi\",\"views\":12,\"likes\":null,\"comments\":0}},{{\"id\":\"../../etc/pw\",\"text\":\"\",\"views\":null,\"likes\":null,\"comments\":null}},{{\"id\":\"1870000000000000001\",\"text\":\"{long}\",\"views\":null,\"likes\":null,\"comments\":null}}]}}"
    );
    let page = page_from(&json).unwrap();
    assert_eq!((page.state.as_str(), page.posts.len(), page.posts[0].views), ("done", 1, Some(12)));
    assert!(is_parent("status:2000000000000000000") && is_parent("activity:7400000000000000000") && !is_parent("activity:1/..") && !is_parent("share:7400000000000000000"));
  }
}
