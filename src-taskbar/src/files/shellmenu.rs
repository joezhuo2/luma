use super::act::{Cmd, Do as Act};
use super::app::{line, App, Line, Over};
use super::menu::{self, waiting, Face, Picture, Sub};
use super::work::{Msg, Post};
use crate::canvas::{pcw, wide, Image};
use crate::sys::pictures;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::io::{BufRead, BufReader, Write};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::rc::Rc;
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::time::{Duration, Instant};
use windows::core::{Interface, PCSTR, PCWSTR, PSTR};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::Graphics::Gdi::HBITMAP;
use windows::Win32::System::Threading::{GetCurrentThreadId, CREATE_NO_WINDOW};
use windows::Win32::UI::Shell::Common::ITEMIDLIST;
use windows::Win32::UI::Shell::*;
use windows::Win32::UI::WindowsAndMessaging::*;

const WAIT: Duration = Duration::from_secs(10);
const LAST: u32 = 0x7fff;
const LINGER: Duration = Duration::from_secs(3);
const LONGEST: Duration = Duration::from_secs(600);
const SLOW: &str = "The Windows menu took too long. An app that adds to it may be stuck";
const BROKE: &str = "An entry of another app stopped the Windows menu. Luna Files is fine";
const NONE: &str = "Windows has no menu for this";

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Entry {
  id: u32,
  text: String,
  key: String,
  verb: String,
  on: bool,
  tick: bool,
  line: bool,
  kids: bool,
  image: Option<(u32, u32, String)>,
}

pub enum Told {
  Menu(Vec<Entry>),
  Failed(String),
}

enum Ask {
  Into(u32),
  Run(u32),
}

pub struct Open {
  id: u64,
  tx: Sender<Ask>,
  levels: Vec<Vec<Entry>>,
}

fn hex(b: &[u8]) -> String {
  b.iter().map(|v| format!("{v:02x}")).collect()
}

fn unhex(s: &str) -> Option<Vec<u8>> {
  if !s.is_ascii() {
    return None;
  }
  (0..s.len() / 2).map(|i| u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()).collect()
}

fn own(verb: &str) -> Option<Cmd> {
  Some(match verb.to_lowercase().as_str() {
    "delete" => Cmd::Bin,
    "rename" => Cmd::Rename,
    "cut" => Cmd::Cut,
    "copy" => Cmd::Copy,
    "paste" => Cmd::Paste,
    "copyaspath" => Cmd::CopyPath,
    "properties" => Cmd::Properties,
    "undo" => Cmd::Undo,
    "redo" => Cmd::Redo,
    "refresh" => Cmd::Refresh,
    _ => return None,
  })
}

fn lines(l: &[Entry], inner: bool) -> Vec<Line> {
  let mut out = vec![];
  if inner {
    out.push(line('\u{E72B}', "Back", Act::Menu(menu::Do::Back)));
  }
  let mut gap = inner;
  let mut used = HashSet::new();
  for e in l {
    if e.line {
      gap = !out.is_empty();
      continue;
    }
    let act = if !e.on { menu::Do::Wait } else if e.kids { menu::Do::Into(e.id) } else { menu::Do::Pick(e.id) };
    let image = e.image.as_ref().and_then(|(w, h, px)| Image::new(*w, *h, unhex(px)?));
    let keys = if used.insert(e.key.clone()) { e.key.clone() } else { String::new() };
    out.push(Line { gap: std::mem::take(&mut gap), keys, more: e.kids, dim: !e.on, on: e.tick.then_some(true), face: image.map_or(Face::Glyph, |i| Face::Picture(Picture(Rc::new(i)))), ..line(' ', &e.text, Act::Menu(act)) });
  }
  out
}

fn told(v: &Value) -> Option<Told> {
  if let Some(words) = v["failed"].as_str() {
    return Some(Told::Failed(words.into()));
  }
  let l: Vec<Entry> = serde_json::from_value(v["menu"].clone()).ok()?;
  Some(if l.iter().any(|e| !e.line) { Told::Menu(l) } else { Told::Failed(NONE.into()) })
}

