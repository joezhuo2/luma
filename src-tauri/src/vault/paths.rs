use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::Serialize;

/// Folders that are never notes. Anything starting with `.` (`.obsidian`,
/// `.trash`, `.git`) is skipped as well.
const IGNORED_DIRS: [&str; 1] = ["node_modules"];

/* ------------------------------------------------------------------ *
 * Errors
 * ------------------------------------------------------------------ */

/// Stable codes the webview branches on (src/lib/native/vaultNative.ts).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
  /// No vault folder has been picked yet.
  NotConfigured,
  /// The saved folder no longer exists (unplugged drive, renamed, deleted).
  Missing,
  PermissionDenied,
  /// The note does not exist, e.g. it was deleted while open.
  NotFound,
  InvalidPath,
  /// The note changed on disk between read and write.
  Conflict,
  Io,
}

#[derive(Clone, Debug, Serialize)]
pub struct VaultError {
  pub(super) code: ErrorCode,
  pub(super) message: String,
}

impl VaultError {
  pub(super) fn new(code: ErrorCode, message: impl Into<String>) -> Self {
    Self { code, message: message.into() }
  }

  pub(super) fn from_io(err: &io::Error, subject: &str) -> Self {
    match err.kind() {
      io::ErrorKind::NotFound => Self::new(ErrorCode::NotFound, format!("Note not found: {subject}")),
      io::ErrorKind::PermissionDenied => {
        Self::new(ErrorCode::PermissionDenied, format!("Permission denied: {subject}"))
      }
      _ => Self::new(ErrorCode::Io, format!("{subject}: {err}")),
    }
  }
}

/* ------------------------------------------------------------------ *
 * Paths
 * ------------------------------------------------------------------ */

pub(super) fn is_ignored(name: &str) -> bool {
  name.starts_with('.') || IGNORED_DIRS.contains(&name)
}

fn has_suffix(name: &str, suffix: &str) -> bool {
  let n = suffix.len();
  name.len() > n && name.is_char_boundary(name.len() - n) && name[name.len() - n..].eq_ignore_ascii_case(suffix)
}

pub(super) fn is_note(name: &str) -> bool {
  has_suffix(name, ".md")
}

fn is_pdf(name: &str) -> bool {
  has_suffix(name, ".pdf")
}

/// Normalise a caller-supplied vault-relative path to `Folder/Note.md`.
/// Mirrors `normalizeNotePath` in src/lib/obsidian/vaultCore.ts, but stricter: `..`
/// is refused outright rather than resolved, since nothing legitimate sends it.
pub(super) fn clean_relative(raw: &str) -> Result<String, VaultError> {
  let invalid = |msg: String| VaultError::new(ErrorCode::InvalidPath, msg);

  let rel = raw.trim().replace('\\', "/");
  if rel.is_empty() {
    return Err(invalid("path must be a non-empty string".into()));
  }
  // ':' covers drive letters (C:) and NTFS alternate data streams (a.md:x).
  if rel.starts_with('/') || rel.contains(':') {
    return Err(invalid("path must be relative to the vault root".into()));
  }
  if rel.chars().any(|c| c.is_control() || matches!(c, '<' | '>' | '"' | '|' | '?' | '*')) {
    return Err(invalid(format!("path contains characters that are not allowed: {rel}")));
  }

  let mut parts = Vec::new();
  for part in rel.split('/') {
    match part {
      "" | "." => {}
      ".." => return Err(invalid("path escapes the vault root".into())),
      p if is_ignored(p) => return Err(invalid(format!("path is inside an ignored folder: {rel}"))),
      p => parts.push(p),
    }
  }
  if parts.is_empty() {
    return Err(invalid("path must be a non-empty string".into()));
  }

  Ok(parts.join("/"))
}

pub fn normalize_relative(raw: &str) -> Result<String, VaultError> {
  let mut rel = clean_relative(raw)?;
  if !is_note(&rel) {
    rel.push_str(".md");
  }
  Ok(rel)
}

/// Like [`normalize_relative`] but for PDFs: the extension is required, never added.
pub fn normalize_binary(raw: &str) -> Result<String, VaultError> {
  let rel = clean_relative(raw)?;
  if !is_pdf(&rel) && ![".png", ".jpg", ".jpeg"].iter().any(|ext| has_suffix(&rel, ext)) {
    return Err(VaultError::new(ErrorCode::InvalidPath, format!("only .pdf and image files are allowed: {rel}")));
  }
  Ok(rel)
}

/// A move endpoint: a note, a PDF, or an extension-less folder.
pub(super) fn normalize_movable(raw: &str) -> Result<String, VaultError> {
  let rel = clean_relative(raw)?;
  let last = rel.rsplit('/').next().unwrap_or(&rel);
  if is_note(last) || is_pdf(last) || !last.contains('.') {
    Ok(rel)
  } else {
    Err(VaultError::new(ErrorCode::InvalidPath, format!("only notes, PDFs and folders can be moved: {rel}")))
  }
}

