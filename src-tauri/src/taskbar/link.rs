use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::Duration;

use serde_json::{json, Value};

const FILE: &str = "taskbar-link.json";
const LONGEST_LINE: u64 = 1 << 20;
const MOST_CLIENTS: usize = 4;
const FILES: &str = "files";
const HELLO_WAIT: Duration = Duration::from_secs(3);
const WRITE_WAIT: Duration = Duration::from_secs(2);

struct Client {
  id: u64,
  out: TcpStream,
  bar: bool,
}

struct Shared {
  clients: Vec<Client>,
  values: BTreeMap<String, Value>,
  files: Vec<String>,
}

struct Door {
  port: u16,
  token: String,
}

static SHARED: Mutex<Shared> = Mutex::new(Shared { clients: Vec::new(), values: BTreeMap::new(), files: Vec::new() });
static DOOR: OnceLock<Door> = OnceLock::new();
static NEXT: AtomicU64 = AtomicU64::new(1);
static OPENING: Mutex<()> = Mutex::new(());

fn shared() -> MutexGuard<'static, Shared> {
  SHARED.lock().unwrap_or_else(PoisonError::into_inner)
}

fn line(out: &mut TcpStream, v: &Value) -> bool {
  out.write_all(format!("{v}\n").as_bytes()).is_ok()
}

fn state(key: &str, value: &Value) -> Value {
  json!({ "type": "state", "key": key, "value": value })
}

impl Shared {
  fn tell(&mut self, v: &Value) {
    self.clients.retain_mut(|c| !c.bar || line(&mut c.out, v));
  }

  fn bar(&self) -> bool {
    self.clients.iter().any(|c| c.bar)
  }

  fn share(&mut self, key: &str, value: Value) {
    if self.values.get(key) == Some(&value) {
      return;
    }
    self.tell(&state(key, &value));
    self.values.insert(key.to_string(), value);
  }
}

pub fn share(key: &str, value: Value) {
  shared().share(key, value);
}

pub fn give_files(paths: Vec<String>) {
  let mut s = shared();
  s.tell(&state("converter-files", &json!({ "paths": paths })));
  if !s.bar() {
    s.files.extend(paths);
  }
}

pub fn hand(key: &str, value: Value) -> bool {
  let mut s = shared();
  s.tell(&state(key, &value));
  s.bar()
}

pub fn is_open() -> bool {
  DOOR.get().is_some()
}

pub fn connected() -> bool {
  shared().bar()
}

fn answer(id: u64, call: &Value, result: Result<Value, String>) {
  let v = match result {
    Ok(value) => json!({ "type": "result", "id": call, "ok": true, "value": value }),
    Err(error) => json!({ "type": "result", "id": call, "ok": false, "error": error }),
  };
  let mut s = shared();
  if let Some(at) = s.clients.iter().position(|c| c.id == id) {
    if !line(&mut s.clients[at].out, &v) {
      s.clients.remove(at);
    }
  }
}

fn next_line(from: &mut BufReader<TcpStream>) -> Option<Value> {
  let mut buf = Vec::new();
  let n = from.take(LONGEST_LINE).read_until(b'\n', &mut buf).ok()?;
  (n > 0 && buf.last() == Some(&b'\n')).then(|| serde_json::from_slice(&buf).unwrap_or(Value::Null))
}

fn welcome(hello: &Value, token: &str) -> bool {
  let said = hello["token"].as_str().unwrap_or("").as_bytes();
  let same = said.len() == token.len() && said.iter().zip(token.as_bytes()).fold(0, |d, (a, b)| d | (a ^ b)) == 0;
  hello["v"] == 1 && hello["type"] == "hello" && same
}

fn serve<F, G>(stream: TcpStream, token: &str, call: &F, moved: &G) -> Option<()>
where
  F: Fn(String, Value, Box<dyn FnOnce(Result<Value, String>) + Send>),
  G: Fn(bool),
{
  stream.set_read_timeout(Some(HELLO_WAIT)).ok()?;
  stream.set_write_timeout(Some(WRITE_WAIT)).ok()?;
  let _ = stream.set_nodelay(true);
  let mut out = stream.try_clone().ok()?;
  let mut from = BufReader::new(stream);
  let hello = next_line(&mut from)?;
  if !welcome(&hello, token) {
    let _ = out.shutdown(Shutdown::Both);
    return None;
  }
  from.get_ref().set_read_timeout(None).ok()?;
  let id = NEXT.fetch_add(1, Ordering::Relaxed);
  let bar = hello["client"] != FILES;
  {
    let mut s = shared();
    if s.clients.iter().filter(|c| c.bar == bar).count() >= MOST_CLIENTS || bar && !s.values.iter().all(|(k, v)| line(&mut out, &state(k, v))) {
      return None;
    }
    if bar && !s.files.is_empty() {
      let files = std::mem::take(&mut s.files);
      line(&mut out, &state("converter-files", &json!({ "paths": files })));
    }
    s.clients.push(Client { id, out, bar });
  }
  if bar {
    moved(true);
  }
  while let Some(v) = next_line(&mut from) {
    if v["type"] == "call" {
      let about = v["id"].clone();
      call(v["cmd"].as_str().unwrap_or("").to_string(), v["args"].clone(), Box::new(move |r| answer(id, &about, r)));
    }
  }
  shared().clients.retain(|c| c.id != id);
  if bar {
    moved(false);
  }
  Some(())
}

