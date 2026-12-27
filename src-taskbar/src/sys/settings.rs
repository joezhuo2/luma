use crate::act::Act;
use crate::canvas::{pcw, wide};
use std::collections::HashSet;
use windows::Win32::UI::Shell::SHLoadIndirectString;

#[derive(Clone, Debug, PartialEq)]
pub struct Setting {
  pub name: String,
  pub words: String,
  pub act: Act,
}

const PAGES: [(&str, &str); 157] = [
  ("A9", "a9"), ("AIComponents", "aicomponents"), ("About", "about"), ("AccountsEmailApp", "emailandaccounts"), ("AccountsPicture", "yourinfo"),
  ("AccountsSync", "backup"), ("AccountsUsers", "otherusers"), ("Activate", "activation"), ("AdvancedApps", "advanced-apps"),
  ("AdvancedSystemSettings", "developers"), ("AppActions", "appactions"), ("AppBrowserProtection", "apps-appbrowserprotection"),
  ("AppUpdates", "appupdate"), ("AppsDefaults", "defaultapps"), ("AppsForWebsites", "appsforwebsites"), ("AppsNotifications", "notifications"),
  ("Audio", "apps-volume"), ("Background", "personalization-background"), ("C2D", "clicktodo"), ("Clipboard", "clipboard"),
  ("CloudPC", "privacy-cloudpc"), ("Colors", "colors"), ("Colors2", "personalization-colors"), ("Continuum", "project"),
  ("DeviceEncryption", "deviceencryption"), ("Devices", "bluetooth"), ("DevicesCameras", "camera"), ("DevicesDL", "personalization-lighting"),
  ("DevicesKeyboard", "devices-keyboard"), ("DevicesMobileDevices", "mobile-devices"), ("DevicesPen", "pen"), ("DevicesPrinters", "printers"),
  ("DevicesTouch", "devices-touch"), ("DevicesTouchpad", "devices-touchpad"), ("EaseOfAccessAudio", "easeofaccess-audio"),
  ("EaseOfAccessClosedCaptioning", "easeofaccess-closedcaptioning"), ("EaseOfAccessColorFilter", "easeofaccess-colorfilter"),
  ("EaseOfAccessEyeGaze", "easeofaccess-eyecontrol"), ("EaseOfAccessHearingAids", "easeofaccess-hearingaids"),
  ("EaseOfAccessHighContrast", "easeofaccess-highcontrast"), ("EaseOfAccessKeyboard", "easeofaccess-keyboard"),
  ("EaseOfAccessMagnifier", "easeofaccess-magnifier"), ("EaseOfAccessMouse", "easeofaccess-mouse"),
  ("EaseOfAccessMousePointer", "easeofaccess-mousepointer"), ("EaseOfAccessNarrator", "easeofaccess-narrator"),
  ("EaseOfAccessNarratorNS", "easeofaccess-narrator"), ("EaseOfAccessReadingAssist", "easeofaccess-readingassist"),
  ("EaseOfAccessScreenTint", "easeofaccess-screentint"), ("EaseOfAccessSpeechRecognition", "easeofaccess-speechrecognition"),
  ("EaseOfAccessTextCursor", "easeofaccess-cursor"), ("EaseOfAccessTextSize", "easeofaccess-display"),
  ("EaseOfAccessVisualEffects", "easeofaccess-visualeffects"), ("FindMyDevice", "findmydevice"), ("Flights", "windowsinsider"),
  ("Focus", "quiethours"), ("Fonts", "fonts"), ("GameBar", "gaming-gamebar"), ("GameDVR", "gaming-gamedvr"), ("GameMode", "gaming-gamemode"),
  ("GamingPosture", "gaming-fullscreen"), ("InstalledApps", "appsfeatures"), ("LockScreen", "lockscreen"), ("LockScreenOld", "lockscreen"),
  ("Maps", "maps"), ("MultiTasking", "multitasking"), ("NetworkAirplaneMode", "network-airplanemode"), ("NetworkDialup", "network-dialup"),
  ("NetworkDirectAccess", "network-directaccess"), ("NetworkEthernet", "network-ethernet"),
  ("NetworkManageAdapterOptions", "network-advancedsettings"), ("NetworkMobileBroadband", "network-cellular"),
  ("NetworkMobileHotspot", "network-mobilehotspot"), ("NetworkProxy", "network-proxy"), ("NetworkVPN", "network-vpn"), ("NetworkWiFi", "network-wifi"),
  ("NetworkWorkplace", "workplace"), ("OptionalFeatures", "optionalfeatures"), ("OtherUsers", "otherusers"), ("PCSystemAutoPlay", "autoplay"),
  ("PCSystemBluetooth", "bluetooth"), ("PCSystemDeviceSettings", "mousetouchpad"), ("PCSystemDevices", "connecteddevices"),
  ("PCSystemDisplay", "display"), ("PasskeysManagement", "passkeys-advancedoptions"), ("Personalization60813048", "personalization-contextmenu"),
  ("PersonalizationTextInput", "personalization-textinput"), ("PersonalizeCopilot", "personalization-copilot"), ("PowerAndBattery", "powersleep"),
  ("PrivacyAccountInfo", "privacy-accountinfo"), ("PrivacyActivityHistory", "privacy-activityhistory"),
  ("PrivacyAppDiagnostics", "privacy-appdiagnostics"), ("PrivacyAppRequestedDownloads", "privacy-automaticfiledownloads"),
  ("PrivacyBackgroundApps", "privacy-backgroundapps"), ("PrivacyBroadFileSystemAccess", "privacy-broadfilesystemaccess"),
  ("PrivacyCalendar", "privacy-calendar"), ("PrivacyCallHistory", "privacy-callhistory"), ("PrivacyContacts", "privacy-contacts"),
  ("PrivacyCustomPeripherals", "privacy-customdevices"), ("PrivacyDocuments", "privacy-documents"),
  ("PrivacyDownloadsFolder", "privacy-downloadsfolder"), ("PrivacyEmail", "privacy-email"),
  ("PrivacyForegroundTextAccess", "privacy-foregroundtextaccess"), ("PrivacyGaze", "privacy-eyetracker"), ("PrivacyGeneral", "privacy-general"),
  ("PrivacyGraphicsCaptureProgrammatic", "privacy-graphicscaptureprogrammatic"),
  ("PrivacyGraphicsCaptureWithoutBorder", "privacy-graphicscapturewithoutborder"), ("PrivacyHumanPresence", "privacy-presencesensing"),
  ("PrivacyLocation", "privacy-location"), ("PrivacyMessaging", "privacy-messaging"), ("PrivacyMicrophone", "privacy-microphone"),
  ("PrivacyMotionData", "privacy-motion"), ("PrivacyMusicLibrary", "privacy-musiclibrary"), ("PrivacyNotifications", "privacy-notifications"),
  ("PrivacyPasskeys", "privacy-passkeys"), ("PrivacyPersonalization", "privacy-speechtyping"), ("PrivacyPhoneCall", "privacy-phonecalls"),
  ("PrivacyPictures", "privacy-pictures"), ("PrivacyRadios", "privacy-radios"), ("PrivacySIUFSettings", "privacy-feedback"),
  ("PrivacySpeech", "privacy-speech"), ("PrivacySystemAIModels", "privacy-systemaimodels"), ("PrivacyTasks", "privacy-tasks"),
  ("PrivacyVideos", "privacy-videos"), ("PrivacyVoiceActivation", "privacy-voiceactivation"), ("PrivacyWebcam", "privacy-webcam"),
  ("RadialController", "wheel"), ("RationalizedSearchSettings", "cortana-windowssearch"), ("RemoteDesktop", "remotedesktop"),
  ("RestoreMusUpdate", "windowsupdate"), ("RestoreOneBackup", "backup"), ("RestoreRestore", "recovery"), ("Resume", "system-resume"),
  ("SearchIndex", "cortana-windowssearch"), ("SearchPermissionsAndHistory", "search-permissions"), ("SecurityBaselineCheck", "security-baseline"),
  ("SecurityDeviceProtection", "security-deviceprotection"), ("SecurityVirusThreat", "security-virusandthreatprotection"),
  ("SharedExperiences", "crossdevice"), ("SignInOptions", "signinoptions"), ("Speech", "speech"), ("Start", "personalization-start"),
  ("Startup", "startupapps"), ("StorageSenseStorageOverview", "storagesense"), ("SystemComponents", "systemcomponents"), ("Taskbar", "taskbar"),
  ("Themes", "themes"), ("TimeRegionDateTime", "dateandtime"), ("TimeRegionKeyboard", "devicestyping-hwkbtextsuggestions"),
  ("TimeRegionLanguage", "regionlanguage"), ("TimeRegionSpelling", "typing"), ("Troubleshoot", "troubleshoot"), ("Usb", "usb"),
  ("UserIntent", "deviceusage"), ("Video", "videoplayback"), ("WindowsDefender", "windowsdefender"), ("WorkAccess", "workplace"),
  ("YourFamilyGroup", "family-group"),
];
const OWN: [(&str, &str, &str); 3] = [
  ("Desktop icon settings", "show hide this pc computer recycle bin network control panel user files icons", "%windir%\\system32\\rundll32.exe shell32.dll,Control_RunDLL desk.cpl,,0"),
  ("Sound control panel", "playback recording devices speakers microphone classic", "%windir%\\system32\\rundll32.exe shell32.dll,Control_RunDLL mmsys.cpl"),
  ("Mouse pointers", "cursor scheme classic", "%windir%\\system32\\rundll32.exe shell32.dll,Control_RunDLL main.cpl,,1"),
];
const SECURITY: &str = "{6E6DDBCB";
const CONTROL: &str = "{7E0522FC";

