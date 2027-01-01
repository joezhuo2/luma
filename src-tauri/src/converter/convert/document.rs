use crate::converter::config::Preset;
use crate::converter::formats::ext_of;
use crate::converter::tools::{self, Tool};
use crate::converter::{markdown as md, ocr};
use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Stdio,
    sync::atomic::{AtomicBool, Ordering},
};
use super::args::{WHITE_BG, base_args, image_filters};
use super::ffmpeg::{probe, run_ffmpeg};
use super::pdf::pdf_pages;
use super::programs::{command, path_dirs, run_tool, tool};
use super::paths::{move_file, next_id, stem};

pub fn soffice() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = ["ProgramFiles", "ProgramFiles(x86)"]
        .iter()
        .filter_map(env::var_os)
        .map(|p| PathBuf::from(p).join(r"LibreOffice\program\soffice.exe"))
        .collect();
    candidates.extend(path_dirs().into_iter().map(|d| d.join("soffice.exe")));
    candidates.into_iter().find(|p| p.exists())
}

pub(super) fn transcribe(input: &Path, out: &Path, cancel: &AtomicBool) -> Result<(), String> {
    let whisper = tool(Tool::Whisper)?;
    let name = crate::converter::config::whisper_model();
    let model = tools::model_path(&name);
    if !model.exists() {
        return Err(tools::needs_model(&name));
    }
    if !probe(input)?.has_audio {
        return Err("no audio to transcribe".into());
    }
    let wav = env::temp_dir().join(format!(
        "crystal-converter-{}-{}.wav",
        std::process::id(),
        next_id()
    ));
    let mut args = base_args(input);
    args.extend(["-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le"].map(String::from));
    args.push(wav.to_string_lossy().into());
    let mut cmd = command(whisper);
    cmd.args(tools::whisper_args(&model, &wav, &out.with_extension("")));
    let result = run_ffmpeg(&args, None, cancel, &mut |_| {}).and_then(|_| run_tool(cmd, cancel));
    let _ = fs::remove_file(&wav);
    result
}

pub(super) fn office(input: &Path, fmt: &str, out: &Path, cancel: &AtomicBool) -> Result<(), String> {
    let soffice = soffice().ok_or("LibreOffice is needed to convert documents")?;
    let tmp = env::temp_dir().join(format!(
        "crystal-converter-{}-{}",
        std::process::id(),
        next_id()
    ));
    fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let filter = if fmt == "txt" {
        "txt:Text (encoded):UTF8"
    } else {
        fmt
    };
    let mut cmd = command(soffice);
    if ext_of(input) == "pdf" {
        cmd.arg("--infilter=writer_pdf_import");
    }
    cmd.args([
        "--headless",
        "--norestore",
        "--convert-to",
        filter,
        "--outdir",
    ])
    .arg(&tmp)
    .arg(input);
    let produced = tmp.join(format!("{}.{fmt}", stem(input)));
    let result = run_tool(cmd, cancel).and_then(|_| {
        if produced.exists() {
            move_file(&produced, out)
        } else {
            Err("LibreOffice could not convert this file".into())
        }
    });
    let _ = fs::remove_dir_all(&tmp);
    result
}

fn write_text(out: &Path, text: String) -> Result<(), String> {
    if text.trim().is_empty() {
        return Err("no text found".into());
    }
    fs::write(out, text).map_err(|e| e.to_string())
}

pub(super) fn ocr_image(input: &Path, out: &Path, cancel: &AtomicBool) -> Result<(), String> {
    let tmp = env::temp_dir().join(format!(
        "crystal-converter-{}-{}.png",
        std::process::id(),
        next_id()
    ));
    let mut vf = image_filters(&Preset {
        max_dim: 4000,
        ..Preset::default()
    });
    vf.push(WHITE_BG.into());
    let mut args = base_args(input);
    args.extend(["-vf".into(), vf.join(","), "-frames:v".into(), "1".into()]);
    args.extend(["-update".into(), "1".into(), tmp.to_string_lossy().into()]);
    let text = run_ffmpeg(&args, None, cancel, &mut |_| {}).and_then(|_| ocr::recognize(&tmp));
    let _ = fs::remove_file(&tmp);
    write_text(out, text?)
}

pub(super) fn ocr_pdf(
    input: &Path,
    out: &Path,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(f32),
) -> Result<(), String> {
    let tmp = env::temp_dir().join(format!(
        "crystal-converter-{}-{}",
        std::process::id(),
        next_id()
    ));
    fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let result = (|| {
        let pages = pdf_pages(input, &tmp, "page", "png", cancel, &mut |f| {
            progress(f / 2.0)
        })?;
        let mut texts = Vec::new();
        for (i, page) in pages.iter().enumerate() {
            if cancel.load(Ordering::Relaxed) {
                return Err("cancelled".into());
            }
            texts.push(ocr::recognize(page)?);
            progress(0.5 + (i + 1) as f32 / pages.len() as f32 / 2.0);
        }
        write_text(out, texts.join("\n\n"))
    })();
    let _ = fs::remove_dir_all(&tmp);
    result
}

fn edge() -> Option<PathBuf> {
    ["ProgramFiles(x86)", "ProgramFiles"]
        .iter()
        .filter_map(env::var_os)
        .map(|p| PathBuf::from(p).join(r"Microsoft\Edge\Application\msedge.exe"))
        .find(|p| p.exists())
}

fn file_url(p: &Path) -> String {
    let s = p.to_string_lossy();
    format!(
        "file:///{}",
        s.replace('%', "%25")
            .replace('\\', "/")
            .replace(' ', "%20")
            .replace('#', "%23")
    )
}

pub(super) fn markdown(input: &Path, fmt: &str, out: &Path, cancel: &AtomicBool) -> Result<(), String> {
    let bytes = fs::read(input).map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&bytes);
    let body = md::to_html(text.trim_start_matches('\u{feff}'));
    let title = stem(input);
    if fmt == "html" {
        return fs::write(out, md::page(&title, &body, None)).map_err(|e| e.to_string());
    }
    let edge = edge().ok_or("Microsoft Edge is needed to convert Markdown to PDF")?;
    let tmp = env::temp_dir().join(format!(
        "crystal-converter-{}-{}",
        std::process::id(),
        next_id()
    ));
    fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let result = (|| {
        let abs = std::path::absolute(input).map_err(|e| e.to_string())?;
        let base = format!("{}/", file_url(abs.parent().unwrap_or(&abs)));
        let html = tmp.join("page.html");
        let pdf = tmp.join("page.pdf");
        fs::write(&html, md::page(&title, &body, Some(&base))).map_err(|e| e.to_string())?;
        let mut child = command(edge)
            .args(["--headless", "--disable-gpu", "--no-pdf-header-footer"])
            .arg(format!("--user-data-dir={}", tmp.join("profile").display()))
            .arg(format!("--print-to-pdf={}", pdf.display()))
            .arg(file_url(&html))
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| e.to_string())?;
        while child.try_wait().map_err(|e| e.to_string())?.is_none() {
            if cancel.load(Ordering::Relaxed) {
                let _ = child.kill();
                return Err("cancelled".into());
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        if pdf.exists() {
            move_file(&pdf, out)
        } else {
            Err("Microsoft Edge could not print this file".into())
        }
    })();
    let _ = fs::remove_dir_all(&tmp);
    result
}
