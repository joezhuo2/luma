use tauri::Url;

const MAX_ICON_URL: usize = 2048;

/// App ids become directory names, so only lowercase letters, digits and
/// dashes are allowed.
pub(super) fn valid_id(id: &str) -> bool {
  !id.is_empty() && id.len() <= 40 && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

pub(super) fn check_id(id: &str) -> Result<(), String> {
  if valid_id(id) {
    Ok(())
  } else {
    Err(format!("Invalid Portal app id: {id:?}"))
  }
}

/// Only https pages with a host can be connected.
pub(super) fn parse_home(url: &str) -> Result<Url, String> {
  let parsed = Url::parse(url).map_err(|_| format!("Not a valid URL: {url}"))?;
  if parsed.scheme() != "https" || parsed.host_str().is_none() {
    return Err("Portal apps must use an https:// address".into());
  }
  Ok(parsed)
}

/// The page controls what its icon script returns, so only a short https URL
/// gets through.
pub(super) fn icon_url(json: &str) -> Option<String> {
  let url: String = serde_json::from_str::<Option<String>>(json).ok()??;
  if url.len() > MAX_ICON_URL {
    return None;
  }
  let parsed = Url::parse(&url).ok()?;
  (parsed.scheme() == "https" && parsed.host_str().is_some()).then_some(url)
}

/// The last two labels of a host: `mail.google.com` gives `google.com`.
/// Good enough to keep a site's own popups in-app; a two-part public suffix
/// such as `co.uk` just means those popups open in the browser instead.
fn site_of(host: &str) -> &str {
  let host = host.trim_end_matches('.');
  match host.rmatch_indices('.').nth(1) {
    Some((i, _)) => &host[i + 1..],
    None => host,
  }
}

pub(super) fn same_site(home: &Url, target: &Url) -> bool {
  match (home.host_str(), target.host_str()) {
    (Some(a), Some(b)) => site_of(a).eq_ignore_ascii_case(site_of(b)),
    _ => false,
  }
}

/// A link clicked on a page asks for a new tab with no size, even when it goes
/// through the site's own redirect (`google.com/url?q=`); only `window.open`
/// with a size is a popup the site needs back.
pub(super) fn stays_in_app(home: &Url, target: &Url, sized: bool) -> bool {
  sized && same_site(home, target)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn ids_are_safe_directory_names() {
    assert!(valid_id("discord"));
    assert!(valid_id("my-app-2"));
    assert!(!valid_id(""));
    assert!(!valid_id("Discord"));
    assert!(!valid_id("../escape"));
    assert!(!valid_id("a/b"));
    assert!(!valid_id("a\\b"));
    assert!(!valid_id(&"a".repeat(41)));
  }

  #[test]
  fn icon_must_be_a_short_https_url() {
    assert_eq!(icon_url("\"https://a.com/i.png\""), Some("https://a.com/i.png".into()));
    assert_eq!(icon_url("null"), None);
    assert_eq!(icon_url("\"data:image/png;base64,AAAA\""), None);
    assert_eq!(icon_url("\"http://a.com/i.png\""), None);
    assert_eq!(icon_url("\"javascript:alert(1)\""), None);
    assert_eq!(icon_url("not json"), None);
    assert_eq!(icon_url(&format!("\"https://a.com/{}\"", "a".repeat(2048))), None);
  }

  #[test]
  fn home_must_be_https_with_host() {
    assert!(parse_home("https://discord.com/app").is_ok());
    assert!(parse_home("http://discord.com").is_err());
    assert!(parse_home("javascript:alert(1)").is_err());
    assert!(parse_home("file:///C:/Windows").is_err());
    assert!(parse_home("discord.com").is_err());
  }

  #[test]
  fn site_is_last_two_host_labels() {
    assert_eq!(site_of("mail.google.com"), "google.com");
    assert_eq!(site_of("discord.com"), "discord.com");
    assert_eq!(site_of("localhost"), "localhost");
    assert_eq!(site_of("a.b.c.example.org."), "example.org");
  }

  #[test]
  fn popups_on_the_same_site_stay_in_app() {
    let home = Url::parse("https://discord.com/app").unwrap();
    assert!(same_site(&home, &Url::parse("https://ptb.discord.com/login").unwrap()));
    assert!(same_site(&home, &Url::parse("https://DISCORD.com/x").unwrap()));
    assert!(!same_site(&home, &Url::parse("https://discord.gg/abc").unwrap()));
    assert!(!same_site(&home, &Url::parse("https://evil-discord.com").unwrap()));
    assert!(!same_site(&home, &Url::parse("about:blank").unwrap()));
  }

  #[test]
  fn only_sized_same_site_popups_stay_in_app() {
    let home = Url::parse("https://mail.google.com/mail").unwrap();
    let redirect = Url::parse("https://www.google.com/url?q=https://example.com").unwrap();
    assert!(stays_in_app(&home, &redirect, true));
    assert!(!stays_in_app(&home, &redirect, false));
    assert!(!stays_in_app(&home, &Url::parse("https://example.com").unwrap(), true));
  }
}