fn part<'a>(s: &'a str, tag: &str) -> Option<&'a str> {
  let from = s.find(&format!("<{tag}>"))? + tag.len() + 2;
  let len = s[from..].find("</")?;
  Some(s[from..from + len].trim())
}

pub fn said(s: &str) -> Option<String> {
  if !s.starts_with('@') {
    return Some(s.to_string()).filter(|s| !s.is_empty());
  }
  let mut out = [0u16; 2048];
  unsafe { SHLoadIndirectString(pcw(&wide(s)), &mut out, None) }.ok()?;
  Some(super::text(&out)).filter(|s| !s.is_empty() && !s.starts_with('@'))
}

fn page(id: &str) -> Option<&'static str> {
  let id = id.strip_prefix("SettingsPage")?;
  let at = |id: &str| PAGES.iter().find(|p| p.0 == id).map(|p| p.1);
  at(id).or_else(|| at(id.strip_suffix('2')?))
}

fn expanded(line: &str) -> String {
  let root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
  let mut out = line.replace("&amp;", "&");
  for name in ["%windir%", "%systemroot%"] {
    while let Some(i) = out.to_ascii_lowercase().find(name) {
      out.replace_range(i..i + name.len(), &root);
    }
  }
  out
}

fn opens(entry: &str) -> Option<Act> {
  let Some(link) = part(entry, "DeepLink") else {
    let pages = entry.split("<Node Type=\"Page\">").skip(1).filter_map(|s| s.split('<').next());
    let ids = entry.split("<PageID>").skip(1).filter_map(|s| s.split('<').next());
    return pages.chain(ids).find_map(page).map(|p| Act::Url(format!("ms-settings:{p}")));
  };
  let host = part(entry, "HostID").unwrap_or_default();
  if host.starts_with(SECURITY) {
    return Some(Act::Url(if link == "None" { "windowsdefender:".into() } else { format!("windowsdefender://{}", link.to_lowercase()) }));
  }
  let line = expanded(link);
  if host.starts_with(CONTROL) {
    let (name, page) = line.split_once('\\').unwrap_or((&line, ""));
    return Some(Act::Run(expanded(&if page.is_empty() { format!("%windir%\\system32\\control.exe /name {name}") } else { format!("%windir%\\system32\\control.exe /name {name} /page {page}") })));
  }
  if line.starts_with("ms-") {
    return Some(Act::Url(line));
  }
  let exe = line.split(' ').next()?;
  std::path::Path::new(exe).exists().then_some(Act::Run(line))
}

