//! Reads what the user and Claude wrote about posts in the Claude sessions on
//! this PC, for The Signal's rules import. Only those messages leave this file.

use serde::Serialize;
use serde_json::Value;
use std::{
  collections::HashSet,
  fs::File,
  io::{BufRead, BufReader, Read},
  path::{Component, Path, PathBuf},
  time::{SystemTime, UNIX_EPOCH},
};

const MAX_READ: u64 = 600 * 1024 * 1024;
const MAX_TEXT: usize = 120_000;
const MAX_MESSAGE: usize = 3000;
const APP_CHATS: &str = "Claude app chats";

#[derive(Serialize, Debug)]
pub struct ClaudeProject {
  name: String,
  folders: Vec<String>,
  sessions: usize,
  updated: u64,
}

#[derive(Serialize, Debug, Default)]
pub struct ClaudeTalk {
  text: String,
  messages: usize,
  cut: bool,
}

fn root() -> Result<PathBuf, String> {
  let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).ok_or("Home folder is unknown")?;
  Ok(PathBuf::from(home).join(".claude").join("projects"))
}

fn millis(time: SystemTime) -> u64 {
  time.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

fn sessions(folder: &Path) -> Vec<(u64, PathBuf)> {
  let Ok(entries) = folder.read_dir() else { return Vec::new() };
  let mut found: Vec<_> = entries
    .flatten()
    .filter(|e| e.path().extension().is_some_and(|x| x == "jsonl"))
    .filter_map(|e| Some((millis(e.metadata().ok().filter(|m| m.is_file())?.modified().ok()?), e.path())))
    .collect();
  found.sort_by(|a, b| b.cmp(a));
  found
}

fn work_folder(session: &Path) -> Option<String> {
  let head = BufReader::new(File::open(session).ok()?.take(256 * 1024));
  head
    .lines()
    .map_while(Result::ok)
    .filter_map(|line| serde_json::from_str::<Value>(&line).ok())
    .find_map(|v| v["cwd"].as_str().map(str::to_owned))
}

fn project_name(cwd: &str) -> Option<&str> {
  let parts: Vec<&str> = cwd.split(['/', '\\']).filter(|p| !p.is_empty()).collect();
  let worktree = parts.windows(2).position(|w| w[0].starts_with('.') && w[1] == "worktrees");
  parts[..worktree.unwrap_or(parts.len())].last().copied()
}

fn list(root: &Path) -> Vec<ClaudeProject> {
  let mut projects: Vec<ClaudeProject> = Vec::new();
  for entry in root.read_dir().into_iter().flatten().flatten() {
    let Ok(folder) = entry.file_name().into_string() else { continue };
    let app = folder.contains("scratch-workspaces");
    if folder.contains("-AppData-") && !app {
      continue;
    }
    let found = sessions(&entry.path());
    let Some((updated, newest)) = found.first() else { continue };
    let name = if app {
      APP_CHATS.to_owned()
    } else {
      let cwd = work_folder(newest).unwrap_or_else(|| folder.clone());
      project_name(&cwd).unwrap_or(&folder).to_owned()
    };
    match projects.iter_mut().find(|p| p.name == name) {
      Some(p) => {
        p.folders.push(folder);
        p.sessions += found.len();
        p.updated = p.updated.max(*updated);
      }
      None => projects.push(ClaudeProject { name, folders: vec![folder], sessions: found.len(), updated: *updated }),
    }
  }
  projects.sort_by_key(|p| std::cmp::Reverse(p.updated));
  projects
}

fn about_posts(text: &str) -> bool {
  let lower = text.to_lowercase();
  let words: HashSet<&str> = lower.split(|c: char| !c.is_alphanumeric()).collect();
  let any = |list: &[&str]| list.iter().any(|w| words.contains(w));
  any(&["tweet", "tweets", "impressions"])
    || (any(&["post", "posts", "posting"]) && any(&["x", "twitter", "linkedin", "hook", "hooks", "views", "likes", "opener"]))
}

fn message(line: &str) -> Option<(&'static str, String)> {
  if !line.contains("\"user\"") && !line.contains("\"assistant\"") {
    return None;
  }
  let v: Value = serde_json::from_str(line).ok()?;
  let who = match v["type"].as_str()? {
    "user" => "User",
    "assistant" => "Claude",
    _ => return None,
  };
  if v["isMeta"] == true || v["isSidechain"] == true {
    return None;
  }
  let text = match &v["message"]["content"] {
    Value::String(s) => s.clone(),
    Value::Array(blocks) => {
      let texts: Vec<&str> = blocks.iter().filter(|b| b["type"] == "text").filter_map(|b| b["text"].as_str()).collect();
      texts.join("\n")
    }
    _ => return None,
  };
  let text = text.trim();
  if text.is_empty() || text.starts_with('<') || !about_posts(text) {
    return None;
  }
  Some((who, text.chars().take(MAX_MESSAGE).collect()))
}

fn plain_name(folder: &str) -> bool {
  let mut parts = Path::new(folder).components();
  matches!(parts.next(), Some(Component::Normal(_))) && parts.next().is_none()
}

fn talk(root: &Path, folders: &[String]) -> Result<ClaudeTalk, String> {
  if !folders.iter().all(|f| plain_name(f)) {
    return Err("That is not a Claude project".into());
  }
  let mut files: Vec<_> = folders.iter().flat_map(|f| sessions(&root.join(f))).collect();
  files.sort_by(|a, b| b.cmp(a));
  let mut out = ClaudeTalk::default();
  let mut seen = HashSet::new();
  let mut size = 0;
  let mut left = MAX_READ;
  for (_, path) in files {
    let Ok(file) = File::open(&path) else { continue };
    let length = file.metadata().map_or(0, |m| m.len());
    if length > left {
      out.cut = true;
      continue;
    }
    left -= length;
    let mut reader = BufReader::new(file);
    let mut line = Vec::new();
    loop {
      line.clear();
      if reader.read_until(b'\n', &mut line).unwrap_or(0) == 0 {
        break;
      }
      let Some((who, text)) = message(&String::from_utf8_lossy(&line)) else { continue };
      if !seen.insert(text.clone()) {
        continue;
      }
      let count = text.chars().count();
      if size + count > MAX_TEXT {
        out.cut = true;
        return Ok(out);
      }
      size += count;
      out.messages += 1;
      out.text.push_str(&format!("{who}: {text}\n\n"));
    }
  }
  Ok(out)
}

#[tauri::command]
pub async fn claude_projects() -> Result<Vec<ClaudeProject>, String> {
  tauri::async_runtime::spawn_blocking(|| root().map(|r| list(&r))).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn claude_talk(folders: Vec<String>) -> Result<ClaudeTalk, String> {
  tauri::async_runtime::spawn_blocking(move || talk(&root()?, &folders)).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;
  use std::fs;

  fn session(root: &Path, folder: &str, name: &str, lines: &[Value]) {
    fs::create_dir_all(root.join(folder)).unwrap();
    let text: Vec<String> = lines.iter().map(Value::to_string).collect();
    fs::write(root.join(folder).join(name), text.join("\n")).unwrap();
  }

  fn said(kind: &str, content: Value) -> Value {
    json!({ "type": kind, "cwd": "C:\\work\\jobs", "message": { "role": kind, "content": content } })
  }

  #[test]
  fn lists_projects_by_name_and_joins_the_app_chats() {
    let dir = tempfile::tempdir().unwrap();
    let line = [said("user", json!("hi"))];
    session(dir.path(), "C--work-jobs", "a.jsonl", &line);
    session(dir.path(), "C--Users-J-AppData-Local-Claude-Data-c-scratch-workspaces-1", "b.jsonl", &line);
    session(dir.path(), "C--Users-J-AppData-Local-Claude-Data-c-scratch-workspaces-2", "c.jsonl", &line);
    session(dir.path(), "C--Users-J-AppData-Local-Temp-bench", "d.jsonl", &line);
    fs::create_dir_all(dir.path().join("empty")).unwrap();
    let mut found: Vec<_> = list(dir.path()).into_iter().map(|p| (p.name, p.folders.len(), p.sessions)).collect();
    found.sort();
    assert_eq!(found, [(APP_CHATS.to_owned(), 2, 2), ("jobs".to_owned(), 1, 1)]);
    assert!(list(&dir.path().join("missing")).is_empty());
  }

  #[test]
  fn names_a_worktree_after_its_project() {
    assert_eq!(project_name("C:\\code\\nova\\.claude\\worktrees\\rocket-goal"), Some("nova"));
    assert_eq!(project_name("/home/j/code/engine/"), Some("engine"));
    assert_eq!(project_name("/"), None);
  }

  #[test]
  fn keeps_only_talk_about_posts() {
    let dir = tempfile::tempdir().unwrap();
    let mut side = said("assistant", json!("A side agent on the X post"));
    side["isSidechain"] = json!(true);
    session(
      dir.path(),
      "p",
      "a.jsonl",
      &[
        said("user", json!("My X post got 12 views, no lists next time")),
        said("user", json!("My X post got 12 views, no lists next time")),
        said("user", json!("The job posting closes on Friday")),
        said("user", json!("<command-name>/post on linkedin</command-name>")),
        said("user", json!([{ "type": "tool_result", "content": "linkedin post secret" }])),
        said("assistant", json!([{ "type": "thinking", "thinking": "post hook" }, { "type": "text", "text": "Put the hook of the post first" }])),
        side,
      ],
    );
    let found = talk(dir.path(), &["p".into()]).unwrap();
    assert_eq!(found.text, "User: My X post got 12 views, no lists next time\n\nClaude: Put the hook of the post first\n\n");
    assert_eq!((found.messages, found.cut), (2, false));
  }

  #[test]
  fn stops_at_the_limit_and_says_so() {
    let dir = tempfile::tempdir().unwrap();
    let lines: Vec<Value> = (0..60).map(|i| said("user", json!(format!("{i} tweet {}", "y".repeat(5000))))).collect();
    session(dir.path(), "p", "a.jsonl", &lines);
    let found = talk(dir.path(), &["p".into()]).unwrap();
    assert_eq!((found.messages, found.cut), (MAX_TEXT / MAX_MESSAGE, true));
  }

  #[test]
  fn refuses_folders_outside_the_sessions() {
    let dir = tempfile::tempdir().unwrap();
    for bad in ["..", "../x", "a/b", "a\\..\\..\\b", "C:\\Windows", ""] {
      assert!(!cfg!(windows) || talk(dir.path(), &[bad.into()]).is_err(), "{bad}");
    }
  }
}
