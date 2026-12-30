use super::act::{Cmd, Do, Field};
use super::app::{one, App, Over, Want, Win};
use super::holders::{Do as Step, Stage};
use super::icons::Icons;
use super::menu::Do as Pick;
use super::model::Got;
use super::ops::{Choice, Kind};
use super::work::{Msg, Post};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Receiver};
use std::time::{Duration, Instant};

pub struct Try {
  pub a: App,
  rx: Receiver<Msg>,
  root: PathBuf,
  _dir: tempfile::TempDir,
}

impl Drop for Try {
  fn drop(&mut self) {
    super::ops::tests::empty_bin_of(&self.root);
  }
}

impl Try {
  pub fn new(files: &[(&str, &str)]) -> Try {
    crate::sys::com_worker();
    let dir = tempfile::Builder::new().prefix("luna-ops-try").tempdir().unwrap();
    let root = super::paths::real(dir.path()).unwrap();
    for (n, text) in files {
      let p = root.join("f").join(n);
      fs::create_dir_all(p.parent().unwrap()).unwrap();
      fs::write(p, text).unwrap();
    }
    fs::create_dir_all(root.join("f/to")).unwrap();
    fs::create_dir_all(root.join("data")).unwrap();
    let (tx, rx) = channel();
    let mut a = App::new(Post { tx, wake: 0 }, root.join("data"), Icons::default(), true);
    a.wins.push(Win::new(1));
    let mut t = Try { a, rx, root, _dir: dir };
    let here = t.at("");
    t.a.new_tab(0, here);
    t.settle();
    t
  }

  pub fn at(&self, p: &str) -> PathBuf {
    let f = self.root.join("f");
    if p.is_empty() { f } else { f.join(p.replace('/', "\\")) }
  }

  fn text(&self, p: &str) -> String {
    fs::read_to_string(self.at(p)).unwrap_or_else(|_| "(gone)".into())
  }

  pub fn until(&mut self, what: &str, done: impl Fn(&App) -> bool) {
    let end = Instant::now() + Duration::from_secs(20);
    while !done(&self.a) {
      assert!(Instant::now() < end, "waited too long for {what}");
      let mut next = vec![];
      self.a.timers(&mut next);
      if let Ok(m) = self.rx.recv_timeout(Duration::from_millis(20)) {
        self.a.on(m);
      }
    }
  }

  pub fn settle(&mut self) {
    self.until("the folder", |a| a.wins.iter().all(|w| w.book.panes().all(|p| matches!(p.got, Got::Ready) && p.stale.is_none())));
  }

  pub fn quiet(&mut self) {
    self.until("the job", |a| a.jobs.is_empty());
    self.settle();
  }

  fn quiet_job(&mut self) {
    self.until("the job", |a| a.jobs.is_empty());
  }

  fn asked(&mut self) {
    self.until("the question", |a| matches!(a.wins[0].over, Some(Over::Clash { .. })));
  }

  pub fn pick(&mut self, name: &str) {
    self.until(name, |a| a.wins[0].book.pane().list.find(name).is_some());
    let p = self.a.wins[0].book.pane_mut();
    let i = p.list.find(name).unwrap();
    p.only(i as u32);
  }

  pub fn act(&mut self, d: Do) {
    self.a.act(0, d, (0.0, 0.0));
  }
}

#[test]
fn a_file_with_the_same_name_is_safe_until_answered_and_comes_back_on_undo() {
  let mut t = Try::new(&[("a.txt", "new"), ("to/a.txt", "old")]);
  let put = |t: &mut Try| {
    let (from, to) = (vec![t.at("a.txt")], t.at("to"));
    t.a.put(0, Some(Kind::Copy), from, to);
    t.asked();
    assert_eq!(t.text("to/a.txt"), "old");
  };
  put(&mut t);
  t.act(Do::Shut);
  t.quiet();
  assert_eq!((t.text("a.txt"), t.text("to/a.txt")), ("new".into(), "old".into()));
  put(&mut t);
  t.act(Do::Answer(Choice::Both));
  t.quiet();
  assert_eq!((t.text("to/a.txt").as_str(), fs::read_dir(t.at("to")).unwrap().count()), ("old", 2));
  put(&mut t);
  t.act(Do::Answer(Choice::Replace));
  t.quiet();
  assert_eq!(t.text("to/a.txt"), "new");
  t.a.run(0, Cmd::Undo);
  t.quiet();
  assert_eq!((t.text("a.txt"), t.text("to/a.txt")), ("new".into(), "old".into()));
}