fn talk(mut child: Child, first: Value, asks: Receiver<Ask>, wait: Duration, tell: impl Fn(Told)) {
  let (Some(mut to), Some(from)) = (child.stdin.take(), child.stdout.take()) else { return };
  let (tx, answers) = channel();
  let _ = std::thread::Builder::new().name("menu-in".into()).stack_size(256 << 10).spawn(move || {
    for l in BufReader::new(from).lines().map_while(Result::ok) {
      if let Ok(v) = serde_json::from_str::<Value>(&l) {
        if tx.send(v).is_err() {
          return;
        }
      }
    }
  });
  let mut next = first;
  loop {
    if writeln!(to, "{next}").is_err() {
      tell(Told::Failed(BROKE.into()));
      break;
    }
    match answers.recv_timeout(wait) {
      Ok(v) => match told(&v) {
        Some(Told::Failed(why)) => {
          tell(Told::Failed(why));
          break;
        }
        Some(t) => tell(t),
        None => {}
      },
      Err(why) => {
        tell(Told::Failed(if why == RecvTimeoutError::Timeout { SLOW } else { BROKE }.into()));
        break;
      }
    }
    match asks.recv() {
      Ok(Ask::Into(n)) => next = json!({ "into": n }),
      Ok(Ask::Run(n)) => {
        if writeln!(to, "{}", json!({ "run": n })).is_err() {
          return tell(Told::Failed(BROKE.into()));
        }
        drop(to);
        match answers.recv() {
          Ok(v) if v["ran"] == true => {}
          Ok(v) => tell(Told::Failed(v["failed"].as_str().unwrap_or(BROKE).into())),
          Err(_) => tell(Told::Failed(BROKE.into())),
        }
        return;
      }
      Err(_) => break,
    }
  }
  let _ = child.kill();
  let _ = child.wait();
}

fn helper() -> std::io::Result<Child> {
  let mut exe = std::env::current_exe()?;
  if cfg!(test) {
    exe = exe.parent().and_then(Path::parent).unwrap_or(Path::new("")).join("luna-files.exe");
  }
  Command::new(exe).arg("--menu").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).creation_flags(CREATE_NO_WINDOW.0).spawn()
}

fn begin(post: &Post, id: u64, folder: PathBuf, paths: Vec<PathBuf>) -> Sender<Ask> {
  let (tx, asks) = channel();
  let post = post.clone();
  crate::sys::worker("menu", move || {
    let tell = |t| post.send(Msg::Windows(id, t));
    match helper() {
      Ok(child) => {
        let _ = unsafe { AllowSetForegroundWindow(child.id()) };
        talk(child, json!({ "folder": folder, "paths": paths }), asks, WAIT, tell);
      }
      Err(_) => tell(Told::Failed("The Windows menu could not start. Install Luna again".into())),
    }
  });
  tx
}

impl App {
  pub fn windows_menu(&mut self, w: usize, at: (f32, f32)) {
    let p = self.wins[w].book.pane();
    let (folder, paths) = (p.place.folder().to_path_buf(), p.paths());
    let id = self.id();
    let tx = if self.live { begin(&self.post, id, folder, paths) } else { channel().0 };
    self.show_sub(w, at, menu::Open::Windows(Open { id, tx, levels: vec![] }), waiting(8));
  }

  pub fn windows_step(&mut self, w: usize, d: menu::Do) {
    let Some(Sub { at, what: menu::Open::Windows(o), .. }) = &mut self.sub else { return };
    let at = *at;
    let lines = match d {
      menu::Do::Into(n) => {
        let _ = o.tx.send(Ask::Into(n));
        waiting(4)
      }
      menu::Do::Back => {
        o.levels.pop();
        lines(o.levels.last().map_or(&[], Vec::as_slice), o.levels.len() > 1)
      }
      menu::Do::Pick(n) => {
        let verb = o.levels.last().and_then(|l| l.iter().find(|e| e.id == n)).map(|e| e.verb.clone()).unwrap_or_default();
        if let Some(c) = own(&verb) {
          self.sub = None;
          return self.run(w, c);
        }
        let _ = o.tx.send(Ask::Run(n));
        self.sub = None;
        return;
      }
      _ => return,
    };
    self.wins[w].over = Some(Over::Menu { at, lines, pick: None });
  }

  pub fn on_windows(&mut self, id: u64, t: Told) {
    let open = matches!(&self.sub, Some(Sub { what: menu::Open::Windows(o), .. }) if o.id == id);
    match t {
      Told::Menu(l) if open => {
        let Some(Sub { what: menu::Open::Windows(o), .. }) = &mut self.sub else { return };
        o.levels.push(l);
        let shown = lines(&o.levels[o.levels.len() - 1], o.levels.len() > 1);
        self.redraw_sub(shown, false);
      }
      Told::Menu(_) => {}
      Told::Failed(why) => {
        let w = self.sub.as_ref().filter(|_| open).and_then(|s| self.win(s.window));
        if let Some(w) = w {
          self.sub = None;
          self.wins[w].over = None;
        }
        let Some(w) = w.or_else(|| self.wins.iter().position(|w| w.front)) else { return };
        self.wins[w].say(why, true, open.then_some(("Try again", Act::Menu(menu::Do::Windows))));
      }
    }
  }
}

