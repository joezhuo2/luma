use super::kind::Lang;
use std::ops::Range;
use windows::Win32::Globalization::{MultiByteToWideChar, CP_ACP, MULTI_BYTE_TO_WIDE_CHAR_FLAGS};

pub const MOST: usize = 256 << 10;
const TAB: usize = 4;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Tone {
  Note,
  Quote,
  Number,
  Word,
}

#[derive(Debug, Default, PartialEq)]
pub struct Doc {
  pub text: String,
  pub coding: &'static str,
  pub part: bool,
  pub tones: Vec<(u32, u32, Tone)>,
  pub lang: Lang,
}

impl Doc {
  pub fn within(&self, r: Range<usize>) -> impl Iterator<Item = (Range<usize>, Tone)> + '_ {
    let from = self.tones.partition_point(|t| t.1 as usize <= r.start);
    self.tones[from..].iter().take_while(move |t| (t.0 as usize) < r.end).map(move |t| ((t.0 as usize).max(r.start) - r.start..(t.1 as usize).min(r.end) - r.start, t.2))
  }

  pub fn lines(&self) -> usize {
    self.text.lines().count()
  }
}

fn utf16(b: &[u8], big: bool) -> String {
  let units: Vec<u16> = b.chunks_exact(2).map(|c| if big { u16::from_be_bytes([c[0], c[1]]) } else { u16::from_le_bytes([c[0], c[1]]) }).collect();
  String::from_utf16_lossy(&units)
}

fn old(b: &[u8]) -> String {
  unsafe {
    let n = MultiByteToWideChar(CP_ACP, MULTI_BYTE_TO_WIDE_CHAR_FLAGS(0), b, None).max(0);
    let mut out = vec![0u16; n as usize];
    let n = MultiByteToWideChar(CP_ACP, MULTI_BYTE_TO_WIDE_CHAR_FLAGS(0), b, Some(&mut out)).max(0);
    String::from_utf16_lossy(&out[..n as usize])
  }
}

fn raw(b: &[u8], sure: bool) -> Option<(String, &'static str)> {
  if let Some(rest) = b.strip_prefix(&[0xef, 0xbb, 0xbf]) {
    return Some((String::from_utf8_lossy(rest).into_owned(), "UTF-8"));
  }
  if let Some(rest) = b.strip_prefix(&[0xff, 0xfe]) {
    return Some((utf16(rest, false), "UTF-16"));
  }
  if let Some(rest) = b.strip_prefix(&[0xfe, 0xff]) {
    return Some((utf16(rest, true), "UTF-16, big end first"));
  }
  let head = &b[..b.len().min(4096)];
  let none = |odd: usize| head.iter().skip(odd).step_by(2).filter(|c| **c == 0).count();
  let (even, odd) = (none(0), none(1));
  if even + odd > 0 {
    let half = head.len() / 2;
    if half > 1 && odd * 10 >= half * 3 && even * 50 <= half {
      return Some((utf16(b, false), "UTF-16"));
    }
    if half > 1 && even * 10 >= half * 3 && odd * 50 <= half {
      return Some((utf16(b, true), "UTF-16, big end first"));
    }
    if !sure {
      return None;
    }
  }
  let odd = head.iter().filter(|c| **c < 32 && !matches!(**c, 9 | 10 | 12 | 13 | 27)).count();
  if !sure && odd > 1 && odd * 50 > head.len() {
    return None;
  }
  match std::str::from_utf8(b) {
    Ok(s) => Some((s.into(), "UTF-8")),
    Err(e) if e.error_len().is_none() && e.valid_up_to() + 4 > b.len() => Some((String::from_utf8_lossy(&b[..e.valid_up_to()]).into_owned(), "UTF-8")),
    Err(_) => Some((old(b), "Windows text")),
  }
}

pub fn read(b: &[u8], part: bool, lang: Lang, sure: bool) -> Option<Doc> {
  let (text, coding) = raw(b, sure)?;
  let hides = |c: char| matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}');
  let text: String = text.replace("\r\n", "\n").chars().map(|c| if c == '\r' { '\n' } else if hides(c) || c.is_control() && c != '\n' && c != '\t' { '\u{fffd}' } else { c }).collect();
  let tones = tones(&text, lang);
  Some(Doc { text, coding, part, tones, lang })
}