#[test]
fn two_questions_wait_for_each_other_and_closing_the_window_says_no() {
  let mut t = Try::new(&[("a.txt", "a2"), ("b.txt", "b2"), ("to/a.txt", "a1"), ("to/b.txt", "b1")]);
  for n in ["a.txt", "b.txt"] {
    let (from, to) = (vec![t.at(n)], t.at("to"));
    t.a.put(0, Some(Kind::Move), from, to);
  }
  t.asked();
  std::thread::sleep(Duration::from_millis(300));
  t.act(Do::Answer(Choice::Skip));
  t.asked();
  t.a.close(0);
  t.until("the jobs", |a| a.jobs.is_empty());
  assert_eq!(["a.txt", "b.txt", "to/a.txt", "to/b.txt"].map(|p| t.text(p)), ["a2", "b2", "a1", "b1"]);
}

#[test]
fn delete_goes_to_the_bin_and_back_and_for_good_only_after_a_yes() {
  let mut t = Try::new(&[("a.txt", "keep me")]);
  t.pick("a.txt");
  t.a.run(0, Cmd::Bin);
  t.quiet();
  assert_eq!(t.text("a.txt"), "(gone)");
  t.a.run(0, Cmd::Undo);
  t.quiet();
  assert_eq!(t.text("a.txt"), "keep me");
  t.pick("a.txt");
  t.a.run(0, Cmd::Erase);
  assert!(matches!(t.a.wins[0].over, Some(Over::Erase(_))) && t.a.jobs.is_empty());
  t.act(Do::Shut);
  assert!(t.a.wins[0].over.is_none() && t.a.jobs.is_empty());
  assert_eq!(t.text("a.txt"), "keep me");
  t.pick("a.txt");
  t.a.run(0, Cmd::Erase);
  t.act(Do::EraseNow);
  t.quiet();
  assert_eq!(t.text("a.txt"), "(gone)");
}

#[test]
fn a_new_file_is_named_at_once_and_comes_back_whole_after_undo() {
  let mut t = Try::new(&[("New text file.txt", "mine")]);
  t.act(Do::GroundMenu(t.a.wins[0].book.pane().id));
  t.act(Do::Menu(Pick::New));
  assert!(matches!(&t.a.wins[0].over, Some(Over::Menu { lines, .. }) if lines.len() > 2));
  t.until("the kinds", |a| a.kinds.is_some());
  t.act(Do::Menu(Pick::Text));
  t.quiet();
  t.until("the name", |a| a.wins[0].typing == Some(Field::Rename));
  assert_eq!((t.text("New text file.txt").as_str(), t.text("New text file (2).txt").as_str()), ("mine", ""));
  t.a.wins[0].stop_typing();
  fs::write(t.at("New text file (2).txt"), "typed later").unwrap();
  t.a.run(0, Cmd::Undo);
  t.quiet();
  assert_eq!((t.text("New text file.txt").as_str(), t.text("New text file (2).txt").as_str()), ("mine", "(gone)"));
  t.a.run(0, Cmd::Redo);
  t.quiet();
  assert_eq!(t.text("New text file (2).txt"), "typed later");
  t.a.run(0, Cmd::Undo);
  t.quiet();
  fs::write(t.at("New text file (2).txt"), "another").unwrap();
  t.a.run(0, Cmd::Redo);
  t.quiet();
  assert_eq!(t.text("New text file (2).txt"), "another");
}

#[test]
fn what_uses_a_file_is_shown_and_the_rest_is_done_after_it_lets_go() {
  let mut t = Try::new(&[("a.txt", "a"), ("held.txt", "h")]);
  let held = super::ops::tests::hold(&t.at("held.txt"));
  for n in ["a.txt", "held.txt"] {
    let p = t.a.wins[0].book.pane_mut();
    let i = p.list.find(n).unwrap() as u32;
    p.picked.set(i, true);
  }
  t.a.run(0, Cmd::Bin);
  t.quiet();
  t.until("the app", |a| matches!(&a.wins[0].over, Some(Over::Held(h)) if h.stage == Stage::Ready));
  let Some(Over::Held(h)) = &t.a.wins[0].over else { unreachable!() };
  assert!(h.list.iter().any(|x| x.pid == std::process::id()) && h.closable().is_empty(), "{:?}", h.list);
  assert_eq!((t.text("a.txt").as_str(), h.path.clone()), ("(gone)", t.at("held.txt")));
  t.act(Do::Held(Step::Close));
  t.act(Do::Held(Step::Force));
  t.act(Do::Held(Step::ForceNow));
  assert!(matches!(&t.a.wins[0].over, Some(Over::Held(h)) if h.stage == Stage::Ready));
  t.a.enter_key(0);
  t.until("the same answer", |a| matches!(&a.wins[0].over, Some(Over::Held(h)) if h.stage == Stage::Ready) && a.jobs.is_empty());
  drop(held);
  t.act(Do::Held(Step::Again));
  t.quiet();
  assert!(t.a.wins[0].over.is_none());
  assert_eq!(t.text("held.txt"), "(gone)");
  t.a.run(0, Cmd::Undo);
  t.quiet();
  t.a.run(0, Cmd::Undo);
  t.quiet();
  assert_eq!((t.text("a.txt"), t.text("held.txt")), ("a".into(), "h".into()));
}

