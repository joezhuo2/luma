use super::list::{self, Fail, Listing};
use super::paths;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Place {
  Folder(PathBuf),
}

impl Place {
  pub fn name(&self) -> String {
    match self {
      Place::Folder(p) => paths::parts(p).pop().map(|p| p.0).unwrap_or_default(),
    }
  }

  pub fn folder(&self) -> &Path {
    match self {
      Place::Folder(p) => p,
    }
  }

  pub fn up(&self) -> Option<Place> {
    match self {
      Place::Folder(p) => p.parent().filter(|u| !u.as_os_str().is_empty()).map(|u| Place::Folder(u.into())),
    }
  }

  pub fn read(&self, stop: &AtomicBool, part: impl FnMut(&Listing)) -> Result<Listing, Fail> {
    match self {
      Place::Folder(p) => list::read(p, stop, part),
    }
  }

  pub fn item(&self, name: &std::ffi::OsStr) -> PathBuf {
    self.folder().join(name)
  }

  pub fn is(&self, path: &Path) -> bool {
    paths::same(self.folder(), path)
  }
}
