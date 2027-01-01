use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::*;

pub const OURS: usize = 0x4c55_4e41;
const LEFT_OF_ONE: u16 = 0x100;
const MASK: u16 = 0xE8;
const PRINT: u16 = VK_SNAPSHOT.0;
const SHIFT: u32 = 1 << 16;
const CTRL: u32 = 1 << 17;
const MENU: u32 = 1 << 18;
const WIN: u32 = 1 << 19;
const HOLD: Duration = Duration::from_millis(250);

#[derive(Clone, Debug, PartialEq)]
pub enum Pressed {
  Start,
  Slot(usize, bool),
  Clipboard,
  Quick,
  Tray,
  Switch(i32),
  SwitchSame(i32),
  SwitchKey(u16, Option<char>),
  SwitchDone,
  Talk,
  TalkDone,
  TalkStop,
  CopyText,
  Files,
  Terminal,
  Capture,
  Record,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Taken {
  pub start: bool,
  pub slots: bool,
  pub clipboard: bool,
  pub quick: bool,
  pub switcher: bool,
  pub same_app: bool,
  pub talk: u16,
  pub copy_text: bool,
  pub files: bool,
  pub terminal: bool,
  pub print: bool,
  pub shot: u32,
  pub film: u32,
}

pub fn chord(text: &str) -> u32 {
  let mut out = 0;
  for part in text.split('+') {
    let one = |rest: &str| rest.bytes().next().filter(|b| rest.len() == 1 && b.is_ascii_alphanumeric()).map_or(0, |b| b.to_ascii_uppercase() as u32);
    let number = |rest: &str| rest.parse().ok().filter(|n| (1..=24).contains(n)).map_or(0, |n: u32| 0x6F + n);
    let key = match part {
      "Shift" => SHIFT,
      "Ctrl" => CTRL,
      "Alt" => MENU,
      "Super" => WIN,
      "Space" => 0x20,
      "Enter" => 0x0D,
      "Tab" => 0x09,
      "Backspace" => 0x08,
      "Delete" => 0x2E,
      "Insert" => 0x2D,
      "Home" => 0x24,
      "End" => 0x23,
      "PageUp" => 0x21,
      "PageDown" => 0x22,
      "ArrowUp" => 0x26,
      "ArrowDown" => 0x28,
      "ArrowLeft" => 0x25,
      "ArrowRight" => 0x27,
      "Backquote" => LEFT_OF_ONE as u32,
      "Backslash" => 0xDC,
      "BracketLeft" => 0xDB,
      "BracketRight" => 0xDD,
      "Comma" => 0xBC,
      "Equal" => 0xBB,
      "Minus" => 0xBD,
      "Period" => 0xBE,
      "Quote" => 0xDE,
      "Semicolon" => 0xBA,
      "Slash" => 0xBF,
      _ => part.strip_prefix("Key").or(part.strip_prefix("Digit")).map(one).or(part.strip_prefix('F').map(number)).unwrap_or(0),
    };
    if key == 0 {
      return 0;
    }
    out |= key;
  }
  if out & 0xffff == 0 { 0 } else { out }
}

impl Taken {
  fn bits(self) -> u32 {
    [self.start, self.slots, self.clipboard, self.quick, self.switcher, self.same_app, self.copy_text, self.files, self.terminal, self.print].iter().enumerate().map(|(i, b)| (*b as u32) << i).sum::<u32>() | (self.talk as u32) << 16
  }

  fn chords(self) -> u64 {
    self.shot as u64 | (self.film as u64) << 32
  }

