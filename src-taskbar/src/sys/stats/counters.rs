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

fn resting(awake: &mut HashMap<String, Instant>, name: &str, asleep: bool, now: Instant) -> bool {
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

fn gpu_by_pid(items: &[(String, f64)]) -> HashMap<u32, f32> {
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

fn kind_for(dedicated: u64) -> &'static str {
  if dedicated < INTEGRATED_BELOW {
    "integrated"
  } else {
    "discrete"
  }
}

fn live_mhz(base: f64, performance: f64) -> Option<u32> {
  let mhz = base * performance / 100.0;
  (mhz.is_finite() && mhz >= 1.0).then(|| mhz.round() as u32)
}

fn decikelvin_to_c(dk: f64) -> Option<f32> {
  let c = dk / 10.0 - 273.15;
  (c > 0.0 && c < 150.0).then(|| ((c * 10.0).round() / 10.0) as f32)
}

fn luid_key(instance: &str) -> Option<String> {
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

fn usage_by_adapter(items: &[(String, f64)]) -> HashMap<String, f32> {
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

fn vram_by_adapter(items: &[(String, f64)]) -> HashMap<String, u64> {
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

fn may_ask(dedicated: u64, usage: f32, asleep: bool) -> bool {
  !asleep && (kind_for(dedicated) == "integrated" || usage >= 1.0)
}

fn sleeping_cards() -> HashSet<String> {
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