#[test]
fn a_new_name_that_is_taken_or_not_allowed_changes_nothing() {
  let mut t = Try::new(&[("a.txt", "a"), ("b.txt", "b")]);
  let name = |t: &mut Try, to: &str| {
    t.pick("a.txt");
    t.a.run(0, Cmd::Rename);
    t.a.wins[0].edit(Field::Rename).set(to);
    t.a.enter_key(0);
  };
  name(&mut t, "con.txt");
  assert!(t.a.wins[0].rename.is_some() && t.a.wins[0].note.as_ref().is_some_and(|n| n.bad));
  t.a.wins[0].stop_typing();
  name(&mut t, "b.txt");
  t.until("the answer", |a| a.jobs.is_empty() || matches!(a.wins[0].over, Some(Over::Clash { .. })));
  if t.a.wins[0].over.is_some() {
    t.act(Do::Shut);
  }
  t.quiet();
  assert_eq!((t.text("a.txt"), t.text("b.txt")), ("a".into(), "b".into()));
  name(&mut t, "c.txt");
  t.quiet();
  assert_eq!((t.text("a.txt").as_str(), t.text("c.txt").as_str()), ("(gone)", "a"));
}

#[test]
fn a_folder_shows_what_other_programs_change() {
  let mut t = Try::new(&[("a.txt", "a")]);
  fs::write(t.at("later.txt"), "x").unwrap();
  t.until("the new file", |a| a.wins[0].book.pane().list.find("later.txt").is_some());
  fs::remove_file(t.at("a.txt")).unwrap();
  t.until("the old file to go", |a| a.wins[0].book.pane().list.find("a.txt").is_none());
}

#[test]
fn tabs_and_splits_come_back_and_a_bad_start_does_not_bring_them_back_twice() {
  let mut t = Try::new(&[("a.txt", "a")]);
  let to = t.at("to");
  t.a.new_tab(0, to.clone());
  t.a.run(0, Cmd::Split);
  t.a.wins[0].book.tab_mut().part = 0.3;
  t.a.save();
  let again = |dir: &Path| {
    let (tx, rx) = channel();
    let mut a = App::new(Post { tx, wake: 0 }, dir.into(), Icons::default(), true);
    a.on(Msg::Open(None));
    (a, rx)
  };
  let data = t.root.join("data");
  let (mut a, _rx) = again(&data);
  let Some(Want::Window(k)) = a.wants.pop() else { panic!("no window") };
  assert_eq!((k.tabs.len(), k.on, k.tabs[1].panes.len(), k.tabs[1].part), (2, 1, 2, 0.3));
  assert_eq!(k.tabs[1].panes[0], to);
  a.keep = false;
  let (mut a, _rx) = again(&data);
  let Some(Want::Window(k)) = a.wants.pop() else { panic!("no window") };
  assert_eq!(k.tabs, one(super::paths::home()).tabs);
  a.keep = false;
}

#[test]
fn going_back_returns_to_the_same_place() {
  let mut t = Try::new(&[("a.txt", "a"), ("to/b.txt", "b")]);
  let (to, first) = (t.at("to"), t.at(""));
  t.pick("to");
  t.a.run(0, Cmd::Open);
  t.until("the way in", |a| a.wins[0].book.pane().place.folder().ends_with("to"));
  t.settle();
  assert!(t.a.wins[0].book.pane().list.find("b.txt").is_some());
  t.a.run(0, Cmd::Back);
  t.settle();
  let p = t.a.wins[0].book.pane();
  assert_eq!((p.place.folder(), p.picked_items().len()), (first.as_path(), 1));
  t.a.run(0, Cmd::Forward);
  t.settle();
  assert_eq!(t.a.wins[0].book.pane().place.folder(), to);
}

impl Try {
  fn names(&self) -> Vec<String> {
    let p = self.a.wins[0].book.pane();
    p.sorted.rows.iter().map(|i| p.list.name(*i as usize).to_string()).collect()
  }

  fn write(&mut self, f: Field, text: &str) {
    self.a.wins[0].edit(f).set(text);
    self.a.typed(0, f);
  }
}

