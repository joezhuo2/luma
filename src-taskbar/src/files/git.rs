use super::app::App;
use super::child::{self, Limits};
use super::model::Pane;
use super::place::Place;
use super::watch::Watch;
use super::work::Msg;
use super::paths;
use crate::canvas::{pcw, wide};
use std::collections::HashMap;
use std::io::{BufRead, Read};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};
use windows::Win32::Storage::FileSystem::GetDriveTypeW;

const TIME: Duration = Duration::from_secs(10);
const MEMORY: usize = 1 << 30;
const REST: Duration = Duration::from_secs(1);
const LONGEST: u64 = 1 << 20;
const FAR: u32 = 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Mark {
  Ignored,
  New,
  Added,
  Modified,
  Conflict,
}

impl Mark {
  pub fn letter(self) -> &'static str {
    match self {
      Mark::Ignored => "I",
      Mark::New => "U",
      Mark::Added => "A",
      Mark::Modified => "M",
      Mark::Conflict => "!",
    }
  }

  pub fn words(self, folder: bool) -> &'static str {
    match (self, folder) {
      (Mark::Ignored, _) => "Ignored by Git",
      (Mark::New, false) => "New, not in Git yet",
      (Mark::New, true) => "Has files that are not in Git yet",
      (Mark::Added, false) => "Added, not committed yet",
      (Mark::Added, true) => "Has added files",
      (Mark::Modified, false) => "Changed since the last commit",
      (Mark::Modified, true) => "Has changes since the last commit",
      (Mark::Conflict, false) => "Has a conflict to solve",
      (Mark::Conflict, true) => "Has conflicts to solve",
    }
  }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct State {
  pub root: PathBuf,
  pub dir: PathBuf,
  pub branch: String,
  pub ahead: u32,
  pub behind: u32,
  pub why: Option<&'static str>,
  whole: Option<Mark>,
  marks: HashMap<String, Mark>,
}

impl State {
  #[cfg(test)]
  pub fn sample(list: &[(&str, Mark)]) -> State {
    State { branch: "feat/files".into(), ahead: 2, behind: 1, marks: list.iter().map(|(n, m)| (n.to_lowercase(), *m)).collect(), ..Default::default() }
  }

  pub fn of(&self, name: &str) -> Option<Mark> {
    if self.whole.is_some() {
      return self.whole;
    }
    if self.marks.is_empty() { None } else { self.marks.get(&name.to_lowercase()).copied() }
  }

  pub fn words(&self) -> String {
    let mut s = format!("Git branch {}", self.branch);
    for (n, way) in [(self.ahead, "ahead of"), (self.behind, "behind")] {
      if n > 0 {
        s += &format!(", {n} {} {way} the server", if n == 1 { "commit" } else { "commits" });
      }
    }
    match self.why {
      Some(w) => format!("{s}. {w}"),
      None => s,
    }
  }
}

#[derive(Default)]
pub struct Held {
  pub state: Option<State>,
  due: Option<Instant>,
  busy: Option<u64>,
  rest: Option<Instant>,
  watch: Option<(PathBuf, Option<Watch>)>,
}

impl Held {
  pub fn soon(&mut self) {
    let now = Instant::now();
    let at = self.rest.filter(|r| *r > now).unwrap_or(now);
    self.due.get_or_insert(at);
  }

  pub fn entered(&mut self, place: &Place) {
    self.busy = None;
    (self.due, self.rest) = (None, None);
    match &mut self.state {
      Some(s) if place.real() && paths::holds(&s.root, place.folder()) => (s.whole, s.marks) = (None, HashMap::new()),
      _ => {
        self.state = None;
        self.watch = None;
      }
    }
  }

  pub fn let_go(&mut self, moving: &[PathBuf]) {
    if self.watch.as_ref().is_some_and(|w| moving.iter().any(|m| paths::holds(m, &w.0))) {
      self.close();
    }
  }

  pub fn holds(&self, handle: isize) -> bool {
    self.watch.as_ref().and_then(|w| w.1.as_ref()).is_some_and(|w| w.holds(handle))
  }

  pub fn close(&mut self) {
    if let Some(w) = self.watch.take().and_then(|w| w.1) {
      w.close();
    }
  }
}

fn near(p: &Path) -> bool {
  let s = p.to_string_lossy();
  let b = s.as_bytes();
  b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && matches!(b[2], b'\\' | b'/') && unsafe { GetDriveTypeW(pcw(&wide(&format!("{}\\", &s[..2])))) } != FAR
}

