use crate::canvas::{pcw, wide};
use std::ffi::OsString;
use std::os::windows::ffi::{OsStrExt, OsStringExt};
use std::path::{Component, Path, PathBuf, Prefix};
use windows::Win32::Storage::FileSystem::{GetFullPathNameW, GetLongPathNameW};
use windows::Win32::System::Environment::ExpandEnvironmentStringsW;

#[derive(Clone, Debug, PartialEq)]
pub enum Typed {
  Nothing,
  Folder(PathBuf),
  File(PathBuf),
  Shell(String),
  Command(String),
}

fn expand(text: &str) -> String {
  if !text.contains('%') {
    return text.into();
  }
  let raw = wide(text);
  let mut out = vec![0u16; 32768];
  let n = unsafe { ExpandEnvironmentStringsW(pcw(&raw), Some(&mut out)) } as usize;
  if n == 0 || n > out.len() { text.into() } else { crate::sys::text(&out) }
}

pub fn home() -> PathBuf {
  std::env::var_os("USERPROFILE").map(PathBuf::from).filter(|p| p.is_dir()).unwrap_or_else(|| "C:\\".into())
}

pub fn plain(path: &Path) -> PathBuf {
  let raw: Vec<u16> = path.as_os_str().encode_wide().collect();
  let text = String::from_utf16_lossy(&raw);
  if let Some(rest) = text.strip_prefix("\\\\?\\UNC\\") {
    let cut = raw.len() - rest.encode_utf16().count();
    let mut out: Vec<u16> = "\\\\".encode_utf16().collect();
    out.extend_from_slice(&raw[cut..]);
    return OsString::from_wide(&out).into();
  }
  let drive = |s: &str| s.as_bytes().get(1) == Some(&b':') && s.as_bytes().first().is_some_and(|c| c.is_ascii_alphabetic());
  match text.strip_prefix("\\\\?\\") {
    Some(rest) if drive(rest) => OsString::from_wide(&raw[4..]).into(),
    _ => path.into(),
  }
}

pub fn whole(path: &Path) -> PathBuf {
  let text = path.as_os_str().to_string_lossy();
  if text.starts_with("\\\\?\\") || text.starts_with("\\\\.\\") || !path.is_absolute() {
    return path.into();
  }
  let mut out = OsString::from(if text.starts_with("\\\\") { "\\\\?\\UNC" } else { "\\\\?\\" });
  let raw: Vec<u16> = path.as_os_str().encode_wide().collect();
  out.push(OsString::from_wide(if text.starts_with("\\\\") { &raw[1..] } else { &raw }));
  out.into()
}

pub fn slips(path: &Path) -> bool {
  path.components().any(|c| matches!(c, Component::Normal(n) if n.to_string_lossy().ends_with(['.', ' '])))
}

pub fn tidy(path: &Path) -> PathBuf {
  let path = plain(path);
  let text = path.to_string_lossy();
  if text.starts_with("\\\\?\\") || text.ends_with(['.', ' ']) && !text.ends_with("\\.") && !text.ends_with("\\..") {
    return path.clone();
  }
  let raw: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
  let mut out = vec![0u16; 32768];
  let n = unsafe { GetFullPathNameW(pcw(&raw), Some(&mut out), None) } as usize;
  if n == 0 || n > out.len() {
    return path;
  }
  let mut end = n;
  while end > 3 && out[end - 1] == b'\\' as u16 && out[end - 2] != b':' as u16 {
    end -= 1;
  }
  OsString::from_wide(&out[..end]).into()
}

fn long(path: PathBuf) -> PathBuf {
  if !path.to_string_lossy().contains('~') {
    return path;
  }
  let raw = whole(&path).as_os_str().encode_wide().chain([0]).collect::<Vec<u16>>();
  let mut out = vec![0u16; 32768];
  let n = unsafe { GetLongPathNameW(pcw(&raw), Some(&mut out)) } as usize;
  if n == 0 || n > out.len() { path } else { plain(Path::new(&OsString::from_wide(&out[..n]))) }
}

