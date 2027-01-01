use std::collections::BTreeMap;

/// Registry variables that describe the account or process that wrote them
/// rather than this session (HKLM holds `USERNAME=SYSTEM`), so the launch-time
/// value is kept.
const KEEP_FROM_PROCESS: &[&str] = &["USERNAME", "PSMODULEPATH", "PROCESSOR_ARCHITECTURE"];

/* ------------------------------------------------------------------ *
 * Environment
 * ------------------------------------------------------------------ */

/// A registry variable: name, value, and whether it is `REG_EXPAND_SZ`.
type RegVar = (String, String, bool);

/// Replaces `%NAME%` with the variable's value. Unknown names stay as written,
/// the same as `cmd.exe`.
fn expand_vars(value: &str, vars: &BTreeMap<String, (String, String)>) -> String {
  let mut out = String::with_capacity(value.len());
  let mut rest = value;
  while let Some(start) = rest.find('%') {
    out.push_str(&rest[..start]);
    let after = &rest[start + 1..];
    match after.find('%') {
      Some(end) if end > 0 => {
        let name = &after[..end];
        match vars.get(&name.to_ascii_uppercase()) {
          Some((_, v)) => {
            out.push_str(v);
            rest = &after[end + 1..];
          }
          None => {
            // Keep the text literally; the closing % may open the next name.
            out.push('%');
            out.push_str(name);
            rest = &after[end..];
          }
        }
      }
      _ => {
        out.push('%');
        rest = after;
      }
    }
  }
  out.push_str(rest);
  out
}

/// The environment a freshly signed-in shell would get: the app's own
/// variables, overlaid with the machine then user registry variables, and
/// PATH rebuilt as machine PATH followed by user PATH. Names are matched
/// case-insensitively, as Windows does.
fn build_env(process: Vec<(String, String)>, machine: Vec<RegVar>, user: Vec<RegVar>) -> Vec<(String, String)> {
  let mut vars: BTreeMap<String, (String, String)> =
    process.into_iter().map(|(k, v)| (k.to_ascii_uppercase(), (k, v))).collect();

  let mut paths: Vec<(String, bool)> = Vec::new();
  for (name, value, expand) in machine.into_iter().chain(user) {
    let key = name.to_ascii_uppercase();
    if key == "PATH" {
      paths.push((value, expand));
      continue;
    }
    if KEEP_FROM_PROCESS.contains(&key.as_str()) {
      continue;
    }
    let value = if expand { expand_vars(&value, &vars) } else { value };
    vars.insert(key, (name, value));
  }

  let path = paths
    .into_iter()
    .map(|(value, expand)| if expand { expand_vars(&value, &vars) } else { value })
    .map(|value| value.trim_matches(';').to_string())
    .filter(|value| !value.is_empty())
    .collect::<Vec<_>>()
    .join(";");
  if !path.is_empty() {
    let name = vars.get("PATH").map(|(n, _)| n.clone()).unwrap_or_else(|| "Path".into());
    vars.insert("PATH".into(), (name, path));
  }

  vars.into_values().collect()
}

#[cfg(windows)]
fn read_registry_env(root: winreg::HKEY, path: &str) -> Vec<RegVar> {
  use winreg::enums::{REG_EXPAND_SZ, REG_SZ};
  use winreg::types::FromRegValue;
  use winreg::RegKey;

  let Ok(key) = RegKey::predef(root).open_subkey(path) else {
    return Vec::new();
  };
  key
    .enum_values()
    .filter_map(Result::ok)
    .filter(|(_, value)| value.vtype == REG_SZ || value.vtype == REG_EXPAND_SZ)
    .filter_map(|(name, value)| {
      let expand = value.vtype == REG_EXPAND_SZ;
      String::from_reg_value(&value).ok().map(|s| (name, s, expand))
    })
    .collect()
}

#[cfg(windows)]
pub(crate) fn fresh_env() -> Vec<(String, String)> {
  use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
  build_env(
    std::env::vars().collect(),
    read_registry_env(HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"),
    read_registry_env(HKEY_CURRENT_USER, "Environment"),
  )
}

#[cfg(not(windows))]
pub(crate) fn fresh_env() -> Vec<(String, String)> {
  let mut env: Vec<(String, String)> = std::env::vars().filter(|(k, _)| k != "TERM").collect();
  env.push(("TERM".into(), "xterm-256color".into()));
  env
}

/* ------------------------------------------------------------------ *
 * Shell
 * ------------------------------------------------------------------ */

pub(super) struct Shell {
  pub(super) name: &'static str,
  pub(super) program: String,
  pub(super) args: &'static [&'static str],
}

fn env_value<'a>(env: &'a [(String, String)], name: &str) -> Option<&'a str> {
  env.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str())
}

/// PowerShell 7 when it is on PATH, otherwise the Windows PowerShell that ships
/// with Windows.
#[cfg(windows)]
fn on_path(env: &[(String, String)], exe: &str) -> Option<std::path::PathBuf> {
  env_value(env, "PATH")
    .into_iter()
    .flat_map(|path| path.split(';'))
    .filter(|dir| !dir.is_empty())
    .map(|dir| std::path::Path::new(dir).join(exe))
    .find(|candidate| candidate.is_file())
}