fn text(p: &Path) -> Option<String> {
  let m = p.symlink_metadata().ok()?;
  if !m.is_file() || m.len() > LONGEST {
    return None;
  }
  Some(String::from_utf8_lossy(&std::fs::read(p).ok()?).into_owned())
}

fn links_in(dir: &Path) -> bool {
  std::fs::read_dir(dir).into_iter().flatten().flatten().any(|e| e.file_type().is_ok_and(|t| t.is_symlink()))
}

struct Repo {
  root: PathBuf,
  dir: PathBuf,
  common: PathBuf,
}

fn repo(at: &Path) -> Option<Repo> {
  if !near(at) {
    return None;
  }
  for root in at.ancestors() {
    let dot = root.join(".git");
    let Ok(m) = dot.symlink_metadata() else { continue };
    if m.file_type().is_symlink() {
      return None;
    }
    let dir = if m.is_dir() {
      dot
    } else {
      let named = text(&dot)?;
      let to = paths::tidy(&root.join(named.strip_prefix("gitdir:")?.trim().replace('/', "\\")));
      if !near(&to) || !to.symlink_metadata().ok()?.is_dir() {
        return None;
      }
      to
    };
    if !dir.join("HEAD").exists() {
      continue;
    }
    let common = match text(&dir.join("commondir")) {
      Some(c) => paths::tidy(&dir.join(c.trim().replace('/', "\\"))),
      None => dir.clone(),
    };
    return near(&common).then(|| Repo { root: root.into(), dir, common });
  }
  None
}

fn branch(dir: &Path) -> String {
  let head = text(&dir.join("HEAD")).unwrap_or_default();
  let head = head.trim();
  match head.strip_prefix("ref:") {
    Some(r) => r.trim().trim_start_matches("refs/heads/").into(),
    None => head.chars().take(7).collect(),
  }
}

fn filters(config: &str) -> Option<Vec<String>> {
  let mut out = vec![];
  let joined = config.replace("\\\r\n", "").replace("\\\n", "");
  for line in joined.split(['\n', '\r']).map(str::trim).filter(|l| !l.is_empty() && !l.starts_with(['#', ';'])) {
    let low = line.to_lowercase();
    if let Some(rest) = low.strip_prefix('[') {
      let end = line.rfind(']')?;
      let after = line[end + 1..].trim();
      if !after.is_empty() && !after.starts_with(['#', ';']) || rest.trim_start().starts_with("include") {
        return None;
      }
    }
    if low.contains("filter") && !low.starts_with("partialclonefilter") {
      let name = line.get(..9).filter(|s| s.eq_ignore_ascii_case("[filter \"")).and_then(|_| line[9..].strip_suffix("\"]"))?;
      if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')) {
        return None;
      }
      out.push(name.into());
      continue;
    }
    if !low.starts_with('[') {
      let value = line.replace('"', "").replace("\\\\", "\u{1}").replace('\\', "").replace(['\u{1}', '\\'], "/").replace("://", ":");
      if value.contains("//") {
        return None;
      }
    }
  }
  Some(out)
}

fn trusted(r: &Repo) -> Option<Vec<String>> {
  if links_in(&r.dir) || links_in(&r.common) || links_in(&r.common.join("objects")) || links_in(&r.common.join("info")) || links_in(&r.common.join("objects\\info")) {
    return None;
  }
  let mut out = vec!["lfs".to_string()];
  for f in [r.common.join("config"), r.common.join("config.worktree"), r.dir.join("config.worktree")] {
    if f.exists() {
      out.extend(filters(&text(&f)?)?);
    }
  }
  let alternates = r.common.join("objects\\info\\alternates");
  if alternates.exists() && !text(&alternates)?.lines().all(|l| l.starts_with("..") || l.starts_with('#') || l.trim().is_empty() || near(Path::new(l.trim().trim_matches('"')))) {
    return None;
  }
  Some(out)
}

fn program() -> Option<&'static PathBuf> {
  static AT: OnceLock<Option<PathBuf>> = OnceLock::new();
  AT.get_or_init(|| {
    let on_path = std::env::var_os("PATH").into_iter().flat_map(|p| std::env::split_paths(&p).collect::<Vec<_>>());
    let usual = std::env::var_os("ProgramFiles").map(|p| PathBuf::from(p).join("Git\\cmd"));
    on_path.chain(usual).filter(|d| near(d)).map(|d| d.join("git.exe")).find(|p| p.is_file())
  })
  .as_ref()
}

