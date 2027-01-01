mod args;
mod ffmpeg;
mod join;
mod image;
pub(super) mod pdf;
mod document;
mod programs;
mod paths;

use crate::converter::config::{Category, Preset};
use crate::converter::formats::{detect, ext_of};
use crate::converter::{archive, pdfmerge};
use std::{
    cell::Cell,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        mpsc,
    },
};
use ffmpeg::ffmpeg_convert;
pub(super) use ffmpeg::find_ffmpeg;
use join::{join, slideshow, subtitles};
use image::{favicon, lossless_png, remove_background, strip_gps_file};
use pdf::{compress_pdf, images_to_pdf, pdf_pages};
pub(super) use pdf::write_pdf;
use document::{markdown, ocr_image, ocr_pdf, office, transcribe};
pub(super) use document::soffice;
pub(super) use programs::{command, path_dirs};
use paths::{slug, stem, unique_path};
pub(super) use paths::file_name;

pub enum Event {
    Progress {
        index: usize,
        total: usize,
        fraction: Option<f32>,
        name: String,
        speed: Option<f32>,
    },
    Done {
        outputs: Vec<PathBuf>,
        failed: Vec<String>,
        total: usize,
    },
    Failed(String),
    Cancelled,
}

pub struct Job {
    pub files: Vec<PathBuf>,
    pub preset: Preset,
    pub out_dir: Option<PathBuf>,
    pub hardware: bool,
    pub parallel: usize,
    pub replace_original: bool,
}

enum Msg {
    Start(usize),
    Frac(usize, f32, Option<f32>),
    End(usize, Result<Vec<PathBuf>, String>),
}

thread_local! {
    static SPEED: Cell<Option<f32>> = const { Cell::new(None) };
}

pub fn run(job: Job, cancel: &AtomicBool, emit: &mut dyn FnMut(Event)) {
    let grouped = matches!(job.preset.format.as_str(), "merge" | "zip")
        || matches!(job.preset.op.as_str(), "join" | "slideshow")
        || job.preset.format == "pdf"
            && job.files.iter().all(|f| detect(f) == Some(Category::Image));
    let groups: Vec<Vec<PathBuf>> = if grouped {
        vec![job.files.clone()]
    } else {
        job.files.iter().map(|f| vec![f.clone()]).collect()
    };
    let total = groups.len();
    let light = groups
        .iter()
        .all(|g| matches!(detect(&g[0]), Some(Category::Image | Category::Audio)));
    let workers = if light {
        job.parallel.min(total).max(1)
    } else {
        1
    };
    let next = AtomicUsize::new(0);
    let (tx, rx) = mpsc::channel();
    let mut results: Vec<Option<Result<Vec<PathBuf>, String>>> = vec![None; total];
    std::thread::scope(|scope| {
        for _ in 0..workers {
            let tx = tx.clone();
            let (groups, job, next) = (&groups, &job, &next);
            scope.spawn(move || loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                if i >= groups.len() || cancel.load(Ordering::Relaxed) {
                    break;
                }
                let _ = tx.send(Msg::Start(i));
                let result = convert(&groups[i], job, cancel, &mut |f| {
                    let _ = tx.send(Msg::Frac(i, f, SPEED.take()));
                });
                if let Ok(outputs) = &result {
                    if job.replace_original
                        && !cancel.load(Ordering::Relaxed)
                        && replaceable(&groups[i], outputs)
                    {
                        crate::converter::sys::recycle(&groups[i]);
                    }
                }
                let _ = tx.send(Msg::End(i, result));
            });
        }
        drop(tx);
        let mut frac = vec![0f32; total];
        let mut done = 0;
        let mut name = String::new();
        let mut speed = None;
        for msg in rx {
            match msg {
                Msg::Start(i) => name = file_name(&groups[i][0]),
                Msg::Frac(i, f, s) => {
                    frac[i] = f;
                    speed = s.filter(|_| workers == 1);
                }
                Msg::End(i, result) => {
                    frac[i] = 1.0;
                    done += 1;
                    results[i] = Some(result);
                    continue;
                }
            }
            let overall = frac.iter().sum::<f32>() / total as f32;
            emit(Event::Progress {
                index: done.min(total - 1),
                total,
                fraction: (overall > 0.0).then_some(overall),
                name: name.clone(),
                speed,
            });
        }
    });
    if cancel.load(Ordering::Relaxed) {
        emit(Event::Cancelled);
        return;
    }
    let mut outputs = Vec::new();
    let mut failed = Vec::new();
    for (group, result) in groups.iter().zip(results) {
        match result {
            Some(Ok(p)) => outputs.extend(p),
            Some(Err(e)) => failed.push(format!("{}: {e}", file_name(&group[0]))),
            None => {}
        }
    }
    emit(if outputs.is_empty() {
        Event::Failed(failed.join(
            "
",
        ))
    } else {
        Event::Done {
            outputs,
            failed,
            total,
        }
    });
}

