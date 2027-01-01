
use super::stats::Stats;

const BATTERY_LOW: f32 = 20.0;
const TEMP_HIGH: f32 = 85.0;
const DISK_FULL: f32 = 90.0;
const MEMORY_HIGH: f32 = 90.0;

#[derive(Debug, Clone, Default)]
pub struct Warning {
  pub kind: String,
  pub message: String,
  pub detail: Option<String>,
}

fn warning(kind: &str, message: impl Into<String>, detail: Option<String>) -> Warning {
  Warning {
    kind: kind.to_string(),
    message: message.into(),
    detail,
  }
}

fn app_label(key: &str) -> String {
  let last = key.rsplit('#').next().unwrap_or(key);
  let last = last.strip_suffix(".exe").unwrap_or(last);
  last.split('_').next().unwrap_or(last).to_string()
}

pub fn apps_in_use(capability: &str) -> Vec<String> {
  use winreg::enums::HKEY_CURRENT_USER;
  use winreg::RegKey;
  let base = format!(
    r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\{capability}"
  );
  let Ok(root) = RegKey::predef(HKEY_CURRENT_USER).open_subkey(&base) else {
    return Vec::new();
  };
  let mut out = Vec::new();
  let mut scan = |parent: &RegKey| {
    for name in parent.enum_keys().flatten() {
      if name == "NonPackaged" {
        continue;
      }
      let Ok(app) = parent.open_subkey(&name) else {
        continue;
      };
      let start: u64 = app.get_value("LastUsedTimeStart").unwrap_or(0);
      let stop: u64 = app.get_value("LastUsedTimeStop").unwrap_or(1);
      if start != 0 && stop == 0 {
        out.push(app_label(&name));
      }
    }
  };
  scan(&root);
  if let Ok(non_packaged) = root.open_subkey("NonPackaged") {
    scan(&non_packaged);
  }
  out.sort();
  out.dedup();
  out
}

#[cfg(not(windows))]
pub fn apps_in_use(_capability: &str) -> Vec<String> {
  Vec::new()
}

pub fn evaluate(stats: &Stats, mic: &[String], camera: &[String]) -> Vec<Warning> {
  let mut out = Vec::new();
  if !mic.is_empty() {
    out.push(warning("mic", "Microphone in use", Some(mic.join(", "))));
  }
  if !camera.is_empty() {
    out.push(warning("camera", "Camera in use", Some(camera.join(", "))));
  }
  if let Some(b) = &stats.battery {
    if b.percent < BATTERY_LOW && !b.charging {
      out.push(warning(
        "battery",
        format!("Battery low ({:.0}%)", b.percent),
        None,
      ));
    }
  }
  let hottest_gpu = stats
    .gpus
    .iter()
    .filter_map(|g| g.temp.map(|t| (t, g.name.as_str())))
    .max_by(|a, b| a.0.total_cmp(&b.0));
  if let Some((t, name)) = hottest_gpu.filter(|(t, _)| *t >= TEMP_HIGH) {
    out.push(warning(
      "temp",
      format!("GPU at {t:.0} C"),
      Some(name.to_string()),
    ));
  } else if let Some(t) = stats.cpu_temp.filter(|t| *t >= TEMP_HIGH) {
    out.push(warning("temp", format!("CPU at {t:.0} C"), None));
  }
  for d in &stats.disks {
    if d.total > 0 && d.used as f64 / d.total as f64 * 100.0 >= f64::from(DISK_FULL) {
      out.push(warning(
        "disk",
        format!("Disk {} almost full", d.name),
        Some(format!("{:.0}% used", d.used as f64 / d.total as f64 * 100.0)),
      ));
    }
  }
  if stats.ram >= MEMORY_HIGH {
    out.push(warning(
      "memory",
      format!("Memory at {:.0}%", stats.ram),
      None,
    ));
  }
  out
}

#[cfg(test)]
mod tests {
  use super::super::stats::{Battery, Card, Disk};
  use super::*;

  fn kinds(w: &[Warning]) -> Vec<&str> {
    w.iter().map(|w| w.kind.as_str()).collect()
  }

  #[test]
  fn quiet_system_has_no_warnings() {
    assert!(evaluate(&Stats::default(), &[], &[]).is_empty());
  }

  #[test]
  fn mic_and_camera_carry_app_names() {
    let w = evaluate(
      &Stats::default(),
      &["Zoom".into(), "Teams".into()],
      &["Zoom".into()],
    );
    assert_eq!(kinds(&w), ["mic", "camera"]);
    assert_eq!(w[0].detail.as_deref(), Some("Zoom, Teams"));
  }

  #[test]
  fn battery_needs_low_and_discharging() {
    let mut s = Stats::default();
    s.battery = Some(Battery { percent: 19.0, charging: false });
    assert_eq!(kinds(&evaluate(&s, &[], &[])), ["battery"]);
    s.battery = Some(Battery { percent: 19.0, charging: true });
    assert!(evaluate(&s, &[], &[]).is_empty());
    s.battery = Some(Battery { percent: 20.0, charging: false });
    assert!(evaluate(&s, &[], &[]).is_empty());
  }

  #[test]
  fn temp_from_gpu_or_cpu() {
    let mut s = Stats::default();
    s.gpus = vec![Card { temp: Some(85.0), ..Default::default() }];
    assert_eq!(kinds(&evaluate(&s, &[], &[])), ["temp"]);
    s.gpus[0].temp = Some(84.9);
    assert!(evaluate(&s, &[], &[]).is_empty());
    s.cpu_temp = Some(90.0);
    assert_eq!(kinds(&evaluate(&s, &[], &[])), ["temp"]);
  }

  #[test]
  fn disk_and_memory_thresholds() {
    let mut s = Stats::default();
    s.disks = vec![
      Disk { name: "C:".into(), mount: "C:\\".into(), used: 90, total: 100 },
      Disk { name: "D:".into(), mount: "D:\\".into(), used: 89, total: 100 },
    ];
    s.ram = 90.0;
    let w = evaluate(&s, &[], &[]);
    assert_eq!(kinds(&w), ["disk", "memory"]);
    assert_eq!(w[0].message, "Disk C: almost full");
  }

  #[test]
  fn labels_registry_app_keys() {
    assert_eq!(app_label(r"C:#Program Files#Zoom#bin#Zoom.exe"), "Zoom");
    assert_eq!(
      app_label("Microsoft.WindowsCamera_8wekyb3d8bbwe"),
      "Microsoft.WindowsCamera"
    );
  }
}
