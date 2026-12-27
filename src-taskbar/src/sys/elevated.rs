use super::caches::{known, low};
use super::clean::is_itself;
use super::installed;
use super::leftovers::{Look, Thing};
use super::remove::{hold_above, restore_all, take, Journal, Record, Trouble};
use super::roots::Roots;
use crate::canvas::{pcw, wide};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use windows::core::PWSTR;
use windows::Win32::Foundation::{CloseHandle, LocalFree, ERROR_CANCELLED, HANDLE, HLOCAL};
use windows::Win32::Security::Authorization::ConvertSidToStringSidW;
use windows::Win32::Security::Cryptography::{BCryptHash, BCRYPT_SHA256_ALG_HANDLE};
use windows::Win32::Security::{GetTokenInformation, TokenElevation, TokenUser, TOKEN_ELEVATION, TOKEN_INFORMATION_CLASS, TOKEN_QUERY, TOKEN_USER};
use windows::Win32::System::Threading::{GetCurrentProcess, GetExitCodeProcess, OpenProcessToken, WaitForSingleObject, INFINITE};
use windows::Win32::UI::Shell::{FOLDERID_ProgramFiles, ShellExecuteExW, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;

pub const REMOVE: &str = "--remove-as-admin";
pub const UNDO: &str = "--undo-as-admin";
const MOST_BYTES: u64 = 4 << 20;
const MOST_THINGS: usize = 2000;
const KEPT: usize = 20;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
  pub id: String,
  pub user: String,
  pub name: String,
  pub leaving: Vec<String>,
  pub things: Vec<Thing>,
}

fn token<T: Copy>(what: TOKEN_INFORMATION_CLASS) -> Option<Vec<u64>> {
  unsafe {
    let mut t = HANDLE::default();
    OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut t).ok()?;
    let mut n = 0;
    let mut b = vec![0u64; size_of::<T>() / 8 + 64];
    let ok = GetTokenInformation(t, what, Some(b.as_mut_ptr() as _), (b.len() * 8) as u32, &mut n);
    let _ = CloseHandle(t);
    ok.ok().map(|_| b)
  }
}

pub fn is_admin() -> bool {
  token::<TOKEN_ELEVATION>(TokenElevation).is_some_and(|b| unsafe { (*(b.as_ptr() as *const TOKEN_ELEVATION)).TokenIsElevated != 0 })
}

pub fn user() -> String {
  let Some(b) = token::<TOKEN_USER>(TokenUser) else { return String::new() };
  unsafe {
    let mut s = PWSTR::null();
    if ConvertSidToStringSidW((*(b.as_ptr() as *const TOKEN_USER)).User.Sid, &mut s).is_err() {
      return String::new();
    }
    let out = s.to_string().unwrap_or_default();
    LocalFree(Some(HLOCAL(s.0 as _)));
    out
  }
}

pub fn digest(b: &[u8]) -> String {
  let mut out = [0u8; 32];
  let ok = unsafe { BCryptHash(BCRYPT_SHA256_ALG_HANDLE, None, b, &mut out) }.is_ok();
  if ok { out.iter().map(|b| format!("{b:02x}")).collect() } else { String::new() }
}

pub fn good_id(id: &str) -> bool {
  id.len() == 16 && id.chars().all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c))
}

pub fn new_id() -> String {
  let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
  digest(format!("{now} {}", std::process::id()).as_bytes()).chars().take(16).collect()
}

fn vault() -> Option<PathBuf> {
  Some(known(&FOLDERID_ProgramFiles)?.join("Luna").join("Removed"))
}

pub fn record_of(id: &str) -> Option<Record> {
  let path = vault().filter(|_| good_id(id))?.join(format!("{id}.json"));
  serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

pub fn read_request(file: &Path, hash: &str) -> Option<Request> {
  use std::io::Read;
  let f = std::fs::File::open(file).ok()?;
  let m = f.metadata().ok()?;
  if !m.is_file() || m.len() > MOST_BYTES {
    return None;
  }
  let mut b = vec![];
  f.take(MOST_BYTES).read_to_end(&mut b).ok()?;
  let r: Request = (hash.len() == 64 && digest(&b) == hash).then(|| serde_json::from_slice(&b).ok()).flatten()?;
  (good_id(&r.id) && r.things.len() <= MOST_THINGS).then_some(r)
}

pub fn not_for_admin(thing: &Thing, look: &Look) -> Option<&'static str> {
  use super::caches::holds;
  let r = look.roots;
  let at_home = |p: &str| holds(&low(&r.home), &low(Path::new(p)));
  let why = "This does not need administrator rights";
  match thing {
    Thing::Folder { path } | Thing::Shortcut { path } if at_home(path) => Some(why),
    Thing::Key { .. } | Thing::Value { .. } if !look.admin(thing) => Some(why),
    _ => None,
  }
}