pub fn open<F, G>(dir: &Path, call: F, moved: G) -> Result<(), String>
where
  F: Fn(String, Value, Box<dyn FnOnce(Result<Value, String>) + Send>) + Send + Sync + 'static,
  G: Fn(bool) + Send + Sync + 'static,
{
  let _one = OPENING.lock().unwrap_or_else(PoisonError::into_inner);
  if DOOR.get().is_none() {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("The taskbar link could not open: {e}"))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let token = format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
    let _ = DOOR.set(Door { port, token: token.clone() });
    let (call, moved, token) = (std::sync::Arc::new(call), std::sync::Arc::new(moved), std::sync::Arc::new(token));
    std::thread::spawn(move || {
      for stream in listener.incoming().flatten() {
        let (call, moved, token) = (call.clone(), moved.clone(), token.clone());
        std::thread::spawn(move || serve(stream, &token, &*call, &*moved));
      }
    });
  }
  let door = DOOR.get().ok_or("The taskbar link could not open")?;
  let text = json!({ "v": 1, "port": door.port, "token": door.token, "pid": std::process::id() }).to_string();
  write_private(&dir.join(FILE), text.as_bytes()).map_err(|e| format!("The taskbar link could not be saved: {e}"))
}

pub fn close(dir: &Path) {
  let _ = std::fs::remove_file(dir.join(FILE));
  for c in shared().clients.drain(..) {
    let _ = c.out.shutdown(Shutdown::Both);
  }
}

fn staging(path: &Path) -> PathBuf {
  path.with_extension("new")
}

#[cfg(windows)]
fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
  use std::os::windows::ffi::OsStrExt;
  use std::os::windows::io::FromRawHandle;
  use windows::core::{HSTRING, PCWSTR, PWSTR};
  use windows::Win32::Foundation::{CloseHandle, LocalFree, HANDLE, HLOCAL};
  use windows::Win32::Security::Authorization::{ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1};
  use windows::Win32::Security::{GetTokenInformation, TokenUser, PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES, TOKEN_QUERY, TOKEN_USER};
  use windows::Win32::Storage::FileSystem::{CreateFileW, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, FILE_GENERIC_WRITE, FILE_SHARE_NONE};
  use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

  std::fs::create_dir_all(path.parent().unwrap_or(Path::new(".")))?;
  let new = staging(path);
  let _ = std::fs::remove_file(&new);
  let name: Vec<u16> = new.as_os_str().encode_wide().chain([0]).collect();
  let mut file = unsafe {
    let mut token = HANDLE::default();
    OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token)?;
    let mut buf = [0u64; 32];
    let mut size = 0;
    let asked = GetTokenInformation(token, TokenUser, Some(buf.as_mut_ptr().cast()), size_of_val(&buf) as u32, &mut size);
    let _ = CloseHandle(token);
    asked?;
    let user = &*buf.as_ptr().cast::<TOKEN_USER>();
    let mut sid = PWSTR::null();
    ConvertSidToStringSidW(user.User.Sid, &mut sid)?;
    let rule = HSTRING::from(format!("D:P(A;;FA;;;{})(A;;FA;;;SY)", sid.to_string().unwrap_or_default()));
    LocalFree(Some(HLOCAL(sid.0.cast())));
    let mut guard = PSECURITY_DESCRIPTOR::default();
    ConvertStringSecurityDescriptorToSecurityDescriptorW(&rule, SDDL_REVISION_1, &mut guard, None)?;
    let with = SECURITY_ATTRIBUTES { nLength: size_of::<SECURITY_ATTRIBUTES>() as u32, lpSecurityDescriptor: guard.0, bInheritHandle: false.into() };
    let made = CreateFileW(PCWSTR(name.as_ptr()), FILE_GENERIC_WRITE.0, FILE_SHARE_NONE, Some(&with), CREATE_NEW, FILE_ATTRIBUTE_NORMAL, None);
    LocalFree(Some(HLOCAL(guard.0)));
    std::fs::File::from_raw_handle(made?.0)
  };
  file.write_all(bytes)?;
  drop(file);
  std::fs::rename(&new, path)
}

