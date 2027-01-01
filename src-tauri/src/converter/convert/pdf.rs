use crate::converter::config::Preset;
use crate::converter::tools::{self, Tool};
use std::{
    env, fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};
use super::args::{WHITE_BG, base_args, image_filters};
use super::ffmpeg::run_ffmpeg;
use super::programs::{command, run_tool, tool};
use super::paths::{file_name, next_id, unique_path};

pub(super) fn pdf_pages(
    input: &Path,
    dir: &Path,
    stem: &str,
    fmt: &str,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(f32),
) -> Result<Vec<PathBuf>, String> {
    use windows::{
        core::HSTRING,
        Data::Pdf::{PdfDocument, PdfPageRenderOptions},
        Graphics::Imaging::BitmapEncoder,
        Storage::{
            StorageFile,
            Streams::{DataReader, InMemoryRandomAccessStream},
        },
        Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED},
    };
    let w = |e: windows::core::Error| format!("PDF: {}", e.message());
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
    let path = std::path::absolute(input).map_err(|e| e.to_string())?;
    let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(path.as_os_str()))
        .and_then(|op| op.join())
        .map_err(w)?;
    let doc = PdfDocument::LoadFromFileAsync(&file)
        .and_then(|op| op.join())
        .map_err(w)?;
    let count = doc.PageCount().map_err(w)?;
    let encoder = if fmt == "jpg" {
        BitmapEncoder::JpegEncoderId()
    } else {
        BitmapEncoder::PngEncoderId()
    }
    .map_err(w)?;
    let mut outputs = Vec::new();
    for i in 0..count {
        if cancel.load(Ordering::Relaxed) {
            return Err("cancelled".into());
        }
        let page = doc.GetPage(i).map_err(w)?;
        let size = page.Size().map_err(w)?;
        let options = PdfPageRenderOptions::new().map_err(w)?;
        options
            .SetDestinationWidth((size.Width * 2.0).round() as u32)
            .map_err(w)?;
        options.SetBitmapEncoderId(encoder).map_err(w)?;
        let stream = InMemoryRandomAccessStream::new().map_err(w)?;
        page.RenderWithOptionsToStreamAsync(&stream, &options)
            .and_then(|op| op.join())
            .map_err(w)?;
        let len = stream.Size().map_err(w)? as u32;
        let reader =
            DataReader::CreateDataReader(&stream.GetInputStreamAt(0).map_err(w)?).map_err(w)?;
        reader.LoadAsync(len).and_then(|op| op.join()).map_err(w)?;
        let mut bytes = vec![0u8; len as usize];
        reader.ReadBytes(&mut bytes).map_err(w)?;
        let suffix = (count > 1).then(|| format!("p{}", i + 1));
        let out = unique_path(dir, stem, suffix.as_deref(), fmt);
        fs::write(&out, bytes).map_err(|e| e.to_string())?;
        outputs.push(out);
        progress((i + 1) as f32 / count as f32);
    }
    Ok(outputs)
}

pub(super) fn compress_pdf(input: &Path, out: &Path, quality: u32, cancel: &AtomicBool) -> Result<(), String> {
    let mut cmd = command(tool(Tool::Ghostscript)?);
    cmd.args(tools::gs_args(input, out, quality));
    run_tool(cmd, cancel)
}

pub(super) fn images_to_pdf(
    group: &[PathBuf],
    out: &Path,
    p: &Preset,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(f32),
) -> Result<(), String> {
    let mut pages = Vec::new();
    for (i, img) in group.iter().enumerate() {
        let tmp = env::temp_dir().join(format!(
            "crystal-converter-{}-{}.jpg",
            std::process::id(),
            next_id()
        ));
        let mut vf = image_filters(p);
        vf.push(WHITE_BG.into());
        let mut args = base_args(img);
        args.extend([
            "-vf".into(),
            vf.join(","),
            "-frames:v".into(),
            "1".into(),
            "-q:v".into(),
            "2".into(),
        ]);
        args.extend(["-update".into(), "1".into(), tmp.to_string_lossy().into()]);
        let page = run_ffmpeg(&args, None, cancel, &mut |_| {})
            .and_then(|_| fs::read(&tmp).map_err(|e| e.to_string()));
        let _ = fs::remove_file(&tmp);
        pages.push(page.map_err(|e| format!("{}: {e}", file_name(img)))?);
        progress((i + 1) as f32 / group.len() as f32);
    }
    fs::write(out, pdf_from_jpegs(&pages)?).map_err(|e| e.to_string())
}