struct Item {
  at: u32,
  cmd: u32,
  sub: HMENU,
}

struct Shown {
  menu: IContextMenu,
  owner: HWND,
  top: HMENU,
  items: Vec<Item>,
}

struct Ids(Vec<*mut ITEMIDLIST>);

impl Drop for Ids {
  fn drop(&mut self) {
    self.0.iter().for_each(|p| unsafe { ILFree(Some(*p)) });
  }
}

fn for_items(paths: &[String]) -> windows::core::Result<IContextMenu> {
  let mut ids = Ids(vec![]);
  for p in paths {
    let mut id = std::ptr::null_mut();
    unsafe { SHParseDisplayName(pcw(&wide(p)), None, &mut id, 0, None) }?;
    ids.0.push(id);
  }
  let list: Vec<*const ITEMIDLIST> = ids.0.iter().map(|p| *p as *const _).collect();
  unsafe { SHCreateShellItemArrayFromIDLists(&list)?.BindToHandler(None, &BHID_SFUIObject) }
}

fn for_folder(folder: &str, owner: HWND) -> windows::core::Result<IContextMenu> {
  unsafe {
    let item: IShellItem = SHCreateItemFromParsingName(pcw(&wide(folder)), None)?;
    let f: IShellFolder = item.BindToHandler(None, &BHID_SFObject)?;
    f.CreateViewObject(owner)
  }
}

fn words(raw: &str) -> (String, String) {
  let raw = raw.split('\t').next().unwrap_or("");
  let (mut out, mut key, mut it) = (String::new(), String::new(), raw.chars().peekable());
  while let Some(c) = it.next() {
    if c != '&' {
      out.push(c);
    } else if it.peek() == Some(&'&') {
      out.push('&');
      it.next();
    } else if let Some(k) = it.peek().filter(|k| k.is_ascii_alphanumeric()) {
      key = k.to_ascii_uppercase().to_string();
    }
  }
  (out.trim().to_string(), key)
}

impl Shown {
  fn open(folder: &str, paths: &[String], owner: HWND) -> windows::core::Result<Shown> {
    unsafe {
      let menu = if paths.is_empty() { for_folder(folder, owner)? } else { for_items(paths)? };
      let top = CreatePopupMenu()?;
      let how = CMF_EXPLORE | if paths.is_empty() { 0 } else { CMF_ITEMMENU };
      menu.QueryContextMenu(top, 0, 1, LAST, how).ok()?;
      Ok(Shown { menu, owner, top, items: vec![] })
    }
  }

  fn string(&self, cmd: u32, what: u32) -> String {
    let mut buf = [0u16; 512];
    let got = unsafe { self.menu.GetCommandString(cmd as usize - 1, what, None, PSTR(buf.as_mut_ptr() as _), buf.len() as u32 - 1) };
    if got.is_ok() { crate::sys::text(&buf) } else { String::new() }
  }