fn cells(c: char) -> usize {
  match c as u32 {
    0x300..=0x36f | 0x200b..=0x200f | 0xfe00..=0xfe0f => 0,
    0x1100..=0x115f | 0x2e80..=0xa4cf | 0xac00..=0xd7a3 | 0xf900..=0xfaff | 0xfe30..=0xfe6f | 0xff00..=0xff60 | 0xffe0..=0xffe6 | 0x1f300..=0x1faff | 0x20000..=0x3fffd => 2,
    _ => 1,
  }
}

pub fn rows(text: &str, wide: usize) -> Vec<(u32, u32)> {
  let wide = wide.max(8);
  let mut out = vec![];
  let mut from = 0;
  for line in text.split('\n') {
    let (mut start, mut have, mut gap) = (from, 0, from);
    for (i, c) in line.char_indices() {
      let at = from + i;
      let n = if c == '\t' { TAB - have % TAB } else { cells(c) };
      if have + n > wide && at > start {
        let cut = if gap > start { gap } else { at };
        out.push((start as u32, cut as u32));
        have = text[cut..at].chars().map(|c| if c == '\t' { TAB } else { cells(c) }).sum();
        (start, gap) = (cut, cut);
      }
      have += n;
      if c == ' ' || c == '\t' {
        gap = at + c.len_utf8();
      }
    }
    out.push((start as u32, (from + line.len()) as u32));
    from += line.len() + 1;
  }
  out
}

pub fn tones(s: &str, lang: Lang) -> Vec<(u32, u32, Tone)> {
  let (line, block, quotes, words) = lang.marks();
  if line.is_empty() && block.is_none() && quotes.is_empty() {
    return vec![];
  }
  let b = s.as_bytes();
  let mut out = vec![];
  let mut i = 0;
  let end_of = |from: usize, what: &str| memchr::memmem::find(&b[from..], what.as_bytes()).map(|n| from + n);
  let word = |c: u8| c.is_ascii_alphanumeric() || c == b'_' || c >= 128;
  let fresh = |i: usize| i == 0 || !word(b[i - 1]);
  while i < b.len() {
    let c = b[i];
    let to = if let Some(shut) = block.filter(|x| b[i..].starts_with(x.0.as_bytes())).map(|x| x.1) {
      let to = end_of(i + 2, shut).map_or(b.len(), |n| n + shut.len());
      Some((to, Tone::Note))
    } else if line.iter().any(|l| b[i..].starts_with(l.as_bytes()) && (!matches!(*l, "#" | "--" | ";") || i == 0 || b[i - 1].is_ascii_whitespace())) {
      Some((end_of(i, "\n").unwrap_or(b.len()), Tone::Note))
    } else if quotes.as_bytes().contains(&c) && !(c == b'\'' && lang == Lang::Rust && b.get(i + 1) != Some(&b'\\') && b.get(i + 2) != Some(&b'\'')) {
      let long = [c, c, c];
      if lang == Lang::Hash && b[i..].starts_with(&long) {
        let to = memchr::memmem::find(&b[i + 3..], &long).map_or(b.len(), |n| i + n + 6);
        Some((to, Tone::Quote))
      } else {
        let mut n = i + 1;
        while n < b.len() && b[n] != c && (b[n] != b'\n' || c == b'`') {
          n += 1 + (b[n] == b'\\') as usize;
        }
        let to = if b.get(n) == Some(&c) { n + 1 } else { n.min(b.len()) };
        Some((to, Tone::Quote))
      }
    } else if c.is_ascii_digit() && fresh(i) {
      let n = b[i..].iter().position(|c| !c.is_ascii_alphanumeric() && *c != b'.' && *c != b'_').unwrap_or(b.len() - i);
      Some((i + n, Tone::Number))
    } else if (c.is_ascii_alphabetic() || c == b'_') && fresh(i) {
      let n = b[i..].iter().position(|c| !word(*c)).unwrap_or(b.len() - i);
      let w = &s[i..i + n];
      if words.binary_search(&w).is_ok() {
        Some((i + n, Tone::Word))
      } else {
        i += n;
        continue;
      }
    } else {
      None
    };
    match to {
      Some((to, tone)) => {
        let mut to = to.max(i + 1);
        while !s.is_char_boundary(to) {
          to += 1;
        }
        out.push((i as u32, to as u32, tone));
        i = to;
      }
      None => i += 1,
    }
  }
  out
}

#[cfg(test)]
mod tests {
  use super::*;

