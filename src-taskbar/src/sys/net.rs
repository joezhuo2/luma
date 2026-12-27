use crate::sys::worker;
use std::sync::mpsc::{channel, Sender};
use std::time::Duration;
use windows::core::{GUID, HSTRING, PCWSTR};
use windows::Devices::Bluetooth::BluetoothDevice;
use windows::Devices::Enumeration::DeviceInformation;
use windows::Devices::Radios::{Radio, RadioKind, RadioState};
use windows::Win32::Foundation::{ERROR_SUCCESS, HANDLE};
use windows::Win32::NetworkManagement::WiFi::*;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Net {
  pub wifi: Option<bool>,
  pub bluetooth: Option<bool>,
  pub online: bool,
  pub wired: bool,
  pub ssid: String,
  pub signal: u32,
  pub networks: Vec<Wifi>,
  pub devices: Vec<String>,
  pub failed: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Wifi {
  pub ssid: String,
  pub signal: u32,
  pub secure: bool,
  pub known: bool,
  pub current: bool,
}

pub enum Ask {
  Refresh,
  Tried(String, bool),
  Full(bool),
  Wifi,
  Bluetooth,
  Join(String, String),
  Leave,
  Forget(String),
}

struct Wlan {
  h: HANDLE,
  card: Option<GUID>,
}

unsafe extern "system" fn changed(what: *mut L2_NOTIFICATION_DATA, to: *mut core::ffi::c_void) {
  if to.is_null() {
    return;
  }
  let to = &*(to as *const Sender<Ask>);
  let ended = what.as_ref().filter(|w| w.NotificationCode == wlan_notification_acm_connection_complete.0 as u32 && w.dwDataSize as usize >= size_of::<WLAN_CONNECTION_NOTIFICATION_DATA>());
  if let Some(d) = ended.and_then(|w| (w.pData as *const WLAN_CONNECTION_NOTIFICATION_DATA).as_ref()) {
    let _ = to.send(Ask::Tried(crate::sys::text(&d.strProfileName), d.wlanReasonCode == 0));
  }
  let _ = to.send(Ask::Refresh);
}

impl Wlan {
  fn open(tx: &Sender<Ask>) -> Option<Wlan> {
    unsafe {
      let (mut v, mut h) = (0, HANDLE::default());
      if WlanOpenHandle(2, None, &mut v, &mut h) != ERROR_SUCCESS.0 {
        return None;
      }
      let ear = Box::into_raw(Box::new(tx.clone()));
      WlanRegisterNotification(h, WLAN_NOTIFICATION_SOURCES(WLAN_NOTIFICATION_SOURCE_ACM.0), true, Some(changed), Some(ear as _), None, None);
      let mut list = std::ptr::null_mut();
      let card = (WlanEnumInterfaces(h, None, &mut list) == ERROR_SUCCESS.0 && !list.is_null()).then(|| {
        let g = ((*list).dwNumberOfItems > 0).then(|| (*list).InterfaceInfo[0].InterfaceGuid);
        WlanFreeMemory(list as _);
        g
      });
      Some(Wlan { h, card: card.flatten() })
    }
  }

  fn networks(&self) -> Vec<Wifi> {
    let Some(card) = self.card else { return vec![] };
    let mut out: Vec<Wifi> = vec![];
    unsafe {
      let mut list = std::ptr::null_mut();
      if WlanGetAvailableNetworkList(self.h, &card, 0, None, &mut list) != ERROR_SUCCESS.0 || list.is_null() {
        return out;
      }
      let all = std::slice::from_raw_parts((*list).Network.as_ptr(), (*list).dwNumberOfItems as usize);
      for n in all {
        let ssid = String::from_utf8_lossy(&n.dot11Ssid.ucSSID[..(n.dot11Ssid.uSSIDLength as usize).min(32)]).into_owned();
        if ssid.is_empty() {
          continue;
        }
        let w = Wifi { ssid, signal: n.wlanSignalQuality, secure: n.bSecurityEnabled.as_bool(), known: n.dwFlags & WLAN_AVAILABLE_NETWORK_HAS_PROFILE != 0, current: n.dwFlags & WLAN_AVAILABLE_NETWORK_CONNECTED != 0 };
        match out.iter_mut().find(|o| o.ssid == w.ssid) {
          Some(o) => {
            o.signal = o.signal.max(w.signal);
            o.known |= w.known;
            o.current |= w.current;
          }
          None => out.push(w),
        }
      }
      WlanFreeMemory(list as _);
    }
    out.sort_by_key(|w| (!w.current, std::cmp::Reverse(w.signal)));
    out
  }

  fn scan(&self) {
    if let Some(c) = self.card {
      unsafe { WlanScan(self.h, &c, None, None, None) };
    }
  }

  fn join(&self, ssid: &str, key: &str) -> Result<(), String> {
    let card = self.card.ok_or("No Wi-Fi adapter")?;
    unsafe {
      let open = key.is_empty() && self.networks().iter().any(|n| n.ssid == ssid && !n.secure && !n.known);
      if open || !key.is_empty() {
        let xml = HSTRING::from(profile(ssid, key));
        let mut why = 0;
        let r = WlanSetProfile(self.h, &card, 0, &xml, PCWSTR::null(), true, None, &mut why);
        if r != ERROR_SUCCESS.0 {
          return Err(if open { format!("Could not join {ssid}") } else { "That password was not accepted".into() });
        }
      }
      let name = HSTRING::from(ssid);
      let p = WLAN_CONNECTION_PARAMETERS { wlanConnectionMode: wlan_connection_mode_profile, strProfile: PCWSTR(name.as_ptr()), dot11BssType: dot11_BSS_type_infrastructure, ..Default::default() };
      if WlanConnect(self.h, &card, &p, None) == ERROR_SUCCESS.0 { Ok(()) } else { Err(format!("Could not join {ssid}")) }
    }
  }

  fn leave(&self) {
    if let Some(c) = self.card {
      unsafe { WlanDisconnect(self.h, &c, None) };
    }
  }

  fn forget(&self, ssid: &str) {
    if let Some(c) = self.card {
      unsafe { WlanDeleteProfile(self.h, &c, &HSTRING::from(ssid), None) };
    }
  }
}

fn xml(s: &str) -> String {
  s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;")
}

fn profile(ssid: &str, key: &str) -> String {
  let (n, k) = (xml(ssid), xml(key));
  let (how, lock) = if key.is_empty() {
    ("manual", "<authEncryption><authentication>open</authentication><encryption>none</encryption><useOneX>false</useOneX></authEncryption>".to_string())
  } else {
    ("auto", format!("<authEncryption><authentication>WPA2PSK</authentication><encryption>AES</encryption><useOneX>false</useOneX></authEncryption><sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>{k}</keyMaterial></sharedKey>"))
  };
  format!(
    "<?xml version=\"1.0\"?><WLANProfile xmlns=\"http://www.microsoft.com/networking/WLAN/profile/v1\"><name>{n}</name><SSIDConfig><SSID><name>{n}</name></SSID></SSIDConfig><connectionType>ESS</connectionType><connectionMode>{how}</connectionMode><MSM><security>{lock}</security></MSM></WLANProfile>"
  )
}

fn radio(kind: RadioKind) -> Option<Radio> {
  let all = Radio::GetRadiosAsync().ok()?.join().ok()?;
  all.into_iter().find(|r| r.Kind().is_ok_and(|k| k == kind))
}

fn is_on(r: &Radio) -> bool {
  r.State().is_ok_and(|s| s == RadioState::On)
}

fn flip(kind: RadioKind) -> Result<(), String> {
  let r = radio(kind).ok_or("No such radio")?;
  let to = if is_on(&r) { RadioState::Off } else { RadioState::On };
  let _ = Radio::RequestAccessAsync().and_then(|a| a.join());
  r.SetStateAsync(to).and_then(|a| a.join()).map_err(|e| e.message().to_string()).map(|_| ())
}

fn connected_devices() -> Vec<String> {
  let found = (|| -> windows::core::Result<Vec<String>> {
    let q = BluetoothDevice::GetDeviceSelectorFromConnectionStatus(windows::Devices::Bluetooth::BluetoothConnectionStatus::Connected)?;
    let all = DeviceInformation::FindAllAsyncAqsFilter(&q)?.join()?;
    Ok(all.into_iter().filter_map(|d| d.Name().ok()).map(|n| n.to_string()).filter(|n| !n.is_empty()).collect())
  })();
  found.unwrap_or_default()
}

fn connection() -> (bool, bool) {
  use windows::Networking::Connectivity::{NetworkConnectivityLevel, NetworkInformation};
  let Ok(p) = NetworkInformation::GetInternetConnectionProfile() else { return (false, false) };
  let online = p.GetNetworkConnectivityLevel().is_ok_and(|l| l != NetworkConnectivityLevel::None);
  (online, !p.IsWlanConnectionProfile().unwrap_or(false))
}

pub fn start(tell: impl Fn(Net) + Send + 'static) -> Sender<Ask> {
  let (tx, rx) = channel::<Ask>();
  let back = tx.clone();
  worker("network", move || {
    let wlan = Wlan::open(&back);
    let t = back.clone();
    let _ = windows::Networking::Connectivity::NetworkInformation::NetworkStatusChanged(&windows::Networking::Connectivity::NetworkStatusChangedEventHandler::new(move |_| {
      let _ = t.send(Ask::Refresh);
      Ok(())
    }));
    let (mut full, mut last, mut trying) = (false, None, String::new());
    let _ = back.send(Ask::Refresh);
    while let Ok(ask) = rx.recv() {
      let mut failed = String::new();
      match ask {
        Ask::Refresh => {
          std::thread::sleep(Duration::from_millis(120));
        }
        Ask::Full(on) => {
          full = on;
          if let Some(w) = wlan.as_ref().filter(|_| on) {
            w.scan();
          }
        }
        Ask::Wifi => failed = flip(RadioKind::WiFi).err().unwrap_or_default(),
        Ask::Bluetooth => failed = flip(RadioKind::Bluetooth).err().unwrap_or_default(),
        Ask::Tried(s, fine) => {
          if s.is_empty() || s != trying {
            continue;
          }
          trying.clear();
          if let Some(w) = wlan.as_ref().filter(|_| !fine) {
            w.forget(&s);
            failed = format!("Could not join {s}. Check the key and try again");
          }
        }
        Ask::Join(s, k) => {
          trying = if k.is_empty() { String::new() } else { s.clone() };
          failed = wlan.as_ref().map(|w| w.join(&s, &k)).unwrap_or(Err("No Wi-Fi adapter".into())).err().unwrap_or_default();
        }
        Ask::Leave => {
          if let Some(w) = &wlan {
            w.leave();
          }
        }
        Ask::Forget(s) => {
          if let Some(w) = &wlan {
            w.forget(&s);
          }
        }
      }
      let networks = wlan.as_ref().map(|w| w.networks()).unwrap_or_default();
      let current = networks.iter().find(|n| n.current).cloned();
      let (online, wired) = connection();
      let net = Net {
        wifi: radio(RadioKind::WiFi).map(|r| is_on(&r)),
        bluetooth: radio(RadioKind::Bluetooth).map(|r| is_on(&r)),
        online,
        wired,
        ssid: current.as_ref().map(|c| c.ssid.clone()).unwrap_or_default(),
        signal: current.map(|c| c.signal).unwrap_or(0),
        networks: if full { networks } else { vec![] },
        devices: if full { connected_devices() } else { vec![] },
        failed,
      };
      if last.as_ref() != Some(&net) {
        last = Some(net.clone());
        tell(net);
      }
    }
  });
  tx
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn profiles_escape_names_and_keys() {
    let p = profile("A&B <x>", "p\"q'");
    assert!(p.contains("<name>A&amp;B &lt;x&gt;</name>") && p.contains("<keyMaterial>p&quot;q&apos;</keyMaterial>"));
    let p = profile("Cafe", "");
    assert!(p.contains("<authentication>open</authentication><encryption>none</encryption>") && p.contains("<connectionMode>manual</connectionMode>") && !p.contains("sharedKey"));
  }
}
