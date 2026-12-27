use crate::files::act::Chord;
use windows::Win32::UI::Input::KeyboardAndMouse::*;

pub fn encode(c: Chord, app_cursor: bool, windows: bool) -> Option<String> {
  let mods = 1 + c.shift as u8 + 2 * c.alt as u8 + 4 * c.ctrl as u8;
  let arrow = |k: char| if mods > 1 { format!("\x1b[1;{mods}{k}") } else if app_cursor { format!("\x1bO{k}") } else { format!("\x1b[{k}") };
  let tilde = |n: u8| if mods > 1 { format!("\x1b[{n};{mods}~") } else { format!("\x1b[{n}~") };
  let low = |k: char| if mods > 1 { format!("\x1b[1;{mods}{k}") } else { format!("\x1bO{k}") };
  let alt = |s: &str| if c.alt { format!("\x1b{s}") } else { s.to_owned() };
  Some(match VIRTUAL_KEY(c.key) {
    VK_UP => arrow('A'),
    VK_DOWN => arrow('B'),
    VK_RIGHT => arrow('C'),
    VK_LEFT => arrow('D'),
    VK_HOME => arrow('H'),
    VK_END => arrow('F'),
    VK_INSERT => tilde(2),
    VK_DELETE if c.ctrl && !c.shift && !c.alt => "\x1bd".into(),
    VK_DELETE => tilde(3),
    VK_PRIOR => tilde(5),
    VK_NEXT => tilde(6),
    VK_F1 => low('P'),
    VK_F2 => low('Q'),
    VK_F3 => low('R'),
    VK_F4 => low('S'),
    VK_F5 => tilde(15),
    VK_F6 => tilde(17),
    VK_F7 => tilde(18),
    VK_F8 => tilde(19),
    VK_F9 => tilde(20),
    VK_F10 => tilde(21),
    VK_F11 => tilde(23),
    VK_F12 => tilde(24),
    VK_RETURN => alt("\r"),
    VK_TAB if c.shift => "\x1b[Z".into(),
    VK_TAB => "\t".into(),
    VK_BACK if c.ctrl => alt(if windows { "\x08" } else { "\x17" }),
    VK_BACK => alt("\x7f"),
    VK_ESCAPE => "\x1b".into(),
    VK_SPACE if c.ctrl => "\0".into(),
    _ => return None,
  })
}

pub fn mouse(button: u8, down: bool, (col, row): (usize, usize), sgr: bool) -> Vec<u8> {
  if sgr {
    return format!("\x1b[<{button};{};{}{}", col + 1, row + 1, if down { 'M' } else { 'm' }).into_bytes();
  }
  let byte = |n: usize| (n + 33).min(255) as u8;
  vec![0x1b, b'[', b'M', 32 + if down { button } else { 3 }, byte(col), byte(row)]
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn keys_become_what_programs_expect() {
    let k = |key: VIRTUAL_KEY, ctrl, shift, alt, app| encode(Chord { ctrl, shift, alt, key: key.0 }, app, true).unwrap();
    assert_eq!([k(VK_UP, false, false, false, false), k(VK_UP, false, false, false, true), k(VK_LEFT, true, false, false, true)], ["\x1b[A", "\x1bOA", "\x1b[1;5D"]);
    assert_eq!([k(VK_F5, false, true, false, false), k(VK_TAB, false, true, false, false), k(VK_BACK, true, false, false, false)], ["\x1b[15;2~", "\x1b[Z", "\x08"]);
    assert_eq!(encode(Chord { ctrl: true, shift: false, alt: false, key: VK_C.0 }, false, true), None);
    assert_eq!(mouse(64, true, (2, 0), true), b"\x1b[<64;3;1M");
    assert_eq!(mouse(0, false, (0, 0), false), [0x1b, b'[', b'M', 35, 33, 33]);
  }
}
