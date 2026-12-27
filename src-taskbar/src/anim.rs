use std::collections::HashMap;

#[derive(Clone, Copy, Debug)]
pub struct Feel {
  pub stiffness: f32,
  pub damping: f32,
}

pub const PANEL: Feel = Feel { stiffness: 260.0, damping: 26.0 };
pub const CLOSE: Feel = Feel { stiffness: 420.0, damping: 42.0 };
pub const QUICK: Feel = Feel { stiffness: 900.0, damping: 60.0 };
pub const SOFT: Feel = Feel { stiffness: 320.0, damping: 34.0 };
pub const BOUNCE: Feel = Feel { stiffness: 520.0, damping: 18.0 };

const STEP: f32 = 1.0 / 480.0;

#[derive(Clone, Copy, Debug)]
pub struct Spring {
  pub at: f32,
  speed: f32,
  pub to: f32,
  seen: u64,
}

impl Spring {
  pub fn rest(at: f32) -> Spring {
    Spring { at, speed: 0.0, to: at, seen: 0 }
  }

  pub fn settled(&self) -> bool {
    self.speed == 0.0 && self.at == self.to
  }

  pub fn step(&mut self, feel: Feel, dt: f32) {
    let mut left = dt.clamp(0.0, 0.05);
    while left > 0.0 {
      let h = left.min(STEP);
      self.speed += ((self.to - self.at) * feel.stiffness - self.speed * feel.damping) * h;
      self.at += self.speed * h;
      left -= h;
    }
    let near = (self.to.abs() * 1e-4).max(0.002);
    if (self.to - self.at).abs() < near && self.speed.abs() < near * 20.0 {
      self.at = self.to;
      self.speed = 0.0;
    }
  }
}

struct Glide {
  from: f32,
  at: f32,
  to: f32,
  part: f32,
  seen: u64,
}

#[derive(Default)]
struct Series {
  from: Vec<f32>,
  to: Vec<f32>,
  slides: bool,
  part: f32,
  seen: u64,
}

fn sample(list: &[f32], part: f32) -> f32 {
  let at = part * list.len().saturating_sub(1) as f32;
  let (a, b) = (list.get(at as usize).copied().unwrap_or(0.0), list.get(at as usize + 1));
  b.map_or(a, |b| a + (b - a) * at.fract())
}

fn blend(from: &[f32], to: &[f32], part: f32) -> Vec<f32> {
  let last = to.len().saturating_sub(1).max(1) as f32;
  to.iter().enumerate().map(|(i, v)| if part < 1.0 { let old = sample(from, i as f32 / last); old + (v - old) * part } else { *v }).collect()
}

pub fn ease_out(x: f32) -> f32 {
  let bezier = |t: f32, a: f32, b: f32| 3.0 * (1.0 - t) * (1.0 - t) * t * a + 3.0 * (1.0 - t) * t * t * b + t * t * t;
  let (mut low, mut high) = (0.0f32, 1.0f32);
  for _ in 0..20 {
    let mid = (low + high) / 2.0;
    if bezier(mid, 0.22, 0.36) < x { low = mid } else { high = mid }
  }
  bezier((low + high) / 2.0, 1.0, 1.0)
}

#[derive(Default)]
pub struct Anims {
  map: HashMap<String, Spring>,
  glides: HashMap<String, Glide>,
  series: HashMap<String, Series>,
  frame: u64,
  clock: f32,
  pub dt: f32,
  pub reduced: bool,
  pub calm: bool,
  pub pace: f32,
  pub busy: bool,
}

impl Anims {
  pub fn begin(&mut self, dt: f32) {
    self.frame += 1;
    self.dt = dt;
    self.clock = (self.clock + dt) % 3600.0;
    self.busy = false;
  }

  pub fn end(&mut self) {
    let old = self.frame.saturating_sub(2);
    self.map.retain(|_, s| s.seen >= old);
    self.glides.retain(|_, g| g.seen >= old);
    self.series.retain(|_, s| s.seen >= old);
  }

  pub fn go(&mut self, key: &str, to: f32, feel: Feel) -> f32 {
    self.go_from(key, to, to, feel)
  }

