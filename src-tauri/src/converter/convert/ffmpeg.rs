use super::SPEED;
use crate::converter::config::{Category, Preset};
use crate::converter::formats::ext_of;
use std::{
    env, fs,
    io::{self, BufRead, BufReader, Read},
    path::{Path, PathBuf},
    process::Stdio,
    sync::{
        atomic::{AtomicBool, Ordering},
        OnceLock,
    },
};
use super::args::{base_args, build_args, has_ops, trim_span};
use super::programs::{command, path_dirs};

#[derive(Default, Debug, PartialEq)]
pub struct Info {
    pub duration: Option<f64>,
    pub has_audio: bool,
    pub has_video: bool,
}

#[allow(clippy::too_many_arguments)]
pub(super) fn ffmpeg_convert(
    input: &Path,
    out: &Path,
    fmt: &str,
    category: Category,
    p: &Preset,
    hardware: bool,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(f32),
) -> Result<(), String> {
    crate::converter::config::split_args(&p.args)?;
    if p.trim_end > 0.0 && p.trim_end <= p.trim_start {
        return Err("trim end must be after trim start".into());
    }
    let mut info = probe(input)?;
    info.duration = trim_span(p, info.duration);
    let containers = ["mp4", "m4v", "mov", "mkv"];
    if !has_ops(p) && containers.contains(&fmt) && containers.contains(&ext_of(input).as_str()) {
        let mut args = base_args(input);
        args.extend(["-map", "0", "-c", "copy"].map(String::from));
        args.push(out.to_string_lossy().into());
        if run_ffmpeg(&args, info.duration, cancel, progress).is_ok() {
            return Ok(());
        }
    }
    let mut p = p.clone();
    let input_size = fs::metadata(input).map(|m| m.len() as f64).unwrap_or(0.0);
    if f64::from(p.max_size_mb) * 1048576.0 >= input_size {
        p.max_size_mb = 0.0;
    }
    let encoder = if hardware { hw_encoder() } else { None };
    let args = build_args(input, out, fmt, category, &p, &info, encoder);
    run_ffmpeg(&args, info.duration, cancel, progress)
}

pub fn find_ffmpeg() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = env::current_exe()
        .ok()
        .and_then(|e| e.parent().map(|d| vec![d.join("ffmpeg.exe")]))
        .unwrap_or_default();
    if let Some(local) = env::var_os("LOCALAPPDATA") {
        candidates.push(PathBuf::from(local).join(r"Microsoft\WinGet\Links\ffmpeg.exe"));
    }
    candidates.extend(path_dirs().into_iter().map(|d| d.join("ffmpeg.exe")));
    candidates.into_iter().find(|p| p.exists())
}

pub fn ffmpeg() -> PathBuf {
    find_ffmpeg().unwrap_or_else(|| "ffmpeg".into())
}

fn spawn_err(e: io::Error) -> String {
    if e.kind() == io::ErrorKind::NotFound {
        "ffmpeg.exe not found. Put it next to crystal-converter.exe or on PATH.".into()
    } else {
        e.to_string()
    }
}

pub(super) fn probe_text(input: &Path) -> Result<String, String> {
    let out = command(ffmpeg())
        .arg("-hide_banner")
        .arg("-i")
        .arg(input)
        .output()
        .map_err(spawn_err)?;
    Ok(String::from_utf8_lossy(&out.stderr).into_owned())
}

pub fn probe(input: &Path) -> Result<Info, String> {
    Ok(parse_probe(&probe_text(input)?))
}

fn parse_speed(line: &str) -> Option<f32> {
    line.strip_prefix("speed=")?
        .trim()
        .strip_suffix('x')?
        .trim()
        .parse()
        .ok()
}

pub(super) fn text_subtitle_index(text: &str) -> Option<usize> {
    text.lines()
        .filter(|l| l.contains("Stream #"))
        .filter_map(|l| l.split_once(": Subtitle: ").map(|(_, r)| r))
        .position(|r| {
            let codec = r
                .split_whitespace()
                .next()
                .unwrap_or("")
                .trim_end_matches(',');
            matches!(
                codec,
                "subrip" | "srt" | "ass" | "ssa" | "mov_text" | "webvtt" | "text" | "subviewer"
            )
        })
}

