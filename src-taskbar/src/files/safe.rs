use super::paths;
use std::collections::HashMap;
use windows::Win32::Globalization::{GetOEMCP, MultiByteToWideChar, WideCharToMultiByte, MB_ERR_INVALID_CHARS, WC_NO_BEST_FIT_CHARS};

pub const TOP: u32 = u32::MAX;
const DEEPEST: usize = 64;

pub fn clean(raw: &str) -> Option<Vec<String>> {
  if raw.starts_with(['/', '\\']) || raw.contains('\0') {
    return None;
  }
  let mut out = vec![];
  for part in raw.split(['/', '\\']) {
    match part {
      "" | "." => continue,
      ".." => return None,
      p if p.contains(':') || p.trim_matches(['.', ' ']).is_empty() => return None,
      p => out.push(fitting(p)?),
    }
  }
  (!out.is_empty() && out.len() <= DEEPEST).then_some(out)
}

fn fitting(part: &str) -> Option<String> {
  let mut name: String = part.chars().map(|c| if matches!(c, '*' | '?' | '"' | '<' | '>' | '|') || c.is_control() { '_' } else { c }).collect();
  if name.ends_with(['.', ' ']) {
    name.pop();
    name.push('_');
  }
  if paths::bad_name(&name).is_some() {
    name.insert(0, '_');
  }
  paths::bad_name(&name).is_none().then_some(name)
}

#[derive(Clone, Debug, PartialEq)]
pub struct Node {
  pub parent: u32,
  pub dir: bool,
  pub name: String,
}

#[derive(Default)]
pub struct Tree {
  pub all: Vec<Node>,
  seen: HashMap<(u32, String), (u32, u32)>,
}

impl Tree {
  pub fn add(&mut self, parts: &[String], dir: bool) -> u32 {
    let mut at = TOP;
    for (i, p) in parts.iter().enumerate() {
      at = self.one(at, p, dir || i + 1 < parts.len());
    }
    at
  }

  fn one(&mut self, parent: u32, name: &str, dir: bool) -> u32 {
    let key = (parent, name.to_lowercase());
    let next = self.all.len() as u32;
    let Some((old, tried)) = self.seen.get(&key).copied() else {
      self.seen.insert(key, (next, 1));
      self.all.push(Node { parent, dir, name: name.into() });
      return next;
    };
    if dir && self.all[old as usize].dir {
      return old;
    }
    let (stem, end) = paths::split(name, dir);
    let mut n = tried;
    let (fresh, low) = loop {
      n += 1;
      let fresh = format!("{stem} ({n}){end}");
      let low = fresh.to_lowercase();
      match self.seen.get(&(parent, low.clone())) {
        Some((o, _)) if dir && self.all[*o as usize].dir => return *o,
        Some(_) => {}
        None => break (fresh, low),
      }
    };
    self.seen.insert(key, (old, if dir { tried } else { n }));
    self.seen.insert((parent, low), (next, 1));
    self.all.push(Node { parent, dir, name: fresh });
    next
  }

  pub fn path(&self, mut at: u32) -> Vec<&str> {
    let mut out = vec![];
    while let Some(n) = self.all.get(at as usize) {
      out.push(n.name.as_str());
      at = n.parent;
    }
    out.reverse();
    out
  }
}

fn bytes_437(name: &str) -> Option<Vec<u8>> {
  let wide: Vec<u16> = name.encode_utf16().collect();
  let mut out = vec![0u8; wide.len() * 2];
  let mut lost = windows::core::BOOL(0);
  let n = unsafe { WideCharToMultiByte(437, WC_NO_BEST_FIT_CHARS, &wide, Some(&mut out), windows::core::PCSTR::null(), Some(&mut lost)) };
  (n > 0 && !lost.as_bool()).then(|| out[..n as usize].to_vec())
}

fn read_as(page: u32, b: &[u8]) -> Option<String> {
  let mut out = vec![0u16; b.len()];
  let n = unsafe { MultiByteToWideChar(page, MB_ERR_INVALID_CHARS, b, Some(&mut out)) };
  (n > 0).then(|| String::from_utf16_lossy(&out[..n as usize]))
}

fn looks_chinese(names: &[&Vec<u8>]) -> bool {
  let (mut pairs, mut common) = (0, 0);
  for b in names {
    let mut i = 0;
    while i < b.len() {
      if b[i] < 0x80 {
        i += 1;
        continue;
      }
      if !(0xa1..=0xf7).contains(&b[i]) || !b.get(i + 1).is_some_and(|t| *t >= 0xa1) {
        return false;
      }
      pairs += 1;
      common += (0xb0..=0xd7).contains(&b[i]) as usize;
      i += 2;
    }
  }
  pairs > 1 && common * 10 >= pairs * 7
}

