use super::list::{self, Fail, Listing};
use super::act::Cmd;
use super::list::By;
use super::search::Search;
use super::{archive, bin, paths};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Place {
  Folder(PathBuf),
  Search(Search),
  Bin,
  Archive { at: PathBuf, file: PathBuf },
  Tag { id: u32, name: String, at: PathBuf },
}

const TAG: &str = "tag:";

pub fn tag_in(path: &Path) -> Option<u32> {
  path.to_str()?.strip_prefix(TAG)?.parse().ok()
}

impl Place {
  pub fn of(path: PathBuf) -> Place {
    if bin::is(&path) {
      return Place::Bin;
    }
    match archive::first_in(&path) {
      Some(file) => Place::Archive { at: path, file },
      None => Place::Folder(path),
    }
  }

  pub fn tag(id: u32, name: &str) -> Place {
    Place::Tag { id, name: name.into(), at: format!("{TAG}{id}").into() }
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

  pub fn key(&self) -> &Path {
    match self {
      Place::Search(_) => Path::new("search:"),
      p => p.folder(),
    }
  }

  pub fn here(&self) -> PathBuf {
    match self {
      Place::Bin | Place::Tag { .. } => paths::home(),
      Place::Archive { file, .. } => file.parent().map_or_else(paths::home, Path::to_path_buf),
      p => p.folder().into(),
    }
  }

  pub fn watched(&self) -> Option<PathBuf> {
    match self {
      Place::Folder(p) => Some(p.clone()),
      Place::Archive { file, .. } => file.parent().map(Path::to_path_buf),
      Place::Search(_) | Place::Tag { .. } => None,
      Place::Bin => Some(bin::own()),
    }
  }

  pub fn takes_files(&self) -> Option<PathBuf> {
    matches!(self, Place::Folder(_) | Place::Bin).then(|| self.folder().into())
  }

  pub fn parts(&self) -> Vec<(String, PathBuf)> {
    if matches!(self, Place::Bin | Place::Tag { .. }) { vec![(self.name(), self.folder().into())] } else { paths::parts(self.folder()) }
  }

  pub fn glyph(&self, open: bool) -> char {
    match self {
      Place::Folder(_) => super::views::folder_glyph(open),
      Place::Search(_) => '\u{E721}',
      Place::Bin => '\u{E74D}',
      Place::Archive { .. } => '\u{F012}',
      Place::Tag { .. } => '\u{E8EC}',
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
      Place::Archive { .. } => match c {
        Cmd::New | Cmd::NewFolder | Cmd::Paste | Cmd::Cut | Cmd::Rename | Cmd::Bin | Cmd::Erase | Cmd::Tags | Cmd::Properties | Cmd::Terminal | Cmd::Explorer | Cmd::Pin => false,
        Cmd::More | Cmd::Convert | Cmd::Stash | Cmd::Vault | Cmd::Claude | Cmd::Observatory | Cmd::LunaTerminal | Cmd::Space | Cmd::Weigh | Cmd::ShowIn | Cmd::Restore | Cmd::Empty => false,
        _ => true,
      },
      Place::Tag { .. } => match c {
        Cmd::New | Cmd::NewFolder | Cmd::Paste | Cmd::Restore | Cmd::Empty => false,
        Cmd::More | Cmd::Terminal | Cmd::LunaTerminal | Cmd::Space | Cmd::Explorer | Cmd::Pin | Cmd::Weigh => picked > 0,
        _ => true,
      },
      Place::Bin => match c {
        Cmd::Explorer => picked == 0,
        Cmd::New | Cmd::More | Cmd::Convert | Cmd::Stash | Cmd::Vault | Cmd::Claude | Cmd::Observatory | Cmd::LunaTerminal | Cmd::Space => false,
        Cmd::Open | Cmd::NewTabHere | Cmd::NewWindowHere | Cmd::OtherSide | Cmd::OpenWith | Cmd::Cut | Cmd::Copy | Cmd::Paste | Cmd::Zip | Cmd::Tags | Cmd::CopyPath | Cmd::Rename | Cmd::NewFolder | Cmd::Terminal | Cmd::Pin | Cmd::Properties | Cmd::ShowIn | Cmd::Weigh => false,
        _ => true,
      },
    }
  }

  pub fn name(&self) -> String {
    match self {
      Place::Search(s) => s.name(),
      Place::Bin => "Recycle Bin".into(),
      Place::Tag { name, .. } => name.clone(),
      _ => paths::parts(self.folder()).pop().map(|p| p.0).unwrap_or_default(),
    }
  }

  pub fn folder(&self) -> &Path {
    match self {
      Place::Folder(p) => p,
      Place::Search(s) => &s.from,
      Place::Bin => Path::new(bin::MARKER),
      Place::Archive { at, .. } | Place::Tag { at, .. } => at,
    }
  }

  pub fn up(&self) -> Option<Place> {
    let up = |p: &Path| p.parent().filter(|u| !u.as_os_str().is_empty()).map(Path::to_path_buf);
    match self {
      Place::Folder(p) => up(p).map(Place::Folder),
      Place::Archive { at, file } if at == file => up(file).map(Place::Folder),
      Place::Archive { at, file } => up(at).map(|at| Place::Archive { at, file: file.clone() }),
      Place::Search(s) => Some(Place::Folder(s.from.clone())),
      Place::Bin | Place::Tag { .. } => None,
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

  pub fn read(&self, stop: &AtomicBool, mut part: impl FnMut(&Listing)) -> Result<Listing, Fail> {
    match self {
      Place::Folder(p) => list::read(p, stop, part),
      Place::Search(s) => s.read(stop, &mut part),
      Place::Bin => Ok(bin::read(&bin::roots(), stop, &mut part)),
      Place::Archive { at, file } => archive::read(at, file, stop),
      Place::Tag { .. } => Err(Fail::Gone),
    }
  }

  pub fn item(&self, name: &std::ffi::OsStr) -> PathBuf {
    self.folder().join(name)
  }

  pub fn is(&self, path: &Path) -> bool {
    !matches!(self, Place::Search(_)) && paths::same(self.folder(), path)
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
    let p = Place::of(r.join("old.zip\\in"));
    assert_eq!(p.settled(), Some(Place::Folder(r.join("old.zip\\in"))));
    let p = Place::of(r.join("old.zip\\b.7z\\x"));
    assert_eq!(p.settled(), Some(Place::Archive { at: r.join("old.zip\\b.7z\\x"), file: r.join("old.zip\\b.7z") }));
    let inside = Place::of("C:\\a.zip\\in".into());
    assert_eq!((inside.archive(), inside.name().as_str(), inside.up().unwrap().name().as_str()), (Some(Path::new("C:\\a.zip")), "in", "a.zip"));
    assert_eq!(inside.up().unwrap().up(), Some(Place::Folder("C:\\".into())));
    assert!(Place::of("C:\\zip\\.zip".into()).real());
  }
}
