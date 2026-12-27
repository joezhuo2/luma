use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, ErrorKind, Read, Write};
use std::net::{Shutdown, SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

const LONGEST_LINE: u64 = 8 << 20;

#[derive(Debug, Clone, PartialEq)]
pub enum Event {
  Up,
  Down,
  Line(Value),
  Reply(u64, Result<Value, String>),
}

#[derive(Default)]
struct State {
  stream: Option<TcpStream>,
  look: bool,
  tried: Option<(u16, String)>,
  waiting: HashMap<u64, ()>,
}

pub struct Link {
  file: PathBuf,
  state: Mutex<State>,
  wake: Condvar,
  next: AtomicU64,
}

fn address(file: &Path) -> Option<(u16, String)> {
  let v: Value = serde_json::from_slice(&std::fs::read(file).ok()?).ok()?;
  if v["v"] != 1 {
    return None;
  }
  Some((u16::try_from(v["port"].as_u64()?).ok().filter(|p| *p != 0)?, v["token"].as_str().filter(|t| !t.is_empty())?.to_string()))
}

fn reply(v: &Value) -> Option<(u64, Result<Value, String>)> {
  (v["type"] == "result").then(|| {
    let r = if v["ok"] == true { Ok(v["value"].clone()) } else { Err(v["error"].as_str().unwrap_or("failed").to_string()) };
    (v["id"].as_u64().unwrap_or(0), r)
  })
}

pub fn once(file: &Path, cmd: &str, args: Value, wait: Duration) -> Option<Result<Value, String>> {
  let (port, token) = address(file)?;
  let stream = TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], port)), Duration::from_secs(2)).ok()?;
  stream.set_write_timeout(Some(Duration::from_secs(5))).ok()?;
  let mut out = stream.try_clone().ok()?;
  writeln!(out, "{}", json!({ "v": 1, "type": "hello", "token": token, "client": "files" })).ok()?;
  writeln!(out, "{}", json!({ "type": "call", "id": 1, "cmd": cmd, "args": args })).ok()?;
  let (end, mut lines) = (std::time::Instant::now() + wait, BufReader::new(stream));
  loop {
    let left = end.saturating_duration_since(std::time::Instant::now());
    if left.is_zero() {
      return Some(Err("Luna did not answer. Open it and try again".into()));
    }
    lines.get_ref().set_read_timeout(Some(left)).ok()?;
    let mut buf = Vec::new();
    match (&mut lines).take(LONGEST_LINE).read_until(b'\n', &mut buf) {
      Ok(n) if n > 0 => {}
      Ok(_) => return None,
      Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted) => continue,
      Err(_) => return None,
    }
    if let Some((1, r)) = serde_json::from_slice(&buf).ok().as_ref().and_then(reply) {
      return Some(r);
    }
  }
}

impl Link {
  pub fn new(file: PathBuf, tell: impl Fn(Event) + Send + 'static) -> Arc<Link> {
    let link = Arc::new(Link { file, state: Mutex::new(State { look: true, ..Default::default() }), wake: Condvar::new(), next: AtomicU64::new(1) });
    let l = link.clone();
    std::thread::spawn(move || l.run(tell));
    link
  }

  pub fn look_again(&self) {
    let mut s = self.lock();
    s.look = true;
    self.wake.notify_all();
  }

