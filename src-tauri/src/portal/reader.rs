use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use serde::{de::DeserializeOwned, Deserialize, Serialize};
use tauri::webview::{NewWindowResponse, WebviewBuilder};
use tauri::{AppHandle, Emitter, EventTarget, LogicalPosition, LogicalSize, Manager, Runtime, Url, Webview, WebviewUrl};

use super::links::{check_id, parse_home, same_site};
use super::{data_dir, PortalState, BACKGROUND, BROWSER_ARGS, MAIN, PARKED_OFFSET};

const MAX_WAIT: Duration = Duration::from_secs(250);
const EVERY: Duration = Duration::from_secs(1);
const MAX_JSON: usize = 16 * 1024 * 1024;
const MAX_POSTS: usize = 5000;
const MAX_TEXT: usize = 30_000;
const MAX_COVER: usize = 200_000;
const MAX_NAME: usize = 400;
const MAX_FRAMES: usize = 2 * 1024 * 1024;
const MAX_SOUND: usize = 8 * 1024 * 1024;
const SIGNED_OUT: &str = "signed-out";

const READING: &str = "reading";
const PROGRESS_EVENT: &str = "posts-progress";

const MAX_LINES: usize = 500;
const MAX_LINK: usize = 2000;
const INSTAGRAM: &str = "instagram";
const MAX_SAID: usize = 500;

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

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct SaidOnReel {
  id: String,
  from: String,
  text: String,
  at: u64,
  answered: bool,
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct ReadReel {
  id: String,
  code: String,
  #[serde(default)]
  post: Option<bool>,
  #[serde(default)]
  cover: Option<String>,
  views: Option<u64>,
  likes: Option<u64>,
  comments: Option<u64>,
  #[serde(default)]
  text: Option<String>,
  #[serde(default)]
  seconds: Option<f64>,
  #[serde(default)]
  location: Option<String>,
  #[serde(default)]
  with: Vec<String>,
  #[serde(default)]
  ai: Option<bool>,
  #[serde(default)]
  said: Option<Vec<SaidOnReel>>,
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct ReadReels {
  state: String,
  posts: Vec<ReadReel>,
  #[serde(default)]
  found: u32,
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct Film {
  code: String,
  seconds: f64,
  frames: String,
  #[serde(default)]
  sound: Option<String>,
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct ReadFilm {
  state: String,
  posts: Vec<Film>,
  #[serde(default)]
  found: u32,
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct CartLine {
  name: String,
  #[serde(default)]
  url: Option<String>,
  #[serde(default)]
  image: Option<String>,
  #[serde(default)]
  price: Option<f64>,
  #[serde(default)]
  currency: Option<String>,
  quantity: u32,
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct ReadCart {
  state: String,
  posts: Vec<CartLine>,
  #[serde(default)]
  found: u32,
}

trait Read: DeserializeOwned + Send + 'static {
  fn state(&self) -> &str;
  fn found(&self) -> u32;
  fn checked(self) -> Self;
}

impl Read for ReadPage {
  fn state(&self) -> &str {
    &self.state
  }

  fn found(&self) -> u32 {
    self.found
  }

  fn checked(mut self) -> Self {
    self.posts.retain(|p| is_id(&p.id) && p.text.len() <= MAX_TEXT);
    self.posts.truncate(MAX_POSTS);
    for p in &mut self.posts {
      p.to = p.to.take().filter(|t| t.len() <= MAX_NAME);
      p.from = p.from.take().filter(|t| t.len() <= MAX_NAME);
      p.parent = p.parent.take().filter(|t| is_parent(t));
    }
    self
  }
}

impl Read for ReadReels {
  fn state(&self) -> &str {
    &self.state
  }

  fn found(&self) -> u32 {
    self.found
  }

  fn checked(mut self) -> Self {
    self.posts.retain(|p| is_id(&p.id) && is_code(&p.code) && p.text.as_ref().is_none_or(|t| t.len() <= MAX_TEXT));
    self.posts.truncate(MAX_POSTS);
    for p in &mut self.posts {
      p.seconds = p.seconds.filter(|s| s.is_finite() && *s > 0.0);
      p.location = p.location.take().filter(|t| t.len() <= MAX_NAME);
      p.cover = p.cover.take().filter(|c| c.starts_with("data:image/jpeg;base64,") && c.len() <= MAX_COVER);
      p.with.retain(|t| t.len() <= MAX_NAME);
      p.with.truncate(20);
      if let Some(said) = &mut p.said {
        said.retain(|c| is_id(&c.id) && c.from.len() <= MAX_NAME && c.text.len() <= MAX_TEXT);
        said.truncate(MAX_SAID);
      }
    }
    self
  }
}

impl Read for ReadFilm {
  fn state(&self) -> &str {
    &self.state
  }

  fn found(&self) -> u32 {
    self.found
  }

  fn checked(mut self) -> Self {
    let plain = |s: &str| s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='));
    self.posts.retain(|f| is_code(&f.code) && f.seconds.is_finite() && f.seconds > 0.0 && f.frames.len() <= MAX_FRAMES && f.frames.strip_prefix("data:image/jpeg;base64,").is_some_and(plain));
    self.posts.truncate(1);
    for f in &mut self.posts {
      f.sound = f.sound.take().filter(|s| s.len() <= MAX_SOUND && plain(s));
    }
    self
  }
}

impl Read for ReadCart {
  fn state(&self) -> &str {
    &self.state
  }

  fn found(&self) -> u32 {
    self.found
  }

  fn checked(mut self) -> Self {
    self.posts.retain(|l| !l.name.trim().is_empty() && l.name.len() <= MAX_NAME * 4 && (1..1000).contains(&l.quantity));
    self.posts.truncate(MAX_LINES);
    for l in &mut self.posts {
      l.url = l.url.take().filter(|u| is_https(u));
      l.image = l.image.take().filter(|u| is_https(u));
      l.price = l.price.filter(|p| p.is_finite() && *p > 0.0);
      l.currency = l.currency.take().filter(|c| c.len() == 3 && c.bytes().all(|b| b.is_ascii_uppercase()));
    }
    self
  }
}

fn is_https(url: &str) -> bool {
  url.len() <= MAX_LINK && parse_home(url).is_ok()
}

fn cart_home(url: &str) -> Result<Url, String> {
  let home = parse_home(url)?;
  let named = home.host_str().is_some_and(|h| h.contains('.') && !h.starts_with('[') && h.parse::<Ipv4Addr>().is_err() && !h.ends_with(".local") && !h.ends_with(".localhost"));
  if !named || home.port().is_some() || !home.username().is_empty() || home.password().is_some() {
    return Err("That is not the address of a store's cart page".into());
  }
  Ok(home)
}

fn is_id(id: &str) -> bool {
  (10..=24).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit())
}

fn is_code(code: &str) -> bool {
  (5..=40).contains(&code.len()) && code.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

fn is_name(name: &str) -> bool {
  (1..=30).contains(&name.len()) && name.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_'))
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
fn page_from<P: Read>(json: &str) -> Option<P> {
  if json.len() > MAX_JSON {
    return None;
  }
  Some(serde_json::from_str::<Option<P>>(json).ok()??.checked())
}

fn wait<P: Read, R: Runtime>(webview: &Webview<R>, tell: impl Fn(u32)) -> Result<P, String> {
  let end = Instant::now() + MAX_WAIT;
  let mut told = 0;
  while Instant::now() < end {
    std::thread::sleep(EVERY);
    let (tx, rx) = mpsc::channel();
    webview.eval_with_callback(RESULT, move |json| drop(tx.send(json))).map_err(|e| e.to_string())?;
    if let Some(page) = rx.recv_timeout(EVERY * 5).ok().and_then(|json| page_from::<P>(&json)) {
      if page.state() != READING {
        return Ok(page);
      }
      if page.found() != told {
        told = page.found();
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
  read_in(&app, &state, dir, url, script, &platform, &what).await
}

#[tauri::command]
pub async fn reels_read<R: Runtime>(app: AppHandle<R>, state: tauri::State<'_, PortalState>, name: String) -> Result<ReadReels, String> {
  if !is_name(&name) {
    return Err("That Instagram name can't be read. Check it in Settings, The Signal".into());
  }
  let url = format!("https://www.instagram.com/{name}/reels/");
  let script = format!("window.__lunaName = \"{name}\";\n{}", include_str!("read_instagram.js"));
  let open: Result<ReadReels, String> = read_in(&app, &state, data_dir(&app, "instagram-reader")?, &url, script.clone(), INSTAGRAM, "reels").await;
  let signed_in = data_dir(&app, INSTAGRAM)?;
  if open.as_ref().is_ok_and(|p| p.state == "done") || !signed_in.is_dir() {
    return open;
  }
  read_in(&app, &state, signed_in, &url, script, INSTAGRAM, "reels").await
}

#[tauri::command]
pub async fn reel_watch<R: Runtime>(app: AppHandle<R>, state: tauri::State<'_, PortalState>, code: String) -> Result<ReadFilm, String> {
  if !is_code(&code) {
    return Err("That is not the address of a reel".into());
  }
  let url = "https://www.instagram.com/robots.txt";
  let script = format!("window.__lunaCode = \"{code}\";\n{}", include_str!("watch_instagram.js"));
  let open: Result<ReadFilm, String> = read_in(&app, &state, data_dir(&app, "instagram-reader")?, url, script.clone(), INSTAGRAM, "watch").await;
  let signed_in = data_dir(&app, INSTAGRAM)?;
  if open.as_ref().is_ok_and(|p| p.state == "done") || !signed_in.is_dir() {
    return open;
  }
  read_in(&app, &state, signed_in, url, script, INSTAGRAM, "watch").await
}

#[tauri::command]
pub async fn cart_read<R: Runtime>(app: AppHandle<R>, state: tauri::State<'_, PortalState>, id: String, url: String) -> Result<ReadCart, String> {
  check_id(&id)?;
  let home = cart_home(&url)?;
  let dir = data_dir(&app, &id)?;
  if !dir.is_dir() {
    return Ok(ReadCart { state: SIGNED_OUT.into(), posts: vec![], found: 0 });
  }
  read_in(&app, &state, dir, home.as_str(), include_str!("read_cart.js").into(), &id, "cart").await
}

async fn read_in<P: Read, R: Runtime>(app: &AppHandle<R>, state: &PortalState, dir: PathBuf, url: &str, script: String, platform: &str, what: &str) -> Result<P, String> {
  let label = format!("reader-{platform}-{what}");
  let home = parse_home(url)?;
  let site = home.clone();
  let webview = {
    let _guard = state.create.lock().unwrap();
    if app.get_webview(&label).is_some() {
      return Err("That page is already being read".into());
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
  let (from, part) = (platform.to_string(), what.to_string());
  let tell = move |found| drop(teller.emit_to(EventTarget::webview(MAIN), PROGRESS_EVENT, Progress { platform: from.clone(), what: part.clone(), found }));
  let read = tauri::async_runtime::spawn_blocking(move || wait::<P, R>(&page, tell)).await.map_err(|e| e.to_string());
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
  fn reels_are_checked_and_names_cannot_leave_the_script() {
    let json = r#"{"state":"done","posts":[{"id":"4063109997211665083","code":"DhjEQPjI8K7","post":true,"cover":"https://elsewhere/x.jpg","views":181,"likes":4,"comments":0,"text":"hi","seconds":13.01,"with":[],"said":[{"id":"18137163508838600","from":"@a","text":"HALO","at":1798672413,"answered":false},{"id":"x","from":"@b","text":"","at":0,"answered":false}]},{"id":"4063109997211665084","code":"../x","views":1,"likes":1,"comments":1}]}"#;
    let page: ReadReels = page_from(json).unwrap();
    assert!(page.posts[0].post == Some(true) && page.posts[0].cover.is_none());
    assert_eq!((page.posts.len(), page.posts[0].views, page.posts[0].said.as_ref().unwrap().len()), (1, Some(181), 1));
    assert!(is_name("somename") && is_name("a.b_1"));
    assert!(["", "a/b", "a\"b", "a b", "\\n"].iter().all(|n| !is_name(n)));
  }

  #[test]
  fn films_are_checked() {
    let film = |code: &str, frames: &str, sound: &str| format!(r#"{{"state":"done","posts":[{{"code":"{code}","seconds":9.5,"frames":"{frames}","sound":"{sound}"}}]}}"#);
    let read = |json: String| page_from::<ReadFilm>(&json).unwrap().posts;
    let good = read(film("DhjEQPjI8K7", "data:image/jpeg;base64,/9j+a=", "AAA="));
    assert_eq!(good[0].sound.as_deref(), Some("AAA="));
    assert_eq!(read(film("DhjEQPjI8K7", "data:image/jpeg;base64,/9j", "<x>"))[0].sound, None);
    assert!(read(film("../x", "data:image/jpeg;base64,/9j", "")).is_empty() && read(film("DhjEQPjI8K7", "https://elsewhere/x.jpg", "")).is_empty());
  }

  #[test]
  fn carts_are_checked_and_only_store_addresses_open() {
    let json = r#"{"state":"done","posts":[{"name":"Mug","url":"https://shop.example/mug","image":"http://shop.example/m.png","price":12.5,"currency":"CAD","quantity":2},{"name":" ","quantity":1},{"name":"Lamp","url":"javascript:alert(1)","price":-1,"currency":"cad","quantity":1},{"name":"Many","quantity":5000}]}"#;
    let cart: ReadCart = page_from(json).unwrap();
    assert_eq!(cart.posts.len(), 2);
    assert_eq!((cart.posts[0].price, cart.posts[0].image.as_deref(), cart.posts[0].quantity), (Some(12.5), None, 2));
    assert_eq!((cart.posts[1].price, &cart.posts[1].url, &cart.posts[1].currency), (None, &None, &None));
    assert!(cart_home("https://www.amazon.ca/gp/cart/view.html").is_ok());
    for bad in ["http://shop.example/cart", "https://127.0.0.1/", "https://[::1]/", "https://localhost/", "https://router.local/", "https://shop.example:8443/", "https://me:pw@shop.example/", "file:///c:/x"] {
      assert!(cart_home(bad).is_err(), "{bad}");
    }
  }

  #[test]
  fn what_the_page_returns_is_checked() {
    assert_eq!(page_from::<ReadPage>("null"), None);
    assert_eq!(page_from::<ReadPage>("{\"state\":1}"), None);
    let long = "a".repeat(MAX_TEXT + 1);
    let json = format!(
      "{{\"state\":\"done\",\"posts\":[{{\"id\":\"1870000000000000000\",\"text\":\"Hi\",\"views\":12,\"likes\":null,\"comments\":0}},{{\"id\":\"../../etc/pw\",\"text\":\"\",\"views\":null,\"likes\":null,\"comments\":null}},{{\"id\":\"1870000000000000001\",\"text\":\"{long}\",\"views\":null,\"likes\":null,\"comments\":null}}]}}"
    );
    let page: ReadPage = page_from(&json).unwrap();
    assert_eq!((page.state.as_str(), page.posts.len(), page.posts[0].views), ("done", 1, Some(12)));
    assert!(is_parent("status:2000000000000000000") && is_parent("activity:7400000000000000000") && !is_parent("activity:1/..") && !is_parent("share:7400000000000000000"));
  }
}
