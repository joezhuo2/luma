use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use serde_json::Value;
use tauri::ipc::Response;
use tauri::AppHandle;

const DEPTH: usize = 4;
const MOST: usize = 500;
const MOST_FOLDERS: usize = 5000;
const MOST_BYTES: u64 = 300 * 1024 * 1024;
const MOST_PLAN: u64 = 1 << 20;
const MOST_TEXT: usize = 200;
const MOST_WORDS: usize = 3000;
const OPENINGS: usize = 5;
const VIDEOS: [&str; 3] = ["mp4", "webm", "mov"];
const PICTURES: [&str; 4] = ["jpg", "jpeg", "png", "webp"];
const NO_FOLDER: &str = "The reels folder could not be opened. Check it in Settings, The Signal";
const GONE: &str = "That file is not in your reels folder any more";

#[derive(Serialize, Debug, PartialEq)]
pub struct Opening {
  video: String,
  cover: Option<String>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Found {
  project: String,
  name: String,
  openings: Vec<Opening>,
  seconds: Option<f64>,
  changed: u64,
  hook: String,
  word: String,
  text: String,
}

fn has_ext(path: &Path, list: &[&str]) -> bool {
  path.extension().is_some_and(|e| list.iter().any(|x| e.eq_ignore_ascii_case(x)))
}

fn stem(path: &Path) -> String {
  path.file_stem().unwrap_or_default().to_string_lossy().to_lowercase()
}

fn relative(root: &Path, path: &Path) -> String {
  path.strip_prefix(root).unwrap_or(path).components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/")
}

fn box_head(file: &mut File, at: u64, end: u64) -> Option<(u64, [u8; 4], u64)> {
  if at + 8 > end {
    return None;
  }
  let mut head = [0u8; 8];
  file.seek(SeekFrom::Start(at)).ok()?;
  file.read_exact(&mut head).ok()?;
  let kind = [head[4], head[5], head[6], head[7]];
  let (skip, size) = match u32::from_be_bytes([head[0], head[1], head[2], head[3]]) {
    0 => (8, end - at),
    1 => {
      let mut long = [0u8; 8];
      file.read_exact(&mut long).ok()?;
      (16, u64::from_be_bytes(long))
    }
    n => (8, u64::from(n)),
  };
  (size >= skip && size <= end - at).then_some((at + skip, kind, at + size))
}

fn find_box(file: &mut File, mut at: u64, end: u64, kind: &[u8; 4]) -> Option<(u64, u64)> {
  while let Some((body, found, next)) = box_head(file, at, end) {
    if &found == kind {
      return Some((body, next));
    }
    at = next;
  }
  None
}

fn seconds(path: &Path) -> Option<f64> {
  let mut file = File::open(path).ok()?;
  let end = file.metadata().ok()?.len();
  let (at, end) = find_box(&mut file, 0, end, b"moov")?;
  let (at, _) = find_box(&mut file, at, end, b"mvhd")?;
  file.seek(SeekFrom::Start(at)).ok()?;
  let mut data = [0u8; 32];
  file.read_exact(&mut data).ok()?;
  let word = |i: usize| u32::from_be_bytes([data[i], data[i + 1], data[i + 2], data[i + 3]]);
  let (scale, length) = if data[0] == 1 { (word(20), (u64::from(word(24)) << 32) | u64::from(word(28))) } else { (word(12), u64::from(word(16))) };
  (scale > 0 && length > 0).then(|| (length as f64 / f64::from(scale) * 100.0).round() / 100.0)
}

fn plan(dir: &Path) -> (String, String, String) {
  let path = dir.join("reel.json");
  let small = path.metadata().is_ok_and(|m| m.len() <= MOST_PLAN);
  let Some(plan) = small.then(|| std::fs::read(&path).ok()).flatten().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else {
    return Default::default();
  };
  let text = |v: &Value| v.as_str().unwrap_or_default().replace('*', "").split_whitespace().collect::<Vec<_>>().join(" ").chars().take(MOST_TEXT).collect::<String>();
  let hook = [&plan["top"][0]["text"], &plan["cover"]["text"], &plan["voice"]["lines"][0]["say"]].into_iter().map(text).find(|t| !t.is_empty()).unwrap_or_default();
  let end = plan["shots"].as_array().and_then(|s| s.iter().rev().find_map(|s| s["end"]["comment"].as_str().map(|_| &s["end"]["comment"])));
  let word = [Some(&plan["ask"]["word"]), end].into_iter().flatten().map(text).find(|t| !t.is_empty()).unwrap_or_default();
  let list = |v: &Value, key: &str| v.as_array().into_iter().flatten().map(|l| text(&l[key])).collect::<Vec<_>>();
  let said = [list(&plan["top"], "text"), vec![text(&plan["cover"]["text"])], list(&plan["voice"]["lines"], "say"), list(&plan["shots"], "label")].concat();
  (hook, word, said.join(" ").chars().take(MOST_WORDS).collect())
}

fn changed_at(file: &Path) -> u64 {
  file.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64)
}