  pub fn go_from(&mut self, key: &str, start: f32, to: f32, feel: Feel) -> f32 {
    let frame = self.frame;
    if !self.map.contains_key(key) {
      self.map.insert(key.to_string(), Spring::rest(start));
    }
    let s = self.map.get_mut(key).unwrap();
    let repeat = s.seen == frame;
    s.seen = frame;
    s.to = to;
    if self.reduced {
      s.at = to;
      s.speed = 0.0;
      return to;
    }
    if !repeat {
      let feel = if self.calm { Feel { damping: feel.damping.max(2.0 * feel.stiffness.sqrt()), ..feel } } else { feel };
      s.step(feel, self.dt * self.pace.max(0.1));
    }
    if !s.settled() {
      self.busy = true;
    }
    s.at
  }

  pub fn glide(&mut self, key: &str, to: f32, secs: f32) -> f32 {
    let g = self.glides.entry(key.to_string()).or_insert(Glide { from: to, at: to, to, part: 1.0, seen: 0 });
    let repeat = g.seen == self.frame;
    g.seen = self.frame;
    if (g.to - to).abs() > 1e-4 {
      (g.from, g.to, g.part) = (g.at, to, 0.0);
    }
    if self.reduced {
      g.part = 1.0;
    } else if !repeat && g.part < 1.0 {
      g.part = (g.part + self.dt * self.pace.max(0.1) / secs).min(1.0);
    }
    g.at = if g.part < 1.0 { g.from + (g.to - g.from) * ease_out(g.part) } else { g.to };
    self.busy |= g.part < 1.0;
    g.at
  }

  pub fn series(&mut self, key: &str, to: &[f32], secs: f32) -> (Vec<f32>, f32) {
    let s = self.series.entry(key.to_string()).or_insert_with(|| Series { to: to.to_vec(), part: 1.0, ..Default::default() });
    let repeat = s.seen == self.frame;
    s.seen = self.frame;
    if s.to != to {
      let slides = s.to.len() == to.len() && to.len() > 2 && s.to[1..] == to[..to.len() - 1];
      let now = if slides || s.slides { std::mem::take(&mut s.to) } else { blend(&s.from, &s.to, ease_out(s.part)) };
      (s.from, s.to, s.slides, s.part) = (now, to.to_vec(), slides, 0.0);
    } else if !repeat && s.part < 1.0 {
      s.part = (s.part + self.dt * self.pace.max(0.1) / secs).min(1.0);
    }
    if self.reduced {
      s.part = 1.0;
    }
    self.busy |= s.part < 1.0;
    let part = ease_out(s.part);
    if s.slides && s.part < 1.0 {
      (s.from[..1].iter().chain(&s.to).copied().collect(), part)
    } else {
      (blend(&s.from, &s.to, if s.part < 1.0 { part } else { 1.0 }), 0.0)
    }
  }

  pub fn turn(&mut self, secs: f32) -> Option<f32> {
    self.busy |= !self.reduced;
    (!self.reduced).then(|| self.clock / secs % 1.0)
  }

  pub fn jump(&mut self, key: &str, at: f32) {
    let frame = self.frame;
    self.map.insert(key.to_string(), Spring { seen: frame, ..Spring::rest(at) });
  }

  pub fn nudge(&mut self, key: &str, by: f32) {
    let s = self.map.entry(key.to_string()).or_insert(Spring::rest(0.0));
    s.at += by;
  }

  pub fn value(&self, key: &str) -> Option<f32> {
    self.map.get(key).map(|s| s.at).or_else(|| self.glides.get(key).map(|g| g.at))
  }