#[test]
fn a_filter_keeps_every_action_on_what_is_shown() {
  let mut t = Try::new(&[("keep.doc", "k"), ("drop1.txt", "1"), ("drop2.txt", "2")]);
  t.a.run(0, Cmd::Filter);
  t.pick("keep.doc");
  t.write(Field::Filter, "drop");
  t.until("the filter", |a| a.wins[0].book.pane().sorted.rows.len() == 2);
  assert_eq!(t.a.wins[0].book.pane().picked.len(), 0);
  t.a.wins[0].stop_typing();
  t.a.run(0, Cmd::SelectAll);
  assert_eq!(t.a.wins[0].book.pane().paths().len(), 2);
  t.a.run(0, Cmd::Bin);
  t.quiet();
  assert_eq!(["keep.doc", "drop1.txt", "drop2.txt"].map(|n| t.at(n).exists()), [true, false, false]);
  fs::write(t.at("drop3.txt"), "3").unwrap();
  fs::write(t.at("other.txt"), "o").unwrap();
  t.until("the new file", |a| a.wins[0].book.pane().list.find("drop3.txt").is_some());
  t.settle();
  assert_eq!(t.names(), ["drop3.txt"]);
  (0..3).for_each(|_| t.a.back(0));
  t.until("all of it", |a| a.wins[0].book.pane().sorted.rows.len() == 4);
  assert!(t.a.wins[0].book.pane().sift.is_none());
}

#[test]
fn a_search_finds_below_acts_and_shows_the_file_in_its_folder() {
  let mut t = Try::new(&[("deep/er/Report one.txt", "1"), ("report two.txt", "2"), ("other.txt", "3")]);
  t.a.run(0, Cmd::Find);
  t.write(Field::Search, "r");
  assert!(t.a.wins[0].book.pane().place.real());
  t.write(Field::Search, "report");
  t.settle();
  let mut found = t.names();
  found.sort();
  assert_eq!(found, ["Report one.txt", "report two.txt"]);
  t.pick("report two.txt");
  t.a.run(0, Cmd::Bin);
  t.quiet();
  t.until("the row to go", |a| a.wins[0].book.pane().sorted.rows.len() == 1);
  t.pick("Report one.txt");
  t.a.run(0, Cmd::ShowIn);
  t.settle();
  let er = t.at("deep/er");
  let p = t.a.wins[0].book.pane();
  assert!(p.place.is(&er));
  assert_eq!(p.paths(), [er.join("Report one.txt")]);
  t.a.run(0, Cmd::Back);
  t.settle();
  assert_eq!(t.names(), ["Report one.txt"]);
  (0..3).for_each(|_| t.a.back(0));
  t.settle();
  let here = t.at("");
  assert!(t.a.wins[0].book.pane().place.is(&here));
}

#[test]
fn many_names_change_at_once_and_one_undo_brings_them_back() {
  let mut t = Try::new(&[("a.txt", "a"), ("b.txt", "b"), ("c.md", "c")]);
  t.pick("a.txt");
  for n in ["b.txt", "c.md"] {
    let p = t.a.wins[0].book.pane_mut();
    let i = p.list.find(n).unwrap() as u32;
    p.picked.set(i, true);
  }
  t.a.run(0, Cmd::Rename);
  let ready = |a: &App| matches!(&a.wins[0].over, Some(Over::Names(b)) if b.ready());
  t.write(Field::Find, "b");
  t.write(Field::Swap, "a");
  t.until("the clash", |a| matches!(&a.wins[0].over, Some(Over::Names(b)) if b.say().1));
  t.a.enter_key(0);
  assert!(t.a.jobs.is_empty() && t.a.wins[0].over.is_some());
  t.write(Field::Find, "");
  t.write(Field::Before, "x ");
  t.act(Do::Names(super::names::Ask::Number(super::names::Number::After)));
  t.write(Field::Start, "08");
  t.until("the new names", ready);
  t.a.enter_key(0);
  t.quiet();
  assert_eq!(["x a 08.txt", "x b 09.txt", "x c 10.md"].map(|n| t.text(n)), ["a", "b", "c"]);
  assert_eq!(t.a.wins[0].book.pane().picked.len(), 3);
  t.a.run(0, Cmd::Undo);
  t.quiet();
  assert_eq!(["a.txt", "b.txt", "c.md"].map(|n| t.text(n)), ["a", "b", "c"]);
}

#[test]
fn folders_are_measured_when_asked_and_sort_by_that_size() {
  let big = "x".repeat(200_000);
  let mut t = Try::new(&[("large/in/x.bin", &big), ("small/x.bin", "12"), ("file.txt", "1")]);
  let id = t.a.wins[0].book.pane().id;
  t.act(Do::Sort(id, super::list::By::Size));
  t.a.run(0, Cmd::Weigh);
  t.until("the sizes", |a| a.weighing.is_empty());
  t.until("the order", |a| { let p = a.wins[0].book.pane(); !p.resize && !p.reading && p.list.find("large").is_some_and(|i| p.list.all[i].weighed) });
  t.settle();
  let p = t.a.wins[0].book.pane();
  let size = |n: &str| p.list.all[p.list.find(n).unwrap()].size;
  assert_eq!((size("large"), size("small"), size("to")), (200_000, 2, 0));
  let names = t.names();
  assert!(names.iter().position(|n| n == "large") < names.iter().position(|n| n == "small"), "{names:?}");
}