/// The shell picked in the Terminal's shell menu, or an error when it is not installed.
#[cfg(windows)]
pub(super) fn named_shell(kind: &str, env: &[(String, String)]) -> Result<Shell, String> {
  let root = env_value(env, "SystemRoot").unwrap_or(r"C:\Windows");
  let existing = |path: String| std::path::Path::new(&path).is_file().then_some(path);
  match kind {
    "cmd" => Ok(Shell { name: "Command Prompt", program: format!(r"{root}\System32\cmd.exe"), args: &[] }),
    "wsl" => existing(format!(r"{root}\System32\wsl.exe"))
      .map(|program| Shell { name: "WSL", program, args: &["--cd", "~"] })
      .ok_or_else(|| "WSL is not installed.".to_string()),
    // System32 also holds a bash.exe, which is the WSL launcher, so PATH is the last place looked.
    "bash" => ["ProgramFiles", "LOCALAPPDATA"]
      .iter()
      .filter_map(|var| env_value(env, var))
      .flat_map(|base| [format!(r"{base}\Git\bin\bash.exe"), format!(r"{base}\Programs\Git\bin\bash.exe")])
      .find_map(existing)
      .or_else(|| on_path(env, "bash.exe").filter(|p| !p.starts_with(root)).map(|p| p.to_string_lossy().into_owned()))
      .map(|program| Shell { name: "Git Bash", program, args: &["--login", "-i"] })
      .ok_or_else(|| "Git Bash is not installed.".to_string()),
    _ => Ok(pick_shell(env)),
  }
}

#[cfg(not(windows))]
pub(super) fn named_shell(_kind: &str, env: &[(String, String)]) -> Result<Shell, String> {
  Ok(pick_shell(env))
}

#[cfg(windows)]
fn pick_shell(env: &[(String, String)]) -> Shell {
  if let Some(pwsh) = on_path(env, "pwsh.exe") {
    return Shell { name: "PowerShell", program: pwsh.to_string_lossy().into_owned(), args: &["-NoLogo"] };
  }
  let root = env_value(env, "SystemRoot").unwrap_or(r"C:\Windows");
  let builtin = format!(r"{root}\System32\WindowsPowerShell\v1.0\powershell.exe");
  let program = if std::path::Path::new(&builtin).is_file() { builtin } else { "powershell.exe".into() };
  Shell { name: "Windows PowerShell", program, args: &["-NoLogo"] }
}

#[cfg(not(windows))]
fn pick_shell(env: &[(String, String)]) -> Shell {
  let program = env_value(env, "SHELL").unwrap_or("/bin/sh").to_string();
  Shell { name: "Shell", program, args: &["-l"] }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn var(name: &str, value: &str, expand: bool) -> RegVar {
    (name.into(), value.into(), expand)
  }

  fn get<'a>(env: &'a [(String, String)], name: &str) -> Option<&'a str> {
    env_value(env, name)
  }

  #[test]
  fn path_is_machine_then_user() {
    let env = build_env(
      vec![("Path".into(), r"C:\old".into())],
      vec![var("Path", r"C:\Windows;C:\Program Files\nodejs;", false)],
      vec![var("Path", r"C:\Users\me\bin", false)],
    );
    assert_eq!(get(&env, "PATH"), Some(r"C:\Windows;C:\Program Files\nodejs;C:\Users\me\bin"));
  }

  #[test]
  fn keeps_process_path_when_registry_has_none() {
    let env = build_env(vec![("PATH".into(), r"C:\old".into())], vec![], vec![]);
    assert_eq!(get(&env, "Path"), Some(r"C:\old"));
  }

  #[test]
  fn user_overrides_machine_case_insensitively() {
    let env = build_env(vec![], vec![var("TEMP", r"C:\Windows\Temp", false)], vec![var("temp", r"D:\tmp", false)]);
    assert_eq!(get(&env, "TEMP"), Some(r"D:\tmp"));
    assert_eq!(env.iter().filter(|(k, _)| k.eq_ignore_ascii_case("temp")).count(), 1);
  }

  #[test]
  fn expands_expand_sz_values() {
    let env = build_env(
      vec![("USERPROFILE".into(), r"C:\Users\me".into())],
      vec![],
      vec![var("Path", r"%USERPROFILE%\AppData\Local\Programs;%NOPE%", true), var("Lit", "%USERPROFILE%", false)],
    );
    assert_eq!(get(&env, "PATH"), Some(r"C:\Users\me\AppData\Local\Programs;%NOPE%"));
    assert_eq!(get(&env, "Lit"), Some("%USERPROFILE%"));
  }

  #[test]
  fn keeps_session_specific_variables() {
    let env = build_env(vec![("USERNAME".into(), "me".into())], vec![var("USERNAME", "SYSTEM", false)], vec![]);
    assert_eq!(get(&env, "USERNAME"), Some("me"));
  }

  #[test]
  fn expand_handles_stray_percent() {
    let vars = BTreeMap::from([("A".to_string(), ("A".to_string(), "1".to_string()))]);
    assert_eq!(expand_vars("100% %A%", &vars), "100% 1");
    assert_eq!(expand_vars("%%A%", &vars), "%1");
  }
}
