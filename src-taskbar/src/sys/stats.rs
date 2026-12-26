use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::Serialize;
use sysinfo::{
  CpuRefreshKind, DiskRefreshKind, Disks, Networks, Pid, ProcessRefreshKind, ProcessesToUpdate, System,
  UpdateKind,
};

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Card {
  pub name: String,
  pub kind: String,
  pub usage: f32,
  pub temp: Option<f32>,
  pub vram_used: Option<u64>,
  pub vram_total: Option<u64>,
  pub asleep: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Disk {
  pub name: String,
  pub mount: String,
  pub used: u64,
  pub total: u64,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Battery {
  pub percent: f32,
  pub charging: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
  pub cpu: f32,
  pub cpu_temp: Option<f32>,
  pub cpu_mhz: Option<u32>,
  pub disk_active: Option<f32>,
  pub ram: f32,
  pub ram_used: u64,
  pub ram_total: u64,
  pub gpus: Vec<Card>,
  pub disks: Vec<Disk>,
  pub net_down: u64,
  pub net_up: u64,
  pub battery: Option<Battery>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Part {
  pub pid: u32,
  pub started: u64,
  pub name: String,
  pub cpu: f32,
  pub memory: u64,
  pub gpu: f32,
  pub disk: u64,
  pub path: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Process {
  pub id: String,
  pub name: String,
  pub count: u32,
  pub pid: u32,
  pub cpu: f32,
  pub memory: u64,
  pub gpu: f32,
  pub disk: u64,
  pub network: u64,
  pub path: Option<String>,
  pub parts: Vec<Part>,
}

const CACHE_TTL: Duration = Duration::from_millis(1000);
const DISK_TTL: Duration = Duration::from_secs(90);

type DiskCache = Option<(Instant, Vec<Disk>)>;

struct Sampler {
  sys: System,
  networks: Networks,
  last_net: Instant,
  last: Option<(Instant, Stats)>,
  disks: DiskCache,
  #[cfg(windows)]
  gpu: Option<win::Gpu>,
}

impl Sampler {
  fn new() -> Self {
    let mut sys = System::new();
    sys.refresh_cpu_usage();
    Self {
      sys,
      networks: Networks::new_with_refreshed_list(),
      last_net: Instant::now(),
      last: None,
      disks: None,
      #[cfg(windows)]
      gpu: win::Gpu::new(),
    }
  }

  fn sample(&mut self) -> Stats {
    if let Some((at, stats)) = &self.last {
      if at.elapsed() < CACHE_TTL {
        return stats.clone();
      }
    }
    self.sys.refresh_cpu_usage();
    self.sys.refresh_cpu_frequency();
    self.sys.refresh_memory();
    self.networks.refresh(true);
    let secs = self.last_net.elapsed().as_secs_f64().max(0.001);
    self.last_net = Instant::now();
    let (down, up) = self
      .networks
      .iter()
      .fold((0u64, 0u64), |(d, u), (_, n)| (d + n.received(), u + n.transmitted()));

    let ram_total = self.sys.total_memory();
    let ram_used = self.sys.used_memory();

    #[cfg(windows)]
    let (gpus, cpu_temp, disk_active, live_mhz) = self.gpu.as_ref().map(win::Gpu::read).unwrap_or_default();
    #[cfg(not(windows))]
    let (gpus, cpu_temp, disk_active, live_mhz) = (Vec::new(), None, None, None::<u32>);
    let cpus = self.sys.cpus();
    let mhz = cpus.iter().map(|c| c.frequency()).sum::<u64>() / cpus.len().max(1) as u64;

    let stats = Stats {
      cpu: self.sys.global_cpu_usage().clamp(0.0, 100.0),
      cpu_temp,
      cpu_mhz: live_mhz.or((mhz > 0).then_some(mhz as u32)),
      disk_active,
      ram: percent(ram_used, ram_total),
      ram_used,
      ram_total,
      gpus,
      disks: cached_disks(&mut self.disks, Instant::now(), disks),
      net_down: rate(down, secs),
      net_up: rate(up, secs),
      battery: battery(),
    };
    self.last = Some((Instant::now(), stats.clone()));
    stats
  }
}

fn percent(used: u64, total: u64) -> f32 {
  if total == 0 {
    0.0
  } else {
    (used as f64 / total as f64 * 100.0).clamp(0.0, 100.0) as f32
  }
}

fn rate(bytes: u64, secs: f64) -> u64 {
  (bytes as f64 / secs) as u64
}

fn cached_disks(cache: &mut DiskCache, now: Instant, load: impl FnOnce() -> Vec<Disk>) -> Vec<Disk> {
  match cache {
    Some((at, list)) if now.saturating_duration_since(*at) < DISK_TTL => list.clone(),
    _ => {
      let list = load();
      *cache = Some((now, list.clone()));
      list
    }
  }
}

pub fn disks() -> Vec<Disk> {
  let mut out: Vec<Disk> =
    Disks::new_with_refreshed_list_specifics(DiskRefreshKind::nothing().with_storage())
      .iter()
      .filter(|d| d.total_space() > 0 && !d.is_removable())
      .map(|d| {
        let mount = d.mount_point().to_string_lossy().into_owned();
        Disk {
          name: mount.trim_end_matches(['\\', '/']).to_string(),
          mount,
          used: d.total_space().saturating_sub(d.available_space()),
          total: d.total_space(),
        }
      })
      .collect();
  out.sort_by(|a, b| a.mount.cmp(&b.mount));
  out
}

#[cfg(windows)]
pub fn battery() -> Option<Battery> {
  use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
  const NO_BATTERY: u8 = 128;
  const CHARGING: u8 = 8;
  const UNKNOWN: u8 = 255;
  let mut s: SYSTEM_POWER_STATUS = unsafe { std::mem::zeroed() };
  let ok = unsafe { GetSystemPowerStatus(&mut s) } != 0;
  (ok && s.BatteryFlag != UNKNOWN && s.BatteryFlag & NO_BATTERY == 0 && s.BatteryLifePercent <= 100)
    .then(|| Battery {
      percent: f32::from(s.BatteryLifePercent),
      charging: s.ACLineStatus == 1 || s.BatteryFlag & CHARGING != 0,
    })
}

#[cfg(not(windows))]
pub fn battery() -> Option<Battery> {
  None
}

fn sampler() -> &'static Mutex<Sampler> {
  static S: OnceLock<Mutex<Sampler>> = OnceLock::new();
  S.get_or_init(|| Mutex::new(Sampler::new()))
}

pub fn sample() -> Stats {
  sampler().lock().map(|mut s| s.sample()).unwrap_or_default()
}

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

const STARTERS: &[&str] = &["explorer", "sihost", "userinit", "taskhostw", "runtimebroker", "luma-bar"];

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
  known.entry(path.to_string()).or_insert_with(|| super::apps::describe(path)).clone()
}

fn plain_rows(sys: &System) -> Vec<ProcRow> {
  let windows: HashSet<u32> = super::windows::with_windows();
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

#[cfg(windows)]
fn gpu_by_pid() -> HashMap<u32, f32> {
  sample();
  sampler()
    .lock()
    .ok()
    .and_then(|s| s.gpu.as_ref().map(win::Gpu::by_pid))
    .unwrap_or_default()
}

#[cfg(not(windows))]
fn gpu_by_pid() -> HashMap<u32, f32> {
  HashMap::new()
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
    (0, _) => Err(format!("{name} is not running, or belongs to Luma")),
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
    return Err(format!("{name} is part of {}, so it was left running", if is_ours(&exe) { "Luma" } else { "Windows" }));
  }
  if proc.kill() { Ok(()) } else { Err(format!("Windows refused to end {name}; it may need administrator rights")) }
}


#[cfg(windows)]
mod win {
  use std::collections::{HashMap, HashSet};
  use std::time::{Duration, Instant};

  use windows_sys::Win32::System::Performance::{
    PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_MORE_DATA,
    PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW,
    PdhOpenQueryW,
  };

  use super::Card;

  const THERMAL: usize = 0;
  const ENGINE: usize = 1;
  const VRAM: usize = 2;
  const DISK_IDLE: usize = 3;
  const CPU_PERFORMANCE: usize = 4;
  const CPU_BASE_MHZ: usize = 5;
  const PATHS: [&str; 6] = [
    r"\Thermal Zone Information(*)\High Precision Temperature",
    r"\GPU Engine(*)\Utilization Percentage",
    r"\GPU Adapter Memory(*)\Dedicated Usage",
    r"\PhysicalDisk(_Total)\% Idle Time",
    r"\Processor Information(_Total)\% Processor Performance",
    r"\Processor Information(_Total)\Processor Frequency",
  ];
  const INTEGRATED_BELOW: u64 = 1024 * 1024 * 1024;

  type QueryHandle = isize;
  type CounterHandle = isize;

  struct Query {
    query: QueryHandle,
    counters: Vec<Option<CounterHandle>>,
  }

  unsafe impl Send for Query {}

  impl Query {
    fn new() -> Option<Self> {
      unsafe {
        let mut query: QueryHandle = std::mem::zeroed();
        if PdhOpenQueryW(std::ptr::null(), 0, &mut query) != 0 {
          return None;
        }
        let counters = PATHS
          .iter()
          .map(|p| {
            let mut c: CounterHandle = std::mem::zeroed();
            let path: Vec<u16> = p.encode_utf16().chain(std::iter::once(0)).collect();
            (PdhAddEnglishCounterW(query, path.as_ptr(), 0, &mut c) == 0).then_some(c)
          })
          .collect();
        PdhCollectQueryData(query);
        Some(Self { query, counters })
      }
    }

    fn collect(&self) -> bool {
      unsafe { PdhCollectQueryData(self.query) == 0 }
    }

    fn items(&self, index: usize) -> Vec<(String, f64)> {
      let Some(Some(counter)) = self.counters.get(index).copied() else {
        return Vec::new();
      };
      unsafe {
        let (mut size, mut count) = (0u32, 0u32);
        let r = PdhGetFormattedCounterArrayW(
          counter,
          PDH_FMT_DOUBLE,
          &mut size,
          &mut count,
          std::ptr::null_mut(),
        );
        if r != PDH_MORE_DATA || size == 0 {
          return Vec::new();
        }
        let item = std::mem::size_of::<PDH_FMT_COUNTERVALUE_ITEM_W>();
        let mut buf: Vec<PDH_FMT_COUNTERVALUE_ITEM_W> =
          vec![std::mem::zeroed(); (size as usize).div_ceil(item)];
        if PdhGetFormattedCounterArrayW(
          counter,
          PDH_FMT_DOUBLE,
          &mut size,
          &mut count,
          buf.as_mut_ptr(),
        ) != 0
        {
          return Vec::new();
        }
        buf[..count as usize]
          .iter()
          .filter(|i| i.FmtValue.CStatus == 0)
          .map(|i| {
            let mut len = 0;
            while *i.szName.add(len) != 0 {
              len += 1;
            }
            let name = String::from_utf16_lossy(std::slice::from_raw_parts(i.szName, len));
            (name, i.FmtValue.Anonymous.doubleValue)
          })
          .collect()
      }
    }
  }

  impl Drop for Query {
    fn drop(&mut self) {
      unsafe {
        PdhCloseQuery(self.query);
      }
    }
  }

  struct Adapter {
    key: String,
    luid: (i32, u32),
    name: String,
    dedicated: u64,
  }

  pub struct Gpu {
    query: Query,
    adapters: Vec<Adapter>,
    awake: std::cell::RefCell<HashMap<String, Instant>>,
  }

  const AWAKE_FOR: Duration = Duration::from_secs(10);

  pub fn resting(awake: &mut HashMap<String, Instant>, name: &str, asleep: bool, now: Instant) -> bool {
    if asleep {
      awake.remove(name);
      return true;
    }
    now.duration_since(*awake.entry(name.into()).or_insert(now)) < AWAKE_FOR
  }

  impl Gpu {
    pub fn new() -> Option<Self> {
      Some(Self {
        query: Query::new()?,
        adapters: adapters(),
        awake: Default::default(),
      })
    }

    pub fn read(&self) -> (Vec<Card>, Option<f32>, Option<f32>, Option<u32>) {
      if !self.query.collect() {
        return (Vec::new(), None, None, None);
      }
      let first = |index| self.query.items(index).first().map(|(_, v)| *v);
      let cpu_mhz = first(CPU_BASE_MHZ).zip(first(CPU_PERFORMANCE)).and_then(|(base, perf)| live_mhz(base, perf));
      let disk_active = self
        .query
        .items(DISK_IDLE)
        .first()
        .map(|(_, idle)| (100.0 - *idle as f32).clamp(0.0, 100.0));
      let usage = usage_by_adapter(&self.query.items(ENGINE));
      let vram = vram_by_adapter(&self.query.items(VRAM));
      let cpu_temp = self
        .query
        .items(THERMAL)
        .into_iter()
        .filter_map(|(_, dk)| decikelvin_to_c(dk))
        .reduce(f32::max);
      let sleeping = sleeping_cards();
      let gpus = self
        .adapters
        .iter()
        .map(|a| {
          let own = kind_for(a.dedicated) != "integrated";
          (a, usage.get(&a.key).copied().unwrap_or(0.0), own && resting(&mut self.awake.borrow_mut(), &a.name, sleeping.contains(&a.name), Instant::now()))
        })
        .map(|(a, usage, asleep)| Card {
          name: a.name.clone(),
          kind: kind_for(a.dedicated).to_string(),
          usage,
          asleep,
          temp: may_ask(a.dedicated, usage, asleep).then(|| adapter_temp(a.luid)).flatten(),
          vram_used: vram.get(&a.key).copied(),
          vram_total: (a.dedicated > 0).then_some(a.dedicated),
        })
        .collect();
      (gpus, cpu_temp, disk_active, cpu_mhz)
    }
  }

  impl Gpu {
    pub fn by_pid(&self) -> HashMap<u32, f32> {
      gpu_by_pid(&self.query.items(ENGINE))
    }
  }

  pub fn gpu_by_pid(items: &[(String, f64)]) -> HashMap<u32, f32> {
    let mut out: HashMap<u32, f32> = HashMap::new();
    for (name, value) in items {
      let pid = name
        .strip_prefix("pid_")
        .and_then(|r| r.split('_').next())
        .and_then(|p| p.parse::<u32>().ok());
      if let Some(pid) = pid {
        *out.entry(pid).or_default() += value.max(0.0) as f32;
      }
    }
    out
  }

  pub fn kind_for(dedicated: u64) -> &'static str {
    if dedicated < INTEGRATED_BELOW {
      "integrated"
    } else {
      "discrete"
    }
  }

  pub fn live_mhz(base: f64, performance: f64) -> Option<u32> {
    let mhz = base * performance / 100.0;
    (mhz.is_finite() && mhz >= 1.0).then(|| mhz.round() as u32)
  }

  pub fn decikelvin_to_c(dk: f64) -> Option<f32> {
    let c = dk / 10.0 - 273.15;
    (c > 0.0 && c < 150.0).then(|| ((c * 10.0).round() / 10.0) as f32)
  }

  pub fn luid_key(instance: &str) -> Option<String> {
    let lower = instance.to_ascii_lowercase();
    let rest = &lower[lower.find("luid_")? + 5..];
    let mut parts = rest.splitn(3, '_');
    let (high, low) = (parts.next()?, parts.next()?);
    let is_hex = |s: &str| {
      s.starts_with("0x") && s.len() > 2 && s[2..].chars().all(|c| c.is_ascii_hexdigit())
    };
    (is_hex(high) && is_hex(low)).then(|| format!("{high}_{low}"))
  }

  fn luid_key_from_parts(high: i32, low: u32) -> String {
    format!("0x{:08x}_0x{:08x}", high as u32, low)
  }

  pub fn usage_by_adapter(items: &[(String, f64)]) -> HashMap<String, f32> {
    let mut per_type: HashMap<(String, &str), f64> = HashMap::new();
    for (name, value) in items {
      let Some(luid) = luid_key(name) else { continue };
      let engtype = name.rsplit_once("engtype_").map_or("other", |(_, t)| t);
      *per_type.entry((luid, engtype)).or_default() += value.max(0.0);
    }
    let mut out: HashMap<String, f32> = HashMap::new();
    for ((luid, _), sum) in per_type {
      let slot = out.entry(luid).or_insert(0.0);
      *slot = slot.max(sum.min(100.0) as f32);
    }
    out
  }

  pub fn vram_by_adapter(items: &[(String, f64)]) -> HashMap<String, u64> {
    let mut out: HashMap<String, u64> = HashMap::new();
    for (name, value) in items {
      if let Some(luid) = luid_key(name) {
        *out.entry(luid).or_default() += value.max(0.0) as u64;
      }
    }
    out
  }

  fn adapters() -> Vec<Adapter> {
    use windows_sys::Wdk::Graphics::Direct3D::{
      D3DKMT_ADAPTERINFO, D3DKMT_ADAPTERREGISTRYINFO, D3DKMT_CLOSEADAPTER, D3DKMT_ENUMADAPTERS2,
      D3DKMT_QUERYADAPTERINFO, D3DKMT_SEGMENTSIZEINFO, D3DKMTCloseAdapter, D3DKMTEnumAdapters2,
      D3DKMTQueryAdapterInfo, KMTQAITYPE_ADAPTERREGISTRYINFO, KMTQAITYPE_GETSEGMENTSIZE,
    };
    let mut out = Vec::new();
    unsafe {
      let mut e: D3DKMT_ENUMADAPTERS2 = std::mem::zeroed();
      if D3DKMTEnumAdapters2(&mut e) != 0 || e.NumAdapters == 0 {
        return out;
      }
      let mut list: Vec<D3DKMT_ADAPTERINFO> = vec![std::mem::zeroed(); e.NumAdapters as usize];
      e.pAdapters = list.as_mut_ptr();
      if D3DKMTEnumAdapters2(&mut e) != 0 {
        return out;
      }
      for a in &list[..e.NumAdapters as usize] {
        let mut reg: D3DKMT_ADAPTERREGISTRYINFO = std::mem::zeroed();
        let mut q = D3DKMT_QUERYADAPTERINFO {
          hAdapter: a.hAdapter,
          Type: KMTQAITYPE_ADAPTERREGISTRYINFO,
          pPrivateDriverData: (&mut reg as *mut D3DKMT_ADAPTERREGISTRYINFO).cast(),
          PrivateDriverDataSize: std::mem::size_of::<D3DKMT_ADAPTERREGISTRYINFO>() as u32,
        };
        let name = if D3DKMTQueryAdapterInfo(&mut q) == 0 {
          let s = &reg.AdapterString;
          let len = s.iter().position(|&c| c == 0).unwrap_or(s.len());
          String::from_utf16_lossy(&s[..len]).trim().to_string()
        } else {
          String::new()
        };
        let mut seg: D3DKMT_SEGMENTSIZEINFO = std::mem::zeroed();
        let mut q = D3DKMT_QUERYADAPTERINFO {
          hAdapter: a.hAdapter,
          Type: KMTQAITYPE_GETSEGMENTSIZE,
          pPrivateDriverData: (&mut seg as *mut D3DKMT_SEGMENTSIZEINFO).cast(),
          PrivateDriverDataSize: std::mem::size_of::<D3DKMT_SEGMENTSIZEINFO>() as u32,
        };
        let dedicated = if D3DKMTQueryAdapterInfo(&mut q) == 0 {
          seg.DedicatedVideoMemorySize
        } else {
          0
        };
        D3DKMTCloseAdapter(&D3DKMT_CLOSEADAPTER {
          hAdapter: a.hAdapter,
        });
        if name.is_empty() || name.contains("Basic Render") {
          continue;
        }
        let luid = (a.AdapterLuid.HighPart, a.AdapterLuid.LowPart);
        out.push(Adapter {
          key: luid_key_from_parts(luid.0, luid.1),
          luid,
          name,
          dedicated,
        });
      }
    }
    out
  }

  pub fn may_ask(dedicated: u64, usage: f32, asleep: bool) -> bool {
    !asleep && (kind_for(dedicated) == "integrated" || usage >= 1.0)
  }

  pub fn sleeping_cards() -> HashSet<String> {
    use windows_sys::Win32::Devices::DeviceAndDriverInstallation::{
      CM_Get_DevNode_PropertyW, CM_Get_Device_ID_ListW, CM_Get_Device_ID_List_SizeW, CM_Locate_DevNodeW, CM_GETIDLIST_FILTER_CLASS, CM_GETIDLIST_FILTER_PRESENT, CM_LOCATE_DEVNODE_NORMAL, CR_SUCCESS,
    };
    use windows_sys::Win32::Devices::Properties::{DEVPROPKEY, DEVPKEY_Device_DeviceDesc, DEVPKEY_Device_FriendlyName, DEVPKEY_Device_PowerData};
    const DISPLAY: &str = "{4d36e968-e325-11ce-bfc1-08002be10318}\0";
    const AWAKE: u32 = 1;
    let class: Vec<u16> = DISPLAY.encode_utf16().collect();
    let flags = CM_GETIDLIST_FILTER_CLASS | CM_GETIDLIST_FILTER_PRESENT;
    let ask = |node: u32, key: &DEVPROPKEY| unsafe {
      let (mut kind, mut data, mut size) = (0u32, [0u8; 512], 512u32);
      (CM_Get_DevNode_PropertyW(node, key, &mut kind, data.as_mut_ptr(), &mut size, 0) == CR_SUCCESS).then(|| data[..size as usize].to_vec())
    };
    let words = |b: Vec<u8>| String::from_utf16_lossy(&b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).take_while(|c| *c != 0).collect::<Vec<_>>());
    let mut ids = vec![];
    unsafe {
      let mut len = 0u32;
      if CM_Get_Device_ID_List_SizeW(&mut len, class.as_ptr(), flags) != CR_SUCCESS {
        return HashSet::new();
      }
      ids.resize(len as usize, 0u16);
      if CM_Get_Device_ID_ListW(class.as_ptr(), ids.as_mut_ptr(), len, flags) != CR_SUCCESS {
        return HashSet::new();
      }
    }
    ids
      .split(|c| *c == 0)
      .filter(|id| !id.is_empty())
      .filter_map(|id| {
        let id: Vec<u16> = id.iter().copied().chain([0]).collect();
        let mut node = 0u32;
        if unsafe { CM_Locate_DevNodeW(&mut node, id.as_ptr(), CM_LOCATE_DEVNODE_NORMAL) } != CR_SUCCESS {
          return None;
        }
        let power = ask(node, &DEVPKEY_Device_PowerData)?;
        let state = u32::from_le_bytes(power.get(4..8)?.try_into().ok()?);
        let name = ask(node, &DEVPKEY_Device_FriendlyName).or_else(|| ask(node, &DEVPKEY_Device_DeviceDesc)).map(words)?;
        (state > AWAKE).then_some(name)
      })
      .collect()
  }

  fn adapter_temp(luid: (i32, u32)) -> Option<f32> {
    use windows_sys::Wdk::Graphics::Direct3D::{
      D3DKMT_ADAPTER_PERFDATA, D3DKMT_CLOSEADAPTER, D3DKMT_OPENADAPTERFROMLUID,
      D3DKMT_QUERYADAPTERINFO, D3DKMTCloseAdapter, D3DKMTOpenAdapterFromLuid,
      D3DKMTQueryAdapterInfo, KMTQAITYPE_ADAPTERPERFDATA,
    };
    use windows_sys::Win32::Foundation::LUID;
    unsafe {
      let mut open = D3DKMT_OPENADAPTERFROMLUID {
        AdapterLuid: LUID {
          LowPart: luid.1,
          HighPart: luid.0,
        },
        hAdapter: 0,
      };
      if D3DKMTOpenAdapterFromLuid(&mut open) != 0 {
        return None;
      }
      let mut perf: D3DKMT_ADAPTER_PERFDATA = std::mem::zeroed();
      let mut q = D3DKMT_QUERYADAPTERINFO {
        hAdapter: open.hAdapter,
        Type: KMTQAITYPE_ADAPTERPERFDATA,
        pPrivateDriverData: (&mut perf as *mut D3DKMT_ADAPTER_PERFDATA).cast(),
        PrivateDriverDataSize: std::mem::size_of::<D3DKMT_ADAPTER_PERFDATA>() as u32,
      };
      let ok = D3DKMTQueryAdapterInfo(&mut q) == 0;
      D3DKMTCloseAdapter(&D3DKMT_CLOSEADAPTER {
        hAdapter: open.hAdapter,
      });
      let c = perf.Temperature as f64 / 10.0;
      (ok && c > 0.0 && c < 150.0).then_some(c as f32)
    }
  }

  #[cfg(test)]
  mod tests {
    use super::*;

    #[test]
    fn a_card_that_only_wakes_for_moments_stays_hidden() {
      let (mut awake, t) = (HashMap::new(), Instant::now());
      let mut at = |s: u64, asleep: bool| resting(&mut awake, "card", asleep, t + Duration::from_secs(s));
      assert!(at(0, true) && at(5, false) && at(9, false) && at(10, true) && at(12, false) && at(20, false));
      assert!(!at(22, false) && !at(60, false) && at(61, true) && at(62, false));
    }

    #[test]
    fn a_sleeping_or_idle_graphics_card_is_left_alone() {
      assert!(!may_ask(8 << 30, 50.0, true));
      assert!(!may_ask(8 << 30, 0.4, false));
      assert!(may_ask(8 << 30, 3.0, false));
      assert!(may_ask(0, 0.0, false));
    }

    #[test]
    #[ignore]
    fn time_a_reading() {
      let start = std::time::Instant::now();
      let g = Gpu::new().unwrap();
      println!("open {:?} asleep {:?}", start.elapsed(), sleeping_cards());
      for _ in 0..4 {
        std::thread::sleep(std::time::Duration::from_secs(3));
        let t = std::time::Instant::now();
        let a = sleeping_cards();
        let one = t.elapsed();
        let (cards, ..) = g.read();
        println!("states {one:?} reading {:?} asleep {a:?} after {:?} {:?}", t.elapsed() - one, sleeping_cards(), cards.iter().map(|c| (c.usage, c.temp)).collect::<Vec<_>>());
      }
    }

    #[test]
    fn classifies_adapter_kind() {
      assert_eq!(kind_for(0), "integrated");
      assert_eq!(kind_for(512 * 1024 * 1024), "integrated");
      assert_eq!(kind_for(8 * 1024 * 1024 * 1024), "discrete");
    }

    #[test]
    fn parses_luid_keys() {
      assert_eq!(
        luid_key("pid_12_luid_0x00000000_0x00012980_phys_0_eng_3_engtype_3D").as_deref(),
        Some("0x00000000_0x00012980")
      );
      assert_eq!(luid_key("_Total"), None);
      assert_eq!(luid_key_from_parts(0, 0x14A02), "0x00000000_0x00014a02");
    }

    #[test]
    fn converts_decikelvin() {
      assert_eq!(decikelvin_to_c(3231.5), Some(50.0));
      assert_eq!(decikelvin_to_c(0.0), None);
    }

    #[test]
    fn scales_base_clock_by_performance() {
      assert_eq!(live_mhz(3000.0, 140.0), Some(4200));
      assert_eq!(live_mhz(3000.0, 0.0), None);
    }

    #[test]
    fn usage_is_busiest_engine_per_adapter() {
      let items = vec![
        ("pid_1_luid_0x00000000_0x0000000a_phys_0_eng_0_engtype_3D".to_string(), 30.0),
        ("pid_2_luid_0x00000000_0x0000000a_phys_0_eng_0_engtype_3D".to_string(), 20.0),
        ("pid_2_luid_0x00000000_0x0000000a_phys_0_eng_1_engtype_Copy".to_string(), 5.0),
      ];
      let u = usage_by_adapter(&items);
      assert_eq!(u["0x00000000_0x0000000a"], 50.0);
    }

    #[test]
    fn sums_gpu_engines_per_pid() {
      let items = vec![
        ("pid_12_luid_0x00000000_0x0000000a_phys_0_eng_0_engtype_3D".to_string(), 30.0),
        ("pid_12_luid_0x00000000_0x0000000a_phys_0_eng_1_engtype_Copy".to_string(), 5.0),
        ("pid_7_luid_0x00000000_0x0000000a_phys_0_eng_0_engtype_3D".to_string(), 1.0),
        ("_Total".to_string(), 99.0),
      ];
      let m = gpu_by_pid(&items);
      assert_eq!(m[&12], 35.0);
      assert_eq!(m[&7], 1.0);
      assert_eq!(m.len(), 2);
    }

    #[test]
    fn sums_vram_per_adapter() {
      let items = vec![
        ("luid_0x00000000_0x0000000a_phys_0".to_string(), 100.0),
        ("luid_0x00000000_0x0000000a_phys_1".to_string(), 50.0),
      ];
      assert_eq!(vram_by_adapter(&items)["0x00000000_0x0000000a"], 150);
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn ending_an_app_takes_its_tree_and_spares_windows_and_luma() {
    assert!(is_protected("Csrss") && !is_protected("chrome"));
    assert_eq!(display_name("Chrome.EXE".into()), "Chrome");
    let rows = vec![child(10, 4, "nova"), child(11, 10, "node"), child(12, 11, "svchost"), child(13, 11, "luma-bar"), child(14, 13, "chrome"), child(20, 4, "node")];
    assert_eq!(to_end(&rows, "nova", |n| is_protected(n) || n == "luma-bar"), [10, 11]);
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

  #[test]
  fn samples_this_machine_without_panicking() {
    sample();
    std::thread::sleep(std::time::Duration::from_millis(1200));
    let stats = sample();
    assert!(stats.ram_total > 0);
    assert!((0.0..=100.0).contains(&stats.cpu));
    let first = top_processes();
    std::thread::sleep(std::time::Duration::from_millis(1200));
    let list = top_processes();
    assert!(!first.is_empty() && !list.is_empty());
    assert!(list.windows(2).all(|w| w[0].cpu >= w[1].cpu));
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
    assert_eq!(c.network, 0);
  }

  #[test]
  fn percent_handles_zero_total() {
    assert_eq!(percent(1, 0), 0.0);
    assert_eq!(percent(50, 200), 25.0);
  }

  #[test]
  fn rate_is_bytes_per_second() {
    assert_eq!(rate(4000, 2.0), 2000);
  }

  #[test]
  fn disks_are_reread_only_after_the_ttl() {
    let disk = |used| Disk { used, ..Default::default() };
    let start = Instant::now();
    let mut cache = None;
    assert_eq!(cached_disks(&mut cache, start, || vec![disk(1)])[0].used, 1);
    let held = cached_disks(&mut cache, start + DISK_TTL - Duration::from_secs(1), || vec![disk(2)]);
    assert_eq!(held[0].used, 1);
    assert_eq!(cached_disks(&mut cache, start + DISK_TTL, || vec![disk(3)])[0].used, 3);
  }
}
