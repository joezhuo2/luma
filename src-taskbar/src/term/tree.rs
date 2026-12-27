use crate::geom::{rect, Rect};

pub const GAP: f32 = 4.0;

#[derive(Clone, Debug, PartialEq)]
pub enum Node {
  Pane(u64),
  Split { id: u64, down: bool, part: f32, a: Box<Node>, b: Box<Node> },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Zone {
  Left,
  Right,
  Up,
  Down,
}

pub struct Divider {
  pub id: u64,
  pub down: bool,
  pub at: Rect,
  pub whole: Rect,
}

impl Zone {
  pub fn of(r: Rect, at: (f32, f32)) -> Zone {
    let (x, y) = ((at.0 - r.x) / r.w.max(1.0) - 0.5, (at.1 - r.y) / r.h.max(1.0) - 0.5);
    match (x.abs() > y.abs(), x < 0.0, y < 0.0) {
      (true, true, _) => Zone::Left,
      (true, ..) => Zone::Right,
      (_, _, true) => Zone::Up,
      _ => Zone::Down,
    }
  }

  pub fn half(self, r: Rect) -> Rect {
    match self {
      Zone::Left => rect(r.x, r.y, r.w / 2.0, r.h),
      Zone::Right => rect(r.x + r.w / 2.0, r.y, r.w / 2.0, r.h),
      Zone::Up => rect(r.x, r.y, r.w, r.h / 2.0),
      Zone::Down => rect(r.x, r.y + r.h / 2.0, r.w, r.h / 2.0),
    }
  }
}

impl Node {
  pub fn panes(&self) -> Vec<u64> {
    match self {
      Node::Pane(p) => vec![*p],
      Node::Split { a, b, .. } => a.panes().into_iter().chain(b.panes()).collect(),
    }
  }

  pub fn lay(&self, r: Rect, panes: &mut Vec<(u64, Rect)>, dividers: &mut Vec<Divider>) {
    match self {
      Node::Pane(p) => panes.push((*p, r)),
      Node::Split { id, down, part, a, b } => {
        let (first, line, second) = if *down {
          let h = ((r.h - GAP) * part).round();
          (rect(r.x, r.y, r.w, h), rect(r.x, r.y + h, r.w, GAP), rect(r.x, r.y + h + GAP, r.w, (r.h - h - GAP).max(0.0)))
        } else {
          let w = ((r.w - GAP) * part).round();
          (rect(r.x, r.y, w, r.h), rect(r.x + w, r.y, GAP, r.h), rect(r.x + w + GAP, r.y, (r.w - w - GAP).max(0.0), r.h))
        };
        dividers.push(Divider { id: *id, down: *down, at: line, whole: r });
        a.lay(first, panes, dividers);
        b.lay(second, panes, dividers);
      }
    }
  }

  pub fn put(&mut self, beside: u64, id: u64, new: Node, zone: Zone) -> bool {
    match self {
      Node::Pane(p) if *p == beside => {
        let old = Box::new(Node::Pane(beside));
        let (a, b) = if matches!(zone, Zone::Left | Zone::Up) { (Box::new(new), old) } else { (old, Box::new(new)) };
        *self = Node::Split { id, down: matches!(zone, Zone::Up | Zone::Down), part: 0.5, a, b };
        true
      }
      Node::Pane(_) => false,
      Node::Split { a, b, .. } => {
        let left = a.panes().contains(&beside);
        if left { a.put(beside, id, new, zone) } else { b.put(beside, id, new, zone) }
      }
    }
  }

  pub fn without(self, pane: u64) -> Option<Node> {
    match self {
      Node::Pane(p) => (p != pane).then_some(Node::Pane(p)),
      Node::Split { id, down, part, a, b } => match (a.without(pane), b.without(pane)) {
        (Some(a), Some(b)) => Some(Node::Split { id, down, part, a: Box::new(a), b: Box::new(b) }),
        (a, b) => a.or(b),
      },
    }
  }

  pub fn pull(&mut self, split: u64, to: f32) {
    if let Node::Split { id, part, a, b, .. } = self {
      if *id == split {
        *part = to.clamp(0.1, 0.9);
      } else {
        a.pull(split, to);
        b.pull(split, to);
      }
    }
  }
}

pub fn beside(panes: &[(u64, Rect)], from: u64, to: Zone) -> Option<u64> {
  let r = panes.iter().find(|p| p.0 == from)?.1;
  let (x, y) = r.mid();
  let at = match to {
    Zone::Left => (r.x - GAP - 1.0, y),
    Zone::Right => (r.r() + GAP + 1.0, y),
    Zone::Up => (x, r.y - GAP - 1.0),
    Zone::Down => (x, r.b() + GAP + 1.0),
  };
  panes.iter().find(|p| p.1.pad(-GAP / 2.0).has(at)).map(|p| p.0)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn panes_split_move_and_close() {
    let mut n = Node::Pane(1);
    assert!(n.put(1, 10, Node::Pane(2), Zone::Right) && n.put(2, 11, Node::Pane(3), Zone::Up));
    assert_eq!(n.panes(), [1, 3, 2]);
    let (mut p, mut d) = (vec![], vec![]);
    n.lay(rect(0.0, 0.0, 204.0, 104.0), &mut p, &mut d);
    assert_eq!(p, [(1, rect(0.0, 0.0, 100.0, 104.0)), (3, rect(104.0, 0.0, 100.0, 50.0)), (2, rect(104.0, 54.0, 100.0, 50.0))]);
    assert_eq!(d.len(), 2);
    assert_eq!([beside(&p, 1, Zone::Right), beside(&p, 3, Zone::Down), beside(&p, 2, Zone::Left), beside(&p, 1, Zone::Up)], [Some(2), Some(2), Some(1), None]);
    n.pull(10, 5.0);
    assert!(matches!(n, Node::Split { part, .. } if part == 0.9));
    let n = n.without(3).unwrap();
    assert_eq!(n.panes(), [1, 2]);
    assert_eq!(n.without(1).unwrap().without(2), None);
    assert!(!Node::Pane(1).put(9, 1, Node::Pane(2), Zone::Left));
  }

  #[test]
  fn the_nearest_edge_wins() {
    let r = rect(0.0, 0.0, 100.0, 100.0);
    assert_eq!([Zone::of(r, (5.0, 50.0)), Zone::of(r, (95.0, 60.0)), Zone::of(r, (50.0, 5.0)), Zone::of(r, (50.0, 90.0))], [Zone::Left, Zone::Right, Zone::Up, Zone::Down]);
  }
}
