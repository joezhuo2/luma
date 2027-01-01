mod counters;
mod processes;

pub use processes::{end_part, end_processes, top_processes};
use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use sysinfo::{
  CpuRefreshKind, DiskRefreshKind, Disks, Networks, Pid, ProcessRefreshKind, ProcessesToUpdate, System,
  UpdateKind,
};

#[derive(Debug, Clone, Default)]
pub struct Card {
  pub name: String,
  pub kind: String,
  pub usage: f32,
  pub temp: Option<f32>,
  pub vram_used: Option<u64>,
  pub vram_total: Option<u64>,
  pub asleep: bool,
}

#[derive(Debug, Clone, Default)]
pub struct Disk {
  pub name: String,
  pub mount: String,
  pub used: u64,
  pub total: u64,
}

#[derive(Debug, Clone, Default)]
pub struct Battery {
  pub percent: f32,
  pub charging: bool,
}

#[derive(Debug, Clone, Default)]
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

#[derive(Debug, Clone, Default)]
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

#[derive(Debug, Clone, Default)]
pub struct Process {
  pub id: String,
  pub name: String,
  pub count: u32,
  pub pid: u32,
  pub cpu: f32,
  pub memory: u64,
  pub gpu: f32,
  pub disk: u64,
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
  gpu: Option<counters::Gpu>,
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
      gpu: counters::Gpu::new(),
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

    let (gpus, cpu_temp, disk_active, live_mhz) = self.gpu.as_ref().map(counters::Gpu::read).unwrap_or_default();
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

fn sampler() -> &'static Mutex<Sampler> {
  static S: OnceLock<Mutex<Sampler>> = OnceLock::new();
  S.get_or_init(|| Mutex::new(Sampler::new()))
}

pub fn sample() -> Stats {
  sampler().lock().map(|mut s| s.sample()).unwrap_or_default()
}


#[cfg(test)]
mod tests {
  use super::*;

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