#[test]
fn an_archive_opens_like_a_folder_and_comes_out_whole() {
  use super::archive::tests::{plain, zip};
  let mut t = Try::new(&[("a.txt", "a")]);
  fs::write(t.at("z.zip"), zip(&[plain("in/deep.txt", "deep"), plain("top.txt", "top"), plain("more.zip", "x")])).unwrap();
  t.pick("z.zip");
  t.a.run(0, Cmd::Open);
  t.settle();
  t.pick("in");
  t.a.run(0, Cmd::Open);
  t.settle();
  t.pick("deep.txt");
  t.a.run(0, Cmd::Rename);
  t.a.run(0, Cmd::Bin);
  assert!(t.a.jobs.is_empty() && t.a.wins[0].rename.is_none() && t.a.wins[0].note.as_ref().is_some_and(|n| n.words.contains("only be read")));
  t.a.lend(0, super::inside::Then::Drag);
  t.until("the copy", |a| !a.wants.is_empty());
  let Some(Want::Drag(1, files)) = t.a.wants.pop() else { panic!("no files") };
  assert_eq!(fs::read_to_string(&files[0]).unwrap(), "deep");
  t.a.lend(0, super::inside::Then::Drag);
  assert!(t.a.jobs.is_empty() && matches!(t.a.wants.pop(), Some(Want::Drag(1, f)) if f == files));
  let file = t.at("z.zip");
  assert_eq!(t.a.pull_crumb(0, &file), Some(vec![file.clone()]));
  assert_eq!(t.a.pull_crumb(0, &file.join("in")), Some(vec![]));
  t.until("the folder's copy", |a| !a.wants.is_empty());
  assert!(matches!(t.a.wants.pop(), Some(Want::Drag(1, f)) if f[0].join("deep.txt").exists()));
  t.a.hold_again();
  t.a.run(0, Cmd::Up);
  t.settle();
  t.pick("more.zip");
  t.a.run(0, Cmd::Open);
  assert!(t.a.jobs.is_empty() && t.a.wins[0].note.as_ref().is_some_and(|n| n.words.contains("inside another")));
  t.a.run(0, Cmd::Up);
  t.settle();
  assert_eq!(t.a.wins[0].book.pane().place.folder(), t.at(""));
  t.pick("z.zip");
  t.a.run(0, Cmd::Zip);
  t.quiet();
  assert_eq!((t.text("z/in/deep.txt"), t.text("z/top.txt")), ("deep".into(), "top".into()));
  t.a.run(0, Cmd::Undo);
  t.quiet();
  assert!(!t.at("z").exists() && t.at("z.zip").exists());
  t.a.run(0, Cmd::Redo);
  t.quiet();
  assert_eq!(t.text("z/top.txt"), "top");
  t.pick("a.txt");
  t.a.run(0, Cmd::Zip);
  t.quiet();
  assert!(t.at("a.zip").exists());
  super::archive::sweep(Duration::ZERO, false);
}

#[test]
fn a_tab_moves_to_another_window_as_it_is() {
  let mut t = Try::new(&[("a.txt", "a"), ("to/b.txt", "b")]);
  let (here, to) = (t.at(""), t.at("to"));
  t.a.wins.push(Win::new(2));
  t.a.new_tab(1, here.clone());
  t.a.new_tab(1, here);
  t.pick("to");
  t.a.run(0, Cmd::Open);
  t.until("the way in", |a| a.wins[0].book.pane().place.folder().ends_with("to"));
  t.settle();
  t.pick("b.txt");
  let id = t.a.wins[0].book.tab().id;
  t.a.give_tab(0, id, 0, 0);
  t.a.give_tab(0, id + 1000, 1, 0);
  assert_eq!((t.a.wins[0].book.tabs.len(), t.a.wins[1].book.tabs.len()), (1, 2));
  t.a.give_tab(0, id, 1, 1);
  let b = &t.a.wins[1].book;
  assert_eq!((b.tabs.len(), b.on, b.tab().id, b.pane().back.len(), b.pane().paths()), (3, 1, id, 1, vec![to.join("b.txt")]));
  assert!(t.a.wins[0].book.tabs.is_empty() && t.a.wins[0].book.closed.is_empty());
  t.a.close(0);
  fs::write(to.join("later.txt"), "x").unwrap();
  t.until("the new file", |a| a.wins[0].book.pane().list.find("later.txt").is_some());
}

