use crate::sys::worker;
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::time::{Duration, Instant};
use windows::core::{GUID, HSTRING, PCWSTR, PWSTR};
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
  pub joining: String,
  pub refused: String,
  pub speed: u32,
  pub address: String,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Lock {
  #[default]
  Open,
  Owe,
  Wpa,
  Wpa2,
  Wpa3,
  Work,
  Old,
}

impl Lock {
  fn of(secure: bool, how: DOT11_AUTH_ALGORITHM) -> Lock {
    match how {
      DOT11_AUTH_ALGO_OWE => Lock::Owe,
      _ if !secure => Lock::Open,
      DOT11_AUTH_ALGO_WPA_PSK => Lock::Wpa,
      DOT11_AUTH_ALGO_RSNA_PSK => Lock::Wpa2,
      DOT11_AUTH_ALGO_WPA3_SAE => Lock::Wpa3,
      DOT11_AUTH_ALGO_80211_OPEN | DOT11_AUTH_ALGO_80211_SHARED_KEY => Lock::Old,
      _ => Lock::Work,
    }
  }

  pub fn name(self) -> &'static str {
    match self {
      Lock::Open => "None",
      Lock::Owe => "Enhanced Open",
      Lock::Wpa => "WPA Personal",
      Lock::Wpa2 => "WPA2 Personal",
      Lock::Wpa3 => "WPA3 Personal",
      Lock::Work => "Work or school",
      Lock::Old => "WEP",
    }
  }

  pub fn password(self) -> bool {
    matches!(self, Lock::Wpa | Lock::Wpa2 | Lock::Wpa3)
  }

  pub fn free(self) -> bool {
    matches!(self, Lock::Open | Lock::Owe)
  }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Wifi {
  pub ssid: String,
  pub signal: u32,
  pub lock: Lock,
  pub known: bool,
  pub current: bool,
  pub bands: String,
}

const PATIENCE: Duration = Duration::from_secs(25);

struct Trying {
  ssid: String,
  until: Instant,
  wrote: Option<(Lock, String)>,
  before: Option<String>,
}

fn ended(trying: Option<&Trying>, ssid: &str, reason: u32) -> Option<bool> {
  trying.filter(|t| t.ssid == ssid && ![WLAN_REASON_CODE_USER_CANCELLED, WLAN_REASON_CODE_MSMSEC_CANCELLED].contains(&reason)).map(|_| reason == WLAN_REASON_CODE_SUCCESS)
}

fn band(khz: u32) -> &'static str {
  match khz {
    0..3_000_000 => "2.4 GHz",
    3_000_000..5_925_000 => "5 GHz",
    _ => "6 GHz",
  }
}

pub enum Ask {
  Refresh,
  Tried(String, u32),
  Late,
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
  let over = [wlan_notification_acm_connection_complete.0 as u32, wlan_notification_acm_connection_attempt_fail.0 as u32];
  let whole = std::mem::offset_of!(WLAN_CONNECTION_NOTIFICATION_DATA, strProfileXml);
  let about = what.as_ref().filter(|w| w.NotificationSource == WLAN_NOTIFICATION_SOURCE_ACM && over.contains(&w.NotificationCode) && w.dwDataSize as usize >= whole);
  if let Some(d) = about.map(|w| w.pData as *const WLAN_CONNECTION_NOTIFICATION_DATA).filter(|d| !d.is_null()) {
    let (name, id, why) = (&raw const (*d).strProfileName, &raw const (*d).dot11Ssid, &raw const (*d).wlanReasonCode);
    let name = crate::sys::text(&name.read_unaligned());
    let _ = to.send(Ask::Tried(if name.is_empty() { ssid(&id.read_unaligned()) } else { name }, why.read_unaligned()));
  }
  let _ = to.send(Ask::Refresh);
}

