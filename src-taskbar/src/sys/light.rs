use std::sync::mpsc::{channel, Receiver, Sender};
use windows::core::{w, BOOL, GUID};
use windows::Win32::Devices::Display::{DestroyPhysicalMonitors, GetMonitorBrightness, GetNumberOfPhysicalMonitorsFromHMONITOR, GetPhysicalMonitorsFromHMONITOR, SetMonitorBrightness, PHYSICAL_MONITOR};
use windows::Win32::Foundation::{LPARAM, RECT};
use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, HDC, HMONITOR};
use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Light {
  pub screens: Vec<(String, f32)>,
  pub power: Option<Power>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Power {
  Saver,
  Balanced,
  Fast,
}

pub enum Ask {
  Refresh,
  Set(usize, f32),
  Power,
}

const SAVER: GUID = GUID::from_u128(0x961cc777_2547_4f9d_8174_7d86181b8a7a);
const FAST: GUID = GUID::from_u128(0xded574b5_45a0_4f42_8737_46345c09c238);

impl Power {
  pub fn name(self) -> &'static str {
    match self {
      Power::Saver => "Power saver",
      Power::Balanced => "Balanced",
      Power::Fast => "Best performance",
    }
  }

  pub fn next(self) -> Power {
    match self {
      Power::Saver => Power::Balanced,
      Power::Balanced => Power::Fast,
      Power::Fast => Power::Saver,
    }
  }

  fn guid(self) -> GUID {
    match self {
      Power::Saver => SAVER,
      Power::Balanced => GUID::zeroed(),
      Power::Fast => FAST,
    }
  }

  fn from(g: GUID) -> Power {
    match g {
      SAVER => Power::Saver,
      FAST => Power::Fast,
      _ => Power::Balanced,
    }
  }
}

type GetScheme = unsafe extern "system" fn(*mut GUID) -> u32;
type SetScheme = unsafe extern "system" fn(GUID) -> u32;

fn power_call(name: windows::core::PCSTR) -> Option<unsafe extern "system" fn() -> isize> {
  unsafe { GetProcAddress(LoadLibraryW(w!("powrprof.dll")).ok()?, name) }
}

fn power() -> Option<Power> {
  let f: GetScheme = unsafe { std::mem::transmute(power_call(windows::core::s!("PowerGetEffectiveOverlayScheme"))?) };
  let mut g = GUID::zeroed();
  (unsafe { f(&mut g) } == 0).then(|| Power::from(g))
}

fn set_power(p: Power) -> bool {
  let Some(f) = power_call(windows::core::s!("PowerSetActiveOverlayScheme")) else { return false };
  let f: SetScheme = unsafe { std::mem::transmute(f) };
  unsafe { f(p.guid()) == 0 }
}

struct Outside {
  screens: Vec<(PHYSICAL_MONITOR, u32, u32, String, f32)>,
}

impl Outside {
  fn find() -> Outside {
    unsafe extern "system" fn each(m: HMONITOR, _: HDC, _: *mut RECT, out: LPARAM) -> BOOL {
      (*(out.0 as *mut Vec<HMONITOR>)).push(m);
      true.into()
    }
    let mut found: Vec<HMONITOR> = vec![];
    let mut screens = vec![];
    unsafe {
      let _ = EnumDisplayMonitors(None, None, Some(each), LPARAM(&mut found as *mut _ as isize));
      for m in found {
        let mut n = 0;
        if GetNumberOfPhysicalMonitorsFromHMONITOR(m, &mut n).is_err() || n == 0 {
          continue;
        }
        let mut list = vec![PHYSICAL_MONITOR::default(); n as usize];
        if GetPhysicalMonitorsFromHMONITOR(m, &mut list).is_err() {
          continue;
        }
        for p in list {
          let (mut low, mut now, mut high) = (0, 0, 0);
          if GetMonitorBrightness(p.hPhysicalMonitor, &mut low, &mut now, &mut high) != 0 && high > low {
            let name = p.szPhysicalMonitorDescription;
            let name = super::text(&name);
            let name = if name.is_empty() || name.starts_with("Generic") { "Screen".to_string() } else { name };
            screens.push((p, low, high, name, (now - low) as f32 / (high - low) as f32));
          } else {
            let _ = DestroyPhysicalMonitors(&[p]);
          }
        }
      }
    }
    Outside { screens }
  }
}

impl Drop for Outside {
  fn drop(&mut self) {
    for (p, ..) in &self.screens {
      let _ = unsafe { DestroyPhysicalMonitors(&[*p]) };
    }
  }
}

mod built_in {
  use super::*;
  use windows::core::BSTR;
  use windows::Win32::System::Variant::VARIANT;
  use windows::Win32::System::Com::{CoCreateInstance, CoSetProxyBlanket, CLSCTX_INPROC_SERVER, EOAC_NONE, RPC_C_AUTHN_LEVEL_CALL, RPC_C_IMP_LEVEL_IMPERSONATE};
  use windows::Win32::System::Rpc::{RPC_C_AUTHN_WINNT, RPC_C_AUTHZ_NONE};
  use windows::Win32::System::Wmi::*;