  fn doc(b: &[u8]) -> Option<(String, &'static str)> {
    read(b, false, Lang::None, false).map(|d| (d.text, d.coding))
  }

  #[test]
  fn every_common_coding_is_read_and_programs_are_not() {
    let le: Vec<u8> = "héllo wörld".encode_utf16().flat_map(u16::to_le_bytes).collect();
    let be: Vec<u8> = "héllo wörld".encode_utf16().flat_map(u16::to_be_bytes).collect();
    let with = |head: &[u8], b: &[u8]| [head, b].concat();
    for b in [le.clone(), be.clone(), with(&[0xff, 0xfe], &le), with(&[0xfe, 0xff], &be), with(&[0xef, 0xbb, 0xbf], "héllo wörld".as_bytes()), "héllo wörld".as_bytes().to_vec()] {
      assert_eq!(doc(&b).unwrap().0, "héllo wörld");
    }
    assert_eq!(doc("cut é".as_bytes().split_last().unwrap().1).unwrap(), ("cut ".into(), "UTF-8"));
    assert_eq!(doc(b"a\r\nb\rc\x07\n").unwrap().0, "a\nb\nc\u{fffd}\n");
    assert_eq!(doc("a\u{202e}b".as_bytes()).unwrap().0, "a\u{fffd}b");
    assert!(doc(b"caf\xe9 au lait").is_some());
    let program: Vec<u8> = (0..4000u32).map(|i| (i.wrapping_mul(2654435761) >> 24) as u8).collect();
    assert!(doc(&program).is_none() && doc(b"MZ\x90\0\x03\0\0\0\x04\0\0\0\xff\xff").is_none());
    assert!(read(&program, false, Lang::None, true).is_some());
    assert_eq!(doc(b"").unwrap().0, "");
  }

  #[test]
  fn long_lines_wrap_at_words_and_nothing_is_lost() {
    let text = "one two three four\n\n\tx\nabcdefghijklmnop\n漢字漢字漢字";
    let r = rows(text, 9);
    let got: Vec<&str> = r.iter().map(|(a, b)| &text[*a as usize..*b as usize]).collect();
    assert_eq!(got, ["one two ", "three ", "four", "", "\tx", "abcdefghi", "jklmnop", "漢字漢字", "漢字"]);
    assert_eq!(rows("", 9), [(0, 0)]);
    let long = "x".repeat(MOST);
    let t = std::time::Instant::now();
    assert_eq!(rows(&long, 80).len(), MOST.div_ceil(80));
    assert!(t.elapsed().as_millis() < 500);
  }

  #[test]
  fn code_is_coloured_by_kind() {
    let of = |s: &str, l| tones(s, l).into_iter().map(|(a, b, t)| (s[a as usize..b as usize].to_string(), t)).collect::<Vec<_>>();
    let is = |s: &str, t| (s.to_string(), t);
    assert_eq!(of("let a<'x> = \"q\\\"é\"; // no\nfn 0x1f", Lang::Rust), [is("let", Tone::Word), is("\"q\\\"é\"", Tone::Quote), is("// no", Tone::Note), is("fn", Tone::Word), is("0x1f", Tone::Number)]);
    assert_eq!(of("/* a\nb */ x1 'c", Lang::C), [is("/* a\nb */", Tone::Note), is("'c", Tone::Quote)]);
    assert_eq!(of("a#b # c\n\"\"\"d\n\"\"\"", Lang::Hash), [is("# c", Tone::Note), is("\"\"\"d\n\"\"\"", Tone::Quote)]);
    assert_eq!(of("<!-- é", Lang::Tags), [is("<!-- é", Tone::Note)]);
    assert!(of("plain 12 'words'", Lang::None).is_empty());
    for bad in ["\"\\", "'", "\"é\\é", "/*", "`a\nb"] {
      for l in [Lang::C, Lang::Rust, Lang::Hash, Lang::Tags, Lang::Dash] {
        tones(bad, l);
      }
    }
  }

  #[test]
  fn colours_are_cut_to_each_row() {
    let d = Doc { text: "0123456789".into(), tones: vec![(1, 3, Tone::Word), (4, 8, Tone::Quote)], ..Default::default() };
    assert_eq!(d.within(2..6).collect::<Vec<_>>(), [(0..1, Tone::Word), (2..4, Tone::Quote)]);
    assert_eq!(d.within(8..10).count(), 0);
  }
}
