use crate::converter::config::{Category, Preset};
use crate::converter::formats::ext_of;
use std::{
    path::Path,
    sync::OnceLock,
};
use super::ffmpeg::{Info, ffmpeg};
use super::programs::command;

pub(super) const WHITE_BG: &str = "format=rgba,split[fg][bg];[bg]lutrgb=r=255:g=255:b=255:a=255[w];[w][fg]overlay=format=auto,format=rgb24";
const MIB_KBIT: f64 = 8192.0;
const RINGTONE_MAX_SECS: &str = "40";

pub(super) fn trim_span(p: &Preset, duration: Option<f64>) -> Option<f64> {
    duration.map(|d| {
        let end = if p.trim_end > 0.0 {
            d.min(f64::from(p.trim_end))
        } else {
            d
        };
        (end - f64::from(p.trim_start)).max(0.1)
    })
}

pub(super) fn has_ops(p: &Preset) -> bool {
    !p.op.is_empty()
        || p.trim_start > 0.0
        || p.trim_end > 0.0
        || p.max_size_mb > 0.0
        || p.max_dim > 0
        || (p.scale_pct > 0 && p.scale_pct < 100)
        || p.quality > 0
        || p.bitrate_kbps > 0
        || p.fps > 0
        || p.rotate > 0
        || p.volume_db != 0.0
        || p.normalize
        || p.trim_silence
        || p.mono
        || p.mute
        || p.strip_metadata
        || !p.args.trim().is_empty()
}

pub(super) fn base_args(input: &Path) -> Vec<String> {
    let mut a: Vec<String> = [
        "-hide_banner",
        "-nostdin",
        "-y",
        "-loglevel",
        "error",
        "-progress",
        "pipe:1",
        "-nostats",
        "-i",
    ]
    .map(String::from)
    .to_vec();
    a.push(input.to_string_lossy().into());
    a
}

pub(super) fn image_filters(p: &Preset) -> Vec<String> {
    let mut vf = Vec::new();
    if let Some((w, h)) = parse_ratio(&p.crop) {
        vf.push(format!(
            "crop='if(gte(iw/ih,{w}/{h}),ih*{w}/{h},iw)':'if(gte(iw/ih,{w}/{h}),ih,iw*{h}/{w})'"
        ));
    }
    if p.grayscale {
        vf.push("hue=s=0".into());
    }
    match p.rotate {
        90 => vf.push("transpose=1".into()),
        180 => vf.push("transpose=1,transpose=1".into()),
        270 => vf.push("transpose=2".into()),
        _ => {}
    }
    if p.scale_pct > 0 && p.scale_pct < 100 {
        vf.push(format!(
            "scale=trunc(iw*{0}/200)*2:trunc(ih*{0}/200)*2",
            p.scale_pct
        ));
    }
    if p.max_dim > 0 {
        vf.push(format!(
            "scale=w='if(gte(iw,ih),min(iw,{0}),-2)':h='if(gte(iw,ih),-2,min(ih,{0}))'",
            p.max_dim
        ));
    }
    if p.fps > 0 {
        vf.push(format!("fps={}", p.fps));
    }
    vf
}

fn parse_ratio(s: &str) -> Option<(u32, u32)> {
    let (w, h) = s.split_once(':')?;
    let (w, h) = (w.parse().ok()?, h.parse().ok()?);
    (w > 0 && h > 0).then_some((w, h))
}

fn audio_edit_filters(p: &Preset, duration: Option<f64>) -> (Vec<String>, Vec<String>) {
    let mut head = Vec::new();
    let mut tail = Vec::new();
    let start = f64::from(p.cut_start.max(0.0));
    if start > 0.0 || p.cut_len > 0.0 {
        let mut t = format!("atrim=start={start}");
        if p.cut_len > 0.0 {
            t.push_str(&format!(":duration={}", p.cut_len));
        }
        head.push(t);
        head.push("asetpts=PTS-STARTPTS".into());
    }
    if p.fade_s > 0.0 {
        let len = match (duration.map(|d| d - start), p.cut_len > 0.0) {
            (Some(a), true) => Some(a.min(f64::from(p.cut_len))),
            (Some(a), false) => Some(a),
            (None, true) => Some(f64::from(p.cut_len)),
            (None, false) => None,
        };
        let fade = len.map_or(f64::from(p.fade_s), |l| f64::from(p.fade_s).min(l / 2.0));
        tail.push(format!("afade=t=in:d={fade:.3}"));
        if let Some(l) = len {
            tail.push(format!("afade=t=out:st={:.3}:d={fade:.3}", l - fade));
        }
    }
    if p.speed > 0.0 && p.speed != 1.0 {
        tail.push(format!("atempo={}", p.speed.clamp(0.5, 100.0)));
    }
    (head, tail)
}