  fn from_bits(b: u32, c: u64) -> Taken {
    let on = |i: u32| b >> i & 1 == 1;
    Taken { start: on(0), slots: on(1), clipboard: on(2), quick: on(3), switcher: on(4), same_app: on(5), copy_text: on(6), files: on(7), terminal: on(8), print: on(9), talk: (b >> 16) as u16, shot: c as u32, film: (c >> 32) as u32 }
  }
}

#[derive(Default, Debug, PartialEq)]
pub struct Verdict {
  pub swallow: bool,
  pub mask: bool,
  pub event: Option<Pressed>,
  pub talk: Option<Pressed>,
}

#[derive(Default)]
enum Talk {
  #[default]
  Off,
  Held(u16, Instant),
  On(u16),
}

#[derive(Default)]
pub struct Machine {
  win: u16,
  win_used: bool,
  alt: bool,
  shift: bool,
  ctrl: bool,
  switching: bool,
  held: Vec<u16>,
  talk: Talk,
}

const LWIN: u16 = VK_LWIN.0;
const RWIN: u16 = VK_RWIN.0;

impl Machine {
  pub fn key(&mut self, vk: u16, down: bool, taken: Taken, letter: impl Fn() -> Option<char>) -> Verdict {
    let talk = self.talk_key(vk, down, taken.talk);
    let v = self.shortcut(vk, down, taken, letter);
    Verdict { mask: v.mask || talk == Some(Pressed::TalkDone), talk, ..v }
  }

  fn talk_key(&mut self, vk: u16, down: bool, key: u16) -> Option<Pressed> {
    match self.talk {
      Talk::Off if down && vk == key && !(self.alt || self.ctrl || self.shift || self.win != 0) => self.talk = Talk::Held(vk, Instant::now()),
      Talk::Held(k, _) if !down && vk == k || down && vk != k => self.talk = Talk::Off,
      Talk::On(k) if !down && vk == k => {
        self.talk = Talk::Off;
        return Some(Pressed::TalkDone);
      }
      Talk::On(k) if down && vk != k => {
        self.talk = Talk::Off;
        return Some(Pressed::TalkStop);
      }
      _ => {}
    }
    None
  }

  pub fn held_long(&mut self, now: Instant, really_down: impl Fn(u16) -> bool) -> bool {
    let Talk::Held(k, since) = self.talk else { return false };
    if now + Duration::from_millis(30) < since + HOLD {
      return false;
    }
    let busy = !really_down(k) || [VK_LBUTTON, VK_RBUTTON, VK_MBUTTON].iter().any(|b| really_down(b.0));
    self.talk = if busy { Talk::Off } else { Talk::On(k) };
    !busy
  }

  pub fn lost_talk(&mut self, really_down: impl Fn(u16) -> bool) -> bool {
    let (Talk::Held(k, _) | Talk::On(k)) = self.talk else { return false };
    if really_down(k) {
      return false;
    }
    matches!(std::mem::take(&mut self.talk), Talk::On(_))
  }

  fn passed(&mut self, vk: u16) -> Verdict {
    self.held.retain(|h| *h != vk);
    Verdict::default()
  }

