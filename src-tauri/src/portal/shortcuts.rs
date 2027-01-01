use std::sync::Mutex;

use serde::Deserialize;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum PortalAction {
  Next,
  Previous,
  Close,
  Reload,
}

#[derive(Clone, Copy, Debug, Deserialize)]
pub struct PortalKey {
  action: PortalAction,
  key: u32,
  ctrl: bool,
  shift: bool,
  alt: bool,
}

static SHORTCUTS: Mutex<Option<Vec<PortalKey>>> = Mutex::new(None);

const DEFAULT_SHORTCUTS: [PortalKey; 4] = [
  PortalKey { action: PortalAction::Next, key: 0x0F, ctrl: true, shift: false, alt: false },
  PortalKey { action: PortalAction::Previous, key: 0x0F, ctrl: true, shift: true, alt: false },
  PortalKey { action: PortalAction::Close, key: 0x11, ctrl: true, shift: false, alt: false },
  PortalKey { action: PortalAction::Reload, key: 0x13, ctrl: true, shift: false, alt: false },
];

fn safe_shortcut(k: &PortalKey) -> bool {
  k.ctrl || k.alt || matches!(k.key, 0x3B..=0x44 | 0x57 | 0x58 | 0x64..=0x6E | 0x76)
}

/// `key` is a scan code (`0xE000` added for extended keys). Bare keys are refused, so an app page
/// never loses a typed letter.
#[tauri::command]
pub fn portal_set_shortcuts(keys: Vec<PortalKey>) {
  *SHORTCUTS.lock().unwrap() = Some(keys.into_iter().filter(safe_shortcut).collect());
}

#[cfg_attr(not(windows), allow(dead_code))]
fn shortcut_in(keys: &[PortalKey], key: u32, ctrl: bool, shift: bool, alt: bool) -> Option<&'static str> {
  let hit = keys.iter().find(|k| k.key == key && k.ctrl == ctrl && k.shift == shift && k.alt == alt)?;
  Some(match hit.action {
    PortalAction::Next => "next",
    PortalAction::Previous => "previous",
    PortalAction::Close => "close",
    PortalAction::Reload => "reload",
  })
}

#[cfg_attr(not(windows), allow(dead_code))]
pub(super) fn shortcut_for(key: u32, ctrl: bool, shift: bool, alt: bool) -> Option<&'static str> {
  let set = SHORTCUTS.lock().unwrap();
  shortcut_in(set.as_deref().unwrap_or(&DEFAULT_SHORTCUTS), key, ctrl, shift, alt)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn tab_shortcuts_need_ctrl_without_alt() {
    assert_eq!(shortcut_for(0x0F, true, false, false), Some("next"));
    assert_eq!(shortcut_for(0x0F, true, true, false), Some("previous"));
    assert_eq!(shortcut_for(0x11, true, false, false), Some("close"));
    assert_eq!(shortcut_for(0x13, true, false, false), Some("reload"));
    assert_eq!(shortcut_for(0x13, false, false, false), None);
    assert_eq!(shortcut_for(0x0F, true, false, true), None);
    assert_eq!(shortcut_for(0x1E, true, false, false), None);
  }

  #[test]
  fn chosen_shortcuts_replace_the_defaults_and_never_take_bare_keys() {
    let next = PortalKey { action: PortalAction::Next, key: 0x31, ctrl: false, shift: false, alt: true };
    let bare = PortalKey { alt: false, ..next };
    assert!(safe_shortcut(&next));
    assert!(!safe_shortcut(&bare));
    assert_eq!(shortcut_in(&[next], 0x31, false, false, true), Some("next"));
    assert_eq!(shortcut_in(&[next], 0x0F, true, false, false), None);
  }
}