#[test]
fn a_part_of_the_address_is_dragged_like_its_folder() {
  let mut t = Try::new(&[("up/in/a.txt", "a")]);
  let (up, inside) = (t.at("up"), t.at("up/in"));
  t.act(Do::Go(inside.clone()));
  t.settle();
  assert_eq!((t.a.pull_crumb(0, Path::new("C:\\")), t.a.pull_crumb(0, Path::new("\\\\srv\\share"))), (None, None));
  assert_eq!(t.a.pull_crumb(0, &up), Some(vec![up.clone()]));
  fs::rename(&up, t.at("other")).unwrap();
  fs::rename(t.at("other"), &up).unwrap();
  t.a.hold_again();
  t.settle();
  fs::write(inside.join("later.txt"), "x").unwrap();
  t.until("the new file", |a| a.wins[0].book.pane().list.find("later.txt").is_some());
  let to = t.at("to");
  t.a.put(0, Some(Kind::Move), vec![up.clone()], to.clone());
  t.quiet_job();
  assert!(!up.exists() && to.join("up\\in\\a.txt").exists());
  t.a.run(0, Cmd::Undo);
  t.quiet_job();
  assert!(up.exists());

  let bin = PathBuf::from(super::bin::MARKER);
  t.a.wins[0].book.pane_mut().place = super::place::Place::Bin;
  assert_eq!(t.a.pull_crumb(0, &bin), None);
  t.a.wins[0].book.pane_mut().place = super::place::Place::tag(3, "Green");
  assert_eq!(t.a.pull_crumb(0, Path::new("tag:3")), None);
}

#[test]
fn a_folder_called_like_an_archive_is_still_a_folder() {
  let mut t = Try::new(&[("old.zip/a.txt", "a")]);
  t.pick("old.zip");
  t.a.run(0, Cmd::Open);
  t.settle();
  let p = t.a.wins[0].book.pane();
  assert!(p.place.real() && p.list.find("a.txt").is_some());
  fs::write(t.at("old.zip/b.txt"), "b").unwrap();
  t.until("the new file", |a| a.wins[0].book.pane().list.find("b.txt").is_some());
}

#[test]
fn tags_follow_a_file_through_every_change_and_undo() {
  let mut t = Try::new(&[("a.txt", "a"), ("d/in.txt", "in"), ("to/a.txt", "old")]);
  let tags = |t: &Try, p: &str| t.a.tags.of(&t.at(p));
  t.pick("a.txt");
  t.a.run(0, Cmd::Tags);
  t.a.letters(0, '3');
  let old = t.at("to/a.txt");
  let inner = t.at("d/in.txt");
  t.a.tag(&[old], 5, None);
  t.a.tag(&[inner], 1, None);
  assert_eq!((tags(&t, "a.txt"), t.a.wins[0].over.is_none()), (vec![2], true));
  t.a.run(0, Cmd::Rename);
  t.a.wins[0].edit(Field::Rename).set("b.txt");
  t.a.enter_key(0);
  t.quiet();
  assert_eq!((tags(&t, "a.txt"), tags(&t, "b.txt")), (vec![], vec![2]));
  t.a.run(0, Cmd::Undo);
  t.quiet();
  let (from, to) = (vec![t.at("a.txt"), t.at("d")], t.at("to"));
  t.a.put(0, Some(Kind::Move), from, to);
  t.asked();
  t.act(Do::Answer(Choice::Replace));
  t.quiet();
  assert_eq!((tags(&t, "to/a.txt"), tags(&t, "to/d/in.txt"), t.a.tags.count(5)), (vec![2], vec![1], 0));
  t.a.run(0, Cmd::Undo);
  t.quiet();
  assert_eq!((tags(&t, "a.txt"), tags(&t, "to/a.txt"), tags(&t, "d/in.txt")), (vec![2], vec![5], vec![1]));
  t.pick("a.txt");
  t.a.run(0, Cmd::Bin);
  t.quiet();
  assert_eq!(t.a.tags.count(2), 0);
  t.a.run(0, Cmd::Undo);
  t.quiet();
  assert_eq!((tags(&t, "a.txt"), t.a.tags.count(2)), (vec![2], 1));
  t.a.save();
  assert_eq!(super::tags::Tags::load(&t.root.join("data")).of(&t.at("a.txt")), [2]);
}

#[test]
fn a_tag_opens_as_a_list_of_its_items_and_missing_ones_are_no_trouble() {
  let mut t = Try::new(&[("a.txt", "a"), ("to/a.txt", "other"), ("d/x", "x"), ("gone.txt", "g")]);
  let all: Vec<PathBuf> = ["a.txt", "to/a.txt", "d", "gone.txt"].iter().map(|p| t.at(p)).collect();
  t.a.tag(&all, 0, Some(true));
  fs::remove_file(t.at("gone.txt")).unwrap();
  t.act(Do::Go("tag:0".into()));
  t.settle();
  let p = t.a.wins[0].book.pane();
  assert_eq!((p.place.name().as_str(), p.list.len(), p.list.gone), ("Red", 3, 1));
  let other = t.at("to/a.txt");
  let i = (0..3).find(|i| p.path(*i) == other).unwrap();
  t.a.wins[0].book.pane_mut().only(i);
  t.a.run(0, Cmd::NewFolder);
  t.a.run(0, Cmd::Paste);
  assert!(t.a.jobs.is_empty() && t.a.wins[0].note.is_some());
  t.a.run(0, Cmd::Rename);
  t.a.wins[0].edit(Field::Rename).set("c.txt");
  t.a.enter_key(0);
  t.quiet();
  assert_eq!((t.text("to/c.txt"), t.text("a.txt")), ("other".into(), "a".into()));
  t.until("the new name", |a| a.wins[0].book.pane().list.find("c.txt").is_some());
  t.act(Do::TagClean(0));
  t.until("the clean list", |a| a.wins[0].book.pane().list.gone == 0);
  assert_eq!(t.a.tags.count(0), 3);
  t.act(Do::TagName(0));
  t.a.wins[0].edit(Field::Tag).set("orange");
  t.a.enter_key(0);
  assert!(t.a.wins[0].note.as_ref().is_some_and(|n| n.bad));
  t.a.wins[0].edit(Field::Tag).set("Later");
  t.a.enter_key(0);
  assert_eq!((t.a.wins[0].book.pane().place.name(), t.a.wins[0].over.is_none()), ("Later".into(), true));
  t.pick("d");
  t.a.run(0, Cmd::Open);
  t.settle();
  assert_eq!(t.a.wins[0].book.pane().place.folder(), t.at("d"));
}