  fn shortcut(&mut self, vk: u16, down: bool, taken: Taken, letter: impl Fn() -> Option<char>) -> Verdict {
    let pass = Verdict::default();
    let eat = |event| Verdict { swallow: true, event, ..Default::default() };
    match vk {
      LWIN | RWIN if down => {
        if self.win == 0 {
          self.held.clear();
          self.win = vk;
          self.win_used = self.alt || self.ctrl || self.shift;
        }
        return pass;
      }
      LWIN | RWIN => {
        let alone = self.win == vk && !self.win_used;
        if self.win == vk {
          self.win = 0;
        }
        return if alone && taken.start { Verdict { mask: true, event: Some(Pressed::Start), ..Default::default() } } else { pass };
      }
      _ => {}
    }
    let is_alt = vk == VK_LMENU.0 || vk == VK_RMENU.0 || vk == VK_MENU.0;
    if is_alt {
      if down && !self.alt {
        self.held.clear();
      }
      self.alt = down;
      if !down && self.switching {
        self.switching = false;
        self.held.clear();
        return Verdict { mask: true, event: Some(Pressed::SwitchDone), ..Default::default() };
      }
      if down && self.win != 0 {
        self.win_used = true;
      }
      return pass;
    }
    if vk == VK_LSHIFT.0 || vk == VK_RSHIFT.0 || vk == VK_SHIFT.0 {
      self.shift = down;
      if down && self.win != 0 {
        self.win_used = true;
      }
      return pass;
    }
    if vk == VK_LCONTROL.0 || vk == VK_RCONTROL.0 || vk == VK_CONTROL.0 {
      self.ctrl = down;
      if down && self.win != 0 {
        self.win_used = true;
      }
      return pass;
    }
    if !down {
      if let Some(i) = self.held.iter().position(|h| *h == vk) {
        self.held.remove(i);
        return eat(None);
      }
      return pass;
    }
    let hold = |m: &mut Machine| {
      if !m.held.contains(&vk) {
        m.held.push(vk);
      }
    };
    if self.alt && self.win == 0 && !self.ctrl && taken.switcher && vk == VK_TAB.0 {
      self.switching = true;
      hold(self);
      return eat(Some(Pressed::Switch(if self.shift { -1 } else { 1 })));
    }
    if self.alt && self.win == 0 && !self.ctrl && taken.same_app && vk == LEFT_OF_ONE {
      self.switching = true;
      hold(self);
      return eat(Some(Pressed::SwitchSame(if self.shift { -1 } else { 1 })));
    }
    if self.switching {
      hold(self);
      return eat(Some(Pressed::SwitchKey(vk, letter())));
    }
    let mods = [(self.shift, SHIFT), (self.ctrl, CTRL), (self.alt, MENU), (self.win != 0, WIN)].iter().filter(|(on, _)| *on).map(|(_, m)| m).sum::<u32>();
    let pressed = vk as u32 | mods;
    let event = if pressed == taken.shot || taken.print && pressed == PRINT as u32 {
      Some(Pressed::Capture)
    } else {
      (pressed == taken.film).then_some(Pressed::Record)
    };
    if event.is_some() {
      self.win_used |= self.win != 0;
      let again = self.held.contains(&vk);
      hold(self);
      return Verdict { swallow: true, mask: self.win != 0 || self.alt, event: event.filter(|_| !again), ..Default::default() };
    }
    if self.win != 0 {
      self.win_used = true;
      if self.alt || self.ctrl {
        return self.passed(vk);
      }
      let digit = (0x30..=0x39).contains(&vk).then(|| (vk as usize - 0x30 + 9) % 10);
      let event = match vk {
        _ if digit.is_some() && taken.slots => Pressed::Slot(digit.unwrap_or(0), self.shift),
        0x56 if taken.clipboard && !self.shift => Pressed::Clipboard,
        0x41 if taken.quick && !self.shift => Pressed::Quick,
        0x42 if taken.quick && !self.shift => Pressed::Tray,
        0x54 if taken.copy_text && self.shift => Pressed::CopyText,
        0x45 if taken.files && !self.shift => Pressed::Files,
        LEFT_OF_ONE if taken.terminal && !self.shift => Pressed::Terminal,
        _ => return self.passed(vk),
      };
      let again = self.held.contains(&vk);
      hold(self);
      return Verdict { swallow: true, mask: true, event: (!again).then_some(event), ..Default::default() };
    }
    self.passed(vk)
  }

  fn used_elsewhere(&mut self) {
    self.win_used |= self.win != 0;
  }

  pub fn settle(&mut self, really_down: impl Fn(u16) -> bool) -> bool {
    if self.win != 0 && !really_down(self.win) {
      self.win = 0;
    }
    if self.alt && !really_down(VK_MENU.0) {
      self.alt = false;
      if self.switching {
        self.switching = false;
        self.held.clear();
        return true;
      }
    }
    self.shift &= really_down(VK_SHIFT.0);
    self.ctrl &= really_down(VK_CONTROL.0);
    false
  }
}

struct Hook {
  machine: Machine,
  send: Box<dyn Fn(Pressed) + Send>,
}

static HOOK: Mutex<Option<Hook>> = Mutex::new(None);
static TAKEN: AtomicU32 = AtomicU32::new(0);
static CHORDS: AtomicU64 = AtomicU64::new(0);
static THREAD: OnceLock<u32> = OnceLock::new();

pub fn take(taken: Taken) {
  let before = CHORDS.swap(taken.chords(), Ordering::SeqCst) | TAKEN.swap(taken.bits(), Ordering::SeqCst) as u64;
  if let Some(t) = THREAD.get().filter(|_| (before == 0) != (taken == Taken::default())) {
    let _ = unsafe { PostThreadMessageW(*t, WM_APP, WPARAM(0), LPARAM(0)) };
  }
}

fn send_mask() {
  let key = |flags| INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(MASK), dwFlags: flags, dwExtraInfo: OURS, ..Default::default() } } };
  unsafe { SendInput(&[key(KEYBD_EVENT_FLAGS(0)), key(KEYEVENTF_KEYUP)], size_of::<INPUT>() as i32) };
}

