use super::{engine, paths};
use crate::canvas::{pcw, wide};
use std::path::{Path, PathBuf};
use windows::core::{w, Interface, GUID, PCWSTR};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::{CoCreateInstance, IPersistFile, CLSCTX_ALL, CLSCTX_INPROC_SERVER, STGM_READ};
use windows::Win32::UI::Shell::*;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

const EXPLORER: GUID = GUID::from_u128(0x11dbb47c_a525_400b_9e80_a54615a090c0);

fn shell_window(target: &str) -> windows::core::Result<IExecuteCommand> {
  unsafe {
    let item: IShellItem = SHCreateItemFromParsingName(pcw(&wide(target)), None)?;
    let list: IShellItemArray = SHCreateShellItemArrayFromShellItem(&item)?;
    let run: IExecuteCommand = CoCreateInstance(&EXPLORER, None, CLSCTX_ALL)?;
    run.cast::<IObjectWithSelection>()?.SetSelection(&list)?;
    run.SetShowWindow(SW_SHOWNORMAL.0)?;
    Ok(run)
  }
}

pub fn explorer(target: &str) -> bool {
  let shown = shell_window(target).and_then(|run| unsafe { run.Execute() });
  shown.is_ok() || !just_handed(target) && std::process::Command::new(windows_file("explorer.exe")).arg(target).spawn().is_ok()
}

pub fn point_at(file: &str) -> bool {
  use std::os::windows::process::CommandExt;
  std::process::Command::new(windows_file("explorer.exe")).raw_arg(format!("/select,\"{file}\"")).spawn().is_ok()
}

fn just_handed(target: &str) -> bool {
  let at = crate::config::cache_dir().join("files-handed.txt");
  let fresh = std::fs::metadata(&at).and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().is_ok_and(|e| e.as_secs() < 5));
  let again = fresh && std::fs::read_to_string(&at).is_ok_and(|t| t == target);
  let _ = std::fs::write(&at, target);
  again
}

pub fn windows_file(name: &str) -> PathBuf {
  PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into())).join(name)
}

fn start(window: isize, verb: Option<PCWSTR>, file: &str, args: &str, here: &Path, how: u32) -> Result<(), u32> {
  let (file, args, here) = (wide(file), wide(args), wide(&here.to_string_lossy()));
  let mut s = SHELLEXECUTEINFOW { cbSize: size_of::<SHELLEXECUTEINFOW>() as u32, fMask: SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI | how, hwnd: HWND(window as _), lpVerb: verb.unwrap_or(PCWSTR::null()), lpFile: pcw(&file), lpParameters: pcw(&args), lpDirectory: pcw(&here), nShow: SW_SHOWNORMAL.0, ..Default::default() };
  unsafe { ShellExecuteExW(&mut s) }.map_err(|e| e.code().0 as u32 & 0xffff)
}

const CANCELLED: u32 = 1223;
const NO_PROGRAM: u32 = 1155;

pub fn open(window: isize, path: &Path, here: &Path) -> Result<(), String> {
  match start(window, None, &path.to_string_lossy(), "", here, 0) {
    Ok(()) | Err(CANCELLED) => Ok(()),
    Err(NO_PROGRAM) => open_with(window, path),
    Err(2 | 3) => Err(format!("{} is not there any more", paths::name(path))),
    Err(5) => Err(format!("You don't have permission to open {}", paths::name(path))),
    Err(_) => Err(format!("{} could not be opened. Try Open with", paths::name(path))),
  }
}

pub fn open_with(window: isize, path: &Path) -> Result<(), String> {
  let name = wide(&path.to_string_lossy());
  let ask = OPENASINFO { pcszFile: pcw(&name), pcszClass: PCWSTR::null(), oaifInFlags: OAIF_EXEC | OAIF_HIDE_REGISTRATION };
  match unsafe { SHOpenWithDialog(Some(HWND(window as _)), &ask) } {
    Err(e) if e.code().0 as u32 & 0xffff != CANCELLED => Err(format!("Windows could not offer programs for {}", paths::name(path))),
    _ => Ok(()),
  }
}

pub fn properties(window: isize, path: &Path) -> bool {
  start(window, Some(w!("properties")), &path.to_string_lossy(), "", path.parent().unwrap_or(path), SEE_MASK_INVOKEIDLIST).is_ok()
}