  fn lock(&self) -> std::sync::MutexGuard<'_, State> {
    self.state.lock().unwrap_or_else(|e| e.into_inner())
  }

  fn run(&self, tell: impl Fn(Event)) {
    loop {
      {
        let mut s = self.lock();
        while !s.look {
          s = self.wake.wait(s).unwrap_or_else(|e| e.into_inner());
        }
        s.look = false;
      }
      let Some((port, token)) = address(&self.file) else { continue };
      if self.lock().tried.as_ref() == Some(&(port, token.clone())) {
        continue;
      }
      let Ok(stream) = TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], port)), Duration::from_secs(2)) else { continue };
      let _ = stream.set_nodelay(true);
      let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
      let Ok(mut out) = stream.try_clone() else { continue };
      if writeln!(out, "{}", json!({ "v": 1, "type": "hello", "token": token, "client": "luna" })).is_err() {
        continue;
      }
      self.lock().stream = Some(out);
      let mut up = false;
      let mut lines = BufReader::new(stream);
      loop {
        let mut buf = Vec::new();
        match (&mut lines).take(LONGEST_LINE).read_until(b'\n', &mut buf) {
          Ok(n) if n > 0 && buf.last() == Some(&b'\n') => {}
          _ => break,
        }
        let Ok(v) = serde_json::from_slice::<Value>(&buf) else { continue };
        if !up {
          up = true;
          tell(Event::Up);
        }
        match reply(&v) {
          Some((id, r)) => {
            if self.lock().waiting.remove(&id).is_some() {
              tell(Event::Reply(id, r));
            }
          }
          None => tell(Event::Line(v)),
        }
      }
      let left: Vec<u64> = {
        let mut s = self.lock();
        s.stream = None;
        if !up {
          s.tried = Some((port, token));
        }
        s.look = true;
        s.waiting.drain().map(|(k, _)| k).collect()
      };
      for id in left {
        tell(Event::Reply(id, Err("closed".into())));
      }
      if up {
        tell(Event::Down);
      }
      std::thread::sleep(Duration::from_millis(400));
    }
  }

  pub fn send(&self, mut message: Value) -> Option<u64> {
    let id = self.next.fetch_add(1, Ordering::Relaxed);
    message["id"] = id.into();
    let mut s = self.lock();
    s.stream.as_ref()?;
    s.waiting.insert(id, ());
    let line = format!("{message}\n");
    let sent = s.stream.as_mut().is_some_and(|t| t.write_all(line.as_bytes()).is_ok());
    if !sent {
      s.waiting.remove(&id);
      if let Some(t) = s.stream.take() {
        let _ = t.shutdown(Shutdown::Both);
      }
      return None;
    }
    Some(id)
  }

  pub fn call(&self, cmd: &str, args: Value) -> Option<u64> {
    self.send(json!({ "type": "call", "cmd": cmd, "args": args }))
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::net::TcpListener;
  use std::sync::mpsc::channel;

  #[test]
  fn connects_calls_and_notices_the_end() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("link.json");
    let (tx, rx) = channel();
    let link = Link::new(file.clone(), move |e| {
      let _ = tx.send(e);
    });
    assert_eq!(link.call("early", json!({})), None);
    let door = TcpListener::bind("127.0.0.1:0").unwrap();
    std::fs::write(&file, json!({ "v": 1, "port": door.local_addr().unwrap().port(), "token": "t" }).to_string()).unwrap();
    link.look_again();
    let (s, _) = door.accept().unwrap();
    let mut lines = BufReader::new(s.try_clone().unwrap()).lines();
    let hello: Value = serde_json::from_str(&lines.next().unwrap().unwrap()).unwrap();
    assert_eq!((hello["type"].as_str(), hello["token"].as_str()), (Some("hello"), Some("t")));
    let mut out = s.try_clone().unwrap();
    out.write_all(b"{\"type\":\"state\",\"key\":\"a\"}\nnot json\n").unwrap();
    let wait = Duration::from_secs(5);
    assert_eq!(rx.recv_timeout(wait).unwrap(), Event::Up);
    assert_eq!(rx.recv_timeout(wait).unwrap(), Event::Line(json!({"type":"state","key":"a"})));
    let id = link.call("do", json!({"x":1})).unwrap();
    let call: Value = serde_json::from_str(&lines.next().unwrap().unwrap()).unwrap();
    assert_eq!(call, json!({"type":"call","cmd":"do","args":{"x":1},"id":id}));
    writeln!(out, "{}", json!({"type":"result","id":id,"ok":false,"error":"stale"})).unwrap();
    assert_eq!(rx.recv_timeout(wait).unwrap(), Event::Reply(id, Err("stale".into())));
    writeln!(out, "{}", json!({"type":"result","id":id,"ok":true})).unwrap();
    let id = link.call("never", json!({})).unwrap();
    s.shutdown(Shutdown::Both).unwrap();
    assert_eq!(rx.recv_timeout(wait).unwrap(), Event::Reply(id, Err("closed".into())));
    assert_eq!(rx.recv_timeout(wait).unwrap(), Event::Down);
  }

  #[test]
  fn bad_address_files_are_ignored() {
    let dir = tempfile::tempdir().unwrap();
    let f = dir.path().join("x.json");
    for t in ["", "{}", r#"{"v":2,"port":5,"token":"a"}"#, r#"{"v":1,"port":70000,"token":"a"}"#, r#"{"v":1,"port":5,"token":""}"#] {
      std::fs::write(&f, t).unwrap();
      assert_eq!(address(&f), None);
    }
  }
}