fn found_in(root: &Path, dir: &Path, files: &[PathBuf], out: &mut Vec<Found>) {
  let mut videos: Vec<&PathBuf> = files.iter().filter(|f| has_ext(f, &VIDEOS)).collect();
  videos.sort();
  let picture = |names: &[&str]| names.iter().find_map(|n| files.iter().find(|f| has_ext(f, &PICTURES) && stem(f) == *n)).map(|f| relative(root, f));
  let folder = dir.file_name().unwrap_or_default().to_string_lossy().into_owned();
  let parent = relative(root, dir).split('/').next().unwrap_or_default().to_string();
  let of = |main: &Path, name: String, openings: Vec<Opening>| {
    let (hook, word, text) = plan(dir);
    let changed = openings.iter().flat_map(|o| [Some(&o.video), o.cover.as_ref()]).flatten().map(|f| changed_at(&root.join(f))).max().unwrap_or(0);
    Found { project: if parent == name { String::new() } else { parent.clone() }, name, openings, seconds: seconds(main), changed, hook, word, text }
  };
  if let Some(main) = videos.iter().find(|v| stem(v) == "reel") {
    let mut openings = vec![Opening { video: relative(root, main), cover: picture(&["cover", "reel"]) }];
    for n in 2..=OPENINGS {
      let name = format!("opening-{n}");
      if let Some(v) = videos.iter().find(|v| stem(v) == name) {
        openings.push(Opening { video: relative(root, v), cover: picture(&[&name]) });
      }
    }
    return out.push(of(main, folder, openings));
  }
  let only = videos.len() == 1;
  for v in videos {
    let own = stem(v);
    let cover = picture(&[&own]).or_else(|| if only { picture(&["cover"]) } else { None });
    let name = v.file_stem().unwrap_or_default().to_string_lossy().into_owned();
    out.push(of(v, name, vec![Opening { video: relative(root, v), cover }]));
  }
}

fn scan(root: &Path) -> Result<Vec<Found>, String> {
  let mut out = vec![];
  let mut seen = 0;
  let mut waiting = vec![(root.to_path_buf(), 0)];
  while let Some((dir, depth)) = waiting.pop() {
    seen += 1;
    if seen > MOST_FOLDERS || out.len() >= MOST {
      break;
    }
    let entries = match std::fs::read_dir(&dir) {
      Ok(entries) => entries,
      Err(_) if depth == 0 => return Err(NO_FOLDER.into()),
      Err(_) => continue,
    };
    let mut files = vec![];
    for entry in entries.flatten() {
      let name = entry.file_name().to_string_lossy().into_owned();
      let Ok(kind) = entry.file_type() else { continue };
      if kind.is_file() {
        files.push(entry.path());
      } else if kind.is_dir() && depth < DEPTH && !name.starts_with('.') && name != "node_modules" {
        waiting.push((entry.path(), depth + 1));
      }
    }
    found_in(root, &dir, &files, &mut out);
  }
  out.sort_by(|a, b| b.changed.cmp(&a.changed).then_with(|| a.openings[0].video.cmp(&b.openings[0].video)));
  out.truncate(MOST);
  Ok(out)
}

fn inside(root: &str, path: &str) -> Result<PathBuf, String> {
  let dir = PathBuf::from(root);
  if !dir.is_absolute() {
    return Err(NO_FOLDER.into());
  }
  let real = dir.canonicalize().map_err(|_| NO_FOLDER)?;
  let file = path.split('/').fold(dir, |at, part| at.join(part));
  let full = file.canonicalize().map_err(|_| GONE)?;
  let allowed = has_ext(&full, &VIDEOS) || has_ext(&full, &PICTURES);
  if !full.starts_with(&real) || !full.is_file() || !allowed {
    return Err(GONE.into());
  }
  Ok(file)
}

fn read(root: &str, path: &str) -> Result<Vec<u8>, String> {
  let file = inside(root, path)?;
  if file.metadata().map_err(|_| GONE)?.len() > MOST_BYTES {
    return Err("That video is too large to play here. Open it in Luna Files".into());
  }
  std::fs::read(file).map_err(|_| GONE.into())
}

