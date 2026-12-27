use super::act::Cmd;
use super::paths;
use super::work::{Msg, Post};
use crate::link;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use windows::core::w;
use windows::Win32::UI::WindowsAndMessaging::{AllowSetForegroundWindow, FindWindowW, ASFW_ANY};

const FRESH: Duration = Duration::from_secs(1);
const WAIT: Duration = Duration::from_secs(30);
const MOST: usize = 900 << 10;
const AWAY: &str = "Luna is not running. Open it and try again";

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Luna {
  pub up: bool,
  pub bar: bool,
}

fn file() -> PathBuf {
  crate::config::dir().join("taskbar-link.json")
}

fn alive(file: &Path) -> bool {
  let Some(v) = std::fs::read(file).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else { return false };
  let pid = v["pid"].as_u64().unwrap_or(0) as u32;
  v["v"] == 1 && pid != 0 && !crate::sys::windows::exe_of(pid).is_empty()
}

pub fn here(live: bool) -> Luna {
  static LAST: Mutex<Option<(Instant, Luna)>> = Mutex::new(None);
  if !live {
    return Luna::default();
  }
  let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
  if let Some((_, l)) = last.filter(|l| l.0.elapsed() < FRESH) {
    return l;
  }
  let up = alive(&file());
  let l = Luna { up, bar: up && unsafe { FindWindowW(w!("LunaBarMain"), None) }.is_ok_and(|w| !w.is_invalid()) };
  *last = Some((Instant::now(), l));
  l
}

fn ask(file: &Path, what: Value) -> Result<Value, String> {
  if what.to_string().len() > MOST {
    return Err("That is too much at once. Choose fewer items".into());
  }
  let _ = unsafe { AllowSetForegroundWindow(ASFW_ANY) };
  link::once(file, "files", json!({ "action": what }), WAIT).unwrap_or_else(|| Err(AWAY.into()))
}

fn send(post: &Post, window: isize, what: Value, told: Option<String>) {
  let post = post.clone();
  crate::sys::worker("luna", move || match (ask(&file(), what), told) {
    (Ok(_), Some(words)) => post.send(Msg::Told(window, words)),
    (Ok(_), None) => {}
    (Err(why), _) => post.send(Msg::Say(window, why)),
  });
}

fn one_or(l: &[PathBuf]) -> String {
  if let [one] = l { paths::name(one) } else { super::app::items(l.len()) }
}

pub fn give(post: &Post, window: isize, c: Cmd, l: Vec<PathBuf>) {
  let (kind, told) = match c {
    Cmd::Convert => ("convert", None),
    Cmd::Stash => ("stash", None),
    Cmd::Claude => ("claude", None),
    Cmd::Vault => ("vault", Some(format!("{} sent to the vault", one_or(&l)))),
    Cmd::LunaTerminal => ("terminal", None),
    _ => ("space", None),
  };
  send(post, window, json!({ "type": kind, "paths": l }), told);
}

pub fn space(post: &Post, window: isize, p: PathBuf) {
  give(post, window, Cmd::Space, vec![p]);
}

pub fn file_under(post: &Post, window: isize, p: PathBuf, id: String, name: String) {
  let told = format!("{} filed under {name}", paths::name(&p));
  send(post, window, json!({ "type": "file", "paths": [p], "topic": id }), Some(told));
}

fn read_topics(v: &Value) -> Vec<(String, String)> {
  v.as_array().into_iter().flatten().filter_map(|t| Some((t["id"].as_str()?.to_string(), t["name"].as_str().filter(|n| !n.trim().is_empty())?.to_string()))).collect()
}

pub fn topics(post: &Post, window: isize) {
  let post = post.clone();
  crate::sys::worker("topics", move || post.send(Msg::Topics(window, ask(&file(), json!({ "type": "topics" })).map(|v| read_topics(&v)))));
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::io::{BufRead, BufReader, Write};
  use std::net::TcpListener;

  fn door(dir: &Path, answer: &'static str) -> std::thread::JoinHandle<Vec<Value>> {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    std::fs::write(dir.join("x.json"), json!({ "v": 1, "port": l.local_addr().unwrap().port(), "token": "t", "pid": std::process::id() }).to_string()).unwrap();
    std::thread::spawn(move || {
      let (mut s, _) = l.accept().unwrap();
      let said = BufReader::new(s.try_clone().unwrap()).lines().take(2).map(|l| serde_json::from_str(&l.unwrap()).unwrap()).collect();
      s.write_all(answer.as_bytes()).unwrap();
      said
    })
  }

  #[test]
  fn an_action_reaches_luna_and_its_answer_or_absence_is_told() {
    let dir = tempfile::tempdir().unwrap();
    let f = dir.path().join("x.json");
    assert!(!alive(&f));
    assert_eq!(ask(&f, json!({ "type": "topics" })), Err(AWAY.into()));
    let t = door(dir.path(), "{\"type\":\"state\",\"key\":\"a\"}\n{\"type\":\"result\",\"id\":1,\"ok\":true,\"value\":[{\"id\":\"a\",\"name\":\"Physics\"},{\"id\":\"b\",\"name\":\" \"},5]}\n");
    assert!(alive(&f));
    assert_eq!(read_topics(&ask(&f, json!({ "type": "topics" })).unwrap()), [("a".to_string(), "Physics".to_string())]);
    let said = t.join().unwrap();
    assert_eq!((said[0]["client"].as_str(), said[0]["token"].as_str(), said[1]["args"]["action"]["type"].as_str()), (Some("files"), Some("t"), Some("topics")));
    let t = door(dir.path(), "{\"type\":\"result\",\"id\":1,\"ok\":false,\"error\":\"The vault is not set up\"}\n");
    assert_eq!(ask(&f, json!({})), Err("The vault is not set up".into()));
    t.join().unwrap();
    let t = door(dir.path(), "");
    assert_eq!(ask(&f, json!({})), Err(AWAY.into()));
    t.join().unwrap();
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    std::fs::write(&f, json!({ "v": 1, "port": l.local_addr().unwrap().port(), "token": "t" }).to_string()).unwrap();
    let t = std::thread::spawn(move || {
      let (s, _) = l.accept().unwrap();
      std::thread::sleep(Duration::from_millis(200));
      drop(s);
    });
    let start = Instant::now();
    assert_eq!(ask(&f, json!({})), Err(AWAY.into()));
    assert!(start.elapsed() < Duration::from_secs(5));
    t.join().unwrap();
    assert!(ask(&f, json!("x".repeat(MOST))).unwrap_err().contains("fewer"));
  }
}
