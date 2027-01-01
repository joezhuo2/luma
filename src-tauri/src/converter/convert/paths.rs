use std::{
    env, fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU32, Ordering},
};

pub(super) fn temp_file(ext: &str) -> PathBuf {
    env::temp_dir().join(format!(
        "crystal-converter-{}-{}.{ext}",
        std::process::id(),
        next_id()
    ))
}

pub(super) fn move_file(from: &Path, to: &Path) -> Result<(), String> {
    fs::rename(from, to)
        .or_else(|_| {
            fs::copy(from, to)
                .map(|_| ())
                .and_then(|_| fs::remove_file(from))
        })
        .map_err(|e| e.to_string())
}

pub(super) fn next_id() -> u32 {
    static N: AtomicU32 = AtomicU32::new(0);
    N.fetch_add(1, Ordering::Relaxed)
}

pub fn file_name(p: &Path) -> String {
    p.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

pub(super) fn stem(p: &Path) -> String {
    p.file_stem()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "output".into())
}

pub fn slug(name: &str) -> String {
    let s: String = name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_whitespace() { '-' } else { c })
        .filter(|c| c.is_alphanumeric() || matches!(c, '-' | '+' | '_'))
        .collect();
    let s = s.trim_matches('-').to_string();
    if s.is_empty() {
        "edited".into()
    } else {
        s
    }
}

pub fn unique_path(dir: &Path, stem: &str, suffix: Option<&str>, ext: &str) -> PathBuf {
    let base = match suffix {
        Some(s) => format!("{stem}-{s}"),
        None => stem.to_string(),
    };
    let mut candidate = dir.join(format!("{base}.{ext}"));
    let mut n = 1;
    while candidate.exists() {
        candidate = dir.join(format!("{base} ({n}).{ext}"));
        n += 1;
    }
    candidate
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slugs_and_unique_names() {
        assert_eq!(slug("Discord 10 MB"), "discord-10-mb");
        assert_eq!(slug("+6 dB"), "+6-db");
        assert_eq!(slug("50%"), "50");
        let dir = env::temp_dir().join(format!("cc-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("a.png"), b"x").unwrap();
        assert_eq!(unique_path(&dir, "a", None, "png"), dir.join("a (1).png"));
        assert_eq!(
            unique_path(&dir, "a", Some("50"), "png"),
            dir.join("a-50.png")
        );
        fs::remove_dir_all(dir).unwrap();
    }
}