fn jpeg_info(d: &[u8]) -> Option<(u32, u32, u8)> {
    let mut i = 2;
    while i + 9 < d.len() {
        if d[i] != 0xFF || d[i + 1] == 0xFF {
            i += 1;
            continue;
        }
        let marker = d[i + 1];
        if matches!(marker, 0xC0..=0xC3 | 0xC5..=0xC7 | 0xC9..=0xCB | 0xCD..=0xCF) {
            let h = u16::from_be_bytes([d[i + 5], d[i + 6]]);
            let w = u16::from_be_bytes([d[i + 7], d[i + 8]]);
            return Some((u32::from(w), u32::from(h), d[i + 9]));
        }
        i += 2 + u16::from_be_bytes([d[i + 2], d[i + 3]]) as usize;
    }
    None
}

pub fn pdf_from_jpegs(pages: &[Vec<u8>]) -> Result<Vec<u8>, String> {
    let n = pages.len();
    let kids: Vec<String> = (0..n).map(|i| format!("{} 0 R", 3 + 3 * i)).collect();
    let mut objs: Vec<Vec<u8>> = vec![
        b"<< /Type /Catalog /Pages 2 0 R >>".to_vec(),
        format!("<< /Type /Pages /Kids [{}] /Count {n} >>", kids.join(" ")).into_bytes(),
    ];
    for (i, jpg) in pages.iter().enumerate() {
        let (w, h, comps) = jpeg_info(jpg).ok_or("unreadable JPEG page")?;
        let (pw, ph) = (w as f32 * 0.75, h as f32 * 0.75);
        let base = 3 + 3 * i;
        objs.push(
            format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {pw:.2} {ph:.2}] /Resources << /XObject << /Im0 {} 0 R >> >> /Contents {} 0 R >>",
                base + 1,
                base + 2
            )
            .into_bytes(),
        );
        let cs = match comps {
            1 => "/DeviceGray",
            4 => "/DeviceCMYK",
            _ => "/DeviceRGB",
        };
        let mut img = format!(
            "<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace {cs} /BitsPerComponent 8 /Filter /DCTDecode /Length {} >>\nstream\n",
            jpg.len()
        )
        .into_bytes();
        img.extend_from_slice(jpg);
        img.extend_from_slice(b"\nendstream");
        objs.push(img);
        let content = format!("q {pw:.2} 0 0 {ph:.2} 0 0 cm /Im0 Do Q");
        objs.push(
            format!(
                "<< /Length {} >>\nstream\n{content}\nendstream",
                content.len()
            )
            .into_bytes(),
        );
    }
    Ok(write_pdf(&objs))
}

pub fn write_pdf(objs: &[Vec<u8>]) -> Vec<u8> {
    let mut out = b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n".to_vec();
    let mut offsets = Vec::with_capacity(objs.len());
    for (i, body) in objs.iter().enumerate() {
        offsets.push(out.len());
        out.extend_from_slice(format!("{} 0 obj\n", i + 1).as_bytes());
        out.extend_from_slice(body);
        out.extend_from_slice(b"\nendobj\n");
    }
    let xref = out.len();
    out.extend_from_slice(format!("xref\n0 {}\n0000000000 65535 f \n", objs.len() + 1).as_bytes());
    for o in offsets {
        out.extend_from_slice(format!("{o:010} 00000 n \n").as_bytes());
    }
    out.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n",
            objs.len() + 1
        )
        .as_bytes(),
    );
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pdf_has_valid_xref() {
        let jpg = vec![
            0xFF, 0xD8, 0xFF, 0xC0, 0, 17, 8, 0, 16, 0, 32, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
            0xFF, 0xD9,
        ];
        assert_eq!(jpeg_info(&jpg), Some((32, 16, 3)));
        let pdf = pdf_from_jpegs(&[jpg.clone(), jpg]).unwrap();
        let text = String::from_utf8_lossy(&pdf);
        assert!(text.contains("/Count 2"));
        let xref: usize = text
            .rsplit("startxref\n")
            .next()
            .unwrap()
            .lines()
            .next()
            .unwrap()
            .parse()
            .unwrap();
        assert!(pdf[xref..].starts_with(b"xref"));
    }
}