fn typed(vk: u16, scan: u32) -> Option<char> {
  let c = unsafe { MapVirtualKeyW(vk as u32, MAPVK_VK_TO_CHAR) } & 0x7fff_ffff;
  let _ = scan;
  char::from_u32(c).filter(|c| !c.is_control()).and_then(|c| c.to_lowercase().next())
}

fn named(vk: u16, scan: u32, extended: bool) -> u16 {
  if scan == 0x29 && !extended { LEFT_OF_ONE } else { vk }
}

fn really_down(vk: u16) -> bool {
  unsafe { GetAsyncKeyState(vk as i32) < 0 }
}

fn talk_due() {
  if let Some(h) = HOOK.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
    if h.machine.held_long(Instant::now(), really_down) {
      (h.send)(Pressed::Talk);
    }
  }
}

unsafe extern "system" fn hook(code: i32, wp: WPARAM, lp: LPARAM) -> LRESULT {
  if code == HC_ACTION as i32 {
    let k = &*(lp.0 as *const KBDLLHOOKSTRUCT);
    if k.dwExtraInfo == OURS && k.vkCode == MASK as u32 {
      if let Some(h) = HOOK.try_lock().ok().as_mut().and_then(|h| h.as_mut()) {
        h.machine.used_elsewhere();
      }
    }
    if k.dwExtraInfo != OURS {
      let down = wp.0 as u32 == WM_KEYDOWN || wp.0 as u32 == WM_SYSKEYDOWN;
      let vk = named(k.vkCode as u16, k.scanCode, k.flags.contains(LLKHF_EXTENDED));
      if let Ok(mut h) = HOOK.try_lock() {
        if let Some(h) = h.as_mut() {
          let there = |vk| vk == k.vkCode as u16 || really_down(vk);
          if h.machine.lost_talk(there) {
            (h.send)(Pressed::TalkStop);
          }
          let missed = h.machine.settle(there);
          if missed {
            (h.send)(Pressed::SwitchDone);
          }
          let taken = Taken::from_bits(TAKEN.load(Ordering::Relaxed), CHORDS.load(Ordering::Relaxed));
          let v = h.machine.key(vk, down, taken, || typed(k.vkCode as u16, k.scanCode));
          if matches!(h.machine.talk, Talk::Held(..)) && k.vkCode as u16 == taken.talk {
            SetTimer(None, 0, HOLD.as_millis() as u32, None);
          }
          if v.mask {
            send_mask();
          }
          if let Some(e) = v.talk {
            (h.send)(e);
          }
          if let Some(e) = v.event {
            (h.send)(e);
          }
          if v.swallow {
            return LRESULT(1);
          }
        }
      }
    }
  }
  CallNextHookEx(None, code, wp, lp)
}

pub fn start(send: impl Fn(Pressed) + Send + 'static) {
  *HOOK.lock().unwrap_or_else(|e| e.into_inner()) = Some(Hook { machine: Machine::default(), send: Box::new(send) });
  let (tx, rx): (Sender<()>, _) = std::sync::mpsc::channel();
  std::thread::spawn(move || unsafe {
    let _ = THREAD.set(windows::Win32::System::Threading::GetCurrentThreadId());
    let mut m = MSG::default();
    let _ = PeekMessageW(&mut m, None, WM_USER, WM_USER, PM_NOREMOVE);
    let _ = tx.send(());
    let mut on: Option<HHOOK> = None;
    loop {
      let want = TAKEN.load(Ordering::SeqCst) != 0 || CHORDS.load(Ordering::SeqCst) != 0;
      match (want, on) {
        (true, None) => on = SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook), None, 0).ok(),
        (false, Some(h)) => {
          let _ = UnhookWindowsHookEx(h);
          on = None;
        }
        _ => {}
      }
      if !GetMessageW(&mut m, None, 0, 0).as_bool() {
        break;
      }
      if m.message == WM_TIMER {
        let _ = KillTimer(None, m.wParam.0);
        talk_due();
      }
    }
  });
  let _ = rx.recv();
}

#[cfg(test)]
mod tests {
  use super::*;