  fn read(&mut self, m: HMENU, place: u32) -> Vec<Entry> {
    unsafe {
      let (a, b) = (WPARAM(m.0 as usize), LPARAM(place as isize));
      if let Ok(c) = self.menu.cast::<IContextMenu3>() {
        let _ = c.HandleMenuMsg2(WM_INITMENUPOPUP, a, b, None);
      } else if let Ok(c) = self.menu.cast::<IContextMenu2>() {
        let _ = c.HandleMenuMsg(WM_INITMENUPOPUP, a, b);
      }
      let mut out: Vec<Entry> = vec![];
      for at in 0..GetMenuItemCount(Some(m)).max(0) as u32 {
        let mut text = [0u16; 512];
        let mut i = MENUITEMINFOW { cbSize: size_of::<MENUITEMINFOW>() as u32, fMask: MIIM_STRING | MIIM_FTYPE | MIIM_ID | MIIM_STATE | MIIM_SUBMENU | MIIM_BITMAP, dwTypeData: windows::core::PWSTR(text.as_mut_ptr()), cch: text.len() as u32 - 1, ..Default::default() };
        if GetMenuItemInfoW(m, at, true, &mut i).is_err() {
          continue;
        }
        if i.fType.contains(MFT_SEPARATOR) {
          if out.last().is_some_and(|e| !e.line) {
            out.push(Entry { line: true, ..Default::default() });
          }
          continue;
        }
        let kids = !i.hSubMenu.is_invalid();
        let ours = !kids && (1..=LAST).contains(&i.wID);
        let (mut name, key) = words(&crate::sys::text(&text));
        if name.is_empty() && ours {
          name = self.string(i.wID, GCS_HELPTEXTW);
        }
        if name.is_empty() || !kids && !ours {
          continue;
        }
        let h = i.hbmpItem.0 as isize;
        let image = if (-1..=11).contains(&h) { None } else { pictures::from_bitmap(HBITMAP(i.hbmpItem.0)) };
        let image = image.filter(|p| p.w > 0 && p.h > 0).and_then(|p| if p.w.max(p.h) > 48 { pictures::resized(&p, 32, 32).ok() } else { Some(p) });
        self.items.push(Item { at, cmd: i.wID, sub: i.hSubMenu });
        out.push(Entry {
          id: self.items.len() as u32,
          text: name,
          key,
          verb: if ours { self.string(i.wID, GCS_VERBW) } else { String::new() },
          on: !i.fState.contains(MFS_DISABLED),
          tick: i.fState.contains(MFS_CHECKED),
          line: false,
          kids,
          image: image.map(|p| (p.w, p.h, hex(&p.bgra))),
        });
      }
      if out.last().is_some_and(|e| e.line) {
        out.pop();
      }
      out
    }
  }

  fn first(&mut self) -> Vec<Entry> {
    self.read(self.top, 0)
  }

  fn inside(&mut self, id: u32) -> Vec<Entry> {
    let Some(i) = self.items.get(id as usize - 1).filter(|i| !i.sub.is_invalid()) else { return vec![] };
    let (sub, at) = (i.sub, i.at);
    self.read(sub, at)
  }

  fn run(&self, id: u32, folder: &str) -> windows::core::Result<()> {
    let Some(i) = (id as usize).checked_sub(1).and_then(|i| self.items.get(i)).filter(|i| i.sub.is_invalid()) else { return Err(windows::core::Error::empty()) };
    let dir = wide(folder);
    let mut at = Default::default();
    let _ = unsafe { GetCursorPos(&mut at) };
    let verb = i.cmd as usize - 1;
    let info = CMINVOKECOMMANDINFOEX { cbSize: size_of::<CMINVOKECOMMANDINFOEX>() as u32, fMask: SEE_MASK_UNICODE | CMIC_MASK_PTINVOKE, hwnd: self.owner, lpVerb: PCSTR(verb as _), lpVerbW: PCWSTR(verb as _), lpDirectoryW: if folder.is_empty() { PCWSTR::null() } else { pcw(&dir) }, nShow: SW_SHOWNORMAL.0, ptInvoke: at, ..Default::default() };
    unsafe { self.menu.InvokeCommand(&info as *const _ as *const CMINVOKECOMMANDINFO) }
  }
}

extern "system" fn quiet(w: HWND, m: u32, a: WPARAM, b: LPARAM) -> LRESULT {
  unsafe { DefWindowProcW(w, m, a, b) }
}

fn owner() -> windows::core::Result<HWND> {
  unsafe {
    let class = wide("LunaFilesMenu");
    RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(quiet), lpszClassName: pcw(&class), ..Default::default() });
    CreateWindowExW(WS_EX_TOOLWINDOW, pcw(&class), pcw(&class), WS_POPUP, 0, 0, 0, 0, None, None, None, None)
  }
}

fn pump() -> bool {
  let mut m = MSG::default();
  unsafe {
    while PeekMessageW(&mut m, None, 0, 0, PM_REMOVE).as_bool() {
      if m.message == WM_QUIT {
        return false;
      }
      let _ = TranslateMessage(&m);
      DispatchMessageW(&m);
    }
  }
  true
}

fn showing() -> bool {
  unsafe extern "system" fn one(w: HWND, l: LPARAM) -> windows::core::BOOL {
    let mut pid = 0;
    GetWindowThreadProcessId(w, Some(&mut pid));
    if pid == std::process::id() && IsWindowVisible(w).as_bool() {
      *(l.0 as *mut bool) = true;
      return false.into();
    }
    true.into()
  }
  let mut any = false;
  let _ = unsafe { EnumWindows(Some(one), LPARAM(&mut any as *mut bool as isize)) };
  any
}

