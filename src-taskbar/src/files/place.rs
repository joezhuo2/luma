use super::list::{self, Fail, Listing};
use super::act::Cmd;
use super::list::By;
use super::search::Search;
use super::{bin, paths};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Place {
  Folder(PathBuf),
  Search(Search),
  Bin,
}

impl Place {
  pub fn of(path: PathBuf) -> Place {
    if bin::is(&path) { Place::Bin } else { Place::Folder(path) }
  }

  pub fn is_folder(&self) -> bool {
    matches!(self, Place::Folder(_))
  }

  pub fn key(&self) -> &Path {
    match self {
      Place::Search(_) => Path::new("search:"),
      p => p.folder(),
    }
  }

  pub fn here(&self) -> PathBuf {
    if *self == Place::Bin { paths::home() } else { self.folder().into() }
  }

  pub fn watched(&self) -> Option<PathBuf> {
    match self {
      Place::Folder(p) => Some(p.clone()),
      Place::Search(_) => None,
      Place::Bin => Some(bin::own()),
    }
  }

  pub fn takes_files(&self) -> Option<PathBuf> {
    if matches!(self, Place::Search(_)) { None } else { Some(self.folder().into()) }
  }

  pub fn parts(&self) -> Vec<(String, PathBuf)> {
    if *self == Place::Bin { vec![(self.name(), self.folder().into())] } else { paths::parts(self.folder()) }
  }

  pub fn glyph(&self, open: bool) -> char {
    match self {
      Place::Folder(_) => super::views::folder_glyph(open),
      Place::Search(_) => '\u{E721}',
      Place::Bin => '\u{E74D}',
    }
  }

  pub fn title(&self, by: By) -> &'static str {
    match (self, by) {
      (Place::Bin, By::Where) => "Original place",
      (Place::Bin, By::Date) => "Deleted",
      _ => by.title(),
    }
  }

  pub fn allows(&self, c: Cmd, picked: usize) -> bool {
    match self {
      Place::Folder(_) => !matches!(c, Cmd::Restore | Cmd::Empty | Cmd::ShowIn),
      Place::Search(_) => (c != Cmd::More || picked > 0) && !matches!(c, Cmd::NewFolder | Cmd::New | Cmd::Paste | Cmd::Restore | Cmd::Empty),
      Place::Bin => match c {
        Cmd::Explorer => picked == 0,
        Cmd::New | Cmd::More | Cmd::Convert | Cmd::Stash | Cmd::Vault | Cmd::Claude | Cmd::Observatory | Cmd::LunaTerminal | Cmd::Space => false,
        Cmd::Open | Cmd::NewTabHere | Cmd::NewWindowHere | Cmd::OtherSide | Cmd::OpenWith | Cmd::Cut | Cmd::Copy | Cmd::Paste | Cmd::CopyPath | Cmd::Rename | Cmd::NewFolder | Cmd::Terminal | Cmd::Pin | Cmd::Properties | Cmd::ShowIn | Cmd::Weigh => false,
        _ => true,
      },
    }
  }

  pub fn name(&self) -> String {
    match self {
      Place::Folder(p) => paths::parts(p).pop().map(|p| p.0).unwrap_or_default(),
      Place::Search(s) => s.name(),
      Place::Bin => "Recycle Bin".into(),
    }
  }

  pub fn folder(&self) -> &Path {
    match self {
      Place::Folder(p) => p,
      Place::Search(s) => &s.from,
      Place::Bin => Path::new(bin::MARKER),
    }
  }

  pub fn up(&self) -> Option<Place> {
    match self {
      Place::Folder(p) => p.parent().filter(|u| !u.as_os_str().is_empty()).map(|u| Place::Folder(u.into())),
      Place::Search(s) => Some(Place::Folder(s.from.clone())),
      Place::Bin => None,
    }
  }

  pub fn read(&self, stop: &AtomicBool, mut part: impl FnMut(&Listing)) -> Result<Listing, Fail> {
    match self {
      Place::Folder(p) => list::read(p, stop, part),
      Place::Search(s) => s.read(stop, &mut part),
      Place::Bin => Ok(bin::read(&bin::roots(), stop, &mut part)),
    }
  }

  pub fn item(&self, name: &std::ffi::OsStr) -> PathBuf {
    self.folder().join(name)
  }

  pub fn is(&self, path: &Path) -> bool {
    !matches!(self, Place::Search(_)) && paths::same(self.folder(), path)
  }
}