pub(super) fn join_inside(root: &Path, rel: &str) -> Result<PathBuf, VaultError> {
  // Join segment by segment: verbatim `\\?\` roots do not accept '/'.
  let abs = rel.split('/').fold(root.to_path_buf(), |path, part| path.join(part));
  ensure_inside(root, &abs)?;
  Ok(abs)
}

/// Vault-relative, forward-slashed form of `abs`, if it is inside `root`.
pub(super) fn relative(root: &Path, abs: &Path) -> Option<String> {
  let rest = abs.strip_prefix(root).ok()?;
  let parts: Option<Vec<&str>> = rest.iter().map(|c| c.to_str()).collect();
  let parts = parts?;
  (!parts.is_empty()).then(|| parts.join("/"))
}

/// Refuse paths that leave the vault through a symlink or junction. The
/// deepest ancestor that exists is canonicalised and must sit under `root`,
/// which is itself canonical (see [`check_root`]).
pub(super) fn ensure_inside(root: &Path, abs: &Path) -> Result<(), VaultError> {
  let escapes = || VaultError::new(ErrorCode::InvalidPath, "path escapes the vault root");
  let mut probe = Some(abs);
  while let Some(path) = probe {
    match fs::canonicalize(path) {
      Ok(real) => return if real.starts_with(root) { Ok(()) } else { Err(escapes()) },
      Err(err) if err.kind() == io::ErrorKind::NotFound => probe = path.parent(),
      Err(err) => return Err(VaultError::from_io(&err, &path.display().to_string())),
    }
  }
  Err(escapes())
}

/// The absolute path and normalised relative path for a caller-supplied path.
/// Every file access goes through this.
pub(super) fn resolve(root: &Path, raw: &str) -> Result<(PathBuf, String), VaultError> {
  let rel = normalize_relative(raw)?;
  Ok((join_inside(root, &rel)?, rel))
}

/// Validate a vault folder and return its canonical form.
pub(super) fn check_root(root: &Path) -> Result<PathBuf, VaultError> {
  let shown = root.display();
  let unavailable = |err: io::Error| match err.kind() {
    io::ErrorKind::NotFound => {
      VaultError::new(ErrorCode::Missing, format!("Vault folder not found: {shown}"))
    }
    io::ErrorKind::PermissionDenied => VaultError::new(
      ErrorCode::PermissionDenied,
      format!("Permission denied reading the vault folder: {shown}"),
    ),
    _ => VaultError::new(ErrorCode::Io, format!("Vault folder unavailable ({shown}): {err}")),
  };

  let canonical = fs::canonicalize(root).map_err(unavailable)?;
  if !canonical.is_dir() {
    return Err(VaultError::new(ErrorCode::Missing, format!("Vault path is not a folder: {shown}")));
  }
  fs::read_dir(&canonical).map_err(unavailable)?;
  Ok(canonical)
}

pub(super) fn without_verbatim_prefix(abs: &Path) -> String {
  let shown = abs.to_string_lossy().into_owned();
  if let Some(rest) = shown.strip_prefix(r"\\?\UNC\") {
    return format!(r"\\{rest}");
  }
  shown.strip_prefix(r"\\?\").unwrap_or(&shown).to_string()
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn strips_the_verbatim_prefix_for_the_shell() {
    assert_eq!(without_verbatim_prefix(Path::new(r"\\?\C:\Vault\Observatory")), r"C:\Vault\Observatory");
    assert_eq!(without_verbatim_prefix(Path::new(r"\\?\UNC\nas\share\Vault")), r"\\nas\share\Vault");
    assert_eq!(without_verbatim_prefix(Path::new(r"C:\Vault")), r"C:\Vault");
  }

  #[test]
  fn normalizes_relative_paths() {
    assert_eq!(normalize_relative("Inbox").unwrap(), "Inbox.md");
    assert_eq!(normalize_relative("./Projects\\Plan.MD").unwrap(), "Projects/Plan.MD");
    assert_eq!(normalize_relative(" a//b.md ").unwrap(), "a/b.md");
  }

  #[test]
  fn rejects_paths_outside_the_vault() {
    for bad in [
      "", "  ", "/etc/passwd", "C:/Windows/x.md", "../x.md", "a/../../x.md", "a.md:stream",
      ".obsidian/app.md", "node_modules/x.md", "a?.md",
    ] {
      let err = normalize_relative(bad).unwrap_err();
      assert_eq!(err.code, ErrorCode::InvalidPath, "{bad}");
    }
  }

  #[test]
  fn normalize_binary_requires_pdf() {
    assert_eq!(
      normalize_binary("Observatory/MATH117/resources/a.PDF").unwrap(),
      "Observatory/MATH117/resources/a.PDF"
    );
    assert_eq!(normalize_binary("Observatory/MATH117/resources/images/q1.png").unwrap(), "Observatory/MATH117/resources/images/q1.png");
    for bad in ["a.md", "a.exe", "a.svg", "../a.png", "C:/a.pdf", ".obsidian/a.pdf", "a"] {
      assert_eq!(normalize_binary(bad).unwrap_err().code, ErrorCode::InvalidPath, "{bad}");
    }
  }
}