  fn wmi() -> windows::core::Result<IWbemServices> {
    unsafe {
      let l: IWbemLocator = CoCreateInstance(&WbemLocator, None, CLSCTX_INPROC_SERVER)?;
      let s = l.ConnectServer(&BSTR::from("ROOT\\WMI"), &BSTR::new(), &BSTR::new(), &BSTR::new(), 0, &BSTR::new(), None)?;
      CoSetProxyBlanket(&s, RPC_C_AUTHN_WINNT, RPC_C_AUTHZ_NONE, None, RPC_C_AUTHN_LEVEL_CALL, RPC_C_IMP_LEVEL_IMPERSONATE, None, EOAC_NONE)?;
      Ok(s)
    }
  }

  fn first(s: &IWbemServices, query: &str) -> Option<IWbemClassObject> {
    unsafe {
      let list = s.ExecQuery(&BSTR::from("WQL"), &BSTR::from(query), WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY, None).ok()?;
      let mut row = [None];
      let mut n = 0;
      let _ = list.Next(3000, &mut row, &mut n);
      row[0].take()
    }
  }

  fn value(o: &IWbemClassObject, name: windows::core::PCWSTR) -> Option<VARIANT> {
    let mut v = VARIANT::default();
    unsafe { o.Get(name, 0, &mut v, None, None).ok()? };
    Some(v)
  }

  pub fn read() -> Option<f32> {
    let o = first(&wmi().ok()?, "SELECT CurrentBrightness FROM WmiMonitorBrightness WHERE Active=TRUE")?;
    let v = value(&o, w!("CurrentBrightness"))?;
    i32::try_from(&v).ok().map(|n| n as f32 / 100.0)
  }

  pub fn set(level: f32) -> Option<()> {
    unsafe {
      let s = wmi().ok()?;
      let o = first(&s, "SELECT __PATH FROM WmiMonitorBrightnessMethods WHERE Active=TRUE")?;
      let path = BSTR::try_from(&value(&o, w!("__PATH"))?).ok()?;
      let mut class = None;
      s.GetObject(&BSTR::from("WmiMonitorBrightnessMethods"), WBEM_FLAG_RETURN_WBEM_COMPLETE, None, Some(&mut class), None).ok()?;
      let mut takes = None;
      class?.GetMethod(w!("WmiSetBrightness"), 0, &mut takes, std::ptr::null_mut()).ok()?;
      let args = takes?.SpawnInstance(0).ok()?;
      args.Put(w!("Timeout"), 0, &VARIANT::from(0i32), 0).ok()?;
      args.Put(w!("Brightness"), 0, &VARIANT::from((level.clamp(0.0, 1.0) * 100.0).round() as i32), 0).ok()?;
      s.ExecMethod(&path, &BSTR::from("WmiSetBrightness"), WBEM_FLAG_RETURN_WBEM_COMPLETE, None, &args, None, None).ok()
    }
  }
}

fn latest(rx: &Receiver<Ask>, first: Ask) -> Vec<Ask> {
  let mut out: Vec<Ask> = vec![first];
  while let Ok(a) = rx.try_recv() {
    if let (Ask::Set(i, _), Some(Ask::Set(j, _))) = (&a, out.last()) {
      if i == j {
        out.pop();
      }
    }
    out.push(a);
  }
  out
}

pub fn start(tell: impl Fn(Light) + Send + 'static) -> Sender<Ask> {
  let (tx, rx) = channel();
  super::worker("light", move || {
    let mut outside: Option<Outside> = None;
    let mut inside: Option<f32> = None;
    while let Ok(first) = rx.recv() {
      for ask in latest(&rx, first) {
        match ask {
          Ask::Refresh => {
            inside = built_in::read();
            outside = Some(Outside::find());
          }
          Ask::Set(i, v) => {
            let v = v.clamp(0.0, 1.0);
            let at = i.checked_sub(inside.is_some() as usize);
            match (at, &mut outside) {
              (None, _) => {
                if built_in::set(v).is_some() {
                  inside = Some(v);
                }
              }
              (Some(i), Some(o)) => {
                if let Some(s) = o.screens.get_mut(i) {
                  if unsafe { SetMonitorBrightness(s.0.hPhysicalMonitor, s.1 + ((s.2 - s.1) as f32 * v).round() as u32) } != 0 {
                    s.4 = v;
                  }
                }
              }
              _ => {}
            }
          }
          Ask::Power => {
            if let Some(p) = power() {
              set_power(p.next());
            }
          }
        }
      }
      let mut screens: Vec<(String, f32)> = inside.map(|v| ("Built-in screen".to_string(), v)).into_iter().collect();
      screens.extend(outside.iter().flat_map(|o| o.screens.iter().map(|s| (s.3.clone(), s.4))));
      tell(Light { screens, power: power() });
    }
  });
  tx
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn power_modes_go_round() {
    let p = Power::Saver;
    assert_eq!([p.next(), p.next().next(), p.next().next().next()], [Power::Balanced, Power::Fast, Power::Saver]);
    for p in [Power::Saver, Power::Balanced, Power::Fast] {
      assert_eq!(Power::from(p.guid()), p);
    }
  }

  #[test]
  fn only_the_last_of_many_drags_is_applied() {
    let (tx, rx) = channel();
    for v in [0.1, 0.2, 0.9] {
      let _ = tx.send(Ask::Set(0, v));
    }
    let _ = tx.send(Ask::Power);
    let first = rx.recv().unwrap();
    let list = latest(&rx, first);
    assert!(matches!(list[..], [Ask::Set(0, v), Ask::Power] if v == 0.9));
  }

  #[test]
  fn reading_never_panics() {
    crate::sys::com_worker();
    let _ = built_in::read();
    let _ = power();
  }
}
