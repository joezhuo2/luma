use super::act::Field;
use super::app::{line, App, Line, Over};
use super::list::{self, day_of, Group, Listing, Shared, Sorted};
use super::model::Pane;
use super::work::{Msg, Post};
use std::sync::Arc;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
  Folders,
  Documents,
  Pictures,
  Videos,
  Music,
  Archives,
  Code,
  Programs,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Age {
  Today,
  Week,
  Month,
  Year,
  Older,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Bulk {
  Empty,
  Small,
  Medium,
  Large,
  Huge,
}

pub const KINDS: [Kind; 8] = [Kind::Folders, Kind::Documents, Kind::Pictures, Kind::Videos, Kind::Music, Kind::Archives, Kind::Code, Kind::Programs];
pub const AGES: [Age; 5] = [Age::Today, Age::Week, Age::Month, Age::Year, Age::Older];
pub const BULKS: [Bulk; 5] = [Bulk::Empty, Bulk::Small, Bulk::Medium, Bulk::Large, Bulk::Huge];

impl Kind {
  pub fn name(self) -> &'static str {
    match self {
      Kind::Folders => "Folders",
      Kind::Documents => "Documents",
      Kind::Pictures => "Pictures",
      Kind::Videos => "Videos",
      Kind::Music => "Music",
      Kind::Archives => "Archives",
      Kind::Code => "Code",
      Kind::Programs => "Programs",
    }
  }

  fn icon(self) -> char {
    match self {
      Kind::Folders => '\u{E8B7}',
      Kind::Documents => '\u{E8A5}',
      Kind::Pictures => '\u{E8B9}',
      Kind::Videos => '\u{E714}',
      Kind::Music => '\u{E8D6}',
      Kind::Archives => '\u{E7B8}',
      Kind::Code => '\u{E943}',
      Kind::Programs => '\u{E756}',
    }
  }

  fn ends(self) -> &'static [&'static str] {
    match self {
      Kind::Folders => &[],
      Kind::Documents => &["pdf", "doc", "docx", "docm", "odt", "rtf", "txt", "md", "xls", "xlsx", "xlsm", "csv", "ods", "ppt", "pptx", "odp", "epub", "tex", "pages", "numbers", "key", "one", "log"],
      Kind::Pictures => &["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "avif", "bmp", "tif", "tiff", "svg", "ico", "raw", "dng", "cr2", "cr3", "nef", "arw", "psd", "ai", "xcf"],
      Kind::Videos => &["mp4", "mov", "mkv", "avi", "webm", "wmv", "m4v", "mpg", "mpeg", "flv", "ts", "3gp"],
      Kind::Music => &["mp3", "wav", "flac", "m4a", "aac", "ogg", "opus", "wma", "aiff", "mid", "midi"],
      Kind::Archives => &["zip", "7z", "rar", "tar", "gz", "tgz", "bz2", "xz", "zst", "iso", "cab", "jar"],
      Kind::Code => &["rs", "js", "jsx", "ts", "tsx", "mjs", "py", "c", "h", "cpp", "hpp", "cc", "cu", "cs", "java", "kt", "go", "rb", "php", "swift", "sh", "ps1", "bat", "cmd", "sql", "html", "css", "scss", "json", "yaml", "yml", "toml", "xml", "ini", "lua", "r", "m", "ino", "ipynb", "vue", "svelte"],
      Kind::Programs => &["exe", "msi", "msix", "appx", "appxbundle", "msixbundle", "lnk", "com", "scr", "dll", "sys"],
    }
  }
}

impl Age {
  pub fn name(self) -> &'static str {
    match self {
      Age::Today => "Today",
      Age::Week => "Past 7 days",
      Age::Month => "Past month",
      Age::Year => "Past year",
      Age::Older => "Over a year ago",
    }
  }

  fn has(self, days: i64) -> bool {
    match self {
      Age::Today => days <= 0,
      Age::Week => days <= 6,
      Age::Month => days <= 31,
      Age::Year => days <= 365,
      Age::Older => days > 365,
    }
  }
}

