use super::list::By;
use super::look::View;
use super::ops::Choice;
use super::place::Place;
use std::path::PathBuf;
use windows::Win32::UI::Input::KeyboardAndMouse::*;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Field {
  Address,
  Rename,
  Jump,
  Name,
  Search,
  Filter,
  Find,
  Swap,
  Before,
  After,
  Start,
  Tag,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Cmd {
  Open,
  NewTabHere,
  NewWindowHere,
  OtherSide,
  OpenWith,
  Cut,
  Copy,
  Paste,
  Zip,
  Tags,
  CopyPath,
  Rename,
  Bin,
  Erase,
  NewFolder,
  Terminal,
  Explorer,
  Pin,
  Properties,
  Undo,
  Redo,
  SelectAll,
  SelectNone,
  Invert,
  Refresh,
  Back,
  Forward,
  Up,
  NewTab,
  CloseTab,
  ReopenTab,
  NextTab,
  PrevTab,
  NewWindow,
  CloseWindow,
  Split,
  SwapSide,
  Address,
  Jump,
  Details,
  Grid,
  Columns,
  Hidden,
  Extensions,
  SaveTabs,
  Side,
  Views,
  New,
  More,
  Convert,
  Stash,
  Vault,
  Claude,
  Observatory,
  LunaTerminal,
  Space,
  Peek,
  PeekPane,
  Find,
  Filter,
  ShowIn,
  Weigh,
  Restore,
  Empty,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Do {
  Peek(super::peek::Tap),
  Run(Cmd),
  Tab(usize),
  CloseTab(usize),
  OnlyTab(usize),
  TabMenu(usize),
  Go(PathBuf),
  GoNew(PathBuf),
  Reveal(PathBuf),
  Other(PathBuf),
  ExtractAll,
  TagIt(u32),
  TagMenu(u32),
  TagName(u32),
  TagSave(u32),
  TagClean(u32),
  Row(u64, u32),
  RowMenu(u64, u32),
  Ground(u64),
  GroundMenu(u64),
  Sort(u64, By),
  Group(Option<By>),
  Pane(u64),
  View(View),
  Views,
  Sets,
  OpenSet(usize),
  DropSet(usize),
  SaveSet,
  SideMenu(PathBuf, bool),
  Unfold(PathBuf),
  Unpin(PathBuf),
  PinIt(PathBuf),
  Eject(String),
  Suggest(usize),
  Found(usize),
  Answer(Choice),
  Every,
  Grab(super::app::Shift),
  EraseNow,
  ClearNow,
  Shut,
  Sift(u64, super::sieve::Ask),
  Search(super::search::Ask),
  Names(super::names::Ask),
  StopWeighing(u64),
  Stop(u64),
  Admin,
  ForGood,
  LookAsAdmin(u64),
  Quiet,
  Menu(super::menu::Do),
  Held(super::holders::Do),
  Minimize,
  Maximize,
  Close,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Chord {
  pub ctrl: bool,
  pub shift: bool,
  pub alt: bool,
  pub key: u16,
}

const fn key(k: VIRTUAL_KEY) -> Chord {
  Chord { ctrl: false, shift: false, alt: false, key: k.0 }
}

const fn ctrl(k: VIRTUAL_KEY) -> Chord {
  Chord { ctrl: true, ..key(k) }
}

const fn alt(k: VIRTUAL_KEY) -> Chord {
  Chord { alt: true, ..key(k) }
}

const fn shift(c: Chord) -> Chord {
  Chord { shift: true, ..c }
}

impl Chord {
  pub fn words(&self) -> String {
    let mut out = String::new();
    for (on, name) in [(self.ctrl, "Ctrl+"), (self.alt, "Alt+"), (self.shift, "Shift+")] {
      if on {
        out.push_str(name);
      }
    }
    out.push_str(match VIRTUAL_KEY(self.key) {
      VK_RETURN => "Enter",
      VK_DELETE => "Del",
      VK_BACK => "Backspace",
      VK_TAB => "Tab",
      VK_SPACE => "Space",
      VK_LEFT => "Left",
      VK_RIGHT => "Right",
      VK_UP => "Up",
      VK_OEM_2 => "/",
      VK_OEM_5 => "\\",
      VK_OEM_PERIOD => ".",
      k if (VK_F1.0..=VK_F12.0).contains(&k.0) => return format!("{out}F{}", k.0 - VK_F1.0 + 1),
      k => return format!("{out}{}", k.0 as u8 as char),
    });
    out
  }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Seen {
  pub picked: usize,
  pub folders: usize,
  pub can_paste: bool,
  pub place: Place,
  pub pdf: bool,
  pub luna: super::luna::Luna,
}

type Fits = fn(&Seen) -> bool;

pub struct Action {
  pub cmd: Cmd,
  pub id: &'static str,
  pub name: &'static str,
  pub icon: char,
  pub keys: &'static [Chord],
  pub letter: Option<char>,
  pub fits: Fits,
  pub danger: bool,
}

fn always(_: &Seen) -> bool {
  true
}

fn some(s: &Seen) -> bool {
  s.picked > 0
}

fn loose(s: &Seen) -> bool {
  s.picked > 0 && s.place.archive().is_none()
}

fn about(s: &Seen) -> bool {
  loose(s) || s.picked == 0 && s.place.real()
}

fn named(s: &Seen) -> bool {
  s.picked > 0 || !matches!(s.place, Place::Tag { .. })
}

fn zip(s: &Seen) -> bool {
  s.picked > 0 || s.place.archive().is_some()
}

fn one(s: &Seen) -> bool {
  s.picked == 1 && loose(s)
}

fn one_file(s: &Seen) -> bool {
  s.picked == 1 && s.folders == 0
}

fn one_folder(s: &Seen) -> bool {
  s.picked == 1 && s.folders == 1
}

fn none(s: &Seen) -> bool {
  s.picked == 0 && s.place.real()
}

fn paste(s: &Seen) -> bool {
  s.can_paste && folder(s)
}

fn any_folder(s: &Seen) -> bool {
  s.picked == 0 || s.folders > 0
}

fn folder(s: &Seen) -> bool {
  none(s) || one_folder(s) && loose(s)
}

fn files(s: &Seen) -> bool {
  s.picked > 0 && s.folders == 0
}

fn bar_files(s: &Seen) -> bool {
  s.luna.bar && files(s)
}

fn bar_some(s: &Seen) -> bool {
  s.luna.bar && some(s)
}

fn luna_files(s: &Seen) -> bool {
  s.luna.up && files(s)
}

fn luna_pdf(s: &Seen) -> bool {
  s.luna.up && s.pdf
}

fn luna_folder(s: &Seen) -> bool {
  s.luna.up && folder(s)
}

fn bar_folder(s: &Seen) -> bool {
  s.luna.bar && folder(s)
}

const fn a(cmd: Cmd, id: &'static str, name: &'static str, icon: char, keys: &'static [Chord]) -> Action {
  Action { cmd, id, name, icon, keys, letter: None, fits: always, danger: false }
}

impl Action {
  const fn when(self, fits: Fits) -> Action {
    Action { fits, ..self }
  }

  const fn letter(self, letter: char) -> Action {
    Action { letter: Some(letter), ..self }
  }

  const fn danger(self) -> Action {
    Action { danger: true, ..self }
  }
}

pub static ACTIONS: &[Action] = &[
  a(Cmd::Open, "open", "Open", '\u{E8E5}', &[key(VK_RETURN)]).when(some),
  a(Cmd::NewTabHere, "open-tab", "Open in a new tab", '\u{E8A7}', &[ctrl(VK_RETURN)]).when(one_folder),
  a(Cmd::NewWindowHere, "open-window", "Open in a new window", '\u{E78B}', &[]).when(one_folder),
  a(Cmd::OtherSide, "open-beside", "Open beside this folder", '\u{E90C}', &[]).when(one_folder),
  a(Cmd::OpenWith, "open-with", "Open with", '\u{E7AC}', &[]).letter('O').when(one_file),
  a(Cmd::Cut, "cut", "Cut", '\u{E8C6}', &[ctrl(VK_X)]).letter('X').when(loose),
  a(Cmd::Copy, "copy", "Copy", '\u{E8C8}', &[ctrl(VK_C), ctrl(VK_INSERT)]).letter('C').when(some),
  a(Cmd::Paste, "paste", "Paste", '\u{E77F}', &[ctrl(VK_V), shift(key(VK_INSERT))]).letter('V').when(paste),
  a(Cmd::Zip, "zip", "Compress or extract", '\u{F012}', &[]).letter('Z').when(zip),
  a(Cmd::Tags, "tags", "Tags", '\u{E8EC}', &[ctrl(VK_G)]).letter('G').when(loose),
  a(Cmd::CopyPath, "copy-path", "Copy path", '\u{E71B}', &[shift(ctrl(VK_C))]).letter('P').when(named),
  a(Cmd::Rename, "rename", "Rename", '\u{E8AC}', &[key(VK_F2)]).letter('R').when(some),
  a(Cmd::Bin, "delete", "Delete", '\u{E74D}', &[key(VK_DELETE), ctrl(VK_D)]).letter('D').when(loose),
  a(Cmd::Erase, "erase", "Delete for good", '\u{E74D}', &[shift(key(VK_DELETE))]).when(loose).danger(),
  a(Cmd::NewFolder, "new-folder", "New folder", '\u{E8F4}', &[shift(ctrl(VK_N))]).when(none),
  a(Cmd::Terminal, "terminal", "Open a terminal here", '\u{E756}', &[]).letter('T').when(folder),
  a(Cmd::Explorer, "explorer", "Open in File Explorer", '\u{EC50}', &[]).when(folder),
  a(Cmd::Pin, "pin", "Pin to the sidebar", '\u{E718}', &[]).when(folder),
  a(Cmd::Properties, "properties", "Properties", '\u{E946}', &[alt(VK_RETURN)]).letter('I').when(about),
  a(Cmd::Undo, "undo", "Undo", '\u{E7A7}', &[ctrl(VK_Z)]),
  a(Cmd::Redo, "redo", "Redo", '\u{E7A6}', &[ctrl(VK_Y), shift(ctrl(VK_Z))]),
  a(Cmd::SelectAll, "select-all", "Select all", '\u{E8B3}', &[ctrl(VK_A)]),
  a(Cmd::SelectNone, "select-none", "Select nothing", '\u{E8E6}', &[]),
  a(Cmd::Invert, "invert", "Turn the selection around", '\u{E8E6}', &[shift(ctrl(VK_A))]),
  a(Cmd::Refresh, "refresh", "Refresh", '\u{E72C}', &[key(VK_F5), ctrl(VK_R)]),
  a(Cmd::Back, "back", "Back", '\u{E72B}', &[alt(VK_LEFT), key(VK_BACK), key(VK_BROWSER_BACK)]),
  a(Cmd::Forward, "forward", "Forward", '\u{E72A}', &[alt(VK_RIGHT), key(VK_BROWSER_FORWARD)]),
  a(Cmd::Up, "up", "Up", '\u{E74A}', &[alt(VK_UP)]),
  a(Cmd::NewTab, "new-tab", "New tab", '\u{E710}', &[ctrl(VK_T)]),
  a(Cmd::CloseTab, "close-tab", "Close tab", '\u{E711}', &[ctrl(VK_W), ctrl(VK_F4)]),
  a(Cmd::ReopenTab, "reopen-tab", "Open the closed tab again", '\u{E7A7}', &[shift(ctrl(VK_T))]),
  a(Cmd::NextTab, "next-tab", "Next tab", '\u{E76C}', &[ctrl(VK_TAB)]),
  a(Cmd::PrevTab, "previous-tab", "Previous tab", '\u{E76B}', &[shift(ctrl(VK_TAB))]),
  a(Cmd::NewWindow, "new-window", "New window", '\u{E78B}', &[ctrl(VK_N)]),
  a(Cmd::CloseWindow, "close-window", "Close window", '\u{E711}', &[shift(ctrl(VK_W))]),
  a(Cmd::Split, "split", "Two folders side by side", '\u{E90C}', &[ctrl(VK_OEM_5)]),
  a(Cmd::SwapSide, "other-side", "Go to the other side", '\u{E8AB}', &[key(VK_F6)]),
  a(Cmd::Address, "address", "Edit the address", '\u{E8AD}', &[ctrl(VK_L), alt(VK_D), key(VK_F4)]),
  a(Cmd::Jump, "jump", "Jump to a folder", '\u{E721}', &[key(VK_OEM_2), ctrl(VK_P)]),
  a(Cmd::Details, "details", "Details", '\u{EA37}', &[shift(ctrl(VK_6))]),
  a(Cmd::Grid, "grid", "Grid", '\u{F0E2}', &[shift(ctrl(VK_2))]),
  a(Cmd::Columns, "columns", "Columns", '\u{E8C0}', &[shift(ctrl(VK_3))]),
  a(Cmd::Hidden, "hidden", "Show hidden files", '\u{E7B3}', &[ctrl(VK_H)]),
  a(Cmd::Extensions, "extensions", "Show file extensions", '\u{E8EC}', &[]),
  a(Cmd::SaveTabs, "save-tabs", "Save these tabs", '\u{E74E}', &[ctrl(VK_S)]),
  a(Cmd::Views, "view", "View and sort", '\u{E8CB}', &[]).when(none),
  a(Cmd::New, "new", "New", '\u{E710}', &[]).letter('N').when(none),
  a(Cmd::More, "more", "More from Windows", '\u{E712}', &[]).letter('M'),
  a(Cmd::Convert, "convert", "Convert", '\u{E8AB}', &[]).when(bar_files),
  a(Cmd::Stash, "stash", "Add to Stash", '\u{E7B8}', &[]).when(bar_some),
  a(Cmd::Vault, "vault", "Send to the vault", '\u{E70B}', &[]).when(luna_files),
  a(Cmd::Claude, "claude", "Send to Claude", '\u{E99A}', &[]).when(bar_some),
  a(Cmd::Observatory, "observatory", "Send to the Observatory", '\u{E7BE}', &[]).when(luna_pdf),
  a(Cmd::LunaTerminal, "luna-terminal", "Open a Luna terminal here", '\u{E756}', &[]).when(luna_folder),
  a(Cmd::Space, "space", "Show what takes space", '\u{EDA2}', &[]).when(bar_folder),
  a(Cmd::Side, "sidebar", "Show the sidebar", '\u{E700}', &[ctrl(VK_B)]),
  a(Cmd::Peek, "preview", "Preview", '\u{E8FF}', &[key(VK_SPACE)]),
  a(Cmd::PeekPane, "preview-pane", "Show the preview pane", '\u{E8FF}', &[alt(VK_P)]),
  a(Cmd::Find, "search", "Search by name", '\u{E721}', &[ctrl(VK_F), key(VK_F3), ctrl(VK_E)]),
  a(Cmd::Filter, "filter", "Filter this list", '\u{E71C}', &[shift(ctrl(VK_F))]),
  a(Cmd::ShowIn, "show-in", "Show in its folder", '\u{E838}', &[shift(ctrl(VK_E))]).letter('F').when(one),
  a(Cmd::Weigh, "folder-sizes", "Work out folder sizes", '\u{E9D9}', &[shift(ctrl(VK_S))]).letter('S').when(any_folder),
  a(Cmd::Restore, "restore", "Restore", '\u{E7A7}', &[]).letter('R').when(some),
  a(Cmd::Empty, "empty-bin", "Empty the Recycle Bin", '\u{E74D}', &[]).danger(),
];

pub static MENU: &[&[Cmd]] = &[
  &[Cmd::Open, Cmd::NewTabHere, Cmd::NewWindowHere, Cmd::OtherSide, Cmd::OpenWith, Cmd::ShowIn],
  &[Cmd::Cut, Cmd::Copy, Cmd::Paste, Cmd::CopyPath],
  &[Cmd::New, Cmd::NewFolder, Cmd::Rename, Cmd::Bin, Cmd::Erase, Cmd::Zip, Cmd::Tags],
  &[Cmd::Convert, Cmd::Stash, Cmd::Vault, Cmd::Claude, Cmd::Observatory],
  &[Cmd::Pin, Cmd::Terminal, Cmd::LunaTerminal, Cmd::Space, Cmd::Weigh, Cmd::Explorer],
  &[Cmd::Views, Cmd::Properties, Cmd::More],
];

pub static OFF_AT_FIRST: &[Cmd] = &[Cmd::NewWindowHere, Cmd::NewFolder, Cmd::Erase];

pub static BIN_MENU: &[&[Cmd]] = &[&[Cmd::Restore, Cmd::Erase], &[Cmd::Empty], &[Cmd::Views]];

pub fn offered(c: Cmd, s: &Seen) -> bool {
  s.place.allows(c, s.picked) && (action(c).fits)(s)
}

pub fn action(cmd: Cmd) -> &'static Action {
  ACTIONS.iter().find(|a| a.cmd == cmd).unwrap_or(&ACTIONS[0])
}

pub fn pressed(c: Chord) -> Option<Cmd> {
  ACTIONS.iter().find(|a| a.keys.contains(&c)).map(|a| a.cmd)
}

pub fn tip(cmd: Cmd) -> String {
  let a = action(cmd);
  match a.keys.first() {
    Some(k) => format!("{} ({})", a.name, k.words()),
    None => a.name.into(),
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::files::luna::Luna;
  use std::collections::HashSet;

  #[test]
  fn every_command_is_listed_once_and_no_key_or_letter_does_two_things() {
    let ids: HashSet<_> = ACTIONS.iter().map(|a| a.id).collect();
    let cmds: HashSet<_> = ACTIONS.iter().map(|a| a.cmd).collect();
    assert_eq!((ids.len(), cmds.len()), (ACTIONS.len(), ACTIONS.len()));
    let keys: Vec<_> = ACTIONS.iter().flat_map(|a| a.keys).collect();
    assert!(keys.iter().enumerate().all(|(i, k)| !keys[..i].contains(k)));
    let letters: Vec<_> = MENU.iter().flat_map(|g| *g).filter_map(|c| action(*c).letter).collect();
    assert_eq!(letters.iter().collect::<HashSet<_>>().len(), letters.len());
  }

  #[test]
  fn only_what_fits_is_offered() {
    let given = |picked, folders, can_paste, pdf, luna: Luna| {
      let s = Seen { picked, folders, can_paste, place: Place::Folder("C:\\".into()), pdf, luna };
      MENU.iter().flat_map(|g| *g).filter(|c| offered(**c, &s)).copied().collect::<Vec<_>>()
    };
    let offered = |picked, folders, can_paste| given(picked, folders, can_paste, false, Luna::default());
    let ground = offered(0, 0, false);
    assert!(ground.contains(&Cmd::New) && !ground.contains(&Cmd::Bin) && !ground.contains(&Cmd::Paste));
    let file = offered(1, 0, true);
    assert!(file.contains(&Cmd::OpenWith) && file.contains(&Cmd::Rename) && !file.contains(&Cmd::Paste) && !file.contains(&Cmd::NewTabHere));
    let many = offered(3, 1, true);
    assert!(many.contains(&Cmd::Bin) && many.contains(&Cmd::Rename) && !many.contains(&Cmd::ShowIn) && !many.contains(&Cmd::Terminal));
    let all = Luna { up: true, bar: true };
    let mine = [Cmd::Convert, Cmd::Stash, Cmd::Vault, Cmd::Claude, Cmd::Observatory, Cmd::LunaTerminal, Cmd::Space];
    let of = |list: Vec<Cmd>| mine.into_iter().filter(|c| list.contains(c)).collect::<Vec<_>>();
    assert_eq!(of(given(1, 0, false, true, Luna::default())), []);
    assert_eq!(of(given(1, 0, false, true, Luna { up: true, bar: false })), [Cmd::Vault, Cmd::Observatory]);
    assert_eq!(of(given(1, 0, false, true, all)), mine[..5]);
    assert_eq!(of(given(1, 1, false, false, all)), [Cmd::Stash, Cmd::Claude, Cmd::LunaTerminal, Cmd::Space]);
    assert_eq!(of(given(3, 1, false, false, all)), [Cmd::Stash, Cmd::Claude]);
    assert_eq!(of(given(0, 0, false, false, all)), [Cmd::LunaTerminal, Cmd::Space]);
  }

  #[test]
  fn shortcuts_read_like_the_keys() {
    assert_eq!(tip(Cmd::ReopenTab), "Open the closed tab again (Ctrl+Shift+T)");
    assert_eq!(tip(Cmd::Jump), "Jump to a folder (/)");
    assert_eq!(pressed(key(VK_F5)), Some(Cmd::Refresh));
  }
}