fn ssid(s: &DOT11_SSID) -> String {
  String::from_utf8_lossy(&s.ucSSID[..(s.uSSIDLength as usize).min(32)]).into_owned()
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
        let ssid = ssid(&n.dot11Ssid);
        if ssid.is_empty() {
          continue;
        }
        let w = Wifi { ssid, signal: n.wlanSignalQuality, lock: Lock::of(n.bSecurityEnabled.as_bool(), n.dot11DefaultAuthAlgorithm), bands: String::new(), known: n.dwFlags & WLAN_AVAILABLE_NETWORK_HAS_PROFILE != 0, current: n.dwFlags & WLAN_AVAILABLE_NETWORK_CONNECTED != 0 };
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

  fn bands(&self, all: &mut [Wifi]) {
    let Some(card) = self.card else { return };
    let mut found: Vec<(String, &str)> = vec![];
    unsafe {
      let mut list = std::ptr::null_mut();
      if WlanGetNetworkBssList(self.h, &card, None, dot11_BSS_type_any, false, None, &mut list) != ERROR_SUCCESS.0 || list.is_null() {
        return;
      }
      found.extend(std::slice::from_raw_parts((*list).wlanBssEntries.as_ptr(), (*list).dwNumberOfItems as usize).iter().map(|b| (ssid(&b.dot11Ssid), band(b.ulChCenterFrequency))));
      WlanFreeMemory(list as _);
    }
    found.sort();
    found.dedup();
    for w in all {
      w.bands = found.iter().filter(|f| f.0 == w.ssid).map(|f| f.1).collect::<Vec<_>>().join(", ");
    }
  }

  fn speed(&self) -> u32 {
    let Some(card) = self.card else { return 0 };
    let (mut n, mut data) = (0, std::ptr::null_mut());
    unsafe {
      if WlanQueryInterface(self.h, &card, wlan_intf_opcode_current_connection, None, &mut n, &mut data, None) != ERROR_SUCCESS.0 || data.is_null() {
        return 0;
      }
      let speed = if n as usize >= size_of::<WLAN_CONNECTION_ATTRIBUTES>() { (*(data as *const WLAN_CONNECTION_ATTRIBUTES)).wlanAssociationAttributes.ulRxRate / 1000 } else { 0 };
      WlanFreeMemory(data);
      speed
    }
  }

  fn address(&self) -> String {
    use windows::Networking::{Connectivity::NetworkInformation, HostNameType};
    let find = || -> windows::core::Result<String> {
      for h in NetworkInformation::GetHostNames()? {
        if h.Type()? == HostNameType::Ipv4 && h.IPInformation().and_then(|i| i.NetworkAdapter()?.NetworkAdapterId()).is_ok_and(|id| Some(id) == self.card) {
          return Ok(h.CanonicalName()?.to_string());
        }
      }
      Ok(String::new())
    };
    find().unwrap_or_default()
  }

  fn saved(&self, ssid: &str) -> Option<String> {
    let mut xml = PWSTR::null();
    unsafe {
      if WlanGetProfile(self.h, &self.card?, &HSTRING::from(ssid), None, &mut xml, None, None) != ERROR_SUCCESS.0 || xml.is_null() {
        return None;
      }
      let text = xml.to_string().ok();
      WlanFreeMemory(xml.0 as _);
      text
    }
  }

  fn save(&self, xml: &str) -> bool {
    let mut why = 0;
    self.card.is_some_and(|c| unsafe { WlanSetProfile(self.h, &c, 0, &HSTRING::from(xml), PCWSTR::null(), true, None, &mut why) } == ERROR_SUCCESS.0)
  }

  fn join(&self, ssid: &str, key: &str) -> Result<Trying, String> {
    let card = self.card.ok_or("No Wi-Fi adapter")?;
    let lock = self.networks().iter().find(|n| n.ssid == ssid).map(|n| n.lock);
    let before = self.saved(ssid);
    let wrote = match lock {
      _ if !key.is_empty() => Some((lock.filter(|l| l.password()).unwrap_or(Lock::Wpa2), key.to_string())),
      Some(l) if l.free() && before.is_none() => Some((l, String::new())),
      _ => None,
    };
    if wrote.as_ref().is_some_and(|(l, k)| !self.save(&profile(ssid, k, *l, false))) {
      return Err(if key.is_empty() { format!("Could not join {ssid}") } else { "Windows did not accept that password".into() });
    }
    let t = Trying { ssid: ssid.into(), until: Instant::now() + PATIENCE, wrote, before };
    let name = HSTRING::from(ssid);
    let p = WLAN_CONNECTION_PARAMETERS { wlanConnectionMode: wlan_connection_mode_profile, strProfile: PCWSTR(name.as_ptr()), dot11BssType: dot11_BSS_type_infrastructure, ..Default::default() };
    if unsafe { WlanConnect(self.h, &card, &p, None) } == ERROR_SUCCESS.0 {
      return Ok(t);
    }
    self.undo(&t);
    Err(format!("Could not join {ssid}"))
  }

  fn keep(&self, t: &Trying) {
    if let Some((lock, key)) = t.wrote.as_ref().filter(|w| !w.1.is_empty()) {
      self.save(&profile(&t.ssid, key, *lock, true));
    }
  }

  fn undo(&self, t: &Trying) {
    if t.wrote.is_some() && !t.before.as_ref().is_some_and(|xml| self.save(xml)) {
      self.forget(&t.ssid);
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

fn profile(ssid: &str, key: &str, lock: Lock, auto: bool) -> String {
  let (n, k) = (xml(ssid), xml(key));
  let (auth, cipher) = match lock {
    Lock::Owe => ("OWE", "AES"),
    Lock::Wpa => ("WPAPSK", "TKIP"),
    Lock::Wpa3 => ("WPA3SAE", "AES"),
    _ if key.is_empty() => ("open", "none"),
    _ => ("WPA2PSK", "AES"),
  };
  let secret = if key.is_empty() { String::new() } else { format!("<sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>{k}</keyMaterial></sharedKey>") };
  let how = if auto { "auto" } else { "manual" };
  format!(
    "<?xml version=\"1.0\"?><WLANProfile xmlns=\"http://www.microsoft.com/networking/WLAN/profile/v1\"><name>{n}</name><SSIDConfig><SSID><name>{n}</name></SSID></SSIDConfig><connectionType>ESS</connectionType><connectionMode>{how}</connectionMode><MSM><security><authEncryption><authentication>{auth}</authentication><encryption>{cipher}</encryption><useOneX>false</useOneX></authEncryption>{secret}</security></MSM></WLANProfile>"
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
    let (mut full, mut last, mut trying, mut refused) = (false, None, None::<Trying>, String::new());
    let _ = back.send(Ask::Refresh);
    loop {
      let next = match &trying {
        Some(t) => rx.recv_timeout(t.until.saturating_duration_since(Instant::now())),
        None => rx.recv().map_err(|_| RecvTimeoutError::Disconnected),
      };
      let ask = match next {
        Ok(a) => a,
        Err(RecvTimeoutError::Timeout) => Ask::Late,
        Err(RecvTimeoutError::Disconnected) => break,
      };
      let mut failed = String::new();
      match ask {
        Ask::Refresh => {
          std::thread::sleep(Duration::from_millis(120));
        }
        Ask::Full(on) => {
          full = on;
          refused.clear();
          if let Some(w) = wlan.as_ref().filter(|_| on) {
            w.scan();
          }
        }
        Ask::Wifi => (last, failed) = (None, flip(RadioKind::WiFi).err().unwrap_or_default()),
        Ask::Bluetooth => (last, failed) = (None, flip(RadioKind::Bluetooth).err().unwrap_or_default()),
        Ask::Tried(..) | Ask::Late => {
          let fine = match &ask {
            Ask::Tried(s, why) => ended(trying.as_ref(), s, *why),
            _ => Some(wlan.as_ref().is_some_and(|w| w.networks().iter().any(|n| n.current && trying.as_ref().is_some_and(|t| t.ssid == n.ssid)))),
          };
          let (Some(fine), Some(w)) = (fine, &wlan) else { continue };
          let Some(t) = trying.take() else { continue };
          if fine {
            w.keep(&t);
          } else {
            w.undo(&t);
            failed = format!("Could not join {}", t.ssid);
            refused = t.ssid;
          }
        }
        Ask::Join(s, k) => {
          refused.clear();
          if let (Some(t), Some(w)) = (trying.take(), &wlan) {
            w.undo(&t);
          }
          match wlan.as_ref().map_or(Err("No Wi-Fi adapter".into()), |w| w.join(&s, &k)) {
            Ok(t) => trying = Some(t),
            Err(e) => (failed, refused) = (e, s),
          }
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
      let mut networks = wlan.as_ref().map(|w| w.networks()).unwrap_or_default();
      let current = networks.iter().find(|n| n.current).cloned();
      let (online, wired) = connection();
      let here = wlan.as_ref().filter(|_| full && current.is_some());
      if let Some(w) = wlan.as_ref().filter(|_| full) {
        w.bands(&mut networks);
      }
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
        joining: trying.as_ref().map(|t| t.ssid.clone()).unwrap_or_default(),
        refused: refused.clone(),
        speed: here.map_or(0, |w| w.speed()),
        address: here.map_or(String::new(), |w| w.address()),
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
    let p = profile("A&B <x>", "p\"q'", Lock::Wpa2, false);
    assert!(p.contains("<name>A&amp;B &lt;x&gt;</name>") && p.contains("<keyMaterial>p&quot;q&apos;</keyMaterial>") && p.contains("<connectionMode>manual</connectionMode>"));
    assert!(profile("Home", "12345678", Lock::Wpa3, true).contains("<authentication>WPA3SAE</authentication><encryption>AES</encryption>"));
    let p = profile("Cafe", "", Lock::Open, false);
    assert!(p.contains("<authentication>open</authentication><encryption>none</encryption>") && !p.contains("sharedKey"));
  }

  #[test]
  fn only_the_real_end_of_an_attempt_counts() {
    let t = Trying { ssid: "Home".into(), until: Instant::now(), wrote: None, before: None };
    assert_eq!(ended(Some(&t), "Home", WLAN_REASON_CODE_SUCCESS), Some(true));
    assert_eq!(ended(Some(&t), "Home", WLAN_REASON_CODE_NETWORK_NOT_AVAILABLE), Some(false));
    assert_eq!(ended(Some(&t), "Home", WLAN_REASON_CODE_MSMSEC_PSK_MISMATCH_SUSPECTED), Some(false));
    assert_eq!(ended(Some(&t), "Home", WLAN_REASON_CODE_USER_CANCELLED), None);
    assert_eq!(ended(Some(&t), "Cafe", WLAN_REASON_CODE_NETWORK_NOT_AVAILABLE), None);
    assert_eq!(ended(None, "Home", WLAN_REASON_CODE_SUCCESS), None);
  }

  #[test]
  fn a_network_says_how_it_is_locked() {
    assert_eq!(Lock::of(true, DOT11_AUTH_ALGO_RSNA_PSK), Lock::Wpa2);
    assert_eq!(Lock::of(true, DOT11_AUTH_ALGO_RSNA), Lock::Work);
    assert!(Lock::of(false, DOT11_AUTH_ALGO_80211_OPEN).free() && !Lock::of(true, DOT11_AUTH_ALGO_80211_OPEN).free());
    assert_eq!([2_437_000, 5_180_000, 6_115_000].map(band), ["2.4 GHz", "5 GHz", "6 GHz"]);
  }

  #[test]
  #[ignore]
  fn look_at_this_computer() {
    crate::sys::com_worker();
    let w = Wlan::open(&channel().0).unwrap();
    let mut all = w.networks();
    w.bands(&mut all);
    for n in &all {
      println!("{} characters, {:?}, {}%, {}, known {} current {} saved {}", n.ssid.chars().count(), n.lock, n.signal, n.bands, n.known, n.current, w.saved(&n.ssid).is_some());
    }
    println!("speed {}, has an address {}", w.speed(), !w.address().is_empty());
  }
}