fn say(v: Value) {
  let mut out = std::io::stdout().lock();
  let _ = writeln!(out, "{v}").and_then(|()| out.flush());
}

fn answer(got: windows::core::Result<Vec<Entry>>) {
  say(match got {
    Ok(l) => json!({ "menu": l }),
    Err(_) => json!({ "failed": NONE }),
  });
}

pub fn serve() -> i32 {
  use windows::Win32::System::Diagnostics::Debug::{SetErrorMode, SEM_FAILCRITICALERRORS, SEM_NOGPFAULTERRORBOX};
  unsafe { SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX) };
  if unsafe { windows::Win32::System::Ole::OleInitialize(None) }.is_err() {
    return 1;
  }
  let Ok(owner) = owner() else { return 1 };
  let me = unsafe { GetCurrentThreadId() };
  let (tx, asks) = channel();
  std::thread::spawn(move || {
    for l in std::io::stdin().lock().lines().map_while(Result::ok) {
      let _ = tx.send(serde_json::from_str::<Value>(&l).unwrap_or_default());
      let _ = unsafe { PostThreadMessageW(me, WM_NULL, WPARAM(0), LPARAM(0)) };
    }
    drop(tx);
    let _ = unsafe { PostThreadMessageW(me, WM_NULL, WPARAM(0), LPARAM(0)) };
  });
  let mut count = 0;
  let mut held = None;
  let _ = unsafe { SHCreateThreadRef(&mut count, &mut held) };
  if let Some(h) = &held {
    unsafe {
      let _ = SHSetThreadRef(h);
      SHSetInstanceExplorer(h);
    }
  }
  let start = unsafe { std::ptr::read_volatile(&count) };
  let mut shown: Option<Shown> = None;
  let mut folder = String::new();
  let mut m = MSG::default();
  loop {
    match asks.try_recv() {
      Ok(v) if v["run"].is_u64() => {
        let ran = shown.as_ref().map(|s| s.run(v["run"].as_u64().unwrap_or(0) as u32, &folder));
        say(match ran {
          Some(Ok(())) => json!({ "ran": true }),
          Some(Err(e)) if e.code().0 as u32 == 0x8007_04c7 => json!({ "ran": true }),
          _ => json!({ "failed": "The other app did not do it. Try it from File Explorer" }),
        });
        break;
      }
      Ok(v) if v["into"].is_u64() => answer(Ok(shown.as_mut().map(|s| s.inside(v["into"].as_u64().unwrap_or(0).max(1) as u32)).unwrap_or_default())),
      Ok(v) => {
        folder = v["folder"].as_str().unwrap_or("").into();
        let paths: Vec<String> = v["paths"].as_array().into_iter().flatten().filter_map(Value::as_str).map(String::from).collect();
        let got = Shown::open(&folder, &paths, owner);
        answer(got.map(|s| shown.insert(s).first()));
      }
      Err(std::sync::mpsc::TryRecvError::Disconnected) => std::process::exit(0),
      Err(_) => unsafe {
        if !GetMessageW(&mut m, None, 0, 0).as_bool() {
          return 0;
        }
        let _ = TranslateMessage(&m);
        DispatchMessageW(&m);
      },
    }
  }
  let began = Instant::now();
  while pump() && began.elapsed() < LONGEST {
    let busy = unsafe { std::ptr::read_volatile(&count) } > start;
    if began.elapsed() > LINGER && !busy && !showing() {
      break;
    }
    unsafe { MsgWaitForMultipleObjects(None, false, 300, QS_ALLINPUT) };
  }
  0
}

#[cfg(test)]
pub mod tests {
  use super::*;

  pub fn sample(s: &Sub, inner: bool) -> Msg {
    let menu::Open::Windows(o) = &s.what else { panic!("another menu is open") };
    let square = |c: [u8; 4]| Some((16, 16, hex(&c.repeat(256))));
    let gap = || Entry { line: true, ..Default::default() };
    let l = if inner {
      vec![entry(20, "Add to archive..."), entry(21, "Compress to \"Budget.zip\""), Entry { on: false, ..entry(22, "Extract here") }]
    } else {
      vec![Entry { key: "O".into(), ..entry(1, "Open") }, entry(2, "Edit with another app"), gap(), Entry { image: square([60, 160, 60, 255]), kids: true, key: "7".into(), ..entry(4, "7-Zip") }, Entry { image: square([40, 40, 220, 255]), ..entry(5, "Scan with an antivirus that has a long name") }, gap(), Entry { on: false, ..entry(6, "Restore previous versions") }, Entry { tick: true, ..entry(7, "Always keep on this device") }, Entry { kids: true, key: "N".into(), ..entry(8, "Send to") }]
    };
    Msg::Windows(o.id, Told::Menu(l))
  }

