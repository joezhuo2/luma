use crate::converter::config::{Category, Preset};
use std::{
    env, fs,
    path::{Path, PathBuf},
    sync::atomic::AtomicBool,
};
use super::args::{base_args, build_args, push};
use super::ffmpeg::{Info, hw_encoder, parse_probe, probe_text, run_ffmpeg, stream_sig, text_subtitle_index};
use super::paths::{file_name, next_id};

fn concat_list(files: &[PathBuf], seconds: Option<u32>) -> String {
    let entry = |f: &PathBuf| {
        format!(
            "file '{}'\n",
            f.to_string_lossy()
                .replace('\\', "/")
                .replace('\'', "'\\''")
        )
    };
    let mut s = String::new();
    for f in files {
        s.push_str(&entry(f));
        if let Some(d) = seconds {
            s.push_str(&format!("duration {d}\n"));
        }
    }
    if seconds.is_some() {
        if let Some(last) = files.last() {
            s.push_str(&entry(last));
        }
    }
    s
}

fn concat_input(args: &mut Vec<String>) {
    if let Some(i) = args.iter().position(|a| a == "-i") {
        args.splice(i..i, ["-f", "concat", "-safe", "0"].map(String::from));
    }
}

fn write_list(text: &str) -> Result<PathBuf, String> {
    let path = env::temp_dir().join(format!(
        "crystal-converter-{}-{}.txt",
        std::process::id(),
        next_id()
    ));
    fs::write(&path, text).map_err(|e| e.to_string())?;
    Ok(path)
}

const SLIDE_SECONDS: u32 = 3;

fn slideshow_args(list: &Path, out: &Path) -> Vec<String> {
    let mut a = base_args(list);
    concat_input(&mut a);
    push(
        &mut a,
        &[
            "-vf",
            "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p",
            "-r",
            "30",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
        ],
    );
    a.push(out.to_string_lossy().into());
    a
}

pub(super) fn slideshow(
    group: &[PathBuf],
    out: &Path,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(f32),
) -> Result<(), String> {
    let list = write_list(&concat_list(group, Some(SLIDE_SECONDS)))?;
    let total = f64::from(SLIDE_SECONDS) * group.len() as f64;
    let result = run_ffmpeg(&slideshow_args(&list, out), Some(total), cancel, progress);
    let _ = fs::remove_file(list);
    result
}

pub(super) fn subtitles(
    input: &Path,
    out: &Path,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(f32),
) -> Result<(), String> {
    let index =
        text_subtitle_index(&probe_text(input)?).ok_or("no text subtitle stream in this file")?;
    let mut a = base_args(input);
    a.extend(["-map".into(), format!("0:s:{index}")]);
    push(&mut a, &["-c:s", "srt"]);
    a.push(out.to_string_lossy().into());
    run_ffmpeg(&a, None, cancel, progress)
}

#[allow(clippy::too_many_arguments)]
pub(super) fn join(
    group: &[PathBuf],
    out: &Path,
    fmt: &str,
    category: Category,
    p: &Preset,
    hardware: bool,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(f32),
) -> Result<(), String> {
    if group.len() < 2 {
        return Err("joining needs at least two files".into());
    }
    let mut sigs = Vec::new();
    let mut total = Some(0.0);
    let mut first = Info::default();
    for (i, f) in group.iter().enumerate() {
        let text = probe_text(f).map_err(|e| format!("{}: {e}", file_name(f)))?;
        let info = parse_probe(&text);
        sigs.push(stream_sig(&text));
        total = total.zip(info.duration).map(|(a, b)| a + b);
        if i == 0 {
            first = info;
        }
    }
    let list = write_list(&concat_list(group, None))?;
    let mut args = if sigs.iter().all(|s| *s == sigs[0]) {
        let mut a = base_args(&list);
        push(&mut a, &["-c", "copy"]);
        a.push(out.to_string_lossy().into());
        a
    } else {
        let info = Info {
            duration: total,
            ..first
        };
        let encoder = if hardware { hw_encoder() } else { None };
        build_args(&list, out, fmt, category, p, &info, encoder)
    };
    concat_input(&mut args);
    let result = run_ffmpeg(&args, total, cancel, progress);
    let _ = fs::remove_file(list);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_concat_inputs() {
        let files = [PathBuf::from(r"C:\a b\it's.png"), PathBuf::from("b.png")];
        assert_eq!(
            concat_list(&files, None),
            "file 'C:/a b/it'\\''s.png'\nfile 'b.png'\n"
        );
        assert_eq!(
            concat_list(&files, Some(3)),
            "file 'C:/a b/it'\\''s.png'\nduration 3\nfile 'b.png'\nduration 3\nfile 'b.png'\n"
        );
        let a = slideshow_args(Path::new("l.txt"), Path::new("o.mp4"));
        let i = a.iter().position(|x| x == "-i").unwrap();
        assert_eq!(a[i - 4..i], ["-f", "concat", "-safe", "0"]);
    }
}
