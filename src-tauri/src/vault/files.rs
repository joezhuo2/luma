use std::fs::{self, File};
use std::io::{self, Read as _, Write as _};
use std::path::Path;
use std::time::UNIX_EPOCH;

use serde::Serialize;

use super::paths::{ErrorCode, VaultError, clean_relative, ensure_inside, is_ignored, is_note, join_inside, normalize_binary, normalize_movable, relative, resolve};

/// Refuse to ship absurd files over IPC; a real note is nowhere near this.
const MAX_NOTE_BYTES: u64 = 10 * 1024 * 1024;

pub(super) const MAX_BINARY_BYTES: u64 = 100 * 1024 * 1024;

fn mtime_ms(meta: &fs::Metadata) -> f64 {
  meta
    .modified()
    .ok()
    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
    .map(|d| d.as_nanos() as f64 / 1_000_000.0)
    .unwrap_or(0.0)
}

/// Creation time in ms, or 0 where the file system does not record one.
fn ctime_ms(meta: &fs::Metadata) -> f64 {
  meta
    .created()
    .ok()
    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
    .map(|d| d.as_nanos() as f64 / 1_000_000.0)
    .unwrap_or(0.0)
}

/* ------------------------------------------------------------------ *
 * File operations (pure functions of a canonical root, for testing)
 * ------------------------------------------------------------------ */

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultEntry {
  path: String,
  mtime: f64,
  ctime: f64,
  size: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultFile {
  path: String,
  content: String,
  mtime: f64,
  ctime: f64,
  size: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteResult {
  path: String,
  mtime: f64,
  size: u64,
  created: bool,
}

fn walk(root: &Path, dir: &Path, out: &mut Vec<VaultEntry>) {
  // Unreadable subfolders are skipped rather than failing the whole listing.
  let Ok(entries) = fs::read_dir(dir) else { return };
  for entry in entries.flatten() {
    let name = entry.file_name();
    let Some(name) = name.to_str() else { continue };
    if is_ignored(name) {
      continue;
    }
    // file_type() does not follow symlinks, so links never lead outside.
    let Ok(kind) = entry.file_type() else { continue };
    if kind.is_dir() {
      walk(root, &entry.path(), out);
    } else if kind.is_file() && is_note(name) {
      let path = entry.path();
      if let (Ok(meta), Some(rel)) = (entry.metadata(), relative(root, &path)) {
        out.push(VaultEntry { path: rel, mtime: mtime_ms(&meta), ctime: ctime_ms(&meta), size: meta.len() });
      }
    }
  }
}

pub fn list_notes(root: &Path) -> Result<Vec<VaultEntry>, VaultError> {
  fs::read_dir(root).map_err(|err| VaultError::from_io(&err, &root.display().to_string()))?;
  let mut out = Vec::new();
  walk(root, root, &mut out);
  out.sort_by(|a, b| a.path.cmp(&b.path));
  Ok(out)
}

pub fn read_note(root: &Path, raw: &str) -> Result<VaultFile, VaultError> {
  let (abs, rel) = resolve(root, raw)?;
  let fail = |err: io::Error| VaultError::from_io(&err, &rel);

  let mut file = File::open(&abs).map_err(fail)?;
  let meta = file.metadata().map_err(fail)?;
  if !meta.is_file() {
    return Err(VaultError::new(ErrorCode::NotFound, format!("Note not found: {rel}")));
  }
  if meta.len() > MAX_NOTE_BYTES {
    return Err(VaultError::new(ErrorCode::Io, format!("Note is too large to open: {rel}")));
  }

  let mut bytes = Vec::with_capacity(meta.len() as usize);
  file.read_to_end(&mut bytes).map_err(fail)?;
  Ok(VaultFile {
    content: String::from_utf8_lossy(&bytes).into_owned(),
    mtime: mtime_ms(&meta),
    ctime: ctime_ms(&meta),
    size: meta.len(),
    path: rel,
  })
}

/// Write a note, creating parent folders. With `expected_mtime`, the write is
/// refused if the file changed since it was read, so a quick-add never
/// clobbers an edit Obsidian saved in between.
pub fn write_note(
  root: &Path,
  raw: &str,
  content: &str,
  expected_mtime: Option<f64>,
) -> Result<WriteResult, VaultError> {
  let (abs, rel) = resolve(root, raw)?;
  let fail = |err: io::Error| VaultError::from_io(&err, &rel);

  let existing = match fs::metadata(&abs) {
    Ok(meta) if meta.is_file() => Some(meta),
    Ok(_) => return Err(VaultError::new(ErrorCode::InvalidPath, format!("Not a file: {rel}"))),
    Err(err) if err.kind() == io::ErrorKind::NotFound => None,
    Err(err) => return Err(fail(err)),
  };

  if let Some(expected) = expected_mtime {
    let unchanged = existing.as_ref().is_some_and(|meta| (mtime_ms(meta) - expected).abs() < 0.001);
    if !unchanged {
      return Err(VaultError::new(
        ErrorCode::Conflict,
        format!("{rel} changed on disk. Try again."),
      ));
    }
  }

  if existing.is_some() && std::str::from_utf8(&fs::read(&abs).map_err(fail)?).is_err() {
    return Err(VaultError::new(
      ErrorCode::Io,
      format!("{rel} is not saved as UTF-8, so Luna left it unchanged. Save it as UTF-8 in your editor, then try again."),
    ));
  }

  if let Some(parent) = abs.parent() {
    fs::create_dir_all(parent).map_err(fail)?;
  }

  // Write beside the note, then swap it in, so a crash never leaves a
  // half-written note. The dot prefix keeps the temp file out of listings
  // and watcher events.
  let name = abs.file_name().and_then(|n| n.to_str()).unwrap_or("note.md");
  let tmp = abs.with_file_name(format!(".{name}.crystal-tmp"));
  let staged = File::create(&tmp).and_then(|mut f| {
    f.write_all(content.as_bytes())?;
    f.sync_all()
  });
  if let Err(err) = staged {
    let _ = fs::remove_file(&tmp);
    return Err(fail(err));
  }
  if fs::rename(&tmp, &abs).is_err() {
    // Windows refuses the swap while another app holds the note open without
    // delete sharing; fall back to writing in place.
    let _ = fs::remove_file(&tmp);
    fs::write(&abs, content).map_err(fail)?;
  }

  let meta = fs::metadata(&abs).map_err(fail)?;
  Ok(WriteResult { mtime: mtime_ms(&meta), size: meta.len(), created: existing.is_none(), path: rel })
}

pub fn read_binary(root: &Path, raw: &str) -> Result<Vec<u8>, VaultError> {
  let rel = normalize_binary(raw)?;
  let abs = join_inside(root, &rel)?;
  let fail = |err: io::Error| VaultError::from_io(&err, &rel);

  let meta = fs::metadata(&abs).map_err(fail)?;
  if !meta.is_file() {
    return Err(VaultError::new(ErrorCode::NotFound, format!("File not found: {rel}")));
  }
  if meta.len() > MAX_BINARY_BYTES {
    return Err(VaultError::new(ErrorCode::Io, format!("File is too large to open: {rel}")));
  }
  fs::read(&abs).map_err(fail)
}

pub fn write_binary(root: &Path, raw: &str, bytes: &[u8], overwrite: bool) -> Result<WriteResult, VaultError> {
  let rel = normalize_binary(raw)?;
  let abs = join_inside(root, &rel)?;
  let fail = |err: io::Error| VaultError::from_io(&err, &rel);

  if bytes.len() as u64 > MAX_BINARY_BYTES {
    return Err(VaultError::new(ErrorCode::Io, format!("File is too large to save: {rel}")));
  }
  if let Some(parent) = abs.parent() {
    fs::create_dir_all(parent).map_err(fail)?;
  }

  let conflict = || VaultError::new(ErrorCode::Conflict, format!("{rel} already exists"));
  let created = fs::symlink_metadata(&abs).is_err();
  if !created && !overwrite {
    return Err(conflict());
  }

  let name = abs.file_name().and_then(|n| n.to_str()).unwrap_or("file.pdf");
  let tmp = abs.with_file_name(format!(".{name}.crystal-tmp"));
  // A stale tmp entry may be a symlink; remove the entry itself, then refuse to open through one.
  let _ = fs::remove_file(&tmp);
  let staged = fs::OpenOptions::new()
    .write(true)
    .create_new(true)
    .open(&tmp)
    .and_then(|mut f| f.write_all(bytes).and_then(|_| f.sync_all()));
  // Rename replaces a symlink entry instead of following it out of the vault.
  let swapped = staged.and_then(|_| fs::rename(&tmp, &abs));
  if let Err(err) = swapped {
    let _ = fs::remove_file(&tmp);
    return Err(fail(err));
  }

  let meta = fs::metadata(&abs).map_err(fail)?;
  Ok(WriteResult { mtime: mtime_ms(&meta), size: meta.len(), created, path: rel })
}

#[derive(Clone, Debug, Serialize)]
pub struct MoveResult {
  path: String,
}

fn path_ext(rel: &str) -> Option<String> {
  rel.rsplit('/').next().and_then(|n| n.rsplit_once('.')).map(|(_, e)| e.to_ascii_lowercase())
}

const TRASH: &str = ".trash";

/// Move a note, PDF or folder into `<root>/.trash`, picking a free name.
pub fn trash_path(root: &Path, raw: &str) -> Result<MoveResult, VaultError> {
  let rel = normalize_movable(raw).or_else(|err| normalize_binary(raw).map_err(|_| err))?;
  let from_abs = join_inside(root, &rel)?;
  let fail = |err: io::Error| VaultError::from_io(&err, &rel);
  if fs::symlink_metadata(&from_abs).is_err() {
    return Err(VaultError::new(ErrorCode::NotFound, format!("Not found: {rel}")));
  }
  if path_ext(&rel).is_none() && !from_abs.is_dir() {
    return Err(VaultError::new(ErrorCode::InvalidPath, format!("only notes, PDFs and folders can be moved: {rel}")));
  }

  let trash_abs = join_inside(root, TRASH)?;
  fs::create_dir_all(&trash_abs).map_err(fail)?;
  // The trash folder itself may be a symlink out of the vault.
  ensure_inside(root, &trash_abs)?;

  let name = rel.rsplit('/').next().unwrap_or(&rel);
  let (stem, ext) = match name.rsplit_once('.') {
    Some((s, e)) if !s.is_empty() => (s, format!(".{e}")),
    _ => (name, String::new()),
  };
  let mut candidate = name.to_string();
  let mut n = 1;
  while fs::symlink_metadata(trash_abs.join(&candidate)).is_ok() {
    n += 1;
    candidate = format!("{stem} {n}{ext}");
  }
  fs::rename(&from_abs, trash_abs.join(&candidate)).map_err(fail)?;
  Ok(MoveResult { path: format!("{TRASH}/{candidate}") })
}

/// Move one entry from `.trash` back to `to`. Never overwrites.
pub fn restore_path(root: &Path, trash_rel: &str, to: &str) -> Result<MoveResult, VaultError> {
  let invalid = |msg: &str| VaultError::new(ErrorCode::InvalidPath, msg);
  let segment = trash_rel
    .strip_prefix(".trash/")
    .filter(|s| !s.is_empty() && !s.contains(['/', '\\']) && *s != "." && *s != "..")
    .ok_or_else(|| invalid("trash path must be a single entry under .trash"))?;
  if clean_relative(segment)? != segment {
    return Err(invalid("trash path must be a single entry under .trash"));
  }
  let to_rel = normalize_movable(to)?;
  let from_abs = join_inside(root, &format!("{TRASH}/{segment}"))?;
  let to_abs = join_inside(root, &to_rel)?;
  let fail = |err: io::Error| VaultError::from_io(&err, trash_rel);

  if path_ext(segment) != path_ext(&to_rel) {
    return Err(invalid("trash path and destination must be the same kind of path"));
  }
  if fs::symlink_metadata(&from_abs).is_err() {
    return Err(VaultError::new(ErrorCode::NotFound, format!("Not found: {trash_rel}")));
  }
  if fs::symlink_metadata(&to_abs).is_ok() {
    return Err(VaultError::new(ErrorCode::Conflict, format!("{to_rel} already exists")));
  }
  if let Some(parent) = to_abs.parent() {
    fs::create_dir_all(parent).map_err(fail)?;
  }
  fs::rename(&from_abs, &to_abs).map_err(fail)?;
  Ok(MoveResult { path: to_rel })
}

/// Rename a note, PDF or folder inside the vault. Never overwrites.
pub fn move_path(root: &Path, from: &str, to: &str) -> Result<MoveResult, VaultError> {
  let from_rel = normalize_movable(from)?;
  let to_rel = normalize_movable(to)?;
  let from_abs = join_inside(root, &from_rel)?;
  let to_abs = join_inside(root, &to_rel)?;
  let fail = |err: io::Error| VaultError::from_io(&err, &from_rel);

  let ext = path_ext;
  if ext(&from_rel) != ext(&to_rel) {
    return Err(VaultError::new(ErrorCode::InvalidPath, "from and to must be the same kind of path"));
  }
  if to_rel.to_lowercase().starts_with(&format!("{}/", from_rel.to_lowercase())) {
    return Err(VaultError::new(ErrorCode::InvalidPath, "cannot move a folder into itself"));
  }
  if fs::symlink_metadata(&from_abs).is_err() {
    return Err(VaultError::new(ErrorCode::NotFound, format!("Not found: {from_rel}")));
  }
  if ext(&from_rel).is_none() && !from_abs.is_dir() {
    return Err(VaultError::new(ErrorCode::InvalidPath, format!("only notes, PDFs and folders can be moved: {from_rel}")));
  }
  if fs::symlink_metadata(&to_abs).is_ok() {
    return Err(VaultError::new(ErrorCode::Conflict, format!("{to_rel} already exists")));
  }
  if let Some(parent) = to_abs.parent() {
    fs::create_dir_all(parent).map_err(fail)?;
  }
  fs::rename(&from_abs, &to_abs).map_err(fail)?;
  Ok(MoveResult { path: to_rel })
}

pub fn import_file(root: &Path, source: &Path, raw: &str) -> Result<WriteResult, VaultError> {
  let subject = source.display().to_string();
  let meta = fs::metadata(source).map_err(|err| VaultError::from_io(&err, &subject))?;
  if !meta.is_file() || meta.len() > MAX_BINARY_BYTES {
    return Err(VaultError::new(ErrorCode::Io, format!("Not a file under 100 MB: {subject}")));
  }
  normalize_binary(raw)?;
  let bytes = fs::read(source).map_err(|err| VaultError::from_io(&err, &subject))?;
  write_binary(root, raw, &bytes, false)
}

#[cfg(test)]
mod tests {
  use super::*;
  use super::super::paths::check_root;
  use std::path::PathBuf;

  fn vault() -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let root = fs::canonicalize(dir.path()).unwrap();
    (dir, root)
  }

  #[test]
  fn import_copies_an_outside_file_and_keeps_the_type_rule() {
    let (dir, root) = vault();
    let outside = dir.path().join("shot.png");
    fs::write(&outside, b"png").unwrap();
    import_file(&root, &outside, "Inbox/attachments/shot.png").unwrap();
    assert_eq!(read_binary(&root, "Inbox/attachments/shot.png").unwrap(), b"png");
    assert_eq!(import_file(&root, &outside, "Inbox/attachments/shot.png").unwrap_err().code, ErrorCode::Conflict);
    assert_eq!(import_file(&root, &outside, "Inbox/attachments/shot.exe").unwrap_err().code, ErrorCode::InvalidPath);
    assert_eq!(import_file(&root, &dir.path().join("gone.png"), "a.png").unwrap_err().code, ErrorCode::NotFound);
  }

  #[test]
  fn binary_round_trip_and_conflict() {
    let (_dir, root) = vault();
    let bytes = [0u8, 159, 146, 150, 255];
    write_binary(&root, "O/a.pdf", &bytes, false).unwrap();
    assert_eq!(read_binary(&root, "O/a.pdf").unwrap(), bytes);
    assert_eq!(write_binary(&root, "O/a.pdf", b"x", false).unwrap_err().code, ErrorCode::Conflict);
    write_binary(&root, "O/a.pdf", b"x", true).unwrap();
    assert_eq!(read_binary(&root, "O/a.pdf").unwrap(), b"x");
  }

  #[test]
  fn moves_folders_without_overwriting() {
    let (_dir, root) = vault();
    write_binary(&root, "Observatory/MATH117/resources/a.pdf", b"pdf", false).unwrap();
    write_binary(&root, "Observatory/MATH119/b.pdf", b"b", false).unwrap();

    let moved = move_path(&root, "Observatory/MATH117", "Observatory/MATH118").unwrap();
    assert_eq!(moved.path, "Observatory/MATH118");
    assert_eq!(read_binary(&root, "Observatory/MATH118/resources/a.pdf").unwrap(), b"pdf");
    assert!(!root.join("Observatory/MATH117").exists());

    let err = move_path(&root, "Observatory/MATH118", "Observatory/MATH119").unwrap_err();
    assert_eq!(err.code, ErrorCode::Conflict);
    let err = move_path(&root, "Observatory/MATH118", "Observatory/MATH118/inner").unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidPath);
    let err = move_path(&root, "Observatory/MATH118", "Observatory/x.exe").unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidPath);
    assert_eq!(move_path(&root, "Nope", "Other").unwrap_err().code, ErrorCode::NotFound);
  }

  #[test]
  fn trashes_and_restores_folders() {
    let (_dir, root) = vault();
    write_binary(&root, "Observatory/MATH117/a.pdf", b"one", false).unwrap();
    let t = trash_path(&root, "Observatory/MATH117").unwrap();
    assert_eq!(t.path, ".trash/MATH117");
    assert_eq!(fs::read(root.join(".trash/MATH117/a.pdf")).unwrap(), b"one");
    assert!(!root.join("Observatory/MATH117").exists());

    write_binary(&root, "Observatory/MATH117/b.pdf", b"two", false).unwrap();
    let t2 = trash_path(&root, "Observatory/MATH117").unwrap();
    assert_eq!(t2.path, ".trash/MATH117 2");

    let back = restore_path(&root, &t.path, "Observatory/MATH117").unwrap();
    assert_eq!(back.path, "Observatory/MATH117");
    assert_eq!(read_binary(&root, "Observatory/MATH117/a.pdf").unwrap(), b"one");
    assert!(!root.join(".trash/MATH117").exists());

    let err = restore_path(&root, &t2.path, "Observatory/MATH117").unwrap_err();
    assert_eq!(err.code, ErrorCode::Conflict);
    assert!(root.join(".trash/MATH117 2").exists());
  }

  #[test]
  fn trash_numbers_files_before_the_extension() {
    let (_dir, root) = vault();
    for _ in 0..2 {
      write_binary(&root, "a/x.pdf", b"p", false).unwrap();
      trash_path(&root, "a/x.pdf").unwrap();
    }
    assert!(root.join(".trash/x.pdf").exists() && root.join(".trash/x 2.pdf").exists());
  }

  #[test]
  fn trash_and_restore_refuse_bad_paths() {
    let (_dir, root) = vault();
    fs::create_dir_all(root.join(".trash/a")).unwrap();
    fs::create_dir_all(root.join("notes/x")).unwrap();
    for bad in ["", ".", ".obsidian/x", ".trash/a", "../x"] {
      assert_eq!(trash_path(&root, bad).unwrap_err().code, ErrorCode::InvalidPath, "{bad:?}");
    }
    for bad in ["../x", ".trash/a/b", "notes/x", ".trash/", ".trash/..", ".trash/a:b"] {
      assert_eq!(restore_path(&root, bad, "Z").unwrap_err().code, ErrorCode::InvalidPath, "{bad:?}");
    }
    assert!(root.join("notes/x").exists());
  }

  #[test]
  fn move_refuses_root_and_non_folders() {
    let (_dir, root) = vault();
    write_binary(&root, "a.pdf", b"p", false).unwrap();
    fs::write(root.join("plain"), "x").unwrap();
    for bad in ["", "."] {
      assert_eq!(move_path(&root, bad, "X").unwrap_err().code, ErrorCode::InvalidPath, "from {bad:?}");
      assert_eq!(move_path(&root, "a.pdf", bad).unwrap_err().code, ErrorCode::InvalidPath, "to {bad:?}");
    }
    assert_eq!(move_path(&root, "plain", "other").unwrap_err().code, ErrorCode::InvalidPath);
    assert!(root.join("plain").exists());
  }

  #[test]
  fn refused_overwrite_keeps_original_bytes() {
    let (_dir, root) = vault();
    write_binary(&root, "a.pdf", b"keep", false).unwrap();
    assert_eq!(write_binary(&root, "a.pdf", b"new", false).unwrap_err().code, ErrorCode::Conflict);
    fs::create_dir(root.join("d.pdf")).unwrap();
    assert!(write_binary(&root, "d.pdf", b"new", true).is_err());
    assert_eq!(read_binary(&root, "a.pdf").unwrap(), b"keep");
    assert!(!root.join(".a.pdf.crystal-tmp").exists());
    assert!(!root.join(".d.pdf.crystal-tmp").exists());
  }

  #[cfg(unix)]
  #[test]
  fn overwrite_does_not_follow_dangling_symlink() {
    let (_dir, root) = vault();
    let (_outside_dir, outside) = vault();
    let target = outside.join("target");
    std::os::unix::fs::symlink(&target, root.join("x.pdf")).unwrap();

    write_binary(&root, "x.pdf", b"in", true).unwrap();
    assert!(!target.exists());
    assert_eq!(read_binary(&root, "x.pdf").unwrap(), b"in");
  }

  #[cfg(unix)]
  #[test]
  fn no_overwrite_refuses_symlink_entry() {
    let (_dir, root) = vault();
    let (_outside_dir, outside) = vault();
    let target = outside.join("target");
    std::os::unix::fs::symlink(&target, root.join("x.pdf")).unwrap();

    assert_eq!(write_binary(&root, "x.pdf", b"in", false).unwrap_err().code, ErrorCode::Conflict);
    assert!(!target.exists());
  }

  #[test]
  fn moves_pdfs_into_new_folders() {
    let (_dir, root) = vault();
    write_binary(&root, "a.pdf", b"p", false).unwrap();
    move_path(&root, "a.pdf", "New/Dir/a.pdf").unwrap();
    assert_eq!(read_binary(&root, "New/Dir/a.pdf").unwrap(), b"p");
    assert_eq!(move_path(&root, "New/Dir/a.pdf", "New/Dir/a.md").unwrap_err().code, ErrorCode::InvalidPath);
  }

  #[test]
  fn lists_only_visible_notes() {
    let (_dir, root) = vault();
    fs::create_dir_all(root.join("Projects")).unwrap();
    fs::create_dir_all(root.join(".obsidian")).unwrap();
    fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
    fs::write(root.join("Inbox.md"), "hi").unwrap();
    fs::write(root.join("Projects/Plan.md"), "plan").unwrap();
    fs::write(root.join("Projects/image.png"), "png").unwrap();
    fs::write(root.join(".obsidian/workspace.md"), "x").unwrap();
    fs::write(root.join("node_modules/pkg/README.md"), "x").unwrap();
    fs::write(root.join(".hidden.md"), "x").unwrap();

    let paths: Vec<String> = list_notes(&root).unwrap().into_iter().map(|e| e.path).collect();
    assert_eq!(paths, vec!["Inbox.md", "Projects/Plan.md"]);
  }

  #[test]
  fn reads_and_writes_notes() {
    let (_dir, root) = vault();

    let created = write_note(&root, "Daily/2026-09-13", "# Today\n", None).unwrap();
    assert!(created.created);
    assert_eq!(created.path, "Daily/2026-09-13.md");

    let read = read_note(&root, "Daily/2026-09-13.md").unwrap();
    assert_eq!(read.content, "# Today\n");
    assert_eq!(read.mtime, created.mtime);

    let updated =
      write_note(&root, "Daily/2026-09-13.md", "# Today\n- more\n", Some(read.mtime)).unwrap();
    assert!(!updated.created);
    assert_eq!(read_note(&root, "Daily/2026-09-13.md").unwrap().content, "# Today\n- more\n");
    assert!(!root.join("Daily/.2026-09-13.md.crystal-tmp").exists());
  }

  #[test]
  fn leaves_a_note_that_is_not_utf8_unchanged() {
    let (_dir, root) = vault();
    let bytes = b"caf\xe9\n";
    fs::write(root.join("Old.md"), bytes).unwrap();
    let read = read_note(&root, "Old.md").unwrap();
    for expected in [Some(read.mtime), None] {
      let err = write_note(&root, "Old.md", &format!("{}more", read.content), expected).unwrap_err();
      assert!(err.message.contains("not saved as UTF-8"));
    }
    assert_eq!(fs::read(root.join("Old.md")).unwrap(), bytes);
  }

  #[test]
  fn refuses_stale_writes() {
    let (_dir, root) = vault();
    write_note(&root, "Inbox.md", "one", None).unwrap();
    let err = write_note(&root, "Inbox.md", "two", Some(1.0)).unwrap_err();
    assert_eq!(err.code, ErrorCode::Conflict);
    let err = write_note(&root, "New.md", "two", Some(1.0)).unwrap_err();
    assert_eq!(err.code, ErrorCode::Conflict);
  }

  #[test]
  fn accepts_an_mtime_one_ulp_off() {
    let (_dir, root) = vault();
    let made = write_note(&root, "Inbox.md", "one", None).unwrap();
    let nudged = f64::from_bits(made.mtime.to_bits() + 1);
    let next = write_note(&root, "Inbox.md", "two", Some(nudged)).unwrap();
    let err = write_note(&root, "Inbox.md", "three", Some(next.mtime + 1.0)).unwrap_err();
    assert_eq!(err.code, ErrorCode::Conflict);
  }

  #[test]
  fn reports_deleted_notes_as_not_found() {
    let (_dir, root) = vault();
    write_note(&root, "Gone.md", "bye", None).unwrap();
    fs::remove_file(root.join("Gone.md")).unwrap();
    assert_eq!(read_note(&root, "Gone.md").unwrap_err().code, ErrorCode::NotFound);
  }

  #[test]
  fn reports_missing_vault_root() {
    let (dir, root) = vault();
    drop(dir);
    assert_eq!(check_root(&root).unwrap_err().code, ErrorCode::Missing);
  }

  #[test]
  fn refuses_symlinks_out_of_the_vault() {
    let (_dir, root) = vault();
    let (_outside_dir, outside) = vault();
    fs::write(outside.join("secret.md"), "secret").unwrap();

    #[cfg(unix)]
    let linked = std::os::unix::fs::symlink(&outside, root.join("link"));
    #[cfg(windows)]
    let linked = std::os::windows::fs::symlink_dir(&outside, root.join("link"));
    // Creating symlinks needs Developer Mode or admin on Windows.
    if linked.is_err() {
      return;
    }

    assert_eq!(read_note(&root, "link/secret.md").unwrap_err().code, ErrorCode::InvalidPath);
    assert_eq!(write_note(&root, "link/new.md", "x", None).unwrap_err().code, ErrorCode::InvalidPath);
    assert!(list_notes(&root).unwrap().is_empty());
  }
}