pub fn target_bitrates(max_mb: f32, duration: Option<f64>, audio: bool) -> Option<(u32, u32)> {
    let d = duration.filter(|d| *d > 0.0)?;
    if max_mb <= 0.0 {
        return None;
    }
    let total = (f64::from(max_mb) * MIB_KBIT * 0.92 / d) as u32;
    let a = if audio { (total / 8).clamp(32, 128) } else { 0 };
    Some((total.saturating_sub(a).max(50), a))
}

pub(super) fn push(a: &mut Vec<String>, items: &[&str]) {
    a.extend(items.iter().map(|s| s.to_string()));
}

pub fn build_args(
    input: &Path,
    out: &Path,
    fmt: &str,
    category: Category,
    p: &Preset,
    info: &Info,
    encoder: Option<&str>,
) -> Vec<String> {
    let mut a = base_args(input);
    if p.trim_start > 0.0 {
        a.extend(["-ss".into(), p.trim_start.to_string()]);
    }
    if p.trim_end > 0.0 {
        a.extend(["-to".into(), p.trim_end.to_string()]);
    }
    let mut vf = image_filters(p);
    let mut af: Vec<String> = Vec::new();
    let audio_out = matches!(
        fmt,
        "mp3" | "wav" | "flac" | "opus" | "ogg" | "m4a" | "m4r" | "aac"
    );
    let h264 = matches!(fmt, "mp4" | "m4v" | "mov" | "mkv");
    let anim_gif_in = category == Category::Image && ext_of(input) == "gif";
    let audio = info.has_audio && !p.mute;
    let target = target_bitrates(p.max_size_mb, info.duration, audio);
    let crf = |default: u32| {
        if p.quality > 0 {
            51 - p.quality.min(100) * 33 / 100
        } else {
            default
        }
    };

    if category == Category::Image && matches!(fmt, "jpg" | "bmp") {
        vf.push(WHITE_BG.into());
    }
    match p.op.as_str() {
        "speed2" => {
            vf.push("setpts=PTS/2".into());
            af.push("atempo=2".into());
        }
        "hdr" => vf.push(hdr_chain(ffmpeg_filters()).into()),
        "thumb" => {
            if let Some(d) = info.duration {
                a.extend(["-ss".into(), format!("{:.2}", d * 0.1)]);
            }
        }
        "sheet" => vf.push(sheet_filter(info.duration)),
        _ => {}
    }
    match fmt {
        "webp" if category == Category::Video => {
            if p.fps == 0 {
                vf.push("fps=15".into());
            }
            if p.max_dim == 0 && p.scale_pct == 0 {
                vf.push("scale='min(iw,480)':-2".into());
            }
        }
        "ico" => vf.push(
            "scale=w='min(iw,256)':h='min(ih,256)':force_original_aspect_ratio=decrease".into(),
        ),
        "gif" => {
            if category == Category::Video {
                if p.fps == 0 {
                    vf.push("fps=15".into());
                }
                if p.max_dim == 0 && p.scale_pct == 0 {
                    vf.push("scale='min(iw,480)':-2".into());
                }
            }
            vf.push("split[a][b];[a]palettegen[p];[b][p]paletteuse".into());
        }
        _ => {}
    }
    if h264 || fmt == "webm" {
        vf.push("scale=trunc(iw/2)*2:trunc(ih/2)*2".into());
    }

    if p.volume_db != 0.0 {
        af.push(format!("volume={}dB", p.volume_db));
    }
    if p.normalize {
        af.push("loudnorm=I=-14:TP=-1.5:LRA=11".into());
    }
    if p.trim_silence {
        af.push(
            "silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse"
                .into(),
        );
    }

    let (edit_head, edit_tail) = audio_edit_filters(p, info.duration);
    af.splice(0..0, edit_head);
    af.extend(edit_tail);

    let abr = |default: u32| -> String {
        let kbps = match (p.bitrate_kbps, target) {
            (b, _) if b > 0 => b,
            (_, Some((_, a))) if a > 0 => a,
            _ => default,
        };
        format!("{kbps}k")
    };

    match fmt {
        "mp4" | "m4v" | "mov" | "mkv" => {
            let enc = encoder.unwrap_or("libx264");
            push(&mut a, &["-c:v", enc]);
            match (enc, target) {
                (_, Some((v, _))) => {
                    a.extend([
                        "-b:v".into(),
                        format!("{v}k"),
                        "-maxrate".into(),
                        format!("{v}k"),
                        "-bufsize".into(),
                        format!("{}k", v * 2),
                    ]);
                }
                ("h264_nvenc", None) => a.extend([
                    "-preset".into(),
                    "p5".into(),
                    "-cq".into(),
                    crf(24).to_string(),
                ]),
                ("h264_qsv", None) => a.extend(["-global_quality".into(), crf(24).to_string()]),
                ("h264_amf", None) => a.extend([
                    "-rc".into(),
                    "cqp".into(),
                    "-qp_i".into(),
                    crf(22).to_string(),
                    "-qp_p".into(),
                    crf(24).to_string(),
                ]),
                (_, None) => a.extend([
                    "-preset".into(),
                    "medium".into(),
                    "-crf".into(),
                    crf(23).to_string(),
                ]),
            }
            push(&mut a, &["-pix_fmt", "yuv420p"]);
            if audio {
                a.extend(["-c:a".into(), "aac".into(), "-b:a".into(), abr(160)]);
            }
            if fmt != "mkv" {
                push(&mut a, &["-movflags", "+faststart"]);
            }
        }
        "webm" => {
            push(
                &mut a,
                &[
                    "-c:v",
                    "libvpx-vp9",
                    "-row-mt",
                    "1",
                    "-deadline",
                    "good",
                    "-cpu-used",
                    "4",
                ],
            );
            match target {
                Some((v, _)) => a.extend(["-b:v".into(), format!("{v}k")]),
                None => a.extend([
                    "-crf".into(),
                    crf(33).to_string(),
                    "-b:v".into(),
                    "0".into(),
                ]),
            }
            if audio {
                a.extend(["-c:a".into(), "libopus".into(), "-b:a".into(), abr(128)]);
            }
        }
        "avi" => {
            push(&mut a, &["-c:v", "mpeg4", "-q:v", "4"]);
            if audio {
                push(&mut a, &["-c:a", "libmp3lame", "-q:a", "3"]);
            }
        }
        "gif" => push(&mut a, &["-loop", "0", "-an"]),
        "mp3" => {
            push(&mut a, &["-vn", "-c:a", "libmp3lame"]);
            if p.bitrate_kbps > 0 || target.is_some() {
                a.extend(["-b:a".into(), abr(192)]);
            } else {
                push(&mut a, &["-q:a", "2"]);
            }
        }
        "m4a" | "aac" => a.extend([
            "-vn".into(),
            "-c:a".into(),
            "aac".into(),
            "-b:a".into(),
            abr(192),
        ]),
        "m4r" => push(
            &mut a,
            &[
                "-vn",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-t",
                RINGTONE_MAX_SECS,
                "-f",
                "ipod",
            ],
        ),
        "wav" => push(&mut a, &["-vn", "-c:a", "pcm_s16le"]),
        "flac" => push(&mut a, &["-vn", "-c:a", "flac"]),
        "opus" => a.extend([
            "-vn".into(),
            "-c:a".into(),
            "libopus".into(),
            "-b:a".into(),
            abr(128),
        ]),
        "ogg" => {
            push(&mut a, &["-vn", "-c:a", "libvorbis"]);
            if p.bitrate_kbps > 0 || target.is_some() {
                a.extend(["-b:a".into(), abr(160)]);
            } else {
                push(&mut a, &["-q:a", "5"]);
            }
        }
        "jpg" => {
            let q = if p.quality > 0 {
                2 + (100 - p.quality.min(100)) * 29 / 99
            } else {
                3
            };
            a.extend([
                "-q:v".into(),
                q.to_string(),
                "-frames:v".into(),
                "1".into(),
                "-update".into(),
                "1".into(),
            ]);
        }
        "png" | "bmp" | "tiff" => push(&mut a, &["-frames:v", "1", "-update", "1"]),
        "ico" => push(&mut a, &["-frames:v", "1"]),
        "avif" => {
            push(
                &mut a,
                &[
                    "-c:v",
                    "libaom-av1",
                    "-still-picture",
                    "1",
                    "-frames:v",
                    "1",
                ],
            );
            a.extend(["-crf".into(), crf(30).to_string()]);
        }
        "webp" => {
            let q = if p.quality > 0 {
                p.quality.min(100)
            } else {
                85
            };
            if anim_gif_in || category == Category::Video {
                push(&mut a, &["-c:v", "libwebp_anim", "-loop", "0", "-an"]);
            } else {
                push(&mut a, &["-c:v", "libwebp", "-frames:v", "1"]);
            }
            a.extend(["-quality".into(), q.to_string()]);
        }
        _ => {}
    }
    if p.mute {
        a.push("-an".into());
    }
    if p.mono {
        push(&mut a, &["-ac", "1"]);
    }
    if p.strip_metadata {
        push(&mut a, &["-map_metadata", "-1"]);
    }
    if !vf.is_empty() && !audio_out {
        a.extend(["-vf".into(), vf.join(",")]);
    }
    if !af.is_empty() && !p.mute {
        a.extend(["-af".into(), af.join(",")]);
    }
    a.extend(crate::converter::config::split_args(&p.args).unwrap_or_default());
    a.push(out.to_string_lossy().into());
    a
}