pub fn read(text: &str, here: &Path) -> Typed {
  let text = text.trim();
  let bare = text.strip_prefix('"').and_then(|t| t.strip_suffix('"')).filter(|t| !t.contains('"')).unwrap_or(text);
  if bare.is_empty() {
    return Typed::Nothing;
  }
  let low = bare.to_lowercase();
  if let Some(rest) = low.strip_prefix("file:///") {
    let raw = &bare[bare.len() - rest.len()..];
    return read(&decode(raw).replace('/', "\\"), here);
  }
  if bare.starts_with("::{") || low.starts_with("shell:") || scheme(&low).is_some() {
    return Typed::Shell(bare.into());
  }
  let expanded = expand(bare);
  let slashed = expanded.replace('/', "\\");
  let path = if slashed == "~" {
    home()
  } else if let Some(rest) = slashed.strip_prefix("~\\") {
    home().join(rest)
  } else if slashed.len() == 2 && slashed.ends_with(':') {
    format!("{slashed}\\").into()
  } else if slashed.starts_with('\\') && !slashed.starts_with("\\\\") {
    root(here).map(|r| r.join(slashed.trim_start_matches('\\'))).unwrap_or_else(|| slashed.clone().into())
  } else {
    here.join(&slashed)
  };
  let sure = Path::new(&slashed).is_absolute() || slashed.starts_with('~') || slashed.starts_with('\\');
  let path = long(tidy(&path));
  match std::fs::metadata(whole(&path)) {
    Ok(m) if m.is_dir() => Typed::Folder(path),
    Ok(_) => Typed::File(path),
    Err(_) if sure => Typed::Folder(path),
    Err(_) => Typed::Command(expanded),
  }
}

fn scheme(low: &str) -> Option<&str> {
  let (name, _) = low.split_once(':')?;
  (name.len() > 1 && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '+' | '.')) && !name.starts_with(|c: char| c.is_ascii_digit())).then_some(name)
}

fn decode(text: &str) -> String {
  let b = text.as_bytes();
  let (mut out, mut i) = (vec![], 0);
  while i < b.len() {
    let hex = (b[i] == b'%').then(|| text.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok())).flatten();
    out.push(hex.unwrap_or(b[i]));
    i += if hex.is_some() { 3 } else { 1 };
  }
  String::from_utf8_lossy(&out).into_owned()
}

pub fn command(text: &str) -> (String, String) {
  let text = text.trim();
  if let Some(rest) = text.strip_prefix('"') {
    if let Some((exe, more)) = rest.split_once('"') {
      return (exe.into(), more.trim().into());
    }
  }
  match text.split_once(char::is_whitespace) {
    Some((exe, more)) => (exe.into(), more.trim().into()),
    None => (text.into(), String::new()),
  }
}

pub fn root(path: &Path) -> Option<PathBuf> {
  let mut parts = path.components();
  match (parts.next(), parts.next()) {
    (Some(Component::Prefix(p)), Some(Component::RootDir)) => Some(Path::new(p.as_os_str()).join("\\")),
    _ => None,
  }
}

pub fn name(path: &Path) -> String {
  match path.file_name() {
    Some(n) => n.to_string_lossy().into_owned(),
    None => path.to_string_lossy().trim_end_matches('\\').to_string(),
  }
}

pub fn parts(path: &Path) -> Vec<(String, PathBuf)> {
  let mut out: Vec<(String, PathBuf)> = path.ancestors().filter(|a| !a.as_os_str().is_empty()).map(|a| (name(a), a.to_path_buf())).collect();
  out.reverse();
  if let Some((first, at)) = out.first_mut() {
    if let Some(Component::Prefix(p)) = at.components().next() {
      if let Prefix::UNC(server, share) = p.kind() {
        *first = format!("{} on {}", share.to_string_lossy(), server.to_string_lossy());
      }
    }
  }
  out
}

pub fn same(a: &Path, b: &Path) -> bool {
  a.as_os_str().eq_ignore_ascii_case(b.as_os_str()) || a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
}

pub fn real(path: &Path) -> Option<PathBuf> {
  std::fs::canonicalize(whole(path)).ok().map(|p| plain(&p))
}

pub fn holds(folder: &Path, path: &Path) -> bool {
  let low = |p: &Path| p.components().map(|c| c.as_os_str().to_string_lossy().to_lowercase()).collect::<Vec<_>>();
  low(path).starts_with(&low(folder))
}

