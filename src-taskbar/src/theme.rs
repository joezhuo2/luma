#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Color {
  pub r: f32,
  pub g: f32,
  pub b: f32,
  pub a: f32,
}

pub const fn hex(v: u32) -> Color {
  Color { r: (v >> 16 & 255) as f32 / 255.0, g: (v >> 8 & 255) as f32 / 255.0, b: (v & 255) as f32 / 255.0, a: 1.0 }
}

pub const WHITE: Color = hex(0xffffff);
pub const BLACK: Color = hex(0x000000);

impl Color {
  pub const fn fade(self, a: f32) -> Color {
    Color { a: self.a * a, ..self }
  }

  pub fn toward(self, o: Color, t: f32) -> Color {
    let f = |a: f32, b: f32| a + (b - a) * t;
    Color { r: f(self.r, o.r), g: f(self.g, o.g), b: f(self.b, o.b), a: f(self.a, o.a) }
  }

  pub fn light(self) -> f32 {
    let f = |c: f32| if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) };
    f(self.r) * 0.2126 + f(self.g) * 0.7152 + f(self.b) * 0.0722
  }
}

pub fn contrast(a: Color, b: Color) -> f32 {
  let (a, b) = (a.light(), b.light());
  (a.max(b) + 0.05) / (a.min(b) + 0.05)
}

#[derive(Clone, Debug, Default, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(default)]
pub struct Style {
  pub accent: String,
  pub good: String,
  pub warn: String,
  pub bad: String,
  pub font: String,
}

pub fn parse(text: &str) -> Option<Color> {
  let digits = text.strip_prefix('#').filter(|d| d.len() == 6 && d.bytes().all(|b| b.is_ascii_hexdigit()))?;
  u32::from_str_radix(digits, 16).ok().map(hex)
}

fn readable(mut c: Color, ground: Color, ink: Color) -> Color {
  for _ in 0..24 {
    if contrast(c, ground) >= 4.5 {
      break;
    }
    c = c.toward(ink, 0.08);
  }
  c
}

fn ink_on(c: Color) -> Color {
  if contrast(c, BLACK) > contrast(c, WHITE) { hex(0x0d0d10) } else { WHITE }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Theme {
  pub dark: bool,
  pub high_contrast: bool,
  pub text: Color,
  pub soft: Color,
  pub quiet: Color,
  pub tile: Color,
  pub field: Color,
  pub hover: Color,
  pub press: Color,
  pub line: Color,
  pub popup: Color,
  pub accent: Color,
  pub on_accent: Color,
  pub good: Color,
  pub warn: Color,
  pub bad: Color,
}

impl Theme {
  pub fn new(dark: bool, high_contrast: bool, accent: Color) -> Theme {
    let ground = if dark { hex(0x1c1c1f) } else { hex(0xf4f4f6) };
    let ink = if dark { WHITE } else { BLACK };
    let text = if high_contrast || dark { ink } else { hex(0x17171b) };
    let accent = readable(if high_contrast { accent } else { text }, ground, ink);
    let on_accent = ink_on(accent);
    let (soft, quiet) = if high_contrast { (1.0, 1.0) } else if dark { (0.72, 0.54) } else { (0.70, 0.58) };
    Theme {
      dark,
      high_contrast,
      text,
      soft: text.fade(soft),
      quiet: text.fade(quiet),
      tile: ink.fade(0.06),
      field: ink.fade(0.08),
      hover: ink.fade(0.09),
      press: ink.fade(0.15),
      line: ink.fade(if high_contrast { 1.0 } else { 0.10 }),
      popup: if high_contrast { if dark { BLACK } else { WHITE } } else if dark { hex(0x141416) } else { hex(0xfbfbfc) },
      accent,
      on_accent,
      good: if dark { hex(0x57d68d) } else { hex(0x14803f) },
      warn: if dark { hex(0xf5b942) } else { hex(0x9a5b00) },
      bad: if dark { hex(0xff7a70) } else { hex(0xc22a20) },
    }
  }

  pub fn styled(mut self, style: &Style) -> Theme {
    if self.high_contrast {
      return self;
    }
    let ground = if self.dark { hex(0x1c1c1f) } else { hex(0xf4f4f6) };
    let ink = if self.dark { WHITE } else { BLACK };
    let own = |text: &str, or: Color| parse(text).map_or(or, |c| readable(c, ground, ink));
    (self.accent, self.good, self.warn, self.bad) = (own(&style.accent, self.accent), own(&style.good, self.good), own(&style.warn, self.warn), own(&style.bad, self.bad));
    self.on_accent = ink_on(self.accent);
    self
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn accents_are_made_readable() {
    assert_eq!(Theme::new(true, false, hex(0x0078d4)).accent, WHITE);
    for dark in [true, false] {
      let ground = if dark { hex(0x1c1c1f) } else { hex(0xf4f4f6) };
      for c in [0x000000, 0xffffff, 0x0078d4, 0xffee00, 0x202060, 0x808080] {
        let t = Theme::new(dark, true, hex(c));
        assert!(contrast(t.accent, ground) >= 4.5, "{c:06x} {dark}");
        assert!(contrast(t.accent, t.on_accent) >= 4.5, "{c:06x} {dark}");
      }
    }
  }

  #[test]
  fn a_style_changes_only_what_it_names_and_stays_readable() {
    let plain = Theme::new(true, false, hex(0x0078d4));
    assert_eq!(plain.styled(&Style::default()), plain);
    assert_eq!(plain.styled(&Style { accent: "blue".into(), bad: "#12".into(), ..Style::default() }), plain);
    for dark in [true, false] {
      let t = Theme::new(dark, false, hex(0x0078d4)).styled(&Style { accent: "#0000ff".into(), good: "#101010".into(), ..Style::default() });
      let ground = if dark { hex(0x1c1c1f) } else { hex(0xf4f4f6) };
      assert!(contrast(t.accent, ground) >= 4.5 && contrast(t.accent, t.on_accent) >= 4.5 && contrast(t.good, ground) >= 4.5);
      assert_eq!(t.warn, Theme::new(dark, false, hex(0x0078d4)).warn);
    }
    let high = Theme::new(true, true, hex(0x1aebff));
    assert_eq!(high.styled(&Style { accent: "#ff0000".into(), ..Style::default() }), high);
  }

  #[test]
  fn state_colours_are_readable_on_popups() {
    for dark in [true, false] {
      let t = Theme::new(dark, false, hex(0x0078d4));
      for c in [t.good, t.warn, t.bad] {
        assert!(contrast(c, t.popup) >= 4.5);
      }
    }
  }
}