pub fn carry_out(q: &Request, look: &Look, j: &mut Journal) {
  for (i, t) in q.things.iter().enumerate() {
    let done = match not_for_admin(t, look) {
      Some(why) => Err(Trouble::Said(why.into())),
      None => take(t, look, j),
    };
    match done {
      Ok(()) => j.record.done += 1,
      Err(Trouble::Denied) => j.record.failed.push((i, "Windows did not allow it".into())),
      Err(Trouble::Said(s)) => j.record.failed.push((i, s)),
    }
  }
}

fn forget_old(dir: &Path) {
  let mut all: Vec<_> = std::fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path()))).filter(|e| e.1.extension().is_some_and(|x| x == "json")).collect();
  all.sort_by_key(|e| std::cmp::Reverse(e.0));
  for (_, p) in all.into_iter().skip(KEPT) {
    let _ = std::fs::remove_file(p);
  }
}

fn work(undo: bool, args: &[String]) -> Option<()> {
  let dir = vault()?;
  std::fs::create_dir_all(&dir).ok()?;
  let _held = hold_above(&dir.join("x")).ok()?;
  if !is_itself(&dir) {
    return None;
  }
  let roots = Roots::here();
  if undo {
    let id = args.first().filter(|i| good_id(i))?;
    let path = dir.join(format!("{id}.json"));
    let mut record: Record = serde_json::from_slice(&std::fs::read(&path).ok()?).ok()?;
    let (done, bad) = restore_all(&mut record.undo, &roots);
    record.done = done;
    record.failed = bad.into_iter().enumerate().collect();
    return crate::config::write_whole(&path, &serde_json::to_vec(&record).ok()?).ok();
  }
  let q = read_request(Path::new(args.first()?), args.get(1)?).filter(|q| q.user == user())?;
  let path = dir.join(format!("{}.json", q.id));
  if path.exists() {
    return None;
  }
  let programs = installed::all(&roots);
  let look = Look { roots: &roots, programs: &programs, leaving: &q.leaving };
  let mut j = Journal::new(path, &q.name);
  j.save().ok()?;
  carry_out(&q, &look, &mut j);
  forget_old(&dir);
  j.save().ok()
}

pub fn main(undo: bool, args: &[String]) -> i32 {
  if !is_admin() {
    return 5;
  }
  super::com_worker();
  if work(undo, args).is_some() { 0 } else { 2 }
}

fn ask(args: &str) -> Result<(), String> {
  let exe = std::env::current_exe().map_err(|e| e.to_string())?;
  let (verb, file, args) = (wide("runas"), wide(&exe.to_string_lossy()), wide(args));
  let mut e = SHELLEXECUTEINFOW { cbSize: size_of::<SHELLEXECUTEINFOW>() as u32, fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC, lpVerb: pcw(&verb), lpFile: pcw(&file), lpParameters: pcw(&args), nShow: SW_HIDE.0, ..Default::default() };
  unsafe {
    ShellExecuteExW(&mut e).map_err(|e| if e.code() == ERROR_CANCELLED.to_hresult() { "You did not allow it".to_string() } else { "Windows did not ask for administrator rights".into() })?;
    let mut code = 1;
    WaitForSingleObject(e.hProcess, INFINITE);
    let _ = GetExitCodeProcess(e.hProcess, &mut code);
    let _ = CloseHandle(e.hProcess);
    if code == 0 { Ok(()) } else { Err("The administrator step stopped early".into()) }
  }
}

pub fn remove(name: &str, leaving: &[String], things: Vec<Thing>, dir: &Path) -> Result<Record, String> {
  let q = Request { id: new_id(), user: user(), name: name.into(), leaving: leaving.to_vec(), things };
  let bytes = serde_json::to_vec(&q).map_err(|e| e.to_string())?;
  let file = dir.join(format!("{}.request.json", q.id));
  crate::config::write_whole(&file, &bytes).map_err(|_| "The list could not be written".to_string())?;
  let asked = ask(&format!("{REMOVE} \"{}\" {}", file.display(), digest(&bytes)));
  let _ = std::fs::remove_file(&file);
  let record = record_of(&q.id);
  match (asked, record) {
    (_, Some(mut r)) => {
      r.admin = Some(q.id);
      Ok(r)
    }
    (Err(e), None) => Err(e),
    (Ok(()), None) => Err("The administrator step left no result".into()),
  }
}

pub fn undo(id: &str) -> Result<Record, String> {
  if !good_id(id) {
    return Err("This backup cannot be read".into());
  }
  ask(&format!("{UNDO} {id}"))?;
  record_of(id).ok_or("This backup cannot be read".into())
}