#[cfg(not(windows))]
fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
  std::fs::write(staging(path), bytes)?;
  std::fs::rename(staging(path), path)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn join(port: u16, token: &str) -> (TcpStream, BufReader<TcpStream>) {
    join_as(port, token, "luna")
  }

  fn join_as(port: u16, token: &str, who: &str) -> (TcpStream, BufReader<TcpStream>) {
    let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
    s.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
    line(&mut s, &json!({ "v": 1, "type": "hello", "token": token, "client": who }));
    (s.try_clone().unwrap(), BufReader::new(s))
  }

  #[test]
  fn a_client_gets_the_state_calls_and_is_missed_when_it_leaves() {
    let dir = tempfile::tempdir().unwrap();
    let (tx, rx) = std::sync::mpsc::channel();
    share("today", json!({ "at": 1 }));
    give_files(vec!["C:\\a.png".into()]);
    open(dir.path(), |cmd, args, done| done(if cmd == "echo" { Ok(args) } else { Err("unknown".into()) }), move |here| tx.send(here).unwrap()).unwrap();
    let saved: Value = serde_json::from_slice(&std::fs::read(dir.path().join(FILE)).unwrap()).unwrap();
    let (port, token) = (saved["port"].as_u64().unwrap() as u16, saved["token"].as_str().unwrap().to_string());
    assert_eq!((saved["v"].as_u64(), token.len()), (Some(1), 64));

    let (_, mut stranger) = join(port, "wrong");
    assert_eq!(next_line(&mut stranger), None);
    assert!(!connected());

    let (mut files, mut answers) = join_as(port, &token, "files");
    line(&mut files, &json!({ "type": "call", "id": 1, "cmd": "echo", "args": 5 }));
    assert_eq!(next_line(&mut answers).unwrap(), json!({ "type": "result", "id": 1, "ok": true, "value": 5 }));
    assert!(!connected() && !hand("stash-files", json!({})));

    let (mut out, mut from) = join(port, &token);
    assert_eq!(next_line(&mut from).unwrap(), state("today", &json!({ "at": 1 })));
    assert_eq!(next_line(&mut from).unwrap(), state("converter-files", &json!({ "paths": ["C:\\a.png"] })));
    line(&mut out, &json!({ "type": "call", "id": 7, "cmd": "echo", "args": { "x": 1 } }));
    assert_eq!(next_line(&mut from).unwrap(), json!({ "type": "result", "id": 7, "ok": true, "value": { "x": 1 } }));
    line(&mut out, &json!({ "type": "call", "id": 8, "cmd": "nope" }));
    assert_eq!(next_line(&mut from).unwrap(), json!({ "type": "result", "id": 8, "ok": false, "error": "unknown" }));
    share("today", json!({ "at": 1 }));
    share("today", json!({ "at": 2 }));
    assert_eq!(next_line(&mut from).unwrap(), state("today", &json!({ "at": 2 })));
    assert!(connected() && hand("stash-files", json!({ "paths": ["C:\\b"] })));
    assert_eq!(next_line(&mut from).unwrap(), state("stash-files", &json!({ "paths": ["C:\\b"] })));
    line(&mut files, &json!({ "type": "call", "id": 2, "cmd": "echo", "args": 6 }));
    assert_eq!(next_line(&mut answers).unwrap()["value"], 6);
    out.shutdown(Shutdown::Both).unwrap();
    assert_eq!([(); 2].map(|_| rx.recv_timeout(Duration::from_secs(5)).unwrap()), [true, false]);
    assert!(!connected());
    close(dir.path());
    assert!(!dir.path().join(FILE).exists());
  }

  #[cfg(windows)]
  #[test]
  fn only_the_user_and_the_system_may_read_the_token() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("secret.json");
    write_private(&path, b"one").unwrap();
    write_private(&path, b"two").unwrap();
    assert_eq!(std::fs::read(&path).unwrap(), b"two");
    let out = std::process::Command::new("icacls").arg(&path).output().unwrap();
    let text = String::from_utf8_lossy(&out.stdout).to_string();
    let rules = text.lines().filter(|l| l.contains(":(")).count();
    assert_eq!(rules, 2, "{text}");
    assert!(!text.contains("(I)"), "{text}");
  }
}