  fn entry(id: u32, text: &str) -> Entry {
    Entry { id, text: text.into(), on: true, ..Default::default() }
  }

  #[test]
  fn words_lose_their_marks_and_keep_real_signs() {
    for (raw, text, key) in [("&Open", "Open", "O"), ("Cu&t\tCtrl+X", "Cut", "T"), ("Rock && &roll", "Rock & roll", "R"), ("", "", ""), ("a &", "a", "")] {
      assert_eq!(words(raw), (text.into(), key.into()), "{raw}");
    }
    let px: Vec<u8> = (0..=255).collect();
    assert_eq!(unhex(&hex(&px)), Some(px));
    assert_eq!((unhex("zz"), unhex("\u{e9}")), (None, None));
  }

  #[test]
  fn entries_become_lines_and_file_work_stays_with_luna_files() {
    let l = [entry(1, "A"), Entry { line: true, ..Default::default() }, Entry { kids: true, key: "S".into(), ..entry(2, "Send to") }, Entry { on: false, key: "S".into(), ..entry(3, "Shut") }];
    let shown = lines(&l, false);
    assert_eq!(shown.iter().map(|l| (l.name.as_str(), l.gap, l.more, l.dim, l.keys.as_str())).collect::<Vec<_>>(), [("A", false, false, false, ""), ("Send to", true, true, false, "S"), ("Shut", false, false, true, "")]);
    assert_eq!(shown[2].act, Act::Menu(menu::Do::Wait));
    assert_eq!(lines(&l, true)[0].act, Act::Menu(menu::Do::Back));
    assert_eq!((own("Delete"), own("7-Zip")), (Some(Cmd::Bin), None));
    assert!(matches!(told(&json!({ "menu": [{ "line": true }] })), Some(Told::Failed(_))) && told(&json!({ "x": 1 })).is_none());
  }

  fn powershell(line: &str) -> Child {
    Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", line]).stdin(Stdio::piped()).stdout(Stdio::piped()).creation_flags(CREATE_NO_WINDOW.0).spawn().unwrap()
  }

  #[test]
  fn a_stuck_or_broken_helper_is_told_and_ended() {
    let ran = |line: &str, wait: Duration| {
      let (_tx, asks) = channel();
      let (out, got) = channel();
      let child = powershell(line);
      let began = Instant::now();
      talk(child, json!({}), asks, wait, |t| if let Told::Failed(why) = t { out.send(why).unwrap() });
      assert!(began.elapsed() < wait + Duration::from_secs(16));
      got.try_iter().collect::<Vec<_>>()
    };
    assert_eq!(ran("Start-Sleep 60", Duration::from_secs(4)), [SLOW]);
    assert_eq!(ran("[Console]::In.ReadLine() | Out-Null; [Console]::Out.WriteLine('noise'); exit 3", Duration::from_secs(60)), [BROKE]);
  }

  #[test]
  #[ignore]
  fn the_real_menu_of_this_computer() {
    let _ = unsafe { windows::Win32::System::Ole::OleInitialize(None) };
    let dir = tempfile::tempdir().unwrap();
    let f = dir.path().join("a & b.txt");
    std::fs::write(&f, "x").unwrap();
    let owner = owner().unwrap();
    for paths in [vec![f.to_string_lossy().into_owned()], vec![]] {
      let began = Instant::now();
      let mut s = Shown::open(&dir.path().to_string_lossy(), &paths, owner).unwrap();
      let l = s.first();
      println!("{:?}", began.elapsed());
      assert!(l.iter().filter(|e| !e.line).count() > 3);
      for e in &l {
        println!("{} [{}] {} {} {:?}", e.text, e.verb, e.key, if e.kids { ">" } else { "" }, e.image.as_ref().map(|i| (i.0, i.1)));
        if e.kids {
          s.inside(e.id).iter().for_each(|k| println!("    {} [{}]", k.text, k.verb));
        }
      }
    }
  }
}