#[test]
fn git_marks_come_by_themselves_and_go_after_a_commit() {
  let mut t = Try::new(&[("a.txt", "a"), ("to/b.txt", "b")]);
  let at = t.at("");
  let git = |args: &[&str]| assert!(std::process::Command::new("git").current_dir(&at).args(["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"]).args(args).output().unwrap().status.success());
  let mark = |a: &App, n: &str| a.wins[0].book.pane().git.state.as_ref().and_then(|s| s.of(n));
  assert!(t.a.wins[0].book.pane().git.state.is_none());
  git(&["init", "-q", "-b", "trunk"]);
  t.until("the branch", |a| a.wins[0].book.pane().git.state.as_ref().is_some_and(|s| s.branch == "trunk"));
  t.until("the new mark", |a| mark(a, "a.txt") == Some(super::git::Mark::New));
  git(&["add", "."]);
  git(&["commit", "-qm", "one"]);
  t.until("no marks", |a| mark(a, "a.txt").is_none());
  fs::write(t.at("a.txt"), "changed").unwrap();
  t.until("the changed mark", |a| mark(a, "a.txt") == Some(super::git::Mark::Modified));
  git(&["checkout", "-q", "-b", "other"]);
  t.until("the other branch", |a| a.wins[0].book.pane().git.state.as_ref().is_some_and(|s| s.branch == "other"));
  t.a.run(0, Cmd::Up);
  t.settle();
  t.until("no branch", |a| a.wins[0].book.pane().git.state.is_none());
}

fn sides(a: &App) -> (Vec<String>, Option<String>) {
  let c = &a.wins[0].book.pane().cols;
  (c.before.iter().map(|p| p.place.name()).collect(), c.after.as_ref().map(|p| p.place.name()))
}

fn picked(a: &App) -> Vec<String> {
  let p = a.wins[0].book.pane();
  p.picked_items().iter().map(|i| p.list.name(*i as usize)).collect()
}

#[test]
fn columns_walk_with_the_keys_and_stay_columns_on_the_way() {
  let mut t = Try::new(&[("a/one/deep.txt", "d"), ("a/one/x/y.txt", "y"), ("a/two.txt", "2"), ("b/z.txt", "z")]);
  let list = Do::View(super::look::View::Details);
  let one = t.at("a/one");
  t.act(Do::Go(one));
  t.settle();
  t.act(list);
  t.a.run(0, Cmd::Back);
  t.settle();
  t.a.run(0, Cmd::Columns);
  t.pick("a");
  t.until("the next column", |a| sides(a).1.as_deref() == Some("a") && a.wins[0].book.pane().cols.all().all(|c| !c.fresh));
  t.a.cols_in(0);
  assert_eq!((t.a.wins[0].book.pane().place.folder().to_path_buf(), t.a.wins[0].book.pane().fresh), (t.at("a"), false), "the list was already there");
  assert_eq!(picked(&t.a), ["one"]);
  t.until("the columns", |a| sides(a) == (vec!["f".into()], Some("one".into())));
  t.a.cols_in(0);
  t.settle();
  let p = t.a.wins[0].book.pane();
  assert_eq!((p.look.view, p.place.name(), picked(&t.a)), (super::look::View::Columns, "one".into(), vec!["x".to_string()]));
  t.until("the way here", |a| {
    let c = &a.wins[0].book.pane().cols;
    c.before.len() == 1 && c.before[0].place.name() == "a" && c.before[0].picked_items().len() == 1
  });
  t.a.run(0, Cmd::Up);
  assert_eq!((t.a.wins[0].book.pane().place.name(), picked(&t.a)), ("a".into(), vec!["one".to_string()]));
  t.settle();
  t.pick("two.txt");
  t.a.cols_in(0);
  assert_eq!(t.a.wins[0].book.pane().place.name(), "a");
  t.until("no folder at the side", |a| sides(a).1.is_none());
  let one = t.at("a/one");
  t.act(Do::GoNew(one));
  t.settle();
  assert_eq!(t.a.wins[0].book.pane().look.view, super::look::View::Details);
  let b = t.at("b");
  t.act(Do::GoNew(b));
  t.settle();
  assert_eq!(t.a.wins[0].book.pane().look.view, super::look::View::Columns);
}