impl Bulk {
  pub fn name(self) -> &'static str {
    match self {
      Bulk::Empty => "Empty",
      Bulk::Small => "Under 1 MB",
      Bulk::Medium => "1 to 100 MB",
      Bulk::Large => "100 MB to 1 GB",
      Bulk::Huge => "Over 1 GB",
    }
  }

  fn has(self, size: u64) -> bool {
    match self {
      Bulk::Empty => size == 0,
      Bulk::Small => (1..1 << 20).contains(&size),
      Bulk::Medium => (1 << 20..100 << 20).contains(&size),
      Bulk::Large => (100 << 20..1 << 30).contains(&size),
      Bulk::Huge => size >= 1 << 30,
    }
  }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Sieve {
  pub text: String,
  pub kind: Option<Kind>,
  pub age: Option<Age>,
  pub bulk: Option<Bulk>,
}

fn like(name: &[char], want: &[char]) -> bool {
  let (mut n, mut w, mut star) = (0, 0, None);
  while n < name.len() {
    match want.get(w) {
      Some('*') => {
        star = Some((w, n));
        w += 1;
      }
      Some(c) if *c == '?' || *c == name[n] => {
        n += 1;
        w += 1;
      }
      _ => {
        let Some((s, from)) = star else { return false };
        star = Some((s, from + 1));
        (w, n) = (s + 1, from + 1);
      }
    }
  }
  want[w..].iter().all(|c| *c == '*')
}

impl Sieve {
  pub fn on(&self) -> bool {
    !self.text.trim().is_empty() || self.kind.is_some() || self.age.is_some() || self.bulk.is_some()
  }

  pub fn choices(&self) -> usize {
    self.kind.is_some() as usize + self.age.is_some() as usize + self.bulk.is_some() as usize
  }

  pub fn keep(self: &Arc<Self>, l: &Listing, all: Arc<Sorted>, now: i64) -> Sorted {
    let words: Vec<String> = self.text.split_whitespace().map(str::to_lowercase).collect();
    let (stars, plain): (Vec<String>, Vec<String>) = words.into_iter().partition(|w| w.contains(['*', '?']));
    let stars: Vec<Vec<char>> = stars.iter().map(|w| w.chars().collect()).collect();
    let today = day_of(now).unwrap_or(0);
    let named = |i: usize| {
      if plain.is_empty() && stars.is_empty() {
        return true;
      }
      let name = l.name(i).to_lowercase();
      let up = l.from(i).filter(|_| l.is_held()).map(|f| f.to_string_lossy().to_lowercase());
      let chars: Vec<char> = if stars.is_empty() { vec![] } else { name.chars().collect() };
      plain.iter().all(|w| name.contains(w.as_str()) || up.as_ref().is_some_and(|u| u.contains(w.as_str()))) && stars.iter().all(|w| like(&chars, w))
    };
    let fits = |i: &u32| {
      let i = *i as usize;
      let e = &l.all[i];
      let kind = self.kind.is_none_or(|k| if k == Kind::Folders { e.folder() } else { !e.folder() && k.ends().contains(&l.ext(i).as_str()) });
      kind && self.bulk.is_none_or(|b| e.known_size().is_some_and(|s| b.has(s))) && self.age.is_none_or(|a| day_of(e.when).is_some_and(|d| a.has(today - d))) && named(i)
    };
    let mut out = Sorted { sieve: Some(self.clone()), ..Default::default() };
    if all.groups.is_empty() {
      out.rows = all.rows.iter().copied().filter(fits).collect();
    }
    for g in &all.groups {
      let from = out.rows.len();
      out.rows.extend(all.rows[g.from..g.from + g.len].iter().copied().filter(fits));
      if out.rows.len() > from {
        out.groups.push(Group { name: g.name.clone(), from, len: out.rows.len() - from });
      }
    }
    out.all = Some(all);
    out
  }
}

pub fn through(sieve: &Option<Arc<Sieve>>, l: &Listing, sorted: Sorted, now: i64) -> Arc<Sorted> {
  match sieve.as_ref().filter(|s| s.on()) {
    Some(s) => Arc::new(s.keep(l, Arc::new(sorted), now)),
    None => Arc::new(sorted),
  }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
  Type,
  Kinds,
  Ages,
  Bulks,
  More,
  Kind(Option<Kind>),
  Age(Option<Age>),
  Bulk(Option<Bulk>),
  Clear,
  Shut,
}

impl Ask {
  pub fn opens(self) -> bool {
    matches!(self, Ask::Kinds | Ask::Ages | Ask::Bulks | Ask::More)
  }
}

