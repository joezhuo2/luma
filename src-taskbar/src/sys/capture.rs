use super::ocr::{choose, Offer, Problem, Shot};
use super::{clip, pictures, windows as win};
use crate::when;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use windows::Win32::Foundation::{POINT, RECT};
use windows::Win32::Graphics::Dwm::DwmFlush;

const NO_PICTURE: Problem = ("Could not read the screen", "Try again");
const NOT_SAVED: Problem = ("The screenshot was not saved", "Check that your disk is not full");

#[derive(Clone, Copy, PartialEq)]
pub enum For {
  Picture,
  Film,
}

struct Busy;
static BUSY: AtomicBool = AtomicBool::new(false);

impl Busy {
  fn start() -> Option<Busy> {
    (!BUSY.swap(true, Ordering::Acquire)).then_some(Busy)
  }
}

impl Drop for Busy {
  fn drop(&mut self) {
    BUSY.store(false, Ordering::Release);
  }
}

fn choose_area(what: For) -> Result<Option<(Shot, RECT)>, Problem> {
  let _ = unsafe { DwmFlush() };
  let windows: Vec<RECT> = win::list().iter().filter(|w| !w.minimized).filter_map(|w| win::frame(w.id)).collect();
  let shot = Shot::of_screens().map_err(|_| NO_PICTURE)?;
  let hint = match what {
    For::Picture => "Drag an area, click a window, or press Enter for the whole screen. Esc cancels.",
    For::Film => "Record: drag an area, click a window, or press Enter for the whole screen. Esc cancels.",
  };
  let picked = choose(&shot, &win::screens(), Some(Offer { windows: &windows, hint })).map_err(|_| NO_PICTURE)?;
  Ok(picked.map(|(r, _)| (shot, r)))
}

pub fn free_name(dir: &Path, name: &str, ext: &str) -> PathBuf {
  (1..).map(|n| dir.join(if n == 1 { format!("{name}.{ext}") } else { format!("{name} ({n}).{ext}") })).find(|p| !p.exists()).unwrap()
}

pub fn named(what: &str) -> String {
  let t = when::local(when::now());
  format!("{what} {:04}-{:02}-{:02} {:02}{:02}{:02}", t.day.y, t.day.m, t.day.d, t.h, t.min, t.s)
}

pub fn picture(dir: &Path, wake: isize) -> Option<Result<bool, Problem>> {
  let _one = Busy::start()?;
  let take = || -> Result<Option<bool>, Problem> {
    let Some((shot, r)) = choose_area(For::Picture)? else { return Ok(None) };
    let image = shot.cut(r).ok_or(NO_PICTURE)?;
    drop(shot);
    std::fs::create_dir_all(dir).map_err(|_| NOT_SAVED)?;
    let to = free_name(dir, &named("Screenshot"), "png");
    let part = to.with_extension("part");
    pictures::save_png(&part, &image).map_err(|_| NOT_SAVED)?;
    std::fs::rename(&part, &to).map_err(|_| NOT_SAVED)?;
    Ok(Some(clip::write_picture(win::handle(wake), &to)))
  };
  take().transpose()
}

pub fn area() -> Option<Result<RECT, Problem>> {
  let _one = Busy::start()?;
  let take = || Ok(choose_area(For::Film)?.map(|(shot, r)| moved(r, shot.at)));
  take().transpose()
}

fn moved(r: RECT, by: POINT) -> RECT {
  RECT { left: r.left + by.x, top: r.top + by.y, right: r.right + by.x, bottom: r.bottom + by.y }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_second_capture_in_the_same_second_gets_its_own_name() {
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(free_name(dir.path(), "Shot", "png"), dir.path().join("Shot.png"));
    std::fs::write(dir.path().join("Shot.png"), "").unwrap();
    assert_eq!(free_name(dir.path(), "Shot", "png"), dir.path().join("Shot (2).png"));
  }

  #[test]
  fn only_one_picker_opens_at_a_time() {
    let one = Busy::start();
    assert!(one.is_some() && Busy::start().is_none());
    drop(one);
    assert!(Busy::start().is_some());
  }
}