  const ALL: Taken = Taken { start: true, slots: true, clipboard: true, quick: true, switcher: true, same_app: true, copy_text: true, files: false, terminal: true, talk: RCTRL, print: true, shot: WIN | SHIFT | 0x53, film: WIN | SHIFT | 0x52 };
  const RCTRL: u16 = VK_RCONTROL.0;
  const ALT: u16 = VK_LMENU.0;
  const TAB: u16 = VK_TAB.0;

  fn run(m: &mut Machine, taken: Taken, keys: &[(u16, bool)]) -> Vec<Verdict> {
    keys.iter().map(|(k, d)| m.key(*k, *d, taken, || Some('x'))).collect()
  }

  fn events(v: &[Verdict]) -> Vec<Pressed> {
    v.iter().filter_map(|v| v.event.clone()).collect()
  }

  #[test]
  fn a_tap_opens_start_and_a_combination_does_not() {
    let mut m = Machine::default();
    let v = run(&mut m, ALL, &[(LWIN, true), (LWIN, true), (LWIN, false)]);
    assert_eq!(events(&v), [Pressed::Start]);
    assert!(v[2].mask && !v[2].swallow);
    let v = run(&mut m, ALL, &[(LWIN, true), (0x45, true), (0x45, false), (LWIN, false)]);
    assert!(events(&v).is_empty() && v.iter().all(|v| !v.swallow));
  }

  #[test]
  fn win_backtick_opens_luna_terminal_only_while_its_icon_is_on() {
    let key = named(0xC0, 0x29, false);
    let keys = [(LWIN, true), (key, true), (key, false), (LWIN, false)];
    assert_eq!(events(&run(&mut Machine::default(), ALL, &keys)), [Pressed::Terminal]);
    let v = run(&mut Machine::default(), Taken { terminal: false, ..ALL }, &keys);
    assert!(events(&v).is_empty() && v.iter().all(|v| !v.swallow));
    let all = Taken { files: true, terminal: true, talk: RCTRL, print: true, shot: WIN | SHIFT | 0x53, film: MENU | 0x70, ..Default::default() };
    assert_eq!(Taken::from_bits(all.bits(), all.chords()), all);
  }

  #[test]
  fn win_e_opens_luna_files_and_never_start() {
    let taken = Taken { files: true, ..Default::default() };
    let mut m = Machine::default();
    let v = run(&mut m, taken, &[(LWIN, true), (0x45, true), (0x45, true), (0x45, false), (LWIN, false)]);
    assert_eq!(events(&v), [Pressed::Files]);
    assert_eq!(v.iter().map(|v| v.swallow).collect::<Vec<_>>(), [false, true, true, true, false]);
    let v = run(&mut m, taken, &[(LWIN, true), (VK_LSHIFT.0, true), (0x45, true), (0x45, false), (VK_LSHIFT.0, false), (LWIN, false)]);
    assert!(events(&v).is_empty() && v.iter().all(|v| !v.swallow));
    let mut bar = Machine::default();
    let mut v = run(&mut bar, ALL, &[(LWIN, true)]);
    bar.used_elsewhere();
    v.extend(run(&mut bar, ALL, &[(LWIN, false)]));
    assert!(events(&v).is_empty());
  }

  #[test]
  fn capture_keys_open_the_picker_once_and_leave_other_keys_alone() {
    let (shift, s, r) = (VK_LSHIFT.0, 0x53, 0x52);
    let mut m = Machine::default();
    let v = run(&mut m, ALL, &[(LWIN, true), (shift, true), (s, true), (s, true), (s, false), (r, true), (r, false), (shift, false), (LWIN, false)]);
    assert_eq!(events(&v), [Pressed::Capture, Pressed::Record]);
    assert!(v[2].mask && v[2].swallow && v[4].swallow && !v[8].mask);
    let v = run(&mut m, ALL, &[(PRINT, true), (PRINT, false), (ALT, true), (PRINT, true), (PRINT, false), (ALT, false)]);
    assert_eq!(events(&v), [Pressed::Capture]);
    assert_eq!(v.iter().map(|v| v.swallow).collect::<Vec<_>>(), [true, true, false, false, false, false]);
    let v = run(&mut m, ALL, &[(s, true), (s, false), (LWIN, true), (s, true), (s, false), (LWIN, false)]);
    assert!(events(&v).is_empty() && v.iter().all(|v| !v.swallow));
    let off = Taken { print: false, shot: 0, film: 0, ..ALL };
    let v = run(&mut m, off, &[(LWIN, true), (shift, true), (s, true), (s, false), (shift, false), (LWIN, false), (PRINT, true), (PRINT, false)]);
    assert!(events(&v).is_empty() && v.iter().all(|v| !v.swallow));
  }

