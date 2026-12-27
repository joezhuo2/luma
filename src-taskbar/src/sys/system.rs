use super::installed::split;
use super::roots::{Roots, Spot};
use super::startup::expand;
use crate::canvas::{pcw, wide};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use windows::core::{IUnknown, Interface, BSTR};
use windows::Win32::NetworkManagement::WindowsFirewall::*;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL, CLSCTX_INPROC_SERVER, IDispatch};
use windows::Win32::System::Ole::IEnumVARIANT;
use windows::Win32::System::Services::*;
use windows::Win32::System::TaskScheduler::*;
use windows::Win32::System::Variant::VARIANT;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Service {
  pub name: String,
  pub title: String,
  pub exe: String,
  pub kind: u32,
  pub account: String,
}

impl Service {
  pub fn ordinary(&self) -> bool {
    let account = self.account.to_lowercase();
    let built_in = ["", "localsystem", r"nt authority\localservice", r"nt authority\networkservice", r"nt authority\system"].contains(&account.as_str());
    matches!(self.kind & 0xff, 0x10 | 0x20) && built_in && !self.exe.to_lowercase().ends_with("\\svchost.exe")
  }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Task {
  pub path: String,
  pub exes: Vec<String>,
  pub plain: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rule {
  pub name: String,
  pub about: String,
  pub app: String,
  pub service: String,
  pub protocol: i32,
  pub local_ports: String,
  pub remote_ports: String,
  pub local: String,
  pub remote: String,
  pub icmp: String,
  pub direction: i32,
  pub interfaces: String,
  pub on: bool,
  pub group: String,
  pub profiles: i32,
  pub edge: bool,
  pub action: i32,
}

pub fn service(all: &Spot, name: &str) -> Option<Service> {
  let k = all.open(name).ok()?;
  let text = |n: &str| k.get_value::<String, _>(n).unwrap_or_default();
  let image = text("ImagePath");
  let root = std::env::var("SystemRoot").unwrap_or("C:\\Windows".into());
  let image = image.strip_prefix(r"\??\").map(str::to_string).unwrap_or(image);
  let image = if image.to_lowercase().starts_with(r"\systemroot\") { format!("{root}{}", &image[11..]) } else { image };
  Some(Service { name: name.into(), title: text("DisplayName"), exe: split(&image).0, kind: k.get_value("Type").unwrap_or(0), account: text("ObjectName") })
}

pub fn services(all: &Spot) -> Vec<Service> {
  let Ok(k) = all.hive().open_subkey(&all.path) else { return vec![] };
  let names: Vec<String> = k.enum_keys().flatten().collect();
  names.iter().filter_map(|n| service(all, n)).filter(Service::ordinary).collect()
}

fn scheduler() -> windows::core::Result<ITaskService> {
  unsafe {
    let s: ITaskService = CoCreateInstance(&TaskScheduler, None, CLSCTX_ALL)?;
    let none = VARIANT::default();
    s.Connect(&none, &none, &none, &none)?;
    Ok(s)
  }
}

fn read_task(t: &IRegisteredTask) -> windows::core::Result<Task> {
  unsafe {
    let path = t.Path()?.to_string();
    let d = t.Definition()?;
    let (list, mut n, mut logon) = (d.Actions()?, 0, TASK_LOGON_NONE);
    list.Count(&mut n)?;
    d.Principal()?.LogonType(&mut logon)?;
    let mut exes = vec![];
    for i in 1..=n {
      if let Ok(a) = list.get_Item(i)?.cast::<IExecAction>() {
        let mut s = BSTR::new();
        a.Path(&mut s)?;
        exes.push(split(&expand(&s.to_string())).0);
      }
    }
    Ok(Task { path, plain: exes.len() == n as usize && n > 0 && logon != TASK_LOGON_PASSWORD, exes })
  }
}

pub fn tasks(stop: &AtomicBool) -> Vec<Task> {
  let mut out = vec![];
  let _ = (|| -> windows::core::Result<()> {
    unsafe {
      let s = scheduler()?;
      let mut todo = vec![s.GetFolder(&BSTR::from("\\"))?];
      while let Some(f) = todo.pop().filter(|_| !stop.load(Ordering::Relaxed)) {
        if let Ok(l) = f.GetTasks(TASK_ENUM_HIDDEN.0) {
          out.extend((1..=l.Count()?).filter_map(|i| read_task(&l.get_Item(&VARIANT::from(i)).ok()?).ok()));
        }
        if let Ok(l) = f.GetFolders(0) {
          let below = (1..=l.Count()?).filter_map(|i| l.get_Item(&VARIANT::from(i)).ok());
          todo.extend(below.filter(|f| f.Path().is_ok_and(|p| !p.to_string().to_lowercase().starts_with("\\microsoft"))));
        }
      }
    }
    Ok(())
  })();
  out
}

pub fn task(path: &str) -> Option<(Task, String)> {
  unsafe {
    let t = scheduler().ok()?.GetFolder(&BSTR::from("\\")).ok()?.GetTask(&BSTR::from(path.trim_start_matches('\\'))).ok()?;
    Some((read_task(&t).ok()?, t.Xml().ok()?.to_string()))
  }
}

pub fn remove_task(path: &str) -> windows::core::Result<()> {
  unsafe { scheduler()?.GetFolder(&BSTR::from("\\"))?.DeleteTask(&BSTR::from(path.trim_start_matches('\\')), 0) }
}

pub fn restore_task(path: &str, xml: &str) -> windows::core::Result<()> {
  unsafe {
    let none = VARIANT::default();
    scheduler()?.GetFolder(&BSTR::from("\\"))?.RegisterTask(&BSTR::from(path.trim_start_matches('\\')), &BSTR::from(xml), TASK_CREATE.0, &none, &none, TASK_LOGON_NONE, &none).map(|_| ())
  }
}

fn firewall() -> windows::core::Result<INetFwRules> {
  unsafe { CoCreateInstance::<_, INetFwPolicy2>(&NetFwPolicy2, None, CLSCTX_INPROC_SERVER)?.Rules() }
}

fn each_rule(mut run: impl FnMut(&INetFwRule, &INetFwRules) -> bool) -> windows::core::Result<()> {
  unsafe {
    let all = firewall()?;
    let list: IEnumVARIANT = all._NewEnum()?.cast()?;
    loop {
      let mut next = [VARIANT::default()];
      let mut n = 0;
      if list.Next(&mut next, &mut n).is_err() || n == 0 {
        return Ok(());
      }
      let rule = IDispatch::try_from(&next[0]).map(|d| d.into()).and_then(|d: IUnknown| d.cast::<INetFwRule>());
      if rule.is_ok_and(|r| run(&r, &all)) {
        return Ok(());
      }
    }
  }
}

fn read_rule(r: &INetFwRule) -> Rule {
  let s = |v: windows::core::Result<BSTR>| v.map(|b| b.to_string()).unwrap_or_default();
  unsafe {
    Rule {
      name: s(r.Name()), about: s(r.Description()), app: s(r.ApplicationName()), service: s(r.ServiceName()), protocol: r.Protocol().unwrap_or(256), local_ports: s(r.LocalPorts()), remote_ports: s(r.RemotePorts()), local: s(r.LocalAddresses()), remote: s(r.RemoteAddresses()), icmp: s(r.IcmpTypesAndCodes()),
      direction: r.Direction().map(|d| d.0).unwrap_or(1), interfaces: s(r.InterfaceTypes()), on: r.Enabled().is_ok_and(|v| v.as_bool()), group: s(r.Grouping()), profiles: r.Profiles().unwrap_or(0), edge: r.EdgeTraversal().is_ok_and(|v| v.as_bool()), action: r.Action().map(|a| a.0).unwrap_or(0),
    }
  }
}

pub fn rules(stop: &AtomicBool) -> Vec<Rule> {
  let mut out = vec![];
  let _ = each_rule(|r, _| {
    if unsafe { r.ApplicationName() }.is_ok_and(|a| a.len() > 6) {
      out.push(read_rule(r));
    }
    stop.load(Ordering::Relaxed)
  });
  out.retain(|r| !r.app.eq_ignore_ascii_case("system"));
  out
}

pub fn remove_rule(want: &Rule) -> windows::core::Result<()> {
  let alone = BSTR::from(format!("Luna removes {:x}", crate::when::now()));
  let mut done = Err(windows::core::Error::empty());
  each_rule(|r, all| {
    if read_rule(r) != *want {
      return false;
    }
    done = unsafe { r.SetName(&alone).and_then(|_| all.Remove(&alone)).inspect_err(|_| _ = r.SetName(&BSTR::from(want.name.as_str()))) };
    true
  })?;
  done
}

pub fn restore_rule(w: &Rule) -> windows::core::Result<()> {
  unsafe {
    let r: INetFwRule = CoCreateInstance(&NetFwRule, None, CLSCTX_INPROC_SERVER)?;
    let set = |s: &str, f: &dyn Fn(&BSTR) -> windows::core::Result<()>| if s.is_empty() { Ok(()) } else { f(&BSTR::from(s)) };
    set(&w.name, &|v| r.SetName(v))?;
    set(&w.about, &|v| r.SetDescription(v))?;
    set(&w.app, &|v| r.SetApplicationName(v))?;
    set(&w.service, &|v| r.SetServiceName(v))?;
    r.SetProtocol(w.protocol)?;
    if [6, 17].contains(&w.protocol) {
      set(&w.local_ports, &|v| r.SetLocalPorts(v))?;
      set(&w.remote_ports, &|v| r.SetRemotePorts(v))?;
    }
    if [1, 58].contains(&w.protocol) {
      set(&w.icmp, &|v| r.SetIcmpTypesAndCodes(v))?;
    }
    set(&w.local, &|v| r.SetLocalAddresses(v))?;
    set(&w.remote, &|v| r.SetRemoteAddresses(v))?;
    r.SetDirection(NET_FW_RULE_DIRECTION(w.direction))?;
    set(&w.interfaces, &|v| r.SetInterfaceTypes(v))?;
    r.SetEnabled(w.on.into())?;
    set(&w.group, &|v| r.SetGrouping(v))?;
    r.SetProfiles(w.profiles)?;
    if w.direction == 1 {
      r.SetEdgeTraversal(w.edge.into())?;
    }
    r.SetAction(NET_FW_ACTION(w.action))?;
    firewall()?.Add(&r)
  }
}

struct Handle(SC_HANDLE);

impl Drop for Handle {
  fn drop(&mut self) {
    let _ = unsafe { CloseServiceHandle(self.0) };
  }
}

fn manager(access: u32) -> windows::core::Result<Handle> {
  unsafe { OpenSCManagerW(None, None, access) }.map(Handle)
}

pub fn remove_service(name: &str) -> windows::core::Result<()> {
  const DELETE: u32 = 0x10000;
  unsafe {
    let all = manager(SC_MANAGER_CONNECT)?;
    let s = Handle(OpenServiceW(all.0, pcw(&wide(name)), DELETE | SERVICE_STOP | SERVICE_QUERY_STATUS)?);
    let mut now = SERVICE_STATUS::default();
    let _ = ControlService(s.0, SERVICE_CONTROL_STOP, &mut now);
    for _ in 0..100 {
      if QueryServiceStatus(s.0, &mut now).is_err() || now.dwCurrentState == SERVICE_STOPPED {
        break;
      }
      std::thread::sleep(std::time::Duration::from_millis(100));
    }
    if now.dwCurrentState != SERVICE_STOPPED {
      return Err(windows::core::Error::from(windows::Win32::Foundation::ERROR_SERVICE_REQUEST_TIMEOUT));
    }
    DeleteService(s.0)
  }
}

pub fn restore_service(name: &str, image: &str, kind: u32, start: u32, account: &str) -> windows::core::Result<()> {
  unsafe {
    let all = manager(SC_MANAGER_CONNECT | SC_MANAGER_CREATE_SERVICE)?;
    let (name, image, account) = (wide(name), wide(image), wide(if account.is_empty() { "LocalSystem" } else { account }));
    CreateServiceW(all.0, pcw(&name), pcw(&name), SERVICE_QUERY_STATUS, ENUM_SERVICE_TYPE(kind), SERVICE_START_TYPE(start), SERVICE_ERROR_NORMAL, pcw(&image), None, None, None, pcw(&account), None).map(Handle).map(|_| ())
  }
}

#[derive(Default)]
pub struct Facts {
  pub links: Vec<super::installed::Link>,
  pub services: Vec<Service>,
  pub tasks: Vec<Task>,
  pub rules: Vec<Rule>,
}

impl Facts {
  pub fn read(roots: &Roots, stop: &AtomicBool) -> Facts {
    let links = super::installed::links(roots, stop);
    let (tasks, rules) = if roots.live { (tasks(stop), rules(stop)) } else { Default::default() };
    Facts { links, services: services(&roots.services), tasks, rules }
  }
}
