use super::act::Field;
use super::app::{App, Over, Win};
use super::engine::{self, Hooks, Progress, Step, Why};
use super::list;
use super::ops::{move_free, there, Job, Miss, Pair, Record, Report};
use super::paths;
use super::work::Msg;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};

const REVEAL: usize = 5000;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Case {
  #[default]
  Keep,
  Lower,
  Upper,
  Title,
  First,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Number {
  #[default]
  Off,
  Before,
  After,
  Instead,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
  Exact,
  Ext,
  Case(Case),
  Number(Number),
  OnlyBad,
  Go,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Rule {
  pub find: String,
  pub swap: String,
  pub exact: bool,
  pub ext: bool,
  pub before: String,
  pub after: String,
  pub case: Case,
  pub number: Number,
  pub start: String,
}

fn swapped(s: &str, find: &str, swap: &str, exact: bool) -> String {
  if find.is_empty() {
    return s.into();
  }
  if exact {
    return s.replace(find, swap);
  }
  let want: Vec<char> = find.chars().flat_map(char::to_lowercase).collect();
  let ends = |from: usize| {
    let mut k = 0;
    for (at, c) in s[from..].char_indices() {
      for l in c.to_lowercase() {
        if want.get(k) != Some(&l) {
          return None;
        }
        k += 1;
      }
      if k == want.len() {
        return Some(from + at + c.len_utf8());
      }
    }
    None
  };
  let (mut out, mut i) = (String::new(), 0);
  while let Some(c) = s[i..].chars().next() {
    match ends(i) {
      Some(e) => {
        out.push_str(swap);
        i = e;
      }
      None => {
        out.push(c);
        i += c.len_utf8();
      }
    }
  }
  out
}

fn cased(s: String, case: Case) -> String {
  match case {
    Case::Keep => s,
    Case::Lower => s.to_lowercase(),
    Case::Upper => s.to_uppercase(),
    Case::Title | Case::First => {
      let (mut out, mut start) = (String::new(), true);
      for c in s.chars() {
        if start && c.is_alphanumeric() {
          out.extend(c.to_uppercase());
        } else {
          out.extend(c.to_lowercase());
        }
        start = if case == Case::Title { !c.is_alphanumeric() && !matches!(c, '\'' | '\u{2019}') } else { start && !c.is_alphanumeric() };
      }
      out
    }
  }
}

impl Rule {
  pub fn apply(&self, name: &str, folder: bool, nth: usize) -> String {
    let (stem, end) = if self.ext { (name, "") } else { paths::split(name, folder) };
    let main = cased(swapped(stem, &self.find, &self.swap, self.exact), self.case);
    let whole = format!("{main}{end}");
    let (stem, end) = if self.ext { paths::split(&whole, folder) } else { (main.as_str(), end) };
    let first = self.start.trim();
    let wide = first.len();
    let n = first.parse::<u64>().unwrap_or(1).saturating_add(nth as u64);
    let stem = match self.number {
      Number::Off => stem.to_string(),
      Number::Before => format!("{n:0wide$} {stem}"),
      Number::After => format!("{stem} {n:0wide$}"),
      Number::Instead => format!("{n:0wide$}"),
    };
    format!("{}{stem}{}{end}", self.before, self.after)
  }

  fn bad_start(&self) -> bool {
    self.number != Number::Off && !self.start.trim().is_empty() && (self.start.trim().len() > 12 || self.start.trim().parse::<u64>().is_err())
  }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Item {
  pub name: String,
  pub up: Arc<Path>,
  pub folder: bool,
}

pub struct Source {
  pub items: Vec<Item>,
  taken: OnceLock<HashMap<Arc<Path>, HashSet<String>>>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Row {
  pub new: String,
  pub bad: Option<&'static str>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Preview {
  pub rows: Vec<Row>,
  pub changed: usize,
  pub bad: usize,
}

impl Source {
  pub fn new(items: Vec<Item>) -> Source {
    Source { items, taken: OnceLock::new() }
  }

  fn taken(&self) -> &HashMap<Arc<Path>, HashSet<String>> {
    self.taken.get_or_init(|| {
      let mut own: HashMap<Arc<Path>, HashSet<String>> = HashMap::new();
      for i in &self.items {
        own.entry(i.up.clone()).or_default().insert(i.name.to_lowercase());
      }
      let others = |(up, own): (Arc<Path>, HashSet<String>)| {
        let l = list::read(&up, &AtomicBool::new(false), |_| ()).unwrap_or_default();
        let names = (0..l.len()).map(|i| l.name(i).to_lowercase()).filter(|n| !own.contains(n)).collect();
        (up, names)
      };
      own.into_iter().map(others).collect()
    })
  }

  pub fn preview(&self, rule: &Rule) -> Preview {
    let news: Vec<String> = self.items.iter().enumerate().map(|(n, i)| rule.apply(&i.name, i.folder, n)).collect();
    let mut count: HashMap<(&Path, String), u32> = HashMap::new();
    for (i, n) in self.items.iter().zip(&news) {
      *count.entry((&i.up, n.to_lowercase())).or_default() += 1;
    }
    let taken = self.taken();
    let mut p = Preview::default();
    for (i, new) in self.items.iter().zip(news) {
      let bad = if new == i.name {
        None
      } else {
        p.changed += 1;
        let low = new.to_lowercase();
        paths::bad_name(&new).or_else(|| (count.get(&(&*i.up, low.clone())) > Some(&1)).then_some("Two would have this name")).or_else(|| taken.get(&i.up).is_some_and(|t| t.contains(&low)).then_some("This name is taken"))
      };
      p.bad += bad.is_some() as usize;
      p.rows.push(Row { new, bad });
    }
    p
  }

  pub fn pairs(&self, p: &Preview) -> Vec<Pair> {
    self.items.iter().zip(&p.rows).filter(|(i, r)| i.name != r.new).map(|(i, r)| (i.up.join(&i.name), i.up.join(&r.new))).collect()
  }
}

pub type Groups = Vec<Vec<Pair>>;

fn low(p: &Path) -> String {
  p.to_string_lossy().to_lowercase()
}

pub fn plan(mut list: Vec<Pair>, spare: &str) -> Groups {
  list.sort_by_cached_key(|p| std::cmp::Reverse(p.0.components().count()));
  let at: HashMap<String, usize> = list.iter().enumerate().map(|(i, p)| (low(&p.0), i)).collect();
  let next: Vec<Option<usize>> = list.iter().enumerate().map(|(i, p)| at.get(&low(&p.1)).copied().filter(|n| *n != i)).collect();
  let mut first = vec![true; list.len()];
  next.iter().flatten().for_each(|n| first[*n] = false);
  let mut done = vec![false; list.len()];
  let mut out: Groups = vec![];
  let walk = |i: usize, done: &mut Vec<bool>| {
    let (mut chain, mut now) = (vec![], Some(i));
    while let Some(n) = now.filter(|n| !done[*n]) {
      done[n] = true;
      chain.push(n);
      now = next[n];
    }
    chain
  };
  for i in 0..list.len() {
    if first[i] {
      out.extend(walk(i, &mut done).into_iter().rev().map(|n| vec![list[n].clone()]));
    }
  }
  for i in 0..list.len() {
    let ring = walk(i, &mut done);
    if ring.is_empty() {
      continue;
    }
    let away = list[ring[0]].0.with_file_name(format!("{spare}-{i}.tmp"));
    let mut steps = vec![(list[ring[0]].0.clone(), away.clone())];
    steps.extend(ring[1..].iter().rev().map(|n| list[*n].clone()));
    steps.push((away, list[ring[0]].1.clone()));
    out.push(steps);
  }
  let deep = |g: &Vec<Pair>| std::cmp::Reverse(g[0].0.components().count());
  out.sort_by_cached_key(deep);
  out
}

pub fn rename(list: &[Pair], hooks: &Hooks) -> Report {
  let id = crate::sys::elevated::new_id();
  play(&plan(list.to_vec(), &format!("luna-rename-{}", id.get(..8).unwrap_or(&id))), hooks)
}

pub fn turned(groups: &Groups) -> Groups {
  groups.iter().rev().map(|g| g.iter().rev().map(|(a, b)| (b.clone(), a.clone())).collect()).collect()
}

pub fn count(groups: &Groups) -> usize {
  groups.iter().map(|g| if g.len() == 1 { 1 } else { g.len() - 1 }).sum()
}

fn missed(g: &[Pair], at: usize, why: Why, out: &mut Vec<Miss>) {
  let own = if at + 1 == g.len() { 0 } else { at };
  let real = if g.len() == 1 { 1 } else { g.len() - 1 };
  out.extend((0..real).map(|n| Miss { path: g[n].0.clone(), why: if n == own { why } else { Why::Swap } }));
}

pub fn play(groups: &Groups, hooks: &Hooks) -> Report {
  let mut r = Report::default();
  let mut kept: Groups = vec![];
  if hooks.admin {
    by_windows(groups, hooks, &mut r, &mut kept);
  } else {
    for (n, g) in groups.iter().enumerate() {
      if n % 16 == 0 {
        (hooks.tell)(Progress { part: n as f32 / groups.len() as f32, size: (0, 0), items: (n as u64, groups.len() as u64) });
      }
      if hooks.stop.load(Ordering::Relaxed) {
        r.stopped = true;
        break;
      }
      let failed = g.iter().enumerate().find_map(|(i, (a, b))| Some((i, move_free(a, b).err()?)));
      let Some((at, why)) = failed else {
        kept.push(g.clone());
        continue;
      };
      missed(g, at, why, &mut r.misses);
      let left = (0..at).rev().find(|i| move_free(&g[*i].1, &g[*i].0).is_err());
      if let Some(i) = left {
        kept.push(g[..=i].to_vec());
      }
    }
  }
  if count(&kept) <= REVEAL {
    r.made = kept.iter().flat_map(|g| if g.len() == 1 { &g[..] } else { &g[1..] }).map(|p| p.1.clone()).collect();
  }
  r.record = (!kept.is_empty()).then_some(Record::Names(kept));
  r
}

fn by_windows(groups: &Groups, hooks: &Hooks, r: &mut Report, kept: &mut Groups) {
  let mut done = vec![0; groups.len()];
  let mut failed = vec![false; groups.len()];
  for round in 0..groups.iter().map(Vec::len).max().unwrap_or(0) {
    let on: Vec<usize> = (0..groups.len()).filter(|g| !failed[*g] && groups[*g].len() > round).collect();
    let steps: Vec<Step> = on.iter().map(|g| Step::Rename(groups[*g][round].0.clone(), paths::name(&groups[*g][round].1))).collect();
    if steps.is_empty() {
      break;
    }
    for (g, d) in on.into_iter().zip(engine::run(&steps, hooks).done) {
      match d {
        Ok(_) if there(&groups[g][round].1).is_some() => done[g] = round + 1,
        d => {
          failed[g] = true;
          let why = d.err().map_or(Why::Taken, Why::from);
          r.stopped |= why == Why::Stopped;
          missed(&groups[g], round, why, &mut r.misses);
        }
      }
    }
  }
  kept.extend(groups.iter().zip(done).filter(|(_, n)| *n > 0).map(|(g, n)| g[..n].to_vec()));
}

pub struct Bulk {
  pub source: Arc<Source>,
  pub rule: Rule,
  pub made: Option<Arc<Preview>>,
  pub only_bad: bool,
  turn: u64,
  busy: bool,
  again: bool,
}

impl Bulk {
  pub fn new(source: Source) -> Bulk {
    Bulk { source: Arc::new(source), rule: Rule { start: "1".into(), ..Default::default() }, made: None, only_bad: false, turn: 0, busy: false, again: false }
  }

  pub fn ready(&self) -> bool {
    !self.busy && !self.rule.bad_start() && self.made.as_ref().is_some_and(|m| m.changed > 0 && m.bad == 0)
  }

  pub fn say(&self) -> (String, bool) {
    use super::app::{items, thousands};
    if self.rule.bad_start() {
      return ("Start with a whole number, for example 1 or 001".into(), true);
    }
    match &self.made {
      None => ("Looking at the names".into(), false),
      Some(m) if m.bad > 0 => (if m.bad == 1 { "1 name can't be used".into() } else { format!("{} names can't be used", thousands(m.bad)) }, true),
      Some(m) if m.changed == 0 => ("Nothing changes yet".into(), false),
      Some(m) => (format!("{} of {} get a new name", thousands(m.changed), items(self.source.items.len())), false),
    }
  }
}

pub fn names_of(win: &mut Win) -> Option<&mut Bulk> {
  match &mut win.over {
    Some(Over::Names(b)) => Some(b),
    _ => None,
  }
}

impl App {
  pub fn rename_many(&mut self, w: usize) {
    let p = self.wins[w].book.pane();
    let here: Arc<Path> = p.place.folder().into();
    let item = |i: u32| Item { name: p.list.name(i as usize), up: p.list.from(i as usize).unwrap_or(&here).clone(), folder: p.list.all[i as usize].folder() };
    let b = Bulk::new(Source::new(p.picked_items().into_iter().map(item).collect()));
    self.leave_field(w);
    for f in [Field::Swap, Field::Before, Field::After, Field::Find] {
      self.wins[w].start_typing(f, "", false);
    }
    self.wins[w].edit(Field::Start).set(&b.rule.start);
    self.wins[w].over = Some(Over::Names(Box::new(b)));
    self.look_at_names(w);
  }

  pub fn names_typed(&mut self, w: usize) {
    let text = |f| self.wins[w].text(f).to_string();
    let (find, swap, before, after, start) = (text(Field::Find), text(Field::Swap), text(Field::Before), text(Field::After), text(Field::Start));
    if let Some(b) = names_of(&mut self.wins[w]) {
      b.rule = Rule { find, swap, before, after, start, ..b.rule.clone() };
    }
    self.look_at_names(w);
  }

  pub fn names_act(&mut self, w: usize, a: Ask) {
    let Some(b) = names_of(&mut self.wins[w]) else { return };
    match a {
      Ask::Exact => b.rule.exact = !b.rule.exact,
      Ask::Ext => b.rule.ext = !b.rule.ext,
      Ask::Case(c) => b.rule.case = c,
      Ask::Number(n) => b.rule.number = n,
      Ask::OnlyBad => return b.only_bad = !b.only_bad,
      Ask::Go => return self.names_go(w),
    }
    self.look_at_names(w);
  }

  fn look_at_names(&mut self, w: usize) {
    let (live, post, window) = (self.live, self.post.clone(), self.wins[w].id);
    let Some(b) = names_of(&mut self.wins[w]) else { return };
    if live && b.busy {
      b.again = true;
      return;
    }
    b.turn += 1;
    let (source, rule, turn) = (b.source.clone(), b.rule.clone(), b.turn);
    if !live {
      b.made = Some(Arc::new(source.preview(&rule)));
      return;
    }
    b.busy = true;
    crate::sys::worker("names", move || {
      let p = Arc::new(source.preview(&rule));
      post.send(Msg::Named(window, turn, p));
    });
  }

  pub fn named(&mut self, window: isize, turn: u64, p: Arc<Preview>) -> bool {
    let Some(w) = self.win(window) else { return false };
    let Some(b) = names_of(&mut self.wins[w]).filter(|b| b.turn == turn) else { return false };
    (b.only_bad, b.busy) = (b.only_bad && p.bad > 0, false);
    b.made = Some(p);
    if std::mem::take(&mut b.again) {
      self.look_at_names(w);
    }
    true
  }

  fn names_go(&mut self, w: usize) {
    let Some(b) = names_of(&mut self.wins[w]) else { return };
    let Some(p) = b.made.clone().filter(|_| b.ready()) else { return };
    let list = b.source.pairs(&p);
    self.wins[w].over = None;
    self.wins[w].stop_typing();
    self.start(w, Job::Names(list), false);
  }
}

#[cfg(test)]
mod tests {
  use super::super::ops::{run, History};
  use super::*;
  use std::path::PathBuf;

  struct Try {
    _dir: tempfile::TempDir,
    r: PathBuf,
  }

  impl Try {
    fn new(names: &[&str]) -> Try {
      crate::sys::com_ui();
      let dir = tempfile::Builder::new().prefix("luna-ops-names").tempdir().unwrap();
      let r = paths::plain(&std::fs::canonicalize(dir.path()).unwrap());
      for n in names {
        std::fs::create_dir_all(r.join(n).parent().unwrap()).unwrap();
        std::fs::write(r.join(n), n).unwrap();
      }
      Try { _dir: dir, r }
    }

    fn all(&self) -> Vec<String> {
      let mut l: Vec<String> = std::fs::read_dir(&self.r).unwrap().flatten().map(|e| format!("{}={}", e.file_name().to_string_lossy(), std::fs::read_to_string(e.path()).unwrap_or_else(|_| "folder".into()))).collect();
      l.sort();
      l
    }

    fn pairs(&self, l: &[(&str, &str)]) -> Vec<Pair> {
      l.iter().map(|(a, b)| (self.r.join(a), self.r.join(b))).collect()
    }

    fn go(&self, l: &[(&str, &str)]) -> Report {
      go(Job::Names(self.pairs(l)))
    }

    fn source(&self, l: &[&str]) -> Source {
      Source::new(l.iter().map(|n| Item { name: n.to_string(), up: self.r.as_path().into(), folder: false }).collect())
    }
  }

  fn go(j: Job) -> Report {
    run(&j, &mut |_| panic!("nothing is asked"), &Hooks::quiet())
  }

  #[test]
  fn each_part_of_the_rule_does_what_it_says() {
    let r = |f: fn(&mut Rule)| {
      let mut r = Rule { start: "1".into(), ..Default::default() };
      f(&mut r);
      r
    };
    let find = r(|r| (r.find, r.swap) = ("IMG_".into(), "trip ".into()));
    assert_eq!(find.apply("img_01 Img_.JPG", false, 0), "trip 01 trip .JPG");
    assert_eq!(Rule { exact: true, ..find.clone() }.apply("img_IMG_.JPG", false, 0), "img_trip .JPG");
    let ext = r(|r| (r.find, r.swap) = ("jpeg".into(), "jpg".into()));
    assert_eq!((ext.apply("jpeg.jpeg", false, 0), Rule { ext: true, ..ext }.apply("jpeg.jpeg", false, 0)), ("jpg.jpeg".into(), "jpg.jpg".into()));
    let around = r(|r| (r.before, r.after, r.number, r.start) = ("a-".into(), "-z".into(), Number::After, "009".into()));
    assert_eq!((around.apply("x.txt", false, 0), around.apply("v1.2", true, 1)), ("a-x 009-z.txt".into(), "a-v1.2 010-z".into()));
    assert_eq!(Rule { number: Number::Instead, before: "Photo ".into(), start: "".into(), ..Default::default() }.apply("x.jpg", false, 4), "Photo 5.jpg");
    let case = |c| Rule { case: c, ..Default::default() }.apply("joe's BIG day-out.TXT", false, 0);
    assert_eq!([Case::Lower, Case::Upper, Case::Title, Case::First].map(case), ["joe's big day-out.TXT", "JOE'S BIG DAY-OUT.TXT", "Joe's Big Day-Out.TXT", "Joe's big day-out.TXT"]);
    assert_eq!(Rule { find: "ß".into(), swap: "ss".into(), ..Default::default() }.apply("straße İ.txt", false, 0), "strasse İ.txt");
    assert!(r(|r| (r.number, r.start) = (Number::After, "x".into())).bad_start() && !r(|r| r.start = "x".into()).bad_start());
  }

  #[test]
  fn names_that_clash_or_are_not_allowed_are_marked_and_the_rest_is_not() {
    let t = Try::new(&["a1.txt", "a2.txt", "B.TXT", "c.txt"]);
    let s = t.source(&["a1.txt", "a2.txt", "c.txt"]);
    let bad = |r: Rule| s.preview(&r).rows.iter().map(|r| r.bad).collect::<Vec<_>>();
    let number = |find: &str, swap: &str| Rule { find: find.into(), swap: swap.into(), ..Default::default() };
    assert_eq!(bad(number("a1", "a2")), [Some("Two would have this name"), None, None]);
    assert_eq!(bad(number("c", "b")), [None, None, Some("This name is taken")]);
    assert!(bad(number("a1", "x?"))[0].unwrap().contains("can't have"));
    let p = s.preview(&number("a1", "A1"));
    assert_eq!((p.changed, p.bad, s.pairs(&p).len()), (1, 0, 1));
    let all = Rule { number: Number::Instead, start: "1".into(), ..Default::default() };
    assert_eq!(s.preview(&all).rows.iter().map(|r| r.new.as_str()).collect::<Vec<_>>(), ["1.txt", "2.txt", "3.txt"]);
  }

  #[test]
  fn chains_swaps_rings_and_new_case_all_work_and_undo_as_one() {
    let t = Try::new(&["a", "b", "c", "x", "y", "p", "q", "r", "low"]);
    let before = t.all();
    let r = t.go(&[("a", "b"), ("b", "c"), ("c", "d"), ("x", "y"), ("y", "x"), ("p", "q"), ("q", "r"), ("r", "p"), ("low", "LOW")]);
    assert_eq!((r.misses.len(), r.made.len()), (0, 9), "{r:?}");
    let after = ["LOW=low", "b=a", "c=b", "d=c", "p=r", "q=p", "r=q", "x=y", "y=x"];
    assert_eq!(t.all(), after);
    let mut h = History::default();
    h.done(&Job::Names(vec![]), &r);
    let u = Job::Undo(h.undo.pop().unwrap());
    let back = go(u.clone());
    assert_eq!((back.misses.len(), t.all()), (0, before.clone()));
    h.done(&u, &back);
    assert_eq!((h.undo.len(), h.redo.len()), (0, 1));
    let again = Job::Redo(h.redo.pop().unwrap());
    let r = go(again.clone());
    assert_eq!((r.misses.len(), t.all()), (0, after.map(String::from).to_vec()));
    h.done(&again, &r);
    assert_eq!(h.undo.len(), 1);
  }

  #[test]
  fn a_file_in_use_is_named_and_the_others_can_be_undone() {
    let t = Try::new(&["a", "b", "m", "x", "y"]);
    let before = t.all();
    let held = super::super::ops::tests::hold(&t.r.join("y"));
    let r = t.go(&[("a", "b"), ("b", "c"), ("x", "y"), ("y", "x"), ("m", "n")]);
    let mut misses: Vec<_> = r.misses.iter().map(|m| (paths::name(&m.path), m.why)).collect();
    misses.sort_by(|a, b| a.0.cmp(&b.0));
    assert_eq!(misses, [("x".to_string(), Why::Swap), ("y".into(), Why::InUse)]);
    drop(held);
    assert_eq!(t.all(), ["b=a", "c=b", "n=m", "x=x", "y=y"]);
    let mut h = History::default();
    h.done(&Job::Names(vec![]), &r);
    let u = Job::Undo(h.undo.pop().unwrap());
    let held = super::super::ops::tests::hold(&t.r.join("c"));
    let back = go(u.clone());
    h.done(&u, &back);
    drop(held);
    assert_eq!((t.all(), back.misses.len()), (vec!["a=a".to_string(), "c=b".into(), "m=m".into(), "x=x".into(), "y=y".into()], 1));
    let u = Job::Undo(h.undo.pop().unwrap());
    assert_eq!((go(u).misses.len(), t.all()), (0, before));
  }

  #[test]
  fn a_name_taken_in_the_meantime_is_not_replaced_and_folders_go_after_what_is_inside() {
    let t = Try::new(&["a", "d/in", "taken"]);
    let r = t.go(&[("a", "taken")]);
    assert_eq!((r.misses[0].why, r.record.is_none(), t.all().len()), (Why::Taken, true, 3));
    let r = t.go(&[("d", "e"), ("d\\in", "d\\out")]);
    assert_eq!((r.misses.len(), t.r.join("e\\out").exists()), (0, true));
    assert_eq!((go(Job::Undo(r.record.unwrap())).misses.len(), t.r.join("d\\in").exists()), (0, true));
  }

  #[test]
  fn windows_can_play_the_same_plan() {
    let t = Try::new(&["a", "b", "x", "y"]);
    let (mut r, mut kept) = (Report::default(), vec![]);
    by_windows(&plan(t.pairs(&[("a", "b"), ("b", "c"), ("x", "y"), ("y", "x")]), "luna-tmp"), &Hooks::quiet(), &mut r, &mut kept);
    assert_eq!((&r.misses, kept.len(), t.all()), (&vec![], 3, ["b=a", "c=b", "x=y", "y=x"].map(String::from).to_vec()));
  }

  #[test]
  #[ignore]
  fn time_ten_thousand() {
    let dir = tempfile::Builder::new().prefix("luna-ops-names").tempdir().unwrap();
    let names: Vec<String> = (0..10_000).map(|i| format!("photo {i:05}.jpg")).collect();
    names.iter().for_each(|n| std::fs::write(dir.path().join(n), "").unwrap());
    let up: Arc<Path> = dir.path().into();
    let s = Source::new(names.into_iter().map(|name| Item { name, up: up.clone(), folder: false }).collect());
    let t = std::time::Instant::now();
    let rule = Rule { number: Number::Instead, before: "photo ".into(), start: "00001".into(), ..Default::default() };
    let p = s.preview(&rule);
    println!("first preview {:?}, {} bad", t.elapsed(), p.bad);
    let t = std::time::Instant::now();
    s.preview(&rule);
    println!("next preview {:?}", t.elapsed());
    let t = std::time::Instant::now();
    let g = plan(s.pairs(&p), "luna-tmp");
    println!("plan {:?}", t.elapsed());
    let t = std::time::Instant::now();
    let r = play(&g, &Hooks::quiet());
    println!("rename {:?}, {} missed", t.elapsed(), r.misses.len());
  }
}