pub fn into_itself(item: &Path, folder: &Path) -> bool {
  let (item_real, folder_real) = (real(item).unwrap_or_else(|| item.into()), real(folder).unwrap_or_else(|| folder.into()));
  let link = item.symlink_metadata().is_ok_and(|m| m.file_type().is_symlink());
  holds(item, folder) || !link && holds(&item_real, &folder_real)
}

const RESERVED: [&str; 4] = ["con", "prn", "aux", "nul"];

pub fn bad_name(name: &str) -> Option<&'static str> {
  let stem = name.split('.').next().unwrap_or("").trim_end().to_lowercase();
  let numbered = |p: &str| stem.strip_prefix(p).is_some_and(|n| n.chars().count() == 1 && n.chars().all(|c| c.is_ascii_digit() || matches!(c, '¹' | '²' | '³')));
  if name.is_empty() || name.chars().all(char::is_whitespace) {
    Some("Type a name")
  } else if name.contains(['\\', '/', ':', '*', '?', '"', '<', '>', '|']) || name.chars().any(char::is_control) {
    Some("A name can't have \\ / : * ? \" < > |")
  } else if name.ends_with(['.', ' ']) {
    Some("A name can't end with a dot or a space")
  } else if RESERVED.contains(&stem.as_str()) || numbered("com") || numbered("lpt") {
    Some("Windows keeps this name for itself")
  } else if name.encode_utf16().count() > 255 {
    Some("This name is too long")
  } else {
    None
  }
}

pub fn split(name: &str, folder: bool) -> (&str, &str) {
  match name.rfind('.') {
    Some(i) if i > 0 && !folder => name.split_at(i),
    _ => (name, ""),
  }
}