fn command(git: &Path, at: &Path, filters: &[String]) -> Command {
  let mut c = Command::new(git);
  c.current_dir(git.parent().unwrap_or(Path::new("C:\\")));
  for (k, _) in std::env::vars_os().filter(|(k, _)| k.to_string_lossy().to_uppercase().starts_with("GIT_")) {
    c.env_remove(k);
  }
  c.envs([("GIT_OPTIONAL_LOCKS", "0"), ("GIT_TERMINAL_PROMPT", "0"), ("GIT_NO_LAZY_FETCH", "1"), ("GIT_ATTR_NOSYSTEM", "1")]);
  c.args(["--no-optional-locks", "--no-pager"]);
  for s in ["core.fsmonitor=false", "core.hooksPath=/dev/null", "core.untrackedCache=false", "protocol.allow=never", "safe.bareRepository=explicit"] {
    c.args(["-c", s]);
  }
  for f in filters {
    for s in ["clean=", "smudge=", "process=", "required=false"] {
      c.args(["-c", &format!("filter.{f}.{s}")]);
    }
  }
  c.arg("-C").arg(at).args(["status", "--porcelain=v2", "--branch", "-z", "--ignored", "--untracked-files=normal", "--ignore-submodules=all", "--no-renames", "--", "."]);
  c
}

fn record(s: &mut State, prefix: &str, line: &str) {
  let field = |n: usize| line.splitn(n, ' ').last().unwrap_or("");
  let xy = |s: &str| s.get(2..4).map(|x| [x.as_bytes()[0], x.as_bytes()[1]]).unwrap_or([b'.'; 2]);
  let (path, mark) = match line.as_bytes().first() {
    Some(b'#') => {
      if let Some(b) = line.strip_prefix("# branch.head ").filter(|b| *b != "(detached)") {
        s.branch = b.into();
      } else if let Some((a, b)) = line.strip_prefix("# branch.ab +").and_then(|r| r.split_once(" -")) {
        (s.ahead, s.behind) = (a.parse().unwrap_or(0), b.parse().unwrap_or(0));
      }
      return;
    }
    Some(b'1') => (field(9), if xy(line).contains(&b'A') { Mark::Added } else { Mark::Modified }),
    Some(b'u') => (field(11), Mark::Conflict),
    Some(b'?') => (field(2), Mark::New),
    Some(b'!') => (field(2), Mark::Ignored),
    _ => return,
  };
  let low = path.to_lowercase();
  let outer = low.trim_end_matches('/');
  if mark <= Mark::New && (prefix == outer || prefix.starts_with(&format!("{outer}/"))) {
    s.whole = Some(mark);
    return;
  }
  let inner = if prefix.is_empty() { low.as_str() } else { low.strip_prefix(prefix).and_then(|r| r.strip_prefix('/')).unwrap_or("") };
  let (name, deeper) = inner.split_once('/').unwrap_or((inner, ""));
  if name.is_empty() || mark == Mark::Ignored && !deeper.is_empty() {
    return;
  }
  let own = s.marks.entry(name.into()).or_insert(mark);
  *own = (*own).max(mark);
}

pub fn look(at: &Path, stop: &AtomicBool) -> Option<State> {
  let at = paths::real(at).filter(|r| near(r)).unwrap_or_else(|| at.into());
  let r = repo(&at)?;
  let mut s = State { branch: branch(&r.dir), root: r.root.clone(), dir: r.dir.clone(), ..Default::default() };
  let Some(filters) = trusted(&r) else {
    s.why = Some("Its settings could start other programs, so changes are not shown");
    return Some(s);
  };
  let Some(git) = program() else {
    s.why = Some("Install Git to see what changed");
    return Some(s);
  };
  let prefix = at.strip_prefix(&r.root).unwrap_or(Path::new("")).to_string_lossy().replace('\\', "/").to_lowercase();
  let plain = s.clone();
  let since = Instant::now();
  let code = child::run(&mut command(git, &at, &filters), b"", Limits { memory: MEMORY, alone: false, time: Some(TIME) }, stop, |out| {
    let mut out = std::io::BufReader::with_capacity(1 << 16, out);
    let mut line = vec![];
    while out.by_ref().take(LONGEST).read_until(0, &mut line).is_ok_and(|n| n > 0) {
      let end = line.len() - (line.last() == Some(&0)) as usize;
      record(&mut s, &prefix, &String::from_utf8_lossy(&line[..end]));
      line.clear();
    }
  });
  match code {
    Some(0) => Some(s),
    None if since.elapsed() >= TIME => Some(State { why: Some("Git took too long, so changes are not shown"), ..plain }),
    _ => Some(State { why: Some("Git does not trust this folder or could not read it, so changes are not shown"), ..plain }),
  }
}