pub fn hdr_chain(filters: &str) -> &'static str {
    if filters.contains(" zscale ") {
        "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p"
    } else if filters.contains(" tonemapx ") {
        "tonemapx=tonemap=hable:desat=0:p=bt709:t=bt709:m=bt709:r=tv:format=yuv420p"
    } else {
        "colorspace=all=bt709:iall=bt2020:fast=1,format=yuv420p"
    }
}

fn ffmpeg_filters() -> &'static str {
    static F: OnceLock<String> = OnceLock::new();
    F.get_or_init(|| {
        command(ffmpeg())
            .args(["-hide_banner", "-filters"])
            .output()
            .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
            .unwrap_or_default()
    })
}

pub fn sheet_filter(duration: Option<f64>) -> String {
    let fps = match duration.filter(|d| *d > 0.0) {
        Some(d) => format!("{:.5}", 12.0 / d),
        None => "0.1".into(),
    };
    format!("fps={fps},scale=320:-2,tile=4x3:padding=4")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn target_bitrate_fits_size() {
        let (v, a) = target_bitrates(10.0, Some(60.0), true).unwrap();
        let mb = f64::from(v + a) * 60.0 / MIB_KBIT;
        assert!(mb < 10.0 && mb > 8.5, "{mb}");
        assert_eq!(target_bitrates(10.0, None, true), None);
    }

    #[test]
    fn builds_expected_args() {
        let info = Info {
            duration: Some(10.0),
            has_audio: true,
            has_video: true,
        };
        let p = Preset::convert_to("mp4");
        let a = build_args(
            Path::new("in.mov"),
            Path::new("out.mp4"),
            "mp4",
            Category::Video,
            &p,
            &info,
            None,
        );
        assert!(a.windows(2).any(|w| w == ["-c:v", "libx264"]));
        assert!(a.contains(&"+faststart".to_string()));
        let a = build_args(
            Path::new("in.mov"),
            Path::new("out.mp3"),
            "mp3",
            Category::Video,
            &p,
            &info,
            None,
        );
        assert!(a.contains(&"-vn".to_string()) && !a.contains(&"-vf".to_string()));
        let small = Preset {
            max_size_mb: 8.0,
            ..Preset::default()
        };
        let a = build_args(
            Path::new("in.mp4"),
            Path::new("o.mp4"),
            "mp4",
            Category::Video,
            &small,
            &info,
            Some("h264_nvenc"),
        );
        assert!(a.contains(&"-maxrate".to_string()) && a.contains(&"h264_nvenc".to_string()));
        let custom = Preset {
            args: "-metadata \"title=a b\"".into(),
            ..p
        };
        let a = build_args(
            Path::new("in.mov"),
            Path::new("out.mp4"),
            "mp4",
            Category::Video,
            &custom,
            &info,
            None,
        );
        assert_eq!(a[a.len() - 3..], ["-metadata", "title=a b", "out.mp4"]);
    }

    fn args_for(p: &Preset, fmt: &str, category: Category, duration: Option<f64>) -> Vec<String> {
        let info = Info {
            duration,
            has_audio: true,
            has_video: true,
        };
        build_args(
            Path::new("in.mp4"),
            Path::new("out"),
            fmt,
            category,
            p,
            &info,
            None,
        )
    }

    fn has(a: &[String], pair: [&str; 2]) -> bool {
        a.windows(2).any(|w| w == pair)
    }

    #[test]
    fn builds_video_operation_args() {
        let trim = Preset {
            trim_start: 5.0,
            trim_end: 35.0,
            ..Preset::default()
        };
        let a = args_for(&trim, "mp4", Category::Video, Some(100.0));
        assert!(has(&a, ["-ss", "5"]) && has(&a, ["-to", "35"]));
        assert_eq!(trim_span(&trim, Some(100.0)), Some(30.0));
        assert_eq!(trim_span(&trim, Some(20.0)), Some(15.0));
        assert_eq!(trim_span(&Preset::default(), Some(20.0)), Some(20.0));
        assert!(has_ops(&trim));

        let speed = Preset {
            op: "speed2".into(),
            ..Preset::default()
        };
        let a = args_for(&speed, "mp4", Category::Video, Some(10.0));
        assert!(has(&a, ["-af", "atempo=2"]));
        assert!(a.iter().any(|x| x.starts_with("setpts=PTS/2")));

        let thumb = Preset {
            op: "thumb".into(),
            ..Preset::default()
        };
        let a = args_for(&thumb, "jpg", Category::Video, Some(100.0));
        assert!(has(&a, ["-ss", "10.00"]) && has(&a, ["-frames:v", "1"]));

        let sheet = Preset {
            op: "sheet".into(),
            ..Preset::default()
        };
        let a = args_for(&sheet, "jpg", Category::Video, Some(60.0));
        assert!(a
            .iter()
            .any(|x| x.contains("fps=0.20000,scale=320:-2,tile=4x3")));

        let a = args_for(&Preset::default(), "webp", Category::Video, Some(5.0));
        assert!(has(&a, ["-c:v", "libwebp_anim"]) && a.contains(&"-an".to_string()));
        assert!(a.iter().any(|x| x.contains("fps=15")));
    }

    #[test]
    fn picks_hdr_chain_by_available_filters() {
        assert!(hdr_chain(" TSC zscale  V->V").starts_with("zscale="));
        assert!(hdr_chain(" ... tonemapx  V->V").starts_with("tonemapx="));
        assert!(hdr_chain("").starts_with("colorspace="));
    }

    #[test]
    fn builds_image_and_audio_edit_args() {
        let crop = Preset {
            crop: "16:9".into(),
            grayscale: true,
            ..Preset::default()
        };
        let vf = image_filters(&crop);
        assert!(vf[0].starts_with("crop='if(gte(iw/ih,16/9)") && vf[1] == "hue=s=0");
        assert_eq!(parse_ratio("x"), None);
        assert_eq!(parse_ratio("0:1"), None);
        let p = Preset {
            cut_start: 5.0,
            cut_len: 30.0,
            fade_s: 2.0,
            speed: 1.5,
            ..Preset::default()
        };
        let (head, tail) = audio_edit_filters(&p, Some(100.0));
        assert_eq!(head[0], "atrim=start=5:duration=30");
        assert_eq!(
            tail,
            [
                "afade=t=in:d=2.000",
                "afade=t=out:st=28.000:d=2.000",
                "atempo=1.5"
            ]
        );
        let info = Info {
            duration: Some(100.0),
            has_audio: true,
            has_video: false,
        };
        let a = build_args(
            Path::new("in.mp3"),
            Path::new("o.m4r"),
            "m4r",
            Category::Audio,
            &p,
            &info,
            None,
        );
        assert!(a.windows(2).any(|w| w == ["-t", "40"]));
        assert!(a.windows(2).any(|w| w == ["-f", "ipod"]));
        assert!(a.iter().any(|x| x.starts_with("atrim=")));
    }
}