fn program(name: &str) -> Option<PathBuf> {
  let direct = Path::new(name);
  let ends: Vec<String> = if direct.extension().is_some() { vec![String::new()] } else { std::env::var("PATHEXT").unwrap_or_else(|_| ".EXE;.CMD;.BAT".into()).split(';').map(str::to_lowercase).collect() };
  let with = |base: &Path| ends.iter().map(|e| PathBuf::from(format!("{}{e}", base.display()))).find(|p| p.is_file() || p.symlink_metadata().is_ok_and(|m| !m.is_dir()));
  if direct.is_absolute() {
    return with(direct);
  }
  if name.contains(['\\', '/']) {
    return None;
  }
  std::env::split_paths(&std::env::var_os("PATH")?).filter(|d| d.is_absolute()).find_map(|d| with(&d.join(name)))
}

pub fn run(window: isize, text: &str, here: &Path) -> Result<(), String> {
  let (name, args) = paths::command(text);
  let file = match program(&name) {
    Some(p) => p.to_string_lossy().into_owned(),
    None if !name.contains(['\\', '/']) => name.clone(),
    None => return Err(format!("There is no folder or program called {name}")),
  };
  if here.join(&file).is_file() && !Path::new(&file).is_absolute() {
    return Err(format!("{name} is in this folder, not a known program. Open it with a double-click"));
  }
  match start(window, None, &file, &args, here, 0) {
    Ok(()) | Err(CANCELLED) => Ok(()),
    Err(2 | 3) => Err(format!("There is no folder or program called {name}")),
    Err(_) => Err(format!("{name} could not be started")),
  }
}

pub fn terminal(window: isize, here: &Path) -> Result<(), String> {
  if crate::term::open(&crate::term::Ask { dir: Some(here.into()), ..Default::default() }) {
    return Ok(());
  }
  if program("wt").is_some_and(|wt| start(window, None, &wt.to_string_lossy(), "-d .", here, 0).is_ok()) {
    return Ok(());
  }
  let shell = windows_file("System32\\WindowsPowerShell\\v1.0\\powershell.exe");
  start(window, None, &shell.to_string_lossy(), "", here, 0).map_err(|_| "No terminal could be started here".into())
}

pub fn link_target(path: &Path) -> Option<PathBuf> {
  if !path.extension().is_some_and(|e| e.eq_ignore_ascii_case("lnk")) {
    return None;
  }
  unsafe {
    let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).ok()?;
    link.cast::<IPersistFile>().ok()?.Load(pcw(&wide(&path.to_string_lossy())), STGM_READ).ok()?;
    let mut out = [0u16; 1024];
    link.GetPath(&mut out, std::ptr::null_mut(), 0).ok()?;
    Some(PathBuf::from(crate::sys::text(&out))).filter(|p| !p.as_os_str().is_empty() && p.is_dir())
  }
}

pub fn shortcut(target: &Path, dir: &Path) -> Result<PathBuf, engine::Why> {
  let base = format!("{}.lnk", paths::name(target).replace(':', ""));
  let name = paths::free_name(&base, false, false, |n| dir.join(n).symlink_metadata().is_ok());
  let at = dir.join(name);
  let made = || -> windows::core::Result<()> {
    unsafe {
      let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
      link.SetPath(pcw(&wide(&target.to_string_lossy())))?;
      if let Some(up) = target.parent().filter(|_| target.is_file()) {
        link.SetWorkingDirectory(pcw(&wide(&up.to_string_lossy())))?;
      }
      link.cast::<IPersistFile>()?.Save(pcw(&wide(&at.to_string_lossy())), true)
    }
  };
  made().map(|_| at).map_err(|e| engine::Why::from(e.code().0 as u32))
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn programs_are_found_by_name_but_never_in_the_open_folder() {
    assert!(program("cmd").unwrap().to_string_lossy().to_lowercase().ends_with("system32\\cmd.exe"));
    assert_eq!(program("..\\evil"), None);
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("zz-planted.exe"), "x").unwrap();
    assert!(run(0, "zz-planted.exe", dir.path()).unwrap_err().contains("double-click"));
    assert!(run(0, "zz-nothing-here now", dir.path()).unwrap_err().contains("no folder or program"));
  }

  #[test]
  fn shortcuts_point_where_they_should_and_never_replace() {
    crate::sys::com_ui();
    let dir = tempfile::tempdir().unwrap();
    let to = dir.path().join("a.folder");
    std::fs::create_dir(&to).unwrap();
    let one = shortcut(&to, dir.path()).unwrap();
    let two = shortcut(&to, dir.path()).unwrap();
    assert_eq!((paths::name(&one), paths::name(&two)), ("a.folder.lnk".into(), "a.folder (2).lnk".into()));
    assert!(paths::same(&paths::real(&link_target(&one).unwrap()).unwrap(), &paths::real(&to).unwrap()));
    assert_eq!(link_target(&to), None);
  }

  #[test]
  fn file_explorer_can_be_asked_directly() {
    crate::sys::com_ui();
    assert!(shell_window("C:\\").is_ok());
    assert!(shell_window("C:\\no such folder").is_err());
  }
}