  pub fn forget(&mut self, prefix: &str) {
    self.map.retain(|k, _| !k.starts_with(prefix));
    self.glides.retain(|k, _| !k.starts_with(prefix));
    self.series.retain(|k, _| !k.starts_with(prefix));
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn run(s: &mut Spring, feel: Feel, secs: f32) -> f32 {
    let mut peak = f32::MIN;
    for _ in 0..(secs * 60.0) as usize {
      s.step(feel, 1.0 / 60.0);
      peak = peak.max(s.at);
    }
    peak
  }

  #[test]
  fn springs_arrive_and_stop() {
    for feel in [PANEL, CLOSE, QUICK, SOFT, BOUNCE] {
      let mut s = Spring::rest(0.0);
      s.to = 300.0;
      run(&mut s, feel, 2.0);
      assert!(s.settled(), "{feel:?} {s:?}");
    }
  }

  #[test]
  fn closing_does_not_overshoot() {
    let mut s = Spring::rest(0.0);
    s.to = 100.0;
    assert!(run(&mut s, CLOSE, 1.0) <= 100.2);
  }

  #[test]
  fn a_new_target_keeps_the_speed() {
    let mut s = Spring::rest(0.0);
    s.to = 100.0;
    run(&mut s, PANEL, 0.1);
    let before = s.at;
    s.to = 0.0;
    s.step(PANEL, 1.0 / 120.0);
    assert!(s.at > before);
  }

  #[test]
  fn a_glide_eases_out_lands_on_time_and_turns_around() {
    let mut a = Anims { pace: 1.0, ..Default::default() };
    let go = |a: &mut Anims, to: f32| {
      a.begin(0.025);
      a.glide("x", to, 0.25)
    };
    assert_eq!(go(&mut a, 0.0), 0.0);
    let early: Vec<f32> = (0..5).map(|_| go(&mut a, 100.0)).collect();
    assert!(early.windows(2).all(|w| w[1] > w[0]) && early[4] > 85.0, "{early:?}");
    let back = go(&mut a, 0.0);
    assert!(back < early[4] && back > 20.0, "{back}");
    (0..11).for_each(|_| _ = go(&mut a, 0.0));
    assert_eq!(go(&mut a, 0.0), 0.0);
    assert!(!a.busy);
  }

  #[test]
  fn a_graph_slides_when_a_value_is_added_and_blends_when_it_changes() {
    let mut a = Anims { pace: 1.0, ..Default::default() };
    let go = |a: &mut Anims, to: &[f32], dt: f32| {
      a.begin(dt);
      let out = a.series("x", to, 0.4);
      a.end();
      (out.0, out.1, a.busy)
    };
    assert_eq!(go(&mut a, &[1.0, 2.0, 3.0], 0.1), (vec![1.0, 2.0, 3.0], 0.0, false));
    let (points, slid, busy) = go(&mut a, &[2.0, 3.0, 9.0], 0.1);
    assert!(points == [1.0, 2.0, 3.0, 9.0] && slid < 0.01 && busy);
    let (points, slid, busy) = go(&mut a, &[2.0, 3.0, 9.0], 0.2);
    assert!(points.len() == 4 && slid > 0.3 && slid < 1.0 && busy);
    assert_eq!(go(&mut a, &[2.0, 3.0, 9.0], 0.4), (vec![2.0, 3.0, 9.0], 0.0, false));
    let (points, slid, _) = go(&mut a, &[0.0, 0.0, 0.0, 0.0, 0.0], 0.1);
    assert!(slid == 0.0 && points.iter().zip([2.0, 2.5, 3.0, 6.0, 9.0]).all(|(a, b)| (a - b).abs() < 0.001));
    let (points, ..) = go(&mut a, &[0.0; 5], 0.1);
    assert!(points[4] > 0.0 && points[4] < 9.0);
    assert_eq!(go(&mut a, &[], 0.4).0, Vec::<f32>::new());
    assert_eq!(go(&mut a, &[4.0, 4.0], 0.4).0.len(), 2);
    a.reduced = true;
    assert_eq!(go(&mut a, &[7.0, 8.0], 0.1), (vec![7.0, 8.0], 0.0, false));
  }

  #[test]
  fn a_turn_goes_round_while_it_is_drawn_and_rests_with_less_motion() {
    let mut a = Anims::default();
    let mut seen = vec![];
    for _ in 0..5 {
      a.begin(0.4);
      seen.push((a.turn(1.6).unwrap() * 100.0).round());
      assert!(a.busy);
    }
    assert_eq!(seen, [25.0, 50.0, 75.0, 0.0, 25.0]);
    a.begin(0.4);
    assert!(!a.busy);
    a.reduced = true;
    assert!(a.turn(1.6).is_none() && !a.busy);
  }

  #[test]
  fn reduced_motion_arrives_at_once_and_unused_keys_go() {
    let mut a = Anims { pace: 1.0, ..Default::default() };
    a.begin(0.016);
    a.go_from("x", 0.0, 1.0, SOFT);
    assert!(a.busy);
    a.reduced = true;
    a.begin(0.016);
    assert_eq!(a.go("x", 1.0, SOFT), 1.0);
    assert!(!a.busy);
    for _ in 0..4 {
      a.begin(0.016);
      a.end();
    }
    assert!(a.value("x").is_none());
  }
}