#[test]
fn a_side_column_takes_clicks_and_drops_and_follows_the_disk() {
  let mut t = Try::new(&[("a/one/deep.txt", "d"), ("a/two.txt", "2"), ("b/z.txt", "z"), ("top.txt", "t")]);
  t.a.run(0, Cmd::Columns);
  let a = t.at("a");
  t.act(Do::Go(a));
  t.settle();
  t.until("the way here", |a| sides(a).0 == ["f"] && a.wins[0].book.pane().cols.before[0].picked_items().len() == 1);
  let side = t.a.wins[0].book.pane().cols.before[0].id;
  assert!(t.a.is_side(0, side));
  let to = t.a.wins[0].book.by_id(side).unwrap().place.folder().to_path_buf();
  let from = vec![t.at("a/two.txt")];
  t.a.put(0, Some(Kind::Move), from, to);
  t.quiet();
  t.until("the moved file at the side", |a| a.wins[0].book.pane().cols.before[0].list.find("two.txt").is_some());
  let c = &t.a.wins[0].book.pane().cols.before[0];
  assert_eq!(c.list.name(c.picked_items()[0] as usize), "a");
  let i = c.list.find("b").unwrap() as u32;
  let main = t.a.wins[0].book.pane().id;
  assert_eq!(t.a.cols_step(0, side, Some(i)), main);
  assert_eq!((t.a.wins[0].book.pane().place.folder().to_path_buf(), picked(&t.a)), (t.at(""), vec!["b".to_string()]));
  t.until("the next column", |a| a.wins[0].book.pane().cols.after.as_ref().is_some_and(|c| c.list.find("z.txt").is_some()));
  let b = t.at("b");
  t.a.start(0, super::ops::Job::Rename(b, "c".into()), false);
  t.quiet();
  assert!(t.at("c/z.txt").exists());
  t.until("the renamed folder", |a| sides(a).1.as_deref() == Some("c"));
  t.a.run(0, Cmd::Details);
  t.until("the plain list", |a| a.wins[0].book.pane().cols.all().count() == 0);
}

#[test]
fn tags_follow_a_rename_of_many_and_its_undo() {
  let mut t = Try::new(&[("a.txt", "a"), ("b.txt", "b")]);
  let (a, b) = (t.at("a.txt"), t.at("b.txt"));
  t.a.tag(&[a.clone()], 0, Some(true));
  t.a.tag(&[b.clone()], 3, Some(true));
  t.a.start(0, super::ops::Job::Names(vec![(a.clone(), b.clone()), (b.clone(), a.clone())]), false);
  t.quiet();
  assert_eq!((t.text("a.txt"), t.a.tags.of(&a), t.a.tags.of(&b)), ("b".into(), vec![3], vec![0]));
  t.a.run(0, Cmd::Undo);
  t.quiet();
  assert_eq!((t.text("a.txt"), t.a.tags.of(&a), t.a.tags.of(&b)), ("a".into(), vec![0], vec![3]));
}

#[test]
fn a_tag_and_an_archive_are_filtered_in_place_and_a_tagged_file_leads_to_its_folder() {
  use super::archive::tests::{plain, zip};
  let mut t = Try::new(&[("d/a.txt", "a"), ("d/b.txt", "b")]);
  fs::write(t.at("z.zip"), zip(&[plain("top.txt", "top")])).unwrap();
  let id = t.a.wins[0].book.pane().id;
  let z = t.a.place(t.at("z.zip"));
  t.a.go(0, id, z, None);
  t.settle();
  t.a.run(0, Cmd::Find);
  assert_eq!(t.a.wins[0].typing, Some(Field::Filter));
  t.a.wins[0].stop_typing();
  t.a.run(0, Cmd::New);
  assert!(t.a.wins[0].over.is_none());
  let a = t.at("d/a.txt");
  t.a.tag(&[a], 0, Some(true));
  let tag = t.a.place("tag:0".into());
  t.a.go(0, id, tag, None);
  t.pick("a.txt");
  t.a.run(0, Cmd::Find);
  assert_eq!(t.a.wins[0].typing, Some(Field::Filter));
  t.a.wins[0].stop_typing();
  t.a.run(0, Cmd::ShowIn);
  t.settle();
  let p = t.a.wins[0].book.pane();
  assert_eq!((p.place.folder().to_path_buf(), p.paths()), (t.at("d"), vec![t.at("d/a.txt")]));
}
