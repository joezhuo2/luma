use super::list::{By, Order};
use super::place::Place;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum View {
  #[default]
  Details,
  Grid,
  Columns,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Look {
  pub view: View,
  pub by: By,
  pub down: bool,
  pub group: Option<By>,
  pub columns: Vec<(By, f32)>,
}

pub const NAME_LEAST: f32 = 160.0;
pub const COLUMN_LEAST: f32 = 64.0;
pub const COLUMN_MOST: f32 = 480.0;

impl Default for Look {
  fn default() -> Look {
    Look { view: View::Details, by: By::Name, down: false, group: None, columns: vec![(By::Name, 0.0), (By::Date, 152.0), (By::Type, 144.0), (By::Size, 88.0)] }
  }
}

impl Look {
  pub fn first(place: &Place, known: &super::drives::Marks) -> Look {
    match place {
      Place::Search(_) => return Look { by: By::Best, columns: vec![(By::Name, 0.0), (By::Where, 240.0), (By::Date, 152.0), (By::Type, 144.0), (By::Size, 88.0)], ..Look::default() },
      Place::Bin => return Look { by: By::Date, down: true, columns: vec![(By::Name, 0.0), (By::Where, 240.0), (By::Date, 152.0), (By::Size, 88.0), (By::Type, 144.0)], ..Look::default() },
      Place::Tag { .. } => return Look { columns: vec![(By::Name, 0.0), (By::Where, 240.0), (By::Date, 152.0), (By::Type, 144.0), (By::Size, 88.0)], ..Look::default() },
      Place::Folder(_) | Place::Archive { .. } => {}
    }
    if known.downloads.as_ref().is_some_and(|d| place.is(d)) {
      return Look { by: By::Date, down: true, group: Some(By::Date), ..Look::default() };
    }
    if known.pictures.as_ref().is_some_and(|d| place.is(d)) {
      return Look { view: View::Grid, ..Look::default() };
    }
    Look::default()
  }

  pub fn order(&self, hidden: bool) -> Order {
    Order { by: self.by, down: self.down, group: self.group, hidden }
  }

  pub fn sort(&mut self, by: By) {
    (self.by, self.down) = if by == By::Best { (by, false) } else if self.by == by { (by, !self.down) } else { (by, matches!(by, By::Date | By::Size)) };
  }

  pub fn mend(mut self) -> Look {
    let all = Look::default().columns;
    self.columns.retain(|c| c.1.is_finite());
    let mut seen = vec![];
    self.columns.retain(|c| !seen.contains(&c.0) && { seen.push(c.0); true });
    self.columns.extend(all.iter().filter(|c| !seen.contains(&c.0)));
    for c in self.columns.iter_mut().filter(|c| c.0 != By::Name) {
      c.1 = c.1.clamp(COLUMN_LEAST, COLUMN_MOST);
    }
    self
  }

  pub fn cells(&self, width: f32) -> Vec<(By, f32, f32)> {
    let mut shown: Vec<(By, f32)> = self.columns.clone();
    let rest = |l: &[(By, f32)]| width - l.iter().filter(|c| c.0 != By::Name).map(|c| c.1).sum::<f32>();
    while rest(&shown) < NAME_LEAST {
      let Some(i) = shown.iter().rposition(|c| c.0 != By::Name) else { break };
      shown.remove(i);
    }
    let name = rest(&shown);
    let mut x = 0.0;
    shown
      .into_iter()
      .map(|(by, w)| {
        let w = if by == By::Name { name } else { w };
        x += w;
        (by, x - w, w)
      })
      .collect()
  }

  pub fn move_column(&mut self, by: By, to: usize) {
    if let Some(i) = self.columns.iter().position(|c| c.0 == by) {
      let c = self.columns.remove(i);
      self.columns.insert(to.min(self.columns.len()), c);
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn columns_fill_the_width_and_the_last_ones_go_first() {
    let l = Look::default();
    let wide = l.cells(800.0);
    assert_eq!(wide.iter().map(|c| c.2).sum::<f32>(), 800.0);
    assert_eq!(l.cells(420.0).iter().map(|c| c.0).collect::<Vec<_>>(), [By::Name, By::Date]);
    assert_eq!(l.cells(100.0), [(By::Name, 0.0, 100.0)]);
  }

  #[test]
  fn a_damaged_look_is_mended() {
    let l: Look = serde_json::from_str(r#"{"columns":[["size",9999.0],["size",1.0],["name",0.0]]}"#).unwrap();
    let l = l.mend();
    assert_eq!(l.columns.iter().map(|c| c.0).collect::<Vec<_>>(), [By::Size, By::Name, By::Date, By::Type]);
    assert_eq!(l.columns[0].1, COLUMN_MOST);
  }

  #[test]
  fn sorting_twice_turns_it_around() {
    let mut l = Look::default();
    l.sort(By::Date);
    assert!(l.down);
    l.sort(By::Date);
    assert!(!l.down);
    l.sort(By::Name);
    assert!(!l.down);
  }
}