  #[test]
  fn saved_keys_are_read_and_odd_ones_turn_the_key_off() {
    assert_eq!(chord("Super+Shift+KeyS"), WIN | SHIFT | 0x53);
    assert_eq!(chord("Ctrl+Alt+Digit4"), CTRL | MENU | 0x34);
    assert_eq!(chord("F12"), 0x7B);
    for odd in ["", "Shift", "Super+", "Key", "KeySS", "F0", "F25", "Ctrl+Nope", "Ctrl+é"] {
      assert_eq!(chord(odd), 0, "{odd}");
    }
  }

  #[test]
  fn what_is_not_taken_passes() {
    let mut m = Machine::default();
    let v = run(&mut m, Taken::default(), &[(LWIN, true), (0x56, true), (0x56, false), (LWIN, false), (ALT, true), (TAB, true), (TAB, false), (ALT, false)]);
    assert!(v.iter().all(|v| *v == Verdict::default()));
  }

  #[test]
  fn a_swallowed_press_swallows_its_release_and_repeats_once() {
    let mut m = Machine::default();
    let v = run(&mut m, ALL, &[(LWIN, true), (0x56, true), (0x56, true), (LWIN, false), (0x56, false), (0x56, true)]);
    assert_eq!(events(&v), [Pressed::Clipboard]);
    assert_eq!(v.iter().map(|v| v.swallow).collect::<Vec<_>>(), [false, true, true, false, true, false]);
  }

  #[test]
  fn slots_know_shift() {
    let mut m = Machine::default();
    let v = run(&mut m, ALL, &[(LWIN, true), (0x33, true), (0x33, false), (VK_LSHIFT.0, true), (0x31, true)]);
    assert_eq!(events(&v), [Pressed::Slot(2, false), Pressed::Slot(0, true)]);
    assert_eq!(events(&run(&mut Machine::default(), ALL, &[(LWIN, true), (0x30, true), (0x30, false), (0x39, true)])), [Pressed::Slot(9, false), Pressed::Slot(8, false)]);
  }

  #[test]
  fn a_release_missed_in_an_elevated_window_does_not_block_the_key() {
    let mut m = Machine::default();
    let lost = [(LWIN, true), (0x56, true), (LWIN, false)];
    assert_eq!(events(&run(&mut m, ALL, &lost)), [Pressed::Clipboard]);
    assert_eq!(events(&run(&mut m, ALL, &lost)), [Pressed::Clipboard]);
    let v = run(&mut m, ALL, &[(0x56, true), (0x56, false)]);
    assert!(v.iter().all(|v| !v.swallow) && m.held.is_empty());
    run(&mut m, ALL, &[(ALT, true), (TAB, true)]);
    assert!(m.settle(|_| false));
    run(&mut m, ALL, &[(LWIN, true), (0x41, true), (LWIN, false), (ALT, true)]);
    assert!(m.held.is_empty());
  }

  #[test]
  fn copying_text_needs_shift_and_leaves_start_shut() {
    let mut m = Machine::default();
    let v = run(&mut m, ALL, &[(LWIN, true), (VK_LSHIFT.0, true), (0x54, true), (0x54, true), (0x54, false), (VK_LSHIFT.0, false), (0x54, true), (0x54, false), (LWIN, false)]);
    assert_eq!(events(&v), [Pressed::CopyText]);
    assert!(v[2].swallow && v[4].swallow && !v[6].swallow);
  }

  #[test]
  fn alt_tab_holds_until_alt_is_released() {
    let mut m = Machine::default();
    let v = run(&mut m, ALL, &[(ALT, true), (TAB, true), (TAB, false), (0x42, true), (0x42, false), (VK_LSHIFT.0, true), (TAB, true), (VK_LSHIFT.0, false), (ALT, false), (0x42, true)]);
    assert_eq!(events(&v), [Pressed::Switch(1), Pressed::SwitchKey(0x42, Some('x')), Pressed::Switch(-1), Pressed::SwitchDone]);
    assert!(!v.last().unwrap().swallow && !v[8].swallow);
  }

