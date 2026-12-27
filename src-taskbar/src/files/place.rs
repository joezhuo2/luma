use super::list::{self, Fail, Listing};
use super::{archive, paths};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Place {
  Folder(PathBuf),
  Archive { at: PathBuf, file: PathBuf },
  Tag { id: u32, name: String, at: PathBuf },
}

const TAG: &str = "tag:";

pub fn tag_in(path: &Path) -> Option<u32> {
  path.to_str()?.strip_prefix(TAG)?.parse().ok()
}

impl Place {
  pub fn at(path: PathBuf) -> Place {
    match archive::first_in(&path) {
      Some(file) => Place::Archive { at: path, file },
      None => Place::Folder(path),
    }
  }

  pub fn tag(id: u32, name: &str) -> Place {
    Place::Tag { id, name: name.into(), at: format!("{TAG}{id}").into() }
  }

  pub fn name(&self) -> String {
    match self {
      Place::Tag { name, .. } => name.clone(),
      _ => paths::parts(self.folder()).pop().map(|p| p.0).unwrap_or_default(),
    }
  }

  pub fn folder(&self) -> &Path {
    match self {
      Place::Folder(p) => p,
      Place::Archive { at, .. } | Place::Tag { at, .. } => at,
    }
  }

  pub fn real(&self) -> bool {
    matches!(self, Place::Folder(_))
  }

  pub fn archive(&self) -> Option<&Path> {
    match self {
      Place::Archive { file, .. } => Some(file),
      _ => None,
    }
  }

  pub fn watched(&self) -> Option<&Path> {
    match self {
      Place::Folder(p) => Some(p),
      Place::Archive { file, .. } => file.parent(),
      Place::Tag { .. } => None,
    }
  }

  pub fn crumbs(&self) -> Vec<(String, PathBuf)> {
    match self {
      Place::Tag { name, at, .. } => vec![(name.clone(), at.clone())],
      _ => paths::parts(self.folder()),
    }
  }

  pub fn up(&self) -> Option<Place> {
    let up = |p: &Path| p.parent().filter(|u| !u.as_os_str().is_empty()).map(Path::to_path_buf);
    match self {
      Place::Folder(p) => up(p).map(Place::Folder),
      Place::Archive { at, file } if at == file => up(file).map(Place::Folder),
      Place::Archive { at, file } => up(at).map(|at| Place::Archive { at, file: file.clone() }),
      Place::Tag { .. } => None,
    }
  }

  pub fn settled(&self) -> Option<Place> {
    let Place::Archive { at, file } = self else { return None };
    match archive::really_in(at) {
      Some(f) if f == *file => None,
      Some(f) => Some(Place::Archive { at: at.clone(), file: f }),
      None if paths::whole(file).is_dir() => Some(Place::Folder(at.clone())),
      None => None,
    }
  }

  pub fn read(&self, stop: &AtomicBool, part: impl FnMut(&Listing)) -> Result<Listing, Fail> {
    match self {
      Place::Folder(p) => list::read(p, stop, part),
      Place::Archive { at, file } => archive::read(at, file, stop),
      Place::Tag { .. } => Err(Fail::Gone),
    }
  }

  pub fn item(&self, name: &std::ffi::OsStr) -> PathBuf {
    self.folder().join(name)
  }

  pub fn is(&self, path: &Path) -> bool {
    paths::same(self.folder(), path)
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn an_archive_is_a_folder_until_the_disk_says_otherwise() {
    let dir = tempfile::tempdir().unwrap();
    let r = paths::real(dir.path()).unwrap();
    std::fs::create_dir_all(r.join("old.zip\\in")).unwrap();
    std::fs::write(r.join("old.zip\\b.7z"), "x").unwrap();
    let p = Place::at(r.join("old.zip\\in"));
    assert_eq!(p.settled(), Some(Place::Folder(r.join("old.zip\\in"))));
    let p = Place::at(r.join("old.zip\\b.7z\\x"));
    assert_eq!(p.settled(), Some(Place::Archive { at: r.join("old.zip\\b.7z\\x"), file: r.join("old.zip\\b.7z") }));
    let inside = Place::at("C:\\a.zip\\in".into());
    assert_eq!((inside.archive(), inside.name().as_str(), inside.up().unwrap().name().as_str()), (Some(Path::new("C:\\a.zip")), "in", "a.zip"));
    assert_eq!(inside.up().unwrap().up(), Some(Place::Folder("C:\\".into())));
    assert!(Place::at("C:\\zip\\.zip".into()).real());
  }
}
