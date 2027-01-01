
const MAX_SHARE_TEXT: usize = 2000;

/// Fades the page in from transparent. Run just before a hidden webview is
/// shown; the fade starts on its first frames once visible.
pub(super) const FADE_IN: &str = "(() => { const s = document.documentElement && document.documentElement.style; if (!s) return; \
  clearTimeout(window.__crystalPortalFade); s.transition = 'none'; s.opacity = '0'; \
  requestAnimationFrame(() => requestAnimationFrame(() => { s.transition = 'opacity 220ms ease-out'; s.opacity = '1'; \
  window.__crystalPortalFade = setTimeout(() => { s.transition = ''; s.opacity = ''; }, 260); })); })();";

/// Shows the page at once. Used when the view already shows a snapshot of it.
pub(super) const SHOW_NOW: &str = "(() => { const s = document.documentElement && document.documentElement.style; if (!s) return; \
  clearTimeout(window.__crystalPortalFade); s.transition = ''; s.opacity = ''; })();";

/// Fades the visible page out before the view switches to another app.
pub(super) const FADE_OUT: &str = "(() => { const s = document.documentElement && document.documentElement.style; if (!s) return; \
  clearTimeout(window.__crystalPortalFade); s.transition = 'opacity 140ms ease-in'; s.opacity = '0'; })();";

pub(super) const SHARE_HOOK: &str = "(() => { if (window.top !== window) return; \
  const send = (text) => { if (typeof text !== 'string' || !text) return; \
  window.__crystalShare = text.slice(0, 2000); const t = document.title; document.title = t + '\\u200b'; \
  setTimeout(() => { if (document.title === t + '\\u200b') document.title = t; }, 100); }; \
  const cb = navigator.clipboard; \
  if (cb && cb.writeText) { const w = cb.writeText.bind(cb); cb.writeText = (text) => { send(text); return w(text); }; } \
  if (cb && cb.write) { const w = cb.write.bind(cb); cb.write = (items) => { \
  try { items[0].getType('text/plain').then((b) => b.text()).then(send, () => {}); } catch (e) {} return w(items); }; } \
  const exec = document.execCommand.bind(document); document.execCommand = (command, ...rest) => { \
  try { if (String(command).toLowerCase() === 'copy') { const el = document.activeElement; \
  send(el && typeof el.value === 'string' ? el.value.substring(el.selectionStart || 0, el.selectionEnd || el.value.length) : String(getSelection())); } } catch (e) {} \
  return exec(command, ...rest); }; \
  if (navigator.share) { const s = navigator.share.bind(navigator); \
  navigator.share = (data) => { send(data && data.text); return s(data); }; } })();";

pub(super) const TAKE_SHARE: &str = "(() => { const t = window.__crystalShare; window.__crystalShare = null; return typeof t === 'string' ? t : null; })()";

pub(super) fn share_text(json: &str) -> Option<String> {
  let text: String = serde_json::from_str::<Option<String>>(json).ok()??;
  (!text.trim().is_empty() && text.len() <= MAX_SHARE_TEXT * 4).then_some(text)
}

/// Returns the largest icon the page declares as an absolute URL, or null.
pub(super) const ICON_JS: &str = "(() => { const size = (l) => { const s = (l.getAttribute('sizes') || '').toLowerCase(); \
  if (s.split(/\\s+/).includes('any')) return 512; \
  const n = s.split(/\\s+/).map((v) => parseInt(v, 10)).filter((v) => v > 0); \
  if (n.length) return Math.max(...n); \
  return /apple-touch-icon/i.test(l.getAttribute('rel') || '') ? 180 : 16; }; \
  const links = [...document.querySelectorAll('link[rel~=icon], link[rel=apple-touch-icon], link[rel=apple-touch-icon-precomposed]')] \
  .filter((l) => l.href).sort((a, b) => size(b) - size(a)); \
  return links.length ? links[0].href : null; })()";

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn share_must_be_short_text() {
    assert_eq!(share_text("\"Wordle 1,234 4/6\""), Some("Wordle 1,234 4/6".into()));
    assert_eq!(share_text("null"), None);
    assert_eq!(share_text("\"  \""), None);
    assert_eq!(share_text("42"), None);
    assert_eq!(share_text(&format!("\"{}\"", "a".repeat(MAX_SHARE_TEXT * 4 + 1))), None);
  }
}