fn whole(p: &Pane) -> Arc<Sorted> {
  p.sorted.all.clone().unwrap_or_else(|| p.sorted.clone())
}

fn same(a: Option<&Arc<Sieve>>, b: Option<&Arc<Sieve>>) -> bool {
  match (a, b) {
    (Some(a), Some(b)) => Arc::ptr_eq(a, b),
    (a, b) => a.is_none() && b.is_none(),
  }
}

pub fn settled(p: &Pane) -> bool {
  same(p.sorted.sieve.as_ref(), p.sift.as_ref().filter(|s| s.on()))
}

fn work(post: &Post, pane: u64, list: Shared, all: Arc<Sorted>, sieve: Arc<Sieve>) {
  let post = post.clone();
  crate::sys::worker("filter", move || {
    let sorted = Arc::new(sieve.keep(&list, all, list::now()));
    post.send(Msg::Sifted(pane, list, sorted));
  });
}

fn rows(s: &Sieve, id: u64, what: Ask) -> Vec<Line> {
  use super::act::Do;
  let row = |icon, name: &str, on, a| Line { on: Some(on), ..line(icon, name, Do::Sift(id, a)) };
  match what {
    Ask::Kinds => std::iter::once(row(' ', "Any type", s.kind.is_none(), Ask::Kind(None))).chain(KINDS.map(|k| row(k.icon(), k.name(), s.kind == Some(k), Ask::Kind(Some(k))))).collect(),
    Ask::Ages => std::iter::once(row(' ', "Any date", s.age.is_none(), Ask::Age(None))).chain(AGES.map(|k| row(' ', k.name(), s.age == Some(k), Ask::Age(Some(k))))).collect(),
    _ => std::iter::once(row(' ', "Any size", s.bulk.is_none(), Ask::Bulk(None))).chain(BULKS.map(|k| row(' ', k.name(), s.bulk == Some(k), Ask::Bulk(Some(k))))).collect(),
  }
}

impl App {
  pub fn filter(&mut self, w: usize) {
    self.leave_field(w);
    let p = self.wins[w].book.pane_mut();
    let text = p.sift.get_or_insert_default().text.clone();
    self.wins[w].start_typing(Field::Filter, &text, true);
  }

  pub fn sift(&mut self, w: usize, id: u64, a: Ask, at: (f32, f32)) {
    self.wins[w].book.focus(id);
    let Some(p) = self.wins[w].book.by_id(id) else { return };
    let mut s = p.sift.as_deref().cloned().unwrap_or_default();
    match a {
      Ask::Type => return self.filter(w),
      Ask::Kinds | Ask::Ages | Ask::Bulks | Ask::More => {
        let lists: &[Ask] = if a == Ask::More { &[Ask::Kinds, Ask::Ages, Ask::Bulks] } else { &[a] };
        let mut lines = vec![];
        for l in lists {
          let mut more = rows(&s, id, *l);
          more[0].gap = !lines.is_empty();
          lines.append(&mut more);
        }
        self.wins[w].over = Some(Over::Menu { at, lines, pick: None });
        return;
      }
      Ask::Kind(k) => s.kind = k,
      Ask::Age(k) => s.age = k,
      Ask::Bulk(k) => s.bulk = k,
      Ask::Clear => {
        s = Sieve::default();
        self.wins[w].edit(Field::Filter).set("");
      }
      Ask::Shut => return self.filter_off(w),
    }
    self.sift_by(w, id, Some(s));
  }

  pub fn filter_off(&mut self, w: usize) {
    if self.wins[w].typing == Some(Field::Filter) {
      self.wins[w].stop_typing();
    }
    let id = self.wins[w].book.pane().id;
    self.sift_by(w, id, None);
  }

  pub fn filter_typed(&mut self, w: usize) {
    let text = self.wins[w].text(Field::Filter).to_string();
    let p = self.wins[w].book.pane();
    let (id, s) = (p.id, p.sift.as_deref().cloned().unwrap_or_default());
    self.sift_by(w, id, Some(Sieve { text, ..s }));
  }

  fn sift_by(&mut self, w: usize, id: u64, s: Option<Sieve>) {
    if let Some(p) = self.wins[w].book.by_id(id) {
      p.sift = s.map(Arc::new);
      p.scroll = 0.0;
    }
    self.sift_again(id);
  }