pub(super) fn stream_sig(text: &str) -> Vec<String> {
    text.lines()
        .filter(|l| l.contains("Stream #"))
        .filter_map(|l| {
            let (kind, rest) = ["Video", "Audio"]
                .into_iter()
                .find_map(|k| l.split_once(&format!(": {k}: ")).map(|(_, r)| (k, r)))?;
            let words: Vec<&str> = rest
                .split_whitespace()
                .map(|w| w.trim_end_matches(','))
                .collect();
            let near = |m: &str, d: isize| {
                words
                    .iter()
                    .position(|w| *w == m)
                    .and_then(|i| words.get(i.wrapping_add_signed(d)))
                    .copied()
                    .unwrap_or("")
            };
            let size = words
                .iter()
                .find(|w| {
                    w.split_once('x')
                        .is_some_and(|(a, b)| a.parse::<u32>().is_ok() && b.parse::<u32>().is_ok())
                })
                .copied()
                .unwrap_or("");
            Some(format!(
                "{kind} {} {size} {} {} {}",
                words.first().copied().unwrap_or(""),
                near("fps", -1),
                near("Hz", -1),
                near("Hz", 1)
            ))
        })
        .collect()
}

pub(super) fn parse_probe(text: &str) -> Info {
    let duration = text
        .split("Duration: ")
        .nth(1)
        .and_then(|s| s.get(..11))
        .and_then(|hms| {
            let mut parts = hms.split(':').map(|x| x.parse::<f64>().ok());
            Some(parts.next()?? * 3600.0 + parts.next()?? * 60.0 + parts.next()??)
        });
    Info {
        duration,
        has_audio: text.contains("Audio:"),
        has_video: text.contains("Video:"),
    }
}

pub(super) fn run_ffmpeg(
    args: &[String],
    duration: Option<f64>,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(f32),
) -> Result<(), String> {
    let mut child = command(ffmpeg())
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(spawn_err)?;
    let mut stderr = child.stderr.take().expect("piped stderr");
    let errors = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = stderr.read_to_string(&mut s);
        s
    });
    let stdout = BufReader::new(child.stdout.take().expect("piped stdout"));
    let mut speed = None;
    for line in stdout.lines().map_while(Result::ok) {
        if cancel.load(Ordering::Relaxed) {
            let _ = child.kill();
            break;
        }
        if let Some(s) = parse_speed(&line) {
            speed = Some(s);
        }
        if let (Some(d), Some(us)) = (duration, line.strip_prefix("out_time_us=")) {
            if let Ok(us) = us.trim().parse::<f64>() {
                SPEED.set(speed);
                progress((us / 1e6 / d).clamp(0.0, 1.0) as f32);
            }
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    let err = errors.join().unwrap_or_default();
    if cancel.load(Ordering::Relaxed) {
        return Err("cancelled".into());
    }
    if status.success() {
        Ok(())
    } else {
        Err(err
            .lines()
            .rev()
            .map(str::trim)
            .find(|l| !l.is_empty())
            .unwrap_or("ffmpeg failed")
            .to_string())
    }
}

pub(super) fn hw_encoder() -> Option<&'static str> {
    static E: OnceLock<Option<&'static str>> = OnceLock::new();
    *E.get_or_init(|| {
        ["h264_nvenc", "h264_qsv", "h264_amf"]
            .into_iter()
            .find(|enc| {
                command(ffmpeg())
                    .args([
                        "-hide_banner",
                        "-loglevel",
                        "error",
                        "-f",
                        "lavfi",
                        "-i",
                        "color=s=256x256:d=0.1",
                    ])
                    .args(["-frames:v", "1", "-c:v", enc, "-f", "null", "-"])
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status()
                    .is_ok_and(|s| s.success())
            })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_probe_output() {
        let info = parse_probe("  Duration: 00:01:02.50, start: 0\n Stream #0:0: Video: h264\n Stream #0:1: Audio: aac");
        assert_eq!(
            info,
            Info {
                duration: Some(62.5),
                has_audio: true,
                has_video: true
            }
        );
        assert_eq!(parse_probe("Duration: N/A, bitrate").duration, None);
    }

    #[test]
    fn parses_speed() {
        assert_eq!(parse_speed("speed=1.85x"), Some(1.85));
        assert_eq!(parse_speed("speed=  12x"), Some(12.0));
        assert_eq!(parse_speed("speed=N/A"), None);
    }

    #[test]
    fn finds_text_subtitles_and_stream_signatures() {
        let text = "  Stream #0:0: Video: h264 (High), yuv420p(tv, bt709), 1920x1080 [SAR 1:1 DAR 16:9], 30 fps, 30 tbr\n  Stream #0:1(eng): Audio: aac (LC), 48000 Hz, stereo, fltp\n  Stream #0:2: Subtitle: hdmv_pgs_subtitle\n  Stream #0:3: Subtitle: subrip\n";
        assert_eq!(text_subtitle_index(text), Some(1));
        assert_eq!(text_subtitle_index("Stream #0:0: Video: h264"), None);
        assert_eq!(
            stream_sig(text),
            vec!["Video h264 1920x1080 30  ", "Audio aac   48000 stereo"]
        );
    }
}