#[tauri::command]
pub async fn reels_scan(dir: String) -> Result<Vec<Found>, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let root = PathBuf::from(dir);
    if !root.is_absolute() {
      return Err(NO_FOLDER.into());
    }
    scan(&root)
  })
  .await
  .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn reels_file(dir: String, path: String) -> Result<Response, String> {
  tauri::async_runtime::spawn_blocking(move || read(&dir, &path).map(Response::new)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn reels_show(app: AppHandle, dir: String, path: String) -> Result<(), String> {
  let file = inside(&dir, &path)?;
  crate::files::show(&app, &file)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn mp4(ms: u32) -> Vec<u8> {
    let mut mvhd = vec![0u8; 12];
    mvhd.extend(1000u32.to_be_bytes());
    mvhd.extend(ms.to_be_bytes());
    mvhd.extend([0u8; 80]);
    let boxed = |kind: &[u8; 4], body: &[u8]| [&(body.len() as u32 + 8).to_be_bytes()[..], kind, body].concat();
    [boxed(b"ftyp", b"isom"), boxed(b"mdat", &[1; 40]), boxed(b"moov", &boxed(b"mvhd", &mvhd))].concat()
  }

  fn put(root: &Path, path: &str, bytes: &[u8]) {
    let at = root.join(path);
    std::fs::create_dir_all(at.parent().unwrap()).unwrap();
    std::fs::write(at, bytes).unwrap();
  }

  #[test]
  fn a_reel_folder_is_one_card_with_its_openings_and_plan() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    put(root, "halo/race/reel.mp4", &mp4(13_100));
    put(root, "halo/race/cover.jpg", b"x");
    put(root, "halo/race/opening-2.mp4", &mp4(13_100));
    put(root, "halo/race/opening-2.png", b"x");
    put(root, "halo/race/take.mp4", b"x");
    put(root, "halo/race/reel.json", br#"{"top":[{"text":"This is *NOT*\nVS Code"}],"ask":{"word":"HALO"},"voice":{"lines":[{"say":"Two editors."}]}}"#);
    put(root, ".git/x/reel.mp4", b"x");
    let found = scan(root).unwrap();
    assert_eq!(found.len(), 1);
    let f = &found[0];
    assert_eq!((f.project.as_str(), f.name.as_str(), f.seconds, f.hook.as_str(), f.word.as_str()), ("halo", "race", Some(13.1), "This is NOT VS Code", "HALO"));
    assert_eq!(f.text, "This is NOT VS Code  Two editors.");
    let openings: Vec<_> = f.openings.iter().map(|o| (o.video.as_str(), o.cover.as_deref())).collect();
    assert_eq!(openings, [("halo/race/reel.mp4", Some("halo/race/cover.jpg")), ("halo/race/opening-2.mp4", Some("halo/race/opening-2.png"))]);
  }

  #[test]
  fn loose_videos_are_cards_of_their_own() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    put(root, "a.mp4", b"broken");
    put(root, "a.jpg", b"x");
    put(root, "tickr/b.mp4", &mp4(9000));
    put(root, "tickr/cover.jpg", b"x");
    let mut found = scan(root).unwrap();
    found.sort_by(|a, b| a.name.cmp(&b.name));
    let seen: Vec<_> = found.iter().map(|f| (f.project.as_str(), f.name.as_str(), f.openings[0].cover.as_deref(), f.seconds)).collect();
    assert_eq!(seen, [("", "a", Some("a.jpg"), None), ("tickr", "b", Some("tickr/cover.jpg"), Some(9.0))]);
    assert_eq!(scan(&root.join("gone")), Err(NO_FOLDER.into()));
  }

  #[test]
  fn only_pictures_and_videos_inside_the_folder_are_read() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("reels");
    put(&root, "a/reel.mp4", b"film");
    put(&root, "a/key.txt", b"secret");
    put(dir.path(), "other.mp4", b"secret");
    let at = root.to_string_lossy().into_owned();
    assert_eq!(read(&at, "a/reel.mp4"), Ok(b"film".to_vec()));
    for bad in ["a/key.txt", "../other.mp4", "a/../../other.mp4", "a", "gone.mp4", &dir.path().join("other.mp4").to_string_lossy()] {
      assert_eq!(read(&at, bad), Err(GONE.into()), "{bad}");
    }
    assert_eq!(read("reels", "a/reel.mp4"), Err(NO_FOLDER.into()));
  }
}