  pub fn sift_again(&mut self, id: u64) {
    let (live, post) = (self.live, self.post.clone());
    let Some(p) = self.find(id) else { return };
    let (list, all) = (p.list.clone(), whole(p));
    match p.sift.clone().filter(|s| s.on()) {
      Some(s) if live => work(&post, id, list, all, s),
      Some(s) => {
        let sorted = Arc::new(s.keep(&list, all, list::now()));
        p.take(list, sorted);
      }
      None => p.take(list, all),
    }
  }

  pub fn sifted(&mut self, id: u64, list: Shared, sorted: Arc<Sorted>) -> bool {
    let Some(p) = self.find(id) else { return false };
    let current = Arc::ptr_eq(&p.list, &list) && sorted.all.as_ref().is_some_and(|a| Arc::ptr_eq(a, &whole(p))) && same(sorted.sieve.as_ref(), p.sift.as_ref());
    if current {
      p.take(list, sorted);
    }
    current
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::files::list::{order, tests::made, By, Order};

  fn kept(s: Sieve, group: Option<By>) -> (Vec<String>, Vec<(String, usize)>) {
    let l = made(&[("Notes", true, 0, 0), ("report.pdf", false, 5 << 20, 0), ("Report old.pdf", false, 0, 500), ("photo.JPG", false, 300 << 20, 3), ("main.rs", false, 900, 20), ("big.iso", false, 2 << 30, 90)]);
    let all = Arc::new(order(&l, &Order { group, hidden: true, ..Order::default() }, list::now()));
    let out = Arc::new(s).keep(&l, all.clone(), list::now());
    assert_eq!(out.whole(), &*all);
    let full: usize = out.groups.iter().map(|g| g.len).sum();
    assert!(out.groups.is_empty() || full == out.rows.len());
    (out.rows.iter().map(|r| l.name(*r as usize)).collect(), out.groups.into_iter().map(|g| (g.name, g.len)).collect())
  }

  #[test]
  fn each_part_of_the_filter_narrows_the_list() {
    let names = |s: Sieve| kept(s, None).0;
    let text = |t: &str| Sieve { text: t.into(), ..Default::default() };
    assert_eq!(names(text("REPORT")), ["Report old.pdf", "report.pdf"]);
    assert_eq!(names(text("old report")), ["Report old.pdf"]);
    assert_eq!(names(text("*.jpg")), ["photo.JPG"]);
    assert_eq!(names(text("r*t.pd?")), ["report.pdf"]);
    assert_eq!(names(Sieve { kind: Some(Kind::Folders), ..Default::default() }), ["Notes"]);
    assert_eq!(names(Sieve { kind: Some(Kind::Documents), age: Some(Age::Today), ..Default::default() }), ["report.pdf"]);
    assert_eq!(names(Sieve { bulk: Some(Bulk::Empty), ..Default::default() }), ["Report old.pdf"]);
    assert_eq!(names(Sieve { bulk: Some(Bulk::Huge), ..Default::default() }), ["big.iso"]);
    assert_eq!(names(Sieve { age: Some(Age::Older), ..Default::default() }), ["Report old.pdf"]);
    assert_eq!(names(Sieve { age: Some(Age::Week), ..Default::default() }).len(), 3);
  }

  #[test]
  fn groups_shrink_with_the_filter_and_empty_ones_go() {
    let (rows, groups) = kept(Sieve { text: "report".into(), ..Default::default() }, Some(By::Name));
    assert_eq!((rows.len(), groups), (2, vec![("R".to_string(), 2)]));
  }

  #[test]
  #[ignore]
  fn time_a_hundred_thousand_names() {
    let names: Vec<String> = (0..100_000).map(|i| format!("holiday photo {i:06}.jpg")).collect();
    let l = made(&names.iter().map(|n| (n.as_str(), false, 5, 3)).collect::<Vec<_>>());
    let all = Arc::new(order(&l, &Order::default(), list::now()));
    for s in [Sieve { text: "photo 99".into(), ..Default::default() }, Sieve { text: "*9.jpg".into(), age: Some(Age::Week), kind: Some(Kind::Pictures), ..Default::default() }] {
      let t = std::time::Instant::now();
      let n = Arc::new(s).keep(&l, all.clone(), list::now()).rows.len();
      println!("{n} kept in {:?}", t.elapsed());
    }
  }
}
