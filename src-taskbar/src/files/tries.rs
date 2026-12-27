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
  dir: tempfile::TempDir,
}

impl Drop for Try {
  fn drop(&mut self) {
    if let Ok(real) = fs::canonicalize(self.dir.path()) {
      super::ops::tests::empty_bin_of(&super::paths::plain(&real));
    }
  }
}

impl Try {
  pub fn new(files: &[(&str, &str)]) -> Try {
    crate::sys::com_worker();
    let dir = tempfile::Builder::new().prefix("luna-ops-try").tempdir().unwrap();
    for (n, text) in files {
      let p = dir.path().join("f").join(n);
      fs::create_dir_all(p.parent().unwrap()).unwrap();
      fs::write(p, text).unwrap();
    }
    fs::create_dir_all(dir.path().join("f/to")).unwrap();
    fs::create_dir_all(dir.path().join("data")).unwrap();
    let (tx, rx) = channel();
    let mut a = App::new(Post { tx, wake: 0 }, dir.path().join("data"), Icons::default(), true);
    a.wins.push(Win::new(1));
    let mut t = Try { a, rx, dir };
    let here = t.at("");
    t.a.new_tab(0, here);
    t.settle();
    t
  }

  pub fn at(&self, p: &str) -> PathBuf {
    let f = self.dir.path().join("f");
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
  let data = t.dir.path().join("data");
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
  assert!(t.a.wins[0].book.pane().place.is_folder());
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