fn replaceable(sources: &[PathBuf], outputs: &[PathBuf]) -> bool {
    !outputs.is_empty()
        && outputs.iter().all(|o| {
            !sources.contains(o) && fs::metadata(o).is_ok_and(|m| m.is_file() && m.len() > 0)
        })
}

fn convert(
    group: &[PathBuf],
    job: &Job,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(f32),
) -> Result<Vec<PathBuf>, String> {
    let input = &group[0];
    let category = detect(input).ok_or("unsupported file type")?;
    let in_ext = ext_of(input);
    let p = &job.preset;
    let fmt = if p.format.is_empty() {
        in_ext.clone()
    } else {
        p.format.clone()
    };
    let suffix = (fmt == in_ext || !p.op.is_empty())
        .then(|| slug(&p.name))
        .or_else(|| (fmt == "nobg").then(|| "nobg".into()));
    let dir = match &job.out_dir {
        Some(d) => d.clone(),
        None => input.parent().map(Path::to_path_buf).unwrap_or_default(),
    };
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    if category == Category::Document && in_ext == "pdf" && matches!(fmt.as_str(), "png" | "jpg") {
        return pdf_pages(input, &dir, &stem(input), &fmt, cancel, progress);
    }
    let out = if category == Category::Archive {
        archive::unique_dir(&dir, &stem(input))
    } else {
        let ext = match fmt.as_str() {
            "merge" => "pdf",
            "nobg" => "png",
            f => f,
        };
        unique_path(&dir, &stem(input), suffix.as_deref(), ext)
    };
    let result = match category {
        Category::Archive => archive::extract(input, &out),
        _ if fmt == "zip" => archive::zip(group, &out),
        Category::Document if in_ext == "pdf" && fmt == "merge" => pdfmerge::merge(group, &out),
        Category::Document if in_ext == "pdf" && fmt == "txt" => {
            ocr_pdf(input, &out, cancel, progress)
        }
        Category::Image if fmt == "txt" => ocr_image(input, &out, cancel),
        Category::Document if in_ext == "md" => markdown(input, &fmt, &out, cancel),
        Category::Document if in_ext == "pdf" && fmt == "pdf" => {
            compress_pdf(input, &out, p.quality, cancel)
        }
        _ if fmt == "nobg" => remove_background(input, &out, cancel),
        Category::Audio if fmt == "srt" => transcribe(input, &out, cancel),
        Category::Document => office(input, &fmt, &out, cancel),
        Category::Image if p.favicon => favicon(input, &out, cancel, progress),
        Category::Image if p.lossless => lossless_png(input, &out, cancel, progress),
        Category::Image if p.strip_gps => strip_gps_file(input, &out),
        Category::Image if fmt == "pdf" => images_to_pdf(group, &out, p, cancel, progress),
        _ if p.op == "join" => join(
            group,
            &out,
            &fmt,
            category,
            p,
            job.hardware,
            cancel,
            progress,
        ),
        Category::Image if p.op == "slideshow" => slideshow(group, &out, cancel, progress),
        Category::Video if fmt == "srt" => subtitles(input, &out, cancel, progress).or_else(|e| {
            if e.starts_with("no text subtitle") {
                transcribe(input, &out, cancel)
            } else {
                Err(e)
            }
        }),
        _ => ffmpeg_convert(
            input,
            &out,
            &fmt,
            category,
            p,
            job.hardware,
            cancel,
            progress,
        ),
    };
    if result.is_err() {
        let _ = fs::remove_file(&out);
    }
    result.map(|_| vec![out])
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::ffmpeg::ffmpeg;
    use std::env;

    #[test]
    fn replaces_only_with_real_output() {
        let dir = env::temp_dir().join(format!("cc-rep-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let (src, out, empty) = (dir.join("a.png"), dir.join("a.jpg"), dir.join("e.jpg"));
        fs::write(&out, b"x").unwrap();
        fs::write(&empty, b"").unwrap();
        let src = [src];
        assert!(replaceable(&src, std::slice::from_ref(&out)));
        assert!(!replaceable(&src, &[empty]));
        assert!(!replaceable(&src, &[dir.join("missing.jpg")]));
        assert!(!replaceable(&src, &[]));
        assert!(!replaceable(
            std::slice::from_ref(&out),
            std::slice::from_ref(&out)
        ));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    #[ignore = "needs ffmpeg with libaom, libwebp and libvpx"]
    fn real_ffmpeg_round_trip() {
        if command(ffmpeg()).arg("-version").output().is_err() {
            return;
        }
        let dir = env::temp_dir().join(format!("cc-ff-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let src = dir.join("clip.mp4");
        let made = command(ffmpeg())
            .args([
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc=s=321x241:d=2",
                "-f",
                "lavfi",
                "-i",
                "sine=d=2",
            ])
            .args(["-shortest", "-pix_fmt", "yuv420p", "-vf", "scale=320:240"])
            .arg(&src)
            .status()
            .unwrap();
        assert!(made.success());
        assert!(command(ffmpeg())
            .args([
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc=s=320x240:d=1"
            ])
            .args([
                "-vf",
                "setparams=colorspace=bt2020nc:color_primaries=bt2020:color_trc=smpte2084,format=yuv420p10le",
                "-c:v",
                "libx265",
                "-x265-params",
                "colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc:log-level=error",
            ])
            .arg(dir.join("hdr.mp4"))
            .status()
            .unwrap()
            .success());
        let png = dir.join("pic.png");
        assert!(command(ffmpeg())
            .args([
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc=s=99x77:d=1",
                "-frames:v",
                "1"
            ])
            .arg(&png)
            .status()
            .unwrap()
            .success());
        let cases: Vec<(PathBuf, Preset)> = vec![
            (
                src.clone(),
                Preset {
                    trim_start: 0.5,
                    trim_end: 1.5,
                    ..Preset::named("Trim", Category::Video)
                },
            ),
            (src.clone(), Preset::convert_to("webp")),
            (
                src.clone(),
                Preset {
                    op: "speed2".into(),
                    ..Preset::named("2x speed", Category::Video)
                },
            ),
            (
                dir.join("hdr.mp4"),
                Preset {
                    op: "hdr".into(),
                    ..Preset::named("HDR to SDR", Category::Video)
                },
            ),
            (
                src.clone(),
                Preset {
                    op: "thumb".into(),
                    format: "jpg".into(),
                    ..Preset::named("Thumbnail", Category::Video)
                },
            ),
            (
                src.clone(),
                Preset {
                    op: "sheet".into(),
                    format: "jpg".into(),
                    ..Preset::named("Contact sheet", Category::Video)
                },
            ),
            (src.clone(), Preset::convert_to("webm")),
            (src.clone(), Preset::convert_to("gif")),
            (src.clone(), Preset::convert_to("mp3")),
            (src.clone(), Preset::convert_to("mkv")),
            (
                src.clone(),
                Preset {
                    max_size_mb: 0.1,
                    ..Preset::named("Tiny", Category::Video)
                },
            ),
            (png.clone(), Preset::convert_to("jpg")),
            (png.clone(), Preset::convert_to("webp")),
            (png.clone(), Preset::convert_to("ico")),
            (png.clone(), Preset::convert_to("avif")),
            (png.clone(), Preset::convert_to("pdf")),
            (dir.join("pic.pdf"), Preset::convert_to("png")),
            (
                png.clone(),
                Preset {
                    scale_pct: 50,
                    rotate: 90,
                    ..Preset::named("Half", Category::Image)
                },
            ),
        ];
        let cancel = AtomicBool::new(false);
        for (file, preset) in cases {
            let name = preset.name.clone();
            let mut outcome = None;
            run(
                Job {
                    files: vec![file],
                    preset,
                    out_dir: None,
                    hardware: false,
                    parallel: 1,
                    replace_original: false,
                },
                &cancel,
                &mut |e| {
                    if let Event::Done { outputs, .. } = &e {
                        outcome = Some(Ok(outputs[0].clone()));
                    } else if let Event::Failed(msg) = &e {
                        outcome = Some(Err(msg.clone()));
                    }
                },
            );
            let out = outcome.unwrap().unwrap_or_else(|e| panic!("{name}: {e}"));
            assert!(fs::metadata(&out).unwrap().len() > 0, "{name}");
        }
        let srt = dir.join("subs.srt");
        fs::write(&srt, "1\n00:00:00,000 --> 00:00:01,000\nhello\n").unwrap();
        let withsubs = dir.join("withsubs.mp4");
        assert!(command(ffmpeg())
            .args(["-loglevel", "error", "-i"])
            .arg(&src)
            .arg("-i")
            .arg(&srt)
            .args(["-c", "copy", "-c:s", "mov_text"])
            .arg(&withsubs)
            .status()
            .unwrap()
            .success());
        let png2 = dir.join("pic2.png");
        fs::copy(&png, &png2).unwrap();
        let src2 = dir.join("clip2.mp4");
        fs::copy(&src, &src2).unwrap();
        let odd = dir.join("odd.mp4");
        assert!(command(ffmpeg())
            .args([
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc=s=160x120:d=1"
            ])
            .args(["-pix_fmt", "yuv420p"])
            .arg(&odd)
            .status()
            .unwrap()
            .success());
        let wav1 = dir.join("a.wav");
        let wav2 = dir.join("b.wav");
        for w in [&wav1, &wav2] {
            assert!(command(ffmpeg())
                .args(["-loglevel", "error", "-f", "lavfi", "-i", "sine=d=1"])
                .arg(w)
                .status()
                .unwrap()
                .success());
        }
        let join = |name: &str, files: Vec<PathBuf>, preset: Preset| {
            let mut outcome = None;
            run(
                Job {
                    files,
                    preset,
                    out_dir: None,
                    hardware: false,
                    parallel: 1,
                    replace_original: false,
                },
                &cancel,
                &mut |e| {
                    if let Event::Done { outputs, .. } = &e {
                        outcome = Some(Ok(outputs[0].clone()));
                    } else if let Event::Failed(msg) = &e {
                        outcome = Some(Err(msg.clone()));
                    }
                },
            );
            let out = outcome.unwrap().unwrap_or_else(|e| panic!("{name}: {e}"));
            assert!(fs::metadata(&out).unwrap().len() > 0, "{name}");
        };
        let op = |name: &str, op: &str, category| Preset {
            op: op.into(),
            ..Preset::named(name, category)
        };
        join("srt", vec![withsubs], Preset::convert_to("srt"));
        join(
            "join copy",
            vec![src.clone(), src2.clone()],
            op("Join", "join", Category::Video),
        );
        join(
            "join reencode",
            vec![src.clone(), odd],
            op("Join", "join", Category::Video),
        );
        join(
            "join audio",
            vec![wav1, wav2],
            op("Join", "join", Category::Audio),
        );
        join(
            "slideshow",
            vec![png, png2],
            Preset {
                format: "mp4".into(),
                ..op("Slideshow", "slideshow", Category::Image)
            },
        );
        fs::remove_dir_all(dir).unwrap();
    }
}