pub fn free_name(name: &str, folder: bool, copy: bool, taken: impl Fn(&str) -> bool) -> String {
  let (stem, end) = split(name, folder);
  if !taken(name) {
    return name.into();
  }
  let tail = if copy { " - Copy" } else { "" };
  let first = format!("{stem}{tail}{end}");
  if copy && !taken(&first) {
    return first;
  }
  (2..).map(|n| format!("{stem}{tail} ({n}){end}")).find(|n| !taken(n)).unwrap_or(first)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_shortened_path_opens_under_its_full_name() {
    let dir = tempfile::tempdir().unwrap();
    let full = plain(&std::fs::canonicalize(dir.path()).unwrap()).join("a long folder name");
    std::fs::create_dir(&full).unwrap();
    let raw: Vec<u16> = full.as_os_str().encode_wide().chain([0]).collect();
    let mut out = vec![0u16; 1024];
    let n = unsafe { windows::Win32::Storage::FileSystem::GetShortPathNameW(pcw(&raw), Some(&mut out)) } as usize;
    let short = String::from_utf16_lossy(&out[..n]);
    assert_eq!(read(&short, &full), Typed::Folder(full.clone()));
    assert_eq!(read("Q:\\GONE~1\\folder", &full), Typed::Folder("Q:\\GONE~1\\folder".into()));
  }

  #[test]
  fn what_is_typed_is_a_place_or_a_command() {
    let dir = tempfile::tempdir().unwrap();
    let here = plain(&std::fs::canonicalize(dir.path()).unwrap());
    std::fs::create_dir_all(here.join("sub\\deep")).unwrap();
    std::fs::write(here.join("note.txt"), "x").unwrap();
    let go = |t: &str| read(t, &here);
    assert_eq!(go("  "), Typed::Nothing);
    assert_eq!(go("sub/deep"), Typed::Folder(here.join("sub\\deep")));
    assert_eq!(go("sub\\..\\sub\\"), Typed::Folder(here.join("sub")));
    assert_eq!(go("\"note.txt\""), Typed::File(here.join("note.txt")));
    assert_eq!(go(".."), Typed::Folder(here.parent().unwrap().into()));
    assert_eq!(go("code ."), Typed::Command("code .".into()));
    assert_eq!(go("wt"), Typed::Command("wt".into()));
    assert_eq!(go("C:"), Typed::Folder("C:\\".into()));
    assert_eq!(go("Q:\\gone\\folder"), Typed::Folder("Q:\\gone\\folder".into()));
    assert_eq!(go("%SystemRoot%"), Typed::Folder(PathBuf::from(std::env::var_os("SystemRoot").unwrap())));
    assert_eq!(go("~"), Typed::Folder(home()));
    assert_eq!(go("file:///C:/Windows"), Typed::Folder("C:\\Windows".into()));
    for t in ["shell:Downloads", "::{26EE0668-A00A-44D7-9371-BEB064C98683}", "ftp://a/b", "search-ms:query=x", "ms-settings:display"] {
      assert_eq!(go(t), Typed::Shell(t.into()));
    }
    assert_eq!(command("\"C:\\a b\\x.exe\" one two"), ("C:\\a b\\x.exe".into(), "one two".into()));
    assert_eq!(command("code  ."), ("code".into(), ".".into()));
  }

  #[test]
  fn long_and_network_paths_go_there_and_back() {
    for (a, b) in [("C:\\a b", "\\\\?\\C:\\a b"), ("\\\\srv\\share\\x", "\\\\?\\UNC\\srv\\share\\x")] {
      assert_eq!(whole(Path::new(a)), PathBuf::from(b));
      assert_eq!(plain(Path::new(b)), PathBuf::from(a));
      assert_eq!(whole(Path::new(b)), PathBuf::from(b));
    }
    let odd = Path::new("\\\\?\\Volume{0}\\x");
    assert_eq!(plain(odd), odd);
    assert_eq!(parts(Path::new("C:\\a\\b")).iter().map(|p| p.0.as_str()).collect::<Vec<_>>(), ["C:", "a", "b"]);
    assert_eq!(parts(Path::new("\\\\srv\\share\\x")).iter().map(|p| p.0.as_str()).collect::<Vec<_>>(), ["share on srv", "x"]);
  }

  #[test]
  fn paths_that_windows_reads_as_another_one_are_caught() {
    for bad in ["C:\\foo.", "C:\\foo ", "C:\\foo.\\a.txt", "C:\\a\\ \\b", "\\\\srv\\share\\x..", "\\\\?\\C:\\foo."] {
      assert!(slips(Path::new(bad)), "{bad}");
    }
    for good in ["C:\\", "C:\\foo", "C:\\.git\\a.b", "C:\\a b\\..\\c", "\\\\srv\\share\\x", "C:\\foo\\"] {
      assert!(!slips(Path::new(good)), "{good}");
    }
  }

  #[test]
  fn names_windows_refuses_are_caught() {
    for bad in ["", " ", "a/b", "a:b", "what?", "end.", "end ", "CON", "nul.txt", "Com1", "lpt9.log", "\u{7}"] {
      assert!(bad_name(bad).is_some(), "{bad:?}");
    }
    for good in ["a", ".gitignore", "com10", "console", "nullable.rs", "naïve ☃.txt", "a.b.c"] {
      assert_eq!(bad_name(good), None, "{good}");
    }
    assert!(bad_name(&"a".repeat(256)).is_some());
  }

  #[test]
  fn a_free_name_never_repeats_one_that_is_there() {
    let there = ["a.txt", "a (2).txt", "b - Copy.txt", "b.txt", "v1.2", ".env"];
    let taken = |n: &str| there.iter().any(|t| t.eq_ignore_ascii_case(n));
    assert_eq!(free_name("A.txt", false, false, taken), "A (3).txt");
    assert_eq!(free_name("b.txt", false, true, taken), "b - Copy (2).txt");
    assert_eq!(free_name("v1.2", true, false, taken), "v1.2 (2)");
    assert_eq!(free_name(".env", false, false, taken), ".env (2)");
    assert_eq!(free_name("new.txt", false, true, taken), "new.txt");
  }

  #[test]
  fn a_folder_is_not_put_inside_itself_even_through_a_link() {
    let dir = tempfile::tempdir().unwrap();
    let r = plain(&std::fs::canonicalize(dir.path()).unwrap());
    std::fs::create_dir_all(r.join("box\\in")).unwrap();
    std::fs::create_dir_all(r.join("boxes")).unwrap();
    crate::sys::clean::tests::junction(&r.join("door"), &r.join("box\\in"));
    assert!(into_itself(&r.join("box"), &r.join("box")));
    assert!(into_itself(&r.join("BOX"), &r.join("box\\in")));
    if std::fs::canonicalize(r.join("door")).is_ok() {
      assert!(into_itself(&r.join("box"), &r.join("door")));
    }
    assert!(!into_itself(&r.join("box"), &r.join("boxes")));
    assert!(!into_itself(&r.join("door"), &r.join("box")));
  }
}
