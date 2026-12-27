use crate::files::hand::windows_file;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Shell {
  #[default]
  PowerShell,
  Cmd,
  Bash,
  Wsl,
}

pub const ALL: [Shell; 4] = [Shell::PowerShell, Shell::Cmd, Shell::Bash, Shell::Wsl];

const POWERSHELL: &str = include_str!("shell/luna.ps1");
const BASH: &str = include_str!("shell/luna.bash");
const START_BASH: &str = "eval \"$LUNA_SHELL\"";

#[derive(Clone, Debug, PartialEq)]
pub struct Start {
  pub line: String,
  pub env: Vec<(String, String)>,
}

fn quoted(s: &str) -> String {
  let mut out = String::from("\"");
  let mut slashes = 0;
  for c in s.chars() {
    if c == '"' {
      out.push_str(&"\\".repeat(slashes + 1));
    }
    slashes = if c == '\\' { slashes + 1 } else { 0 };
    out.push(c);
  }
  out + &"\\".repeat(slashes) + "\""
}

fn on_path(name: &str) -> Option<PathBuf> {
  std::env::split_paths(&std::env::var_os("PATH")?).filter(|d| d.is_absolute()).map(|d| d.join(name)).find(|p| p.symlink_metadata().is_ok_and(|m| !m.is_dir()))
}

fn programs(rest: &str) -> Option<PathBuf> {
  ["ProgramW6432", "ProgramFiles"].iter().filter_map(std::env::var_os).map(|d| PathBuf::from(d).join(rest)).find(|p| p.is_file())
}

impl Shell {
  pub fn read(id: &str) -> Option<Shell> {
    ALL.into_iter().find(|s| s.id() == id)
  }

  pub fn id(self) -> &'static str {
    match self {
      Shell::PowerShell => "powershell",
      Shell::Cmd => "cmd",
      Shell::Bash => "bash",
      Shell::Wsl => "wsl",
    }
  }

  pub fn name(self) -> &'static str {
    match self {
      Shell::PowerShell => "PowerShell",
      Shell::Cmd => "Command Prompt",
      Shell::Bash => "Git Bash",
      Shell::Wsl => "WSL",
    }
  }

  pub fn glyph(self) -> char {
    match self {
      Shell::PowerShell => '\u{E756}',
      Shell::Cmd => '\u{E7C4}',
      Shell::Bash => '\u{E943}',
      Shell::Wsl => '\u{E977}',
    }
  }

  pub fn unix(self) -> bool {
    matches!(self, Shell::Bash | Shell::Wsl)
  }

  pub fn program(self, admin: bool) -> Option<PathBuf> {
    let system = |name: &str| Some(windows_file(name)).filter(|p| p.is_file());
    match self {
      Shell::PowerShell => programs("PowerShell\\7\\pwsh.exe").or_else(|| on_path("pwsh.exe").filter(|_| !admin)).or_else(|| system("System32\\WindowsPowerShell\\v1.0\\powershell.exe")),
      Shell::Cmd => system("System32\\cmd.exe"),
      Shell::Bash => programs("Git\\bin\\bash.exe").or_else(|| {
        let git = on_path("git.exe").filter(|_| !admin)?;
        git.ancestors().skip(1).take(3).map(|d| d.join("bin\\bash.exe")).find(|p| p.is_file())
      }),
      Shell::Wsl => system("System32\\wsl.exe").filter(|_| {
        let lxss = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER).open_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Lxss");
        lxss.is_ok_and(|k| k.enum_keys().flatten().next().is_some())
      }),
    }
  }

  pub fn start(self, program: &Path) -> Start {
    let program = quoted(&program.to_string_lossy());
    let own = |k: &str, v: &str| (k.to_string(), v.to_string());
    let mut env = vec![own("TERM", "xterm-256color"), own("COLORTERM", "truecolor"), own("TERM_PROGRAM", "LunaTerminal")];
    let line = match self {
      Shell::PowerShell => format!("{program} -NoLogo -NoExit -Command {}", quoted(POWERSHELL)),
      Shell::Cmd => {
        env.push(own("PROMPT", "$e]633;D$e\\$e]633;P;Dir=$P$e\\$e]633;A$e\\$P$G$e]633;B$e\\"));
        program
      }
      Shell::Bash => {
        env.extend([own("MSYSTEM", "MINGW64"), own("CHERE_INVOKING", "1"), own("LUNA_SHELL", BASH), own("PROMPT_COMMAND", START_BASH)]);
        format!("{program} --login -i")
      }
      Shell::Wsl => {
        let before = std::env::var("WSLENV").map(|v| format!("{v}:")).unwrap_or_default();
        env.extend([own("LUNA_SHELL", BASH), own("PROMPT_COMMAND", START_BASH), own("WSLENV", &format!("{before}LUNA_SHELL:PROMPT_COMMAND:COLORTERM"))]);
        program
      }
    };
    Start { line, env }
  }
}

pub fn found(admin: bool) -> Vec<Shell> {
  ALL.into_iter().filter(|s| s.program(admin).is_some()).collect()
}

pub fn quote_path(path: &str, shell: Shell) -> String {
  let drive = path.as_bytes().get(1) == Some(&b':');
  let path = match shell {
    Shell::Wsl if drive => format!("/mnt/{}{}", path[..1].to_lowercase(), path[2..].replace('\\', "/")),
    Shell::Bash => path.replace('\\', "/"),
    _ => path.to_string(),
  };
  let plain = path.chars().all(|c| c.is_alphanumeric() || "-_.:/\\~".contains(c));
  match shell {
    _ if plain => path,
    Shell::Cmd => format!("\"{path}\""),
    Shell::PowerShell => format!("'{}'", path.replace('\'', "''")),
    _ => format!("'{}'", path.replace('\'', "'\\''")),
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn arguments_survive_the_command_line() {
    assert_eq!(quoted(r#"a "b" \"c"#), r#""a \"b\" \\\"c""#);
    assert_eq!(quoted("C:\\x y\\"), "\"C:\\x y\\\\\"");
    assert!(Shell::PowerShell.start(Path::new("C:\\p.exe")).line.len() < 8000);
  }

  #[test]
  fn dropped_paths_are_quoted_for_their_shell() {
    assert_eq!(quote_path("C:\\a\\b.txt", Shell::Cmd), "C:\\a\\b.txt");
    assert_eq!(quote_path("C:\\it's $x", Shell::PowerShell), "'C:\\it''s $x'");
    assert_eq!(quote_path("C:\\a b", Shell::Bash), "'C:/a b'");
    assert_eq!(quote_path("C:\\it's", Shell::Wsl), "'/mnt/c/it'\\''s'");
    assert_eq!(quote_path("C:\\a&b", Shell::Cmd), "\"C:\\a&b\"");
  }

  #[test]
  fn names_read_back() {
    assert!(ALL.iter().all(|s| Shell::read(s.id()) == Some(*s)));
    assert!(found(false).contains(&Shell::Cmd) && found(true).contains(&Shell::PowerShell));
  }
}