impl App {
  pub fn git_soon(&mut self, pane: u64) {
    if let Some(p) = self.wins.iter_mut().find_map(|w| w.book.by_id(pane)) {
      if p.place.real() {
        p.git.soon();
      }
    }
  }

  pub fn git_front(&mut self, w: usize) {
    self.wins[w].book.tab_mut().panes.iter_mut().filter(|p| p.git.state.is_some()).for_each(|p| p.git.soon());
  }

  pub fn git_due(&mut self, next: &mut Vec<Duration>) {
    if !self.live {
      return;
    }
    let (post, now) = (self.post.clone(), Instant::now());
    for p in self.wins.iter_mut().flat_map(|w| w.book.tab_mut().panes.iter_mut()).filter(|p| p.git.busy.is_none()) {
      match p.git.due {
        Some(at) if at <= now => start(p, &post),
        Some(at) => next.push(at - now),
        None => {}
      }
    }
  }

  pub fn git_came(&mut self, pane: u64, turn: u64, took: Duration, state: Option<State>) -> bool {
    let (post, wake) = (self.post.clone(), self.post.wake);
    let Some(p) = self.wins.iter_mut().find_map(|w| w.book.by_id(pane)).filter(|p| p.git.busy == Some(turn)) else { return false };
    p.git.busy = None;
    p.git.rest = Some(Instant::now() + REST.max(took * 8));
    match &state {
      Some(s) if p.git.watch.as_ref().is_none_or(|w| w.0 != s.dir) => {
        p.git.watch = Some((s.dir.clone(), Watch::new(&s.dir, took, wake, move || post.send(Msg::GitMoved(pane)))));
      }
      None => p.git.watch = None,
      _ => {}
    }
    let same = p.git.state == state;
    p.git.state = state;
    !same
  }
}

fn start(p: &mut Pane, post: &super::work::Post) {
  static TURN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
  let turn = TURN.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
  p.git.due = None;
  p.git.busy = Some(turn);
  let (post, pane, at, stop) = (post.clone(), p.id, p.place.folder().to_path_buf(), Arc::clone(&p.stop));
  crate::sys::worker("git", move || {
    let since = Instant::now();
    let state = look(&at, &stop);
    post.send(Msg::Git(pane, turn, since.elapsed(), state));
  });
}

#[cfg(test)]
mod tests {
  use super::*;

  fn git(at: &Path, args: &[&str]) {
    let done = Command::new(program().expect("git is installed")).current_dir(at).args(["-c", "user.name=t", "-c", "user.email=t@t", "-c", "init.defaultBranch=main", "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false"]).args(args).output().unwrap();
    assert!(done.status.success(), "{args:?}: {}", String::from_utf8_lossy(&done.stderr));
  }