  #[test]
  fn alt_and_the_key_left_of_one_stay_in_one_app() {
    let mut m = Machine::default();
    let keys = [(ALT, true), (LEFT_OF_ONE, true), (LEFT_OF_ONE, false), (VK_LSHIFT.0, true), (LEFT_OF_ONE, true), (LEFT_OF_ONE, false), (VK_LSHIFT.0, false), (TAB, true), (TAB, false), (ALT, false)];
    let v = run(&mut m, ALL, &keys);
    assert_eq!(events(&v), [Pressed::SwitchSame(1), Pressed::SwitchSame(-1), Pressed::Switch(1), Pressed::SwitchDone]);
    assert!(v[1].swallow && v[2].swallow && !v[9].swallow);
    let off = Taken { same_app: false, ..ALL };
    assert!(run(&mut m, off, &[(ALT, true), (LEFT_OF_ONE, true), (LEFT_OF_ONE, false), (ALT, false)]).iter().all(|v| *v == Verdict::default()));
    assert!(run(&mut m, ALL, &[(LEFT_OF_ONE, true), (LEFT_OF_ONE, false)]).iter().all(|v| *v == Verdict::default()));
  }

  #[test]
  fn a_release_missed_on_the_lock_screen_ends_the_switcher() {
    let mut m = Machine::default();
    run(&mut m, ALL, &[(ALT, true), (TAB, true)]);
    assert!(m.settle(|_| false));
    assert!(events(&run(&mut m, ALL, &[(TAB, true)])).is_empty());
  }

  fn hold(m: &mut Machine, buttons: bool) -> bool {
    m.held_long(Instant::now() + HOLD, |vk| vk == RCTRL || buttons && vk == VK_LBUTTON.0)
  }

  #[test]
  fn holding_the_key_alone_dictates() {
    let mut m = Machine::default();
    let talk = |v: Vec<Verdict>| v.into_iter().filter_map(|v| v.talk).collect::<Vec<_>>();
    assert!(talk(run(&mut m, ALL, &[(RCTRL, true), (RCTRL, true)])).is_empty());
    assert!(!m.held_long(Instant::now(), |_| true) && hold(&mut m, false) && !hold(&mut m, false));
    let v = run(&mut m, ALL, &[(RCTRL, true), (RCTRL, false)]);
    assert!(v[1].mask && v.iter().all(|v| !v.swallow));
    assert_eq!(talk(v), [Pressed::TalkDone]);
    assert!(talk(run(&mut m, ALL, &[(RCTRL, true), (RCTRL, false)])).is_empty() && !hold(&mut m, false));
  }

  #[test]
  fn a_combination_or_a_drag_does_not_dictate() {
    let mut m = Machine::default();
    run(&mut m, ALL, &[(RCTRL, true), (0x43, true)]);
    assert!(!hold(&mut m, false));
    run(&mut m, ALL, &[(0x43, false), (RCTRL, false), (RCTRL, true)]);
    assert!(!hold(&mut m, true));
    run(&mut m, ALL, &[(RCTRL, false), (VK_LSHIFT.0, true), (RCTRL, true)]);
    assert!(!hold(&mut m, false));
    run(&mut m, ALL, &[(RCTRL, false), (VK_LSHIFT.0, false), (RCTRL, true)]);
    assert!(hold(&mut m, false));
    assert_eq!(run(&mut m, ALL, &[(0x43, true)])[0].talk, Some(Pressed::TalkStop));
    run(&mut m, ALL, &[(RCTRL, false), (RCTRL, true)]);
    assert!(hold(&mut m, false) && m.lost_talk(|_| false) && !m.lost_talk(|_| false));
    run(&mut m, Taken { talk: 0, ..ALL }, &[(RCTRL, false), (RCTRL, true)]);
    assert!(!hold(&mut m, false));
  }

  #[test]
  fn bits_round_trip() {
    let t = Taken { start: true, clipboard: true, copy_text: true, talk: VK_RMENU.0, ..Default::default() };
    assert_eq!(Taken::from_bits(t.bits(), t.chords()), t);
  }
}