fn page_of(names: &[&Vec<u8>], own: u32) -> u32 {
  let all = |page| names.iter().map(|b| read_as(page, b)).collect::<Option<Vec<String>>>();
  if matches!(own, 932 | 936 | 949 | 950) && all(own).is_some() {
    return own;
  }
  if all(932).is_some_and(|l| l.iter().any(|n| n.chars().any(|c| ('\u{3041}'..='\u{30fa}').contains(&c)))) {
    return 932;
  }
  if looks_chinese(names) && all(936).is_some() { 936 } else { own }
}

pub fn decode(names: &mut [String], unsure: &[usize]) {
  let raw: Vec<(usize, Vec<u8>)> = unsure.iter().filter_map(|i| Some((*i, bytes_437(&names[*i])?))).collect();
  let mut rest = vec![];
  for (i, b) in &raw {
    match std::str::from_utf8(b) {
      Ok(s) => names[*i] = s.into(),
      Err(_) => rest.push((*i, b)),
    }
  }
  let page = page_of(&rest.iter().map(|r| r.1).collect::<Vec<_>>(), unsafe { GetOEMCP() });
  for (i, b) in rest.into_iter().filter(|_| page != 437) {
    if let Some(s) = read_as(page, b) {
      names[i] = s;
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn no_name_leads_out_of_the_folder() {
    for bad in ["../x", "a/../../x", "a\\..\\x", "/etc/x", "\\\\srv\\share\\x", "C:/x", "C:x", "a/b.txt:evil", "a.txt::$DATA", "", "./", "...", "a/ /b", "\\\\?\\C:\\x", "a\0b"] {
      assert_eq!(clean(bad), None, "{bad:?}");
    }
    assert_eq!(clean(&vec!["a"; 65].join("/")), None);
    assert_eq!(clean(&"n".repeat(300)), None);
    let ok = |s: &str| clean(s).unwrap().join("/");
    assert_eq!([ok("a//b/./c.txt"), ok("dir\\old.txt"), ok("aux.c"), ok("x/NUL"), ok("end. /x."), ok("what?.txt"), ok("a\nb")], ["a/b/c.txt", "dir/old.txt", "_aux.c", "x/_NUL", "end._/x_", "what_.txt", "a_b"]);
  }

  #[test]
  fn every_entry_gets_a_name_of_its_own() {
    let mut t = Tree::default();
    let p = |s: &str| clean(s).unwrap();
    let ids: Vec<u32> = [("a.txt", false), ("A.TXT", false), ("a.txt", false), ("d", true), ("D/x", false), ("d/x/y", false), ("a.txt/in", false)].iter().map(|(n, d)| t.add(&p(n), *d)).collect();
    let names: Vec<String> = ids.iter().map(|i| t.path(*i).join("/")).collect();
    assert_eq!(names, ["a.txt", "A (2).TXT", "a (3).txt", "d", "d/x", "d/x (2)/y", "a.txt (4)/in"]);
    let again = t.add(&p("a.txt/two"), false);
    assert_eq!(t.path(again).join("/"), "a.txt (4)/two");
  }

  #[test]
  fn many_equal_names_take_no_time() {
    let mut t = Tree::default();
    let since = std::time::Instant::now();
    for _ in 0..200_000 {
      t.add(&["a".to_string()], false);
    }
    assert_eq!(t.all.len(), 200_000);
    assert!(since.elapsed().as_secs() < 10);
  }

  #[test]
  fn names_in_other_encodings_read_right() {
    let as_437 = |b: &[u8]| read_as(437, b).unwrap();
    let mut l = vec![as_437("Übung ñ.txt".as_bytes()), as_437(&[0x83, 0x65, 0x83, 0x58, 0x83, 0x67, b'.', b't', b'x', b't'])];
    decode(&mut l, &[0, 1]);
    assert_eq!(l, ["Übung ñ.txt", "テスト.txt"]);
    let mut l = vec![as_437(&[0xce, 0xc4, 0xbc, 0xfe, b'.', b't', b'x', b't'])];
    decode(&mut l, &[0]);
    assert_eq!(l, ["文件.txt"]);
    let b = as_437(b"caf\x82.txt");
    assert_eq!(page_of(&[&bytes_437(&b).unwrap()], 850), 850);
    assert_eq!(b, "café.txt");
  }
}