pub fn read(xml: &str, said: impl Fn(&str) -> Option<String>) -> Vec<Setting> {
  let mut seen = HashSet::new();
  let mut out: Vec<Setting> = OWN.iter().map(|(name, words, line)| Setting { name: (*name).into(), words: format!(" {words}"), act: Act::Run(expanded(line)) }).collect();
  seen.extend(out.iter().map(|s| s.name.to_lowercase()));
  for e in xml.split("<SearchableContent").skip(1) {
    let Some(act) = opens(e) else { continue };
    let Some(name) = part(e, "Description").and_then(&said) else { continue };
    if !seen.insert(name.to_lowercase()) {
      continue;
    }
    let words = part(e, "HighKeywords").and_then(&said).unwrap_or_default().to_lowercase().replace([';', ','], " ");
    out.push(Setting { name, words: format!(" {words}"), act });
  }
  out
}

pub fn all() -> Vec<Setting> {
  let root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
  let files = std::fs::read_dir(format!("{root}\\ImmersiveControlPanel\\Settings")).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "xml"));
  let most = files.max_by_key(|p| std::fs::metadata(p).map(|m| m.len()).unwrap_or(0));
  read(&most.and_then(|p| std::fs::read_to_string(p).ok()).unwrap_or_default(), said)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn settings_open_their_page_or_their_old_window() {
    let xml = r#"<SearchableContent><SettingPaths><Path><Node Type="Page">SettingsPageNobodyKnows</Node></Path><Path><Node Type="Page">SettingsPageTaskbar2</Node></Path></SettingPaths><Description>Hide the taskbar</Description><HighKeywords>Auto;Hide</HighKeywords></SearchableContent>
      <SearchableContent><DeepLink>Microsoft.PowerOptions\pagePlanSettings</DeepLink><HostID>{7E0522FC-1</HostID><Description>Edit power plan</Description></SearchableContent>
      <SearchableContent><DeepLink>%windir%\system32\no-such.exe -x</DeepLink><HostID>{12B1697E-1</HostID><Description>Gone</Description></SearchableContent>
      <SearchableContent><DeepLink>Threat</DeepLink><HostID>{6E6DDBCB-1</HostID><Description>Virus protection</Description></SearchableContent>
      <SearchableContent><Description>No page</Description></SearchableContent>"#;
    let all = read(xml, |s| Some(s.into()));
    let of = |name: &str| all.iter().find(|s| s.name == name);
    assert_eq!(of("Hide the taskbar").map(|s| (s.words.as_str(), s.act.clone())), Some((" auto hide", Act::Url("ms-settings:taskbar".into()))));
    assert!(matches!(of("Edit power plan").map(|s| &s.act), Some(Act::Run(l)) if l.ends_with("control.exe /name Microsoft.PowerOptions /page pagePlanSettings")));
    assert_eq!(of("Virus protection").map(|s| s.act.clone()), Some(Act::Url("windowsdefender://threat".into())));
    assert!(of("Gone").is_none() && of("No page").is_none() && of("Desktop icon settings").is_some());
  }

  #[test]
  fn this_computer_has_many_settings() {
    crate::sys::com_worker();
    let t = std::time::Instant::now();
    let all = all();
    println!("{} settings in {:?}", all.len(), t.elapsed());
    assert!(all.iter().all(|s| !s.name.starts_with('@')));
  }
}