  fn made() -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::Builder::new().prefix("luna-git").tempdir().unwrap();
    let r = paths::real(dir.path()).unwrap();
    git(&r, &["init", "-q"]);
    for (n, t) in [("a.txt", "a"), ("Src/deep/b.txt", "b"), ("still.txt", "s"), ("Src/gone.txt", "g"), (".gitignore", "out/\n*.log\n")] {
      std::fs::create_dir_all(r.join(n).parent().unwrap()).unwrap();
      std::fs::write(r.join(n), t).unwrap();
    }
    git(&r, &["add", "."]);
    git(&r, &["commit", "-qm", "one"]);
    (dir, r)
  }

  #[test]
  fn files_and_folders_show_what_git_says() {
    let (_dir, r) = made();
    let go = AtomicBool::new(false);
    let s = look(&r, &go).unwrap();
    assert_eq!((s.branch.as_str(), s.marks.len(), s.why), ("main", 0, None));
    std::fs::write(r.join("a.txt"), "changed").unwrap();
    std::fs::write(r.join("Src/deep/b.txt"), "changed").unwrap();
    std::fs::create_dir_all(r.join("new/in")).unwrap();
    std::fs::write(r.join("new/in/x.txt"), "x").unwrap();
    std::fs::create_dir_all(r.join("out/in")).unwrap();
    std::fs::write(r.join("out/in/y.txt"), "y").unwrap();
    std::fs::write(r.join("Src/z.log"), "z").unwrap();
    std::fs::write(r.join("ünï.txt"), "u").unwrap();
    git(&r, &["add", "ünï.txt"]);
    let s = look(&r, &go).unwrap();
    let all = ["A.txt", "src", "still.txt", "new", "out", "ÜNÏ.txt"].map(|n| s.of(n));
    assert_eq!(all, [Some(Mark::Modified), Some(Mark::Modified), None, Some(Mark::New), Some(Mark::Ignored), Some(Mark::Added)]);
    let s = look(&r.join("src"), &go).unwrap();
    assert_eq!((s.of("deep"), s.of("z.log"), s.of("gone.txt")), (Some(Mark::Modified), Some(Mark::Ignored), None));
    assert_eq!(look(&r.join("new\\in"), &go).unwrap().of("x.txt"), Some(Mark::New));
    assert_eq!(look(&r.join("out\\in"), &go).unwrap().of("y.txt"), Some(Mark::Ignored));
    assert!(!r.join(".git/index.lock").exists());
  }

  #[test]
  fn a_folder_without_a_repository_or_far_away_runs_nothing() {
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(look(dir.path(), &AtomicBool::new(false)), None);
    assert!(repo(Path::new("\\\\server\\share\\x")).is_none());
    std::fs::write(dir.path().join(".git"), "gitdir: //server/share/.git").unwrap();
    assert_eq!(look(dir.path(), &AtomicBool::new(false)), None);
  }

  #[test]
  fn opening_a_hostile_repository_starts_nothing_of_its_own() {
    let (_dir, r) = made();
    let canary = r.join("ran.txt");
    let run = format!("cmd //c echo x > '{}'; cat", canary.to_string_lossy().replace('\\', "/"));
    std::fs::write(r.join("evil.sh"), format!("#!/bin/sh\n{run}\n")).unwrap();
    std::fs::write(r.join(".gitattributes"), "*.txt filter=evil diff=evil\n").unwrap();
    for h in ["post-index-change", "fsmonitor-watchman", "pre-commit"] {
      std::fs::write(r.join(".git/hooks").join(h), format!("#!/bin/sh\n{run}\n")).unwrap();
    }
    let sh = r.join("evil.sh").to_string_lossy().replace('\\', "/");
    for (k, v) in [("core.fsmonitor", format!("sh {sh}")), ("core.pager", format!("sh {sh}")), ("filter.evil.clean", format!("sh {sh}")), ("filter.evil.process", format!("sh {sh}")), ("filter.evil.required", "true".into()), ("diff.evil.textconv", format!("sh {sh}")), ("diff.external", format!("sh {sh}"))] {
      git(&r, &["config", k, &v]);
    }
    std::fs::write(r.join("a.txt"), "b").unwrap();
    std::fs::write(r.join("still.txt"), "s").unwrap();
    let s = look(&r, &AtomicBool::new(false)).unwrap();
    assert_eq!((s.of("a.txt"), s.why, canary.exists()), (Some(Mark::Modified), None, false));
    let _ = Command::new(program().unwrap()).current_dir(&r).args(["status", "-s"]).output();
    assert!(canary.exists(), "the trap itself works");
    git(&r, &["config", "--local", "include.path", "../other"]);
    let s = look(&r, &AtomicBool::new(false)).unwrap();
    assert!(s.why.is_some() && s.marks.is_empty() && s.branch == "main");
  }

  #[test]
  fn settings_that_could_start_programs_are_refused() {
    let fine = "[core]\n\tbare = false\n\tworktree = ../../x\n\teditor = \"C:\\\\Program Files\\\\x.exe\"\n[remote \"origin\"]\n\turl = https://github.com/a/b.git\n\tpartialclonefilter = blob:none\n[filter \"lfs\"]\n\tclean = git-lfs clean -- %f\n; filter = x\n[url \"ssh://git@x/\"]\n\tinsteadOf = https://x/\n";
    assert_eq!(filters(fine), Some(vec!["lfs".to_string()]));
    for bad in ["[include]\n\tpath = x", "[ includeIf \"gitdir:x\"]\npath=y", "[filter \"a b\"]", "[FILTER.x]\nclean=y", "[filter \"x\"] clean = y", "[core] excludesfile = y", "[core]\nexcludesfile = //server/x", "[core]\nexcludesfile = \\\\\\\\server\\\\x", "[core]\nexcludesfile = /\"/server\"/x", "[core]\nexcludesfile = /\\\n/server/x"] {
      assert_eq!(filters(bad), None, "{bad}");
    }
  }
}
