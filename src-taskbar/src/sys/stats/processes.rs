use super::*;

struct Procs {
  sys: System,
  last: Instant,
}

fn procs() -> &'static Mutex<Procs> {
  static P: OnceLock<Mutex<Procs>> = OnceLock::new();
  P.get_or_init(|| {
    let mut sys = System::new();
    sys.refresh_cpu_list(CpuRefreshKind::nothing());
    Mutex::new(Procs {
      sys,
      last: Instant::now(),
    })
  })
}

#[derive(Clone, Default)]
struct ProcRow {
  pid: u32,
  parent: u32,
  started: u64,
  window: bool,
  name: String,
  cpu: f32,
  memory: u64,
  gpu: f32,
  disk: u64,
  path: Option<String>,
}

fn display_name(name: String) -> String {
  match name.len().checked_sub(4) {
    Some(i) if name.is_char_boundary(i) && name[i..].eq_ignore_ascii_case(".exe") => name[..i].to_string(),
    _ => name,
  }
}

const STARTERS: &[&str] = &["explorer", "sihost", "userinit", "taskhostw", "runtimebroker", "luna-bar"];

fn starts_apps(name: &str) -> bool {
  is_protected(name) || STARTERS.contains(&name.to_lowercase().as_str())
}

fn owners(rows: &[ProcRow]) -> Vec<String> {
  let by_pid: HashMap<u32, &ProcRow> = rows.iter().map(|r| (r.pid, r)).collect();
  let owner = |r: &ProcRow| {
    let mut at = r;
    for _ in 0..64 {
      if at.window || starts_apps(&at.name) {
        break;
      }
      match by_pid.get(&at.parent) {
        Some(p) if p.pid != at.pid && p.started <= at.started && !starts_apps(&p.name) => at = p,
        _ => break,
      }
    }
    at.name.to_lowercase()
  };
  rows.iter().map(owner).collect()
}

fn group(rows: Vec<ProcRow>, describe: impl Fn(&str) -> Option<String>) -> Vec<Process> {
  let ids = owners(&rows);
  let mut groups: HashMap<String, (Process, (bool, f32, u64))> = HashMap::new();
  for (r, id) in rows.into_iter().zip(ids) {
    let name = r.path.as_deref().and_then(&describe).unwrap_or_else(|| r.name.clone());
    let weight = (r.name.to_lowercase() == id, r.cpu, r.memory);
    let (g, top) = groups.entry(id.clone()).or_insert_with(|| (Process { id, ..Default::default() }, (false, -1.0, 0)));
    g.count += 1;
    g.cpu += r.cpu;
    g.memory += r.memory;
    g.gpu += r.gpu;
    g.disk += r.disk;
    if g.count == 1 || weight.0.cmp(&top.0).then(weight.1.total_cmp(&top.1)).then(weight.2.cmp(&top.2)).is_gt() {
      *top = weight;
      (g.pid, g.path, g.name) = (r.pid, r.path.clone(), name.clone());
    }
    g.parts.push(Part { pid: r.pid, started: r.started, name, cpu: r.cpu, memory: r.memory, gpu: r.gpu.clamp(0.0, 100.0), disk: r.disk, path: r.path });
  }
  let mut list: Vec<Process> = groups.into_values().map(|g| g.0).collect();
  for g in &mut list {
    g.cpu = g.cpu.clamp(0.0, 100.0);
    g.gpu = g.gpu.clamp(0.0, 100.0);
  }
  list.sort_by(|a, b| b.cpu.total_cmp(&a.cpu).then(b.memory.cmp(&a.memory)));
  list
}

fn described(path: &str) -> Option<String> {
  static KNOWN: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();
  let mut known = KNOWN.get_or_init(Default::default).lock().ok()?;
  known.entry(path.to_string()).or_insert_with(|| crate::sys::apps::describe(path)).clone()
}

fn plain_rows(sys: &System) -> Vec<ProcRow> {
  let windows: HashSet<u32> = crate::sys::windows::with_windows();
  let row = |p: &sysinfo::Process| ProcRow {
    pid: p.pid().as_u32(),
    parent: p.parent().map_or(0, |p| p.as_u32()),
    started: p.start_time(),
    window: windows.contains(&p.pid().as_u32()),
    name: display_name(p.name().to_string_lossy().into_owned()),
    ..Default::default()
  };
  sys.processes().values().map(row).collect()
}

fn gpu_by_pid() -> HashMap<u32, f32> {
  sample();
  sampler()
    .lock()
    .ok()
    .and_then(|s| s.gpu.as_ref().map(counters::Gpu::by_pid))
    .unwrap_or_default()
}

pub fn top_processes() -> Vec<Process> {
  let gpu = gpu_by_pid();
  let Ok(mut p) = procs().lock() else {
    return Vec::new();
  };
  let first = p.sys.processes().is_empty();
  p.sys.refresh_processes_specifics(
    ProcessesToUpdate::All,
    true,
    ProcessRefreshKind::nothing()
      .with_cpu()
      .with_memory()
      .with_disk_usage()
      .with_exe(UpdateKind::OnlyIfNotSet),
  );
  let secs = p.last.elapsed().as_secs_f64().max(0.001);
  p.last = Instant::now();
  let cores = p.sys.cpus().len().max(1) as f32;
  let mut rows = plain_rows(&p.sys);
  for r in &mut rows {
    let Some(proc) = p.sys.process(Pid::from_u32(r.pid)) else { continue };
    let io = proc.disk_usage();
    r.cpu = (proc.cpu_usage() / cores).clamp(0.0, 100.0);
    r.memory = proc.memory();
    r.gpu = gpu.get(&r.pid).copied().unwrap_or(0.0);
    r.disk = if first { 0 } else { rate(io.read_bytes + io.written_bytes, secs) };
    r.path = proc.exe().map(|e| e.to_string_lossy().into_owned());
  }
  drop(p);
  group(rows, described)
}

const PROTECTED: &[&str] = &[
  "system",
  "system idle process",
  "secure system",
  "registry",
  "memory compression",
  "smss",
  "csrss",
  "wininit",
  "winlogon",
  "services",
  "lsass",
  "svchost",
  "fontdrvhost",
  "dwm",
];

fn is_protected(name: &str) -> bool {
  PROTECTED.contains(&name.to_lowercase().as_str())
}

fn is_ours(name: &str) -> bool {
  let me = std::env::current_exe().ok().and_then(|p| p.file_stem().map(|s| s.to_string_lossy().to_lowercase()));
  me.is_some_and(|me| me == name.to_lowercase())
}

fn to_end(rows: &[ProcRow], id: &str, spare: impl Fn(&str) -> bool) -> Vec<u32> {
  let mut list: Vec<&ProcRow> = rows.iter().zip(owners(rows)).filter(|(r, o)| o == id && !spare(&r.name)).map(|(r, _)| r).collect();
  list.sort_by_key(|r| (r.name.to_lowercase() != id, r.started));
  list.iter().map(|r| r.pid).collect()
}

pub fn end_processes(id: &str, name: &str) -> Result<(), String> {
  if is_protected(id) {
    return Err(format!("{name} is part of Windows, so it was left running"));
  }
  let mut p = procs().lock().map_err(|_| "The process list is unavailable".to_string())?;
  p.sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
  let list = to_end(&plain_rows(&p.sys), id, |n| is_protected(n) || is_ours(n));
  let ended = list.iter().filter(|pid| p.sys.process(Pid::from_u32(**pid)).is_some_and(|p| p.kill())).count();
  match (list.len(), ended) {
    (0, _) => Err(format!("{name} is not running, or belongs to Luna")),
    (_, 0) => Err(format!("Windows refused to end {name}; it may need administrator rights")),
    _ => Ok(()),
  }
}

pub fn end_part(pid: u32, started: u64, name: &str) -> Result<(), String> {
  let mut p = procs().lock().map_err(|_| "The process list is unavailable".to_string())?;
  let at = Pid::from_u32(pid);
  p.sys.refresh_processes_specifics(ProcessesToUpdate::Some(&[at]), true, ProcessRefreshKind::nothing());
  let Some(proc) = p.sys.process(at).filter(|p| p.start_time() == started) else {
    return Err(format!("{name} has already ended"));
  };
  let exe = display_name(proc.name().to_string_lossy().into_owned());
  if is_protected(&exe) || is_ours(&exe) {
    return Err(format!("{name} is part of {}, so it was left running", if is_ours(&exe) { "Luna" } else { "Windows" }));
  }
  if proc.kill() { Ok(()) } else { Err(format!("Windows refused to end {name}; it may need administrator rights")) }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn ending_an_app_takes_its_tree_and_spares_windows_and_luna() {
    assert!(is_protected("Csrss") && !is_protected("chrome"));
    assert_eq!(display_name("Chrome.EXE".into()), "Chrome");
    let rows = vec![child(10, 4, "nova"), child(11, 10, "node"), child(12, 11, "svchost"), child(13, 11, "luna-bar"), child(14, 13, "chrome"), child(20, 4, "node")];
    assert_eq!(to_end(&rows, "nova", |n| is_protected(n) || n == "luna-bar"), [10, 11]);
    assert_eq!(to_end(&rows, "node", is_protected), [20]);
    assert_eq!(to_end(&rows, "chrome", is_protected), [14]);
    assert!(end_part(u32::MAX - 3, 1, "gone").is_err());
  }

  fn child(pid: u32, parent: u32, name: &str) -> ProcRow {
    ProcRow { pid, parent, started: pid as u64, name: name.into(), ..Default::default() }
  }

  #[test]
  fn a_process_belongs_to_the_app_that_started_it() {
    let mut rows = vec![
      child(1, 0, "wininit"),
      child(5, 1, "explorer"),
      child(10, 5, "nova"),
      child(11, 10, "node"),
      child(12, 11, "cargo"),
      child(13, 11, "editor"),
      child(14, 13, "git"),
      child(15, 99, "orphan"),
      child(16, 40, "reused"),
      child(40, 10, "node"),
    ];
    rows[5].window = true;
    assert_eq!(owners(&rows), ["wininit", "explorer", "nova", "nova", "nova", "editor", "editor", "orphan", "reused", "nova"]);
    let looped = vec![child(1, 2, "a"), ProcRow { started: 1, ..child(2, 1, "b") }];
    assert_eq!(owners(&looped).len(), 2);
    let list = group(rows, |_| None);
    let nova = list.iter().find(|p| p.id == "nova").unwrap();
    assert_eq!((nova.name.as_str(), nova.count, nova.pid), ("nova", 4, 10));
    assert_eq!(nova.parts.iter().map(|p| p.pid).collect::<Vec<_>>(), [10, 11, 12, 40]);
  }

  fn row(pid: u32, name: &str, cpu: f32, memory: u64) -> ProcRow {
    ProcRow {
      pid,
      name: name.to_string(),
      cpu,
      memory,
      gpu: 60.0,
      disk: 10,
      path: Some(format!("C:\\{pid}")),
      ..Default::default()
    }
  }

  #[test]
  fn groups_by_name_and_aggregates() {
    let list = group(vec![
      row(1, "chrome", 1.0, 100),
      row(2, "Chrome", 3.0, 50),
      row(3, "chrome", 3.0, 200),
      row(4, "idle", 0.5, 10),
      row(5, "big", 9.0, 1),
    ], |p| (p == "C:\\3").then(|| "Google Chrome".into()));
    assert_eq!(list.len(), 3);
    assert_eq!(list[0].name, "big");
    assert_eq!((list[1].id.as_str(), list[1].name.as_str()), ("chrome", "Google Chrome"));
    assert_eq!(list[2].name, "idle");
    let c = &list[1];
    assert_eq!(c.count, 3);
    assert_eq!(c.pid, 3);
    assert_eq!(c.path.as_deref(), Some("C:\\3"));
    assert_eq!(c.cpu, 7.0);
    assert_eq!(c.memory, 350);
    assert_eq!(c.gpu, 100.0);
    assert_eq!(c.disk, 30);
  }
}
