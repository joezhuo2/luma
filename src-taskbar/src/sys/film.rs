use super::capture;
use crate::canvas::{pcw, wide};
use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{ChildStdin, Command, Stdio};
use windows::core::{factory, s, w, Error, Interface, Result, GUID, HRESULT, PCSTR, PCWSTR};
use windows::Foundation::{TimeSpan, TypedEventHandler};
use windows::Graphics::Capture::{Direct3D11CaptureFramePool, GraphicsCaptureItem};
use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
use windows::Graphics::DirectX::DirectXPixelFormat;
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
use windows::Win32::Graphics::Dxgi::IDXGIDevice;
use windows::Win32::Graphics::Gdi::{CombineRgn, CreateRectRgn, CreateSolidBrush, DeleteObject, GetMonitorInfoW, MonitorFromRect, SetWindowRgn, MONITORINFO, MONITOR_DEFAULTTONEAREST, RGN_DIFF};
use windows::Win32::Media::Audio::*;
use windows::Win32::Media::MediaFoundation::*;
use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32};
use windows::Win32::System::Performance::{QueryPerformanceCounter, QueryPerformanceFrequency};
use windows::Win32::System::Threading::{CreateEventW, SetEvent};
use windows::Win32::System::WinRT::Direct3D11::{CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess};
use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;
use windows::Win32::UI::WindowsAndMessaging::*;

pub const FLAG: &str = "--film";
const SECOND: i64 = 10_000_000;
const SHORTEST: i64 = 140_000;
const LONGEST: i64 = 2_500_000;
const FRAME: i64 = SECOND / 60;
const SLEPT: i64 = 5 * SECOND;
const RATE: i64 = 48_000;
const LATE: i64 = RATE / 10;
const SLACK: i64 = RATE / 20;
const ROOM: u64 = 300 << 20;
const RING: i32 = 3;

#[derive(Clone, Debug, PartialEq)]
pub enum Told {
  Time(u32),
  Done(String),
  Failed(&'static str),
}

const LOST: &str = "The recording stopped early";
const NO_SCREEN: &str = "Windows did not let Luna record this screen";
const NO_FILE: &str = "The video could not be saved";
pub const CANCELLED: &str = "";
const WHY: [&str; 4] = [LOST, NO_SCREEN, NO_FILE, CANCELLED];

impl Told {
  fn line(&self) -> String {
    match self {
      Told::Time(s) => format!("time {s}"),
      Told::Done(p) => format!("done {p}"),
      Told::Failed(why) => format!("failed {}", WHY.iter().position(|w| w == why).unwrap_or(0)),
    }
  }

  fn read(line: &str) -> Option<Told> {
    let (what, rest) = line.split_once(' ')?;
    match what {
      "time" => Some(Told::Time(rest.parse().ok()?)),
      "done" => Some(Told::Done(rest.into())),
      "failed" => Some(Told::Failed(WHY.get(rest.parse::<usize>().ok()?).copied().unwrap_or(LOST))),
      _ => None,
    }
  }
}

pub struct Film(#[allow(dead_code)] ChildStdin);

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Order {
  pub area: RECT,
  pub sound: bool,
  pub mic: bool,
}

impl Order {
  fn args(&self) -> [String; 6] {
    let r = self.area;
    [r.left, r.top, r.right, r.bottom, self.sound as i32, self.mic as i32].map(|n| n.to_string())
  }

  fn read(args: &[String]) -> Option<(Order, PathBuf)> {
    let n: Vec<i32> = args.get(..6)?.iter().filter_map(|a| a.parse().ok()).collect();
    let [left, top, right, bottom, sound, mic] = n[..] else { return None };
    Some((Order { area: RECT { left, top, right, bottom }, sound: sound == 1, mic: mic == 1 }, args.get(6)?.into()))
  }
}

pub fn start(order: Order, dir: &Path, tell: impl Fn(Told) + Send + 'static) -> std::io::Result<Film> {
  use std::os::windows::process::CommandExt;
  const BREAKAWAY: u32 = 0x0100_0000;
  std::fs::create_dir_all(dir)?;
  let to = capture::free_name(dir, &capture::named("Recording"), "mp4");
  let run = |flags: u32| Command::new(std::env::current_exe()?).arg(FLAG).args(order.args()).arg(&to).creation_flags(flags).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn();
  let mut child = run(BREAKAWAY).or_else(|_| run(0))?;
  let (Some(input), Some(output)) = (child.stdin.take(), child.stdout.take()) else { return Err(std::io::ErrorKind::BrokenPipe.into()) };
  super::worker("film", move || {
    let mut ended = false;
    for told in BufReader::new(output).lines().map_while(|l| l.ok()).filter_map(|l| Told::read(&l)) {
      ended |= !matches!(told, Told::Time(_));
      tell(told);
    }
    let _ = child.wait();
    if !ended {
      tell(Told::Failed(LOST));
    }
  });
  Ok(Film(input))
}

#[derive(Clone, Copy)]
struct Signal(isize);

impl Signal {
  fn new() -> Result<Signal> {
    Ok(Signal(unsafe { CreateEventW(None, false, false, None) }?.0 as isize))
  }

  fn handle(self) -> HANDLE {
    HANDLE(self.0 as _)
  }

  fn set(self) {
    let _ = unsafe { SetEvent(self.handle()) };
  }
}

pub fn main(args: &[String]) -> i32 {
  let Some((order, to)) = Order::read(args) else { return 2 };
  super::com_worker();
  let say = |t: Told| {
    let mut out = std::io::stdout();
    let _ = writeln!(out, "{}", t.line());
    let _ = out.flush();
  };
  let Ok(stop) = Signal::new() else { return 1 };
  std::thread::spawn(move || {
    let _ = std::io::stdin().read(&mut [0u8; 1]);
    stop.set();
  });
  match record(&order, &to, stop, |s| say(Told::Time(s))) {
    Ok(()) => say(Told::Done(to.to_string_lossy().into_owned())),
    Err(why) => {
      let _ = std::fs::remove_file(&to);
      say(Told::Failed(why));
      return 1;
    }
  }
  0
}

fn crop(area: RECT, screen: RECT) -> Option<RECT> {
  let (left, top) = (area.left.max(screen.left) - screen.left, area.top.max(screen.top) - screen.top);
  let w = (area.right.min(screen.right) - screen.left - left) & !1;
  let h = (area.bottom.min(screen.bottom) - screen.top - top) & !1;
  (w >= 2 && h >= 2).then_some(RECT { left, top, right: left + w, bottom: top + h })
}

fn film_size(w: u32, h: u32) -> (u32, u32) {
  let (long, short) = (w.max(h) as f32, w.min(h) as f32);
  let k = (160.0 / short).max(1.0).min(4096.0 / long);
  let even = |v: u32| ((v as f32 * k).round() as u32 & !1).max(64);
  (even(w), even(h))
}

fn rate_of(w: u32, h: u32) -> u32 {
  ((w as u64 * h as u64 * 60 * 7 / 100) as u32).clamp(3_000_000, 40_000_000)
}

fn wait_for(since: i64, fresh: bool) -> i64 {
  (if fresh { SHORTEST } else { LONGEST } - since).max(0)
}

fn now() -> i64 {
  let (mut at, mut each) = (0, 1);
  let _ = unsafe { QueryPerformanceCounter(&mut at) };
  let _ = unsafe { QueryPerformanceFrequency(&mut each) };
  (at as i128 * SECOND as i128 / each.max(1) as i128) as i64
}

#[derive(Default)]
struct Track {
  from: i64,
  heard: VecDeque<[f32; 2]>,
}

impl Track {
  fn end(&self) -> i64 {
    self.from + self.heard.len() as i64
  }

  fn put(&mut self, at: i64, sound: &[[f32; 2]]) {
    let gap = at - self.end();
    let skip = if self.heard.is_empty() || gap.abs() > SLACK {
      self.heard.extend((0..gap.clamp(0, RATE * 10)).map(|_| [0.0; 2]));
      (-gap).clamp(0, sound.len() as i64) as usize
    } else {
      0
    };
    self.heard.extend(&sound[skip..]);
  }

  fn mix(&mut self, out: &mut [[f32; 2]]) {
    let n = self.heard.len().min(out.len());
    for (o, s) in out.iter_mut().zip(self.heard.drain(..n)) {
      *o = [o[0] + s[0], o[1] + s[1]];
    }
    self.from += out.len() as i64;
  }
}

struct Ear {
  id: String,
  client: IAudioClient,
  take: IAudioCaptureClient,
}

struct Source {
  flow: EDataFlow,
  ear: Option<Ear>,
  track: Track,
}

impl Source {
  fn new(flow: EDataFlow) -> Source {
    let mut s = Source { flow, ear: None, track: Track::default() };
    s.settle();
    s
  }

  fn settle(&mut self) {
    let open = || unsafe {
      let all: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
      let device = all.GetDefaultAudioEndpoint(self.flow, eConsole)?;
      let id = super::take(device.GetId()?);
      if self.ear.as_ref().is_some_and(|e| e.id == id) {
        return Ok(None);
      }
      let client: IAudioClient = device.Activate(CLSCTX_ALL, None)?;
      let format = WAVEFORMATEX { wFormatTag: 3, nChannels: 2, nSamplesPerSec: RATE as u32, nAvgBytesPerSec: RATE as u32 * 8, nBlockAlign: 8, wBitsPerSample: 32, cbSize: 0 };
      let back = if self.flow == eRender { AUDCLNT_STREAMFLAGS_LOOPBACK } else { 0 };
      client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY | back, SECOND, 0, &format, None)?;
      let take = client.GetService()?;
      client.Start()?;
      Ok::<_, Error>(Some(Ear { id, client, take }))
    };
    if let Ok(Some(new)) = open() {
      if let Some(old) = self.ear.replace(new) {
        let _ = unsafe { old.client.Stop() };
      }
    }
  }

  fn listen(&mut self, began: i64) {
    let Some(e) = &self.ear else { return };
    let mut hear = || unsafe {
      while e.take.GetNextPacketSize()? > 0 {
        let (mut data, mut n, mut flags, mut at) = (std::ptr::null_mut(), 0, 0, 0);
        e.take.GetBuffer(&mut data, &mut n, &mut flags, None, Some(&mut at))?;
        let silent = flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || data.is_null();
        let blank = if silent { vec![[0.0; 2]; n as usize] } else { vec![] };
        let sound = if silent { &blank[..] } else { std::slice::from_raw_parts(data as *const [f32; 2], n as usize) };
        let at = if flags & AUDCLNT_BUFFERFLAGS_TIMESTAMP_ERROR.0 as u32 != 0 { self.track.end() } else { ((at as i64 - began) as i128 * RATE as i128 / SECOND as i128) as i64 };
        self.track.put(at, sound);
        e.take.ReleaseBuffer(n)?;
      }
      Ok::<_, Error>(())
    };
    if hear().is_err() {
      self.ear = None;
    }
  }
}

struct Media {
  attributes: unsafe extern "system" fn(*mut Option<IMFAttributes>, u32) -> HRESULT,
  kind: unsafe extern "system" fn(*mut Option<IMFMediaType>) -> HRESULT,
  sample: unsafe extern "system" fn(*mut Option<IMFSample>) -> HRESULT,
  memory: unsafe extern "system" fn(u32, *mut Option<IMFMediaBuffer>) -> HRESULT,
  writer: unsafe extern "system" fn(PCWSTR, *mut std::ffi::c_void, *mut std::ffi::c_void, *mut Option<IMFSinkWriter>) -> HRESULT,
  manager: IMFDXGIDeviceManager,
  allocator: IMFVideoSampleAllocatorEx,
}

unsafe fn find<T: Copy>(lib: HMODULE, name: PCSTR) -> Result<T> {
  let f = GetProcAddress(lib, name).ok_or_else(Error::from_thread)?;
  Ok(std::mem::transmute_copy(&f))
}

unsafe fn made<T>(make: impl FnOnce(&mut Option<T>) -> HRESULT) -> Result<T> {
  let mut out = None;
  make(&mut out).ok()?;
  out.ok_or_else(Error::empty)
}

const fn pair(a: u32, b: u32) -> u64 {
  (a as u64) << 32 | b as u64
}

impl Media {
  unsafe fn new(device: &ID3D11Device) -> Result<Media> {
    let plat = LoadLibraryExW(w!("mfplat.dll"), None, LOAD_LIBRARY_SEARCH_SYSTEM32)?;
    let rw = LoadLibraryExW(w!("mfreadwrite.dll"), None, LOAD_LIBRARY_SEARCH_SYSTEM32)?;
    let start: unsafe extern "system" fn(u32, u32) -> HRESULT = find(plat, s!("MFStartup"))?;
    let share: unsafe extern "system" fn(*mut u32, *mut Option<IMFDXGIDeviceManager>) -> HRESULT = find(plat, s!("MFCreateDXGIDeviceManager"))?;
    let allocate: unsafe extern "system" fn(*const GUID, *mut Option<IMFVideoSampleAllocatorEx>) -> HRESULT = find(plat, s!("MFCreateVideoSampleAllocatorEx"))?;
    start(MF_VERSION, MFSTARTUP_LITE).ok()?;
    let mut token = 0;
    let manager = made(|o| share(&mut token, o))?;
    manager.ResetDevice(device, token)?;
    Ok(Media {
      attributes: find(plat, s!("MFCreateAttributes"))?,
      kind: find(plat, s!("MFCreateMediaType"))?,
      sample: find(plat, s!("MFCreateSample"))?,
      memory: find(plat, s!("MFCreateMemoryBuffer"))?,
      writer: find(rw, s!("MFCreateSinkWriterFromURL"))?,
      manager,
      allocator: made(|o| allocate(&IMFVideoSampleAllocatorEx::IID, o))?,
    })
  }

  unsafe fn kind(&self, major: GUID, sub: GUID, numbers: &[(GUID, u32)], pairs: &[(GUID, u64)]) -> Result<IMFMediaType> {
    let t = made(|o| (self.kind)(o))?;
    t.SetGUID(&MF_MT_MAJOR_TYPE, &major)?;
    t.SetGUID(&MF_MT_SUBTYPE, &sub)?;
    for (k, v) in numbers {
      t.SetUINT32(k, *v)?;
    }
    for (k, v) in pairs {
      t.SetUINT64(k, *v)?;
    }
    Ok(t)
  }

  unsafe fn picture(&self, sub: GUID, (w, h): (u32, u32), more: &[(GUID, u32)]) -> Result<IMFMediaType> {
    let t = self.kind(MFMediaType_Video, sub, more, &[(MF_MT_FRAME_SIZE, pair(w, h)), (MF_MT_FRAME_RATE, pair(60, 1)), (MF_MT_PIXEL_ASPECT_RATIO, pair(1, 1))])?;
    t.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
    Ok(t)
  }

  unsafe fn open(&self, to: &Path, from: (u32, u32), sound: bool, fast: bool) -> Result<Tape> {
    let how = made(|o| (self.attributes)(o, 4))?;
    how.SetUINT32(&MF_SINK_WRITER_DISABLE_THROTTLING, 1)?;
    how.SetGUID(&MF_TRANSCODE_CONTAINERTYPE, &MFTranscodeContainerType_MPEG4)?;
    if fast {
      how.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1)?;
      how.SetUnknown(&MF_SINK_WRITER_D3D_MANAGER, &self.manager)?;
    }
    let name = wide(&to.to_string_lossy());
    let writer: IMFSinkWriter = made(|o| (self.writer)(pcw(&name), std::ptr::null_mut(), how.as_raw(), o))?;
    let size = film_size(from.0, from.1);
    let video = writer.AddStream(&self.picture(
      MFVideoFormat_H264,
      size,
      &[
        (MF_MT_AVG_BITRATE, rate_of(size.0, size.1)),
        (MF_MT_MPEG2_PROFILE, eAVEncH264VProfile_High.0 as u32),
        (MF_MT_VIDEO_PRIMARIES, MFVideoPrimaries_BT709.0 as u32),
        (MF_MT_TRANSFER_FUNCTION, MFVideoTransFunc_709.0 as u32),
        (MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709.0 as u32),
        (MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235.0 as u32),
      ],
    )?)?;
    writer.SetInputMediaType(video, &self.raw(from)?, None)?;
    let audio = if sound {
      let wave = |bits, bytes, more: &[(GUID, u32)]| [&[(MF_MT_AUDIO_BITS_PER_SAMPLE, bits), (MF_MT_AUDIO_SAMPLES_PER_SECOND, RATE as u32), (MF_MT_AUDIO_NUM_CHANNELS, 2), (MF_MT_AUDIO_AVG_BYTES_PER_SECOND, bytes)], more].concat();
      let s = writer.AddStream(&self.kind(MFMediaType_Audio, MFAudioFormat_AAC, &wave(16, 24_000, &[]), &[])?)?;
      writer.SetInputMediaType(s, &self.kind(MFMediaType_Audio, MFAudioFormat_PCM, &wave(16, RATE as u32 * 4, &[(MF_MT_AUDIO_BLOCK_ALIGNMENT, 4), (MF_MT_ALL_SAMPLES_INDEPENDENT, 1)]), &[])?, None)?;
      Some(s)
    } else {
      None
    };
    writer.BeginWriting()?;
    Ok(Tape { writer, video, audio })
  }

  unsafe fn raw(&self, (w, h): (u32, u32)) -> Result<IMFMediaType> {
    self.picture(MFVideoFormat_ARGB32, (w, h), &[(MF_MT_DEFAULT_STRIDE, w * 4), (MF_MT_ALL_SAMPLES_INDEPENDENT, 1), (MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_0_255.0 as u32)])
  }

  unsafe fn pool(&self, size: (u32, u32)) -> Result<()> {
    let how = made(|o| (self.attributes)(o, 2))?;
    how.SetUINT32(&MF_SA_D3D11_BINDFLAGS, (D3D11_BIND_RENDER_TARGET.0 | D3D11_BIND_SHADER_RESOURCE.0) as u32)?;
    how.SetUINT32(&MF_SA_D3D11_USAGE, D3D11_USAGE_DEFAULT.0 as u32)?;
    self.allocator.SetDirectXManager(&self.manager)?;
    self.allocator.InitializeSampleAllocatorEx(3, 12, &how, &self.raw(size)?)
  }

  unsafe fn show(&self, tape: &Tape, c: &ID3D11DeviceContext, still: &ID3D11Texture2D, at: i64) -> Result<bool> {
    let sample = match self.allocator.AllocateSample() {
      Err(e) if e.code() == MF_E_SAMPLEALLOCATOR_EMPTY => return Ok(false),
      s => s?,
    };
    let buffer = sample.GetBufferByIndex(0)?;
    let gpu: IMFDXGIBuffer = buffer.cast()?;
    let mut to: Option<ID3D11Texture2D> = None;
    gpu.GetResource(&ID3D11Texture2D::IID, &mut to as *mut _ as *mut *mut std::ffi::c_void)?;
    c.CopySubresourceRegion(&to.ok_or_else(Error::empty)?, gpu.GetSubresourceIndex()?, 0, 0, 0, still, 0, None);
    buffer.SetCurrentLength(buffer.GetMaxLength()?)?;
    sample.SetSampleTime(at)?;
    sample.SetSampleDuration(FRAME)?;
    tape.writer.WriteSample(tape.video, &sample)?;
    Ok(true)
  }

  unsafe fn say(&self, tape: &Tape, sound: &[[f32; 2]], at: i64) -> Result<()> {
    let Some(stream) = tape.audio.filter(|_| !sound.is_empty()) else { return Ok(()) };
    let size = sound.len() as u32 * 4;
    let buffer = made(|o| (self.memory)(size, o))?;
    let mut to = std::ptr::null_mut();
    buffer.Lock(&mut to, None, None)?;
    let out = std::slice::from_raw_parts_mut(to as *mut [i16; 2], sound.len());
    for (o, s) in out.iter_mut().zip(sound) {
      *o = s.map(|v| (v.clamp(-1.0, 1.0) * 32767.0) as i16);
    }
    buffer.Unlock()?;
    buffer.SetCurrentLength(size)?;
    let sample = made(|o| (self.sample)(o))?;
    sample.AddBuffer(&buffer)?;
    sample.SetSampleTime(at * SECOND / RATE)?;
    sample.SetSampleDuration(sound.len() as i64 * SECOND / RATE)?;
    tape.writer.WriteSample(stream, &sample)
  }
}

struct Tape {
  writer: IMFSinkWriter,
  video: u32,
  audio: Option<u32>,
}

struct Ring(HWND);

impl Ring {
  fn new(area: RECT, screen: RECT) -> Option<Ring> {
    unsafe extern "system" fn proc(w: HWND, m: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
      DefWindowProcW(w, m, wp, lp)
    }
    let r = RECT { left: (area.left - RING).max(screen.left), top: (area.top - RING).max(screen.top), right: (area.right + RING).min(screen.right), bottom: (area.bottom + RING).min(screen.bottom) };
    let (w, h) = (r.right - r.left, r.bottom - r.top);
    unsafe {
      let me = GetModuleHandleW(None).ok()?.into();
      let class = w!("LunaBarFilm");
      RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(proc), hInstance: me, lpszClassName: class, hbrBackground: CreateSolidBrush(COLORREF(0x4444ef)), ..Default::default() });
      let ring = Ring(CreateWindowExW(WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, class, w!(""), WS_POPUP, r.left, r.top, w, h, None, None, Some(me), None).ok()?);
      SetWindowDisplayAffinity(ring.0, WDA_EXCLUDEFROMCAPTURE).ok()?;
      let (outer, inner) = (CreateRectRgn(0, 0, w, h), CreateRectRgn(RING, RING, w - RING, h - RING));
      CombineRgn(Some(outer), Some(outer), Some(inner), RGN_DIFF);
      let _ = DeleteObject(inner.into());
      SetWindowRgn(ring.0, Some(outer), false);
      SetLayeredWindowAttributes(ring.0, COLORREF(0), 255, LWA_ALPHA).ok()?;
      let _ = ShowWindow(ring.0, SW_SHOWNOACTIVATE);
      Some(ring)
    }
  }
}

impl Drop for Ring {
  fn drop(&mut self) {
    let _ = unsafe { DestroyWindow(self.0) };
  }
}

fn roomy(to: &Path) -> bool {
  let dir = wide(&to.parent().unwrap_or(to).to_string_lossy());
  let mut free = 0;
  unsafe { GetDiskFreeSpaceExW(pcw(&dir), Some(&mut free), None, None) }.is_err() || free > ROOM
}

fn record(order: &Order, to: &Path, stop: Signal, each_second: impl Fn(u32)) -> std::result::Result<(), &'static str> {
  unsafe {
    let monitor = MonitorFromRect(&order.area, MONITOR_DEFAULTTONEAREST);
    let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
    let _ = GetMonitorInfoW(monitor, &mut info);
    let part = crop(order.area, info.rcMonitor).ok_or(NO_SCREEN)?;
    let size = ((part.right - part.left) as u32, (part.bottom - part.top) as u32);

    let frames = Signal::new().map_err(|_| NO_SCREEN)?;
    let begin = || -> Result<_> {
      let (mut device, mut c) = (None, None);
      D3D11CreateDevice(None, D3D_DRIVER_TYPE_HARDWARE, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT, None, D3D11_SDK_VERSION, Some(&mut device), None, Some(&mut c))?;
      let (device, c): (ID3D11Device, ID3D11DeviceContext) = (device.ok_or_else(Error::empty)?, c.ok_or_else(Error::empty)?);
      let _ = device.cast::<ID3D11Multithread>()?.SetMultithreadProtected(true);
      let how = D3D11_TEXTURE2D_DESC { Width: size.0, Height: size.1, MipLevels: 1, ArraySize: 1, Format: DXGI_FORMAT_B8G8R8A8_UNORM, SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 }, Usage: D3D11_USAGE_DEFAULT, BindFlags: D3D11_BIND_SHADER_RESOURCE.0 as u32, ..Default::default() };
      let mut still = None;
      device.CreateTexture2D(&how, None, Some(&mut still))?;
      let shared: IDirect3DDevice = CreateDirect3D11DeviceFromDXGIDevice(&device.cast::<IDXGIDevice>()?)?.cast()?;
      let item: GraphicsCaptureItem = factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()?.CreateForMonitor(monitor)?;
      let whole = item.Size()?;
      let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(&shared, DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, whole)?;
      pool.FrameArrived(&TypedEventHandler::new(move |_, _| {
        frames.set();
        Ok(())
      }))?;
      item.Closed(&TypedEventHandler::new(move |_, _| {
        stop.set();
        Ok(())
      }))?;
      let session = pool.CreateCaptureSession(&item)?;
      let _ = session.SetIsBorderRequired(false);
      let _ = session.SetMinUpdateInterval(TimeSpan { Duration: SHORTEST });
      Ok((device, c, still.ok_or_else(Error::empty)?, item, whole, pool, session))
    };
    let (device, c, still, _item, whole, pool, session) = begin().map_err(|_| NO_SCREEN)?;

    let sound = order.sound || order.mic;
    let media = Media::new(&device).map_err(|_| NO_FILE)?;
    media.pool(size).map_err(|_| NO_FILE)?;
    let tape = media.open(to, size, sound, true).or_else(|_| media.open(to, size, sound, false)).map_err(|_| NO_FILE)?;
    let mut sources: Vec<Source> = [(order.sound, eRender), (order.mic, eCapture)].into_iter().filter(|s| s.0).map(|s| Source::new(s.1)).collect();
    let _ring = Ring::new(RECT { left: part.left + info.rcMonitor.left, top: part.top + info.rcMonitor.top, right: part.right + info.rcMonitor.left, bottom: part.bottom + info.rcMonitor.top }, info.rcMonitor);
    session.StartCapture().map_err(|_| NO_SCREEN)?;

    let (mut began, mut last, mut fresh, mut said, mut heard) = (None, 0, false, 0, 0i64);
    let mut woke = now();
    let mut mixed: Vec<[f32; 2]> = vec![];
    let wrote = loop {
      let since = now() - last;
      let wait = if began.is_some() { wait_for(since, fresh) } else { SLEPT };
      let why = MsgWaitForMultipleObjectsEx(Some(&[stop.handle(), frames.handle()]), (wait / 10_000) as u32, QS_ALLINPUT, MSG_WAIT_FOR_MULTIPLE_OBJECTS_EX_FLAGS(0));
      let mut m = MSG::default();
      while PeekMessageW(&mut m, None, 0, 0, PM_REMOVE).as_bool() {
        DispatchMessageW(&m);
      }
      let mut over = why == WAIT_OBJECT_0;
      while let Ok(f) = pool.TryGetNextFrame() {
        if f.ContentSize().ok() != Some(whole) {
          over = true;
          break;
        }
        let texture = f.Surface().and_then(|s| s.cast::<IDirect3DDxgiInterfaceAccess>()).and_then(|a| a.GetInterface::<ID3D11Texture2D>());
        if let Ok(t) = texture {
          let from = D3D11_BOX { left: part.left as u32, top: part.top as u32, front: 0, right: part.right as u32, bottom: part.bottom as u32, back: 1 };
          c.CopySubresourceRegion(&still, 0, 0, 0, 0, &t, 0, Some(&from));
          fresh = true;
        }
        let _ = f.Close();
      }
      let at = now();
      let Some(start) = began.or(fresh.then_some(at)) else {
        if over || at - woke > SLEPT {
          break Err(if over { CANCELLED } else { NO_SCREEN });
        }
        continue;
      };
      let first = began.is_none();
      began = Some(start);
      over |= at - woke > SLEPT && !first;
      woke = at;
      let time = at - start;
      if first || over || wait_for(at - last, fresh) == 0 {
        match media.show(&tape, &c, &still, time) {
          Ok(true) => (last, fresh) = (at, false),
          Ok(false) => last = at,
          Err(_) => break Err(NO_FILE),
        }
      }
      let until = ((time as i128 * RATE as i128 / SECOND as i128) as i64 - if over { 0 } else { LATE }).clamp(heard, heard + RATE * 6);
      if sound && until > heard {
        mixed.clear();
        mixed.resize((until - heard) as usize, [0.0; 2]);
        for s in &mut sources {
          s.listen(start);
          s.track.mix(&mut mixed);
        }
        if media.say(&tape, &mixed, heard).is_err() {
          break Err(NO_FILE);
        }
        heard = until;
      }
      let seconds = (time / SECOND) as u32;
      if first || seconds != said {
        said = seconds;
        each_second(seconds);
        sources.iter_mut().for_each(Source::settle);
        over |= !roomy(to);
      }
      if over {
        break Ok(());
      }
    };
    let _ = session.Close();
    let _ = pool.Close();
    wrote.and(tape.writer.Finalize().map_err(|_| NO_FILE))
  }
}

pub fn clock(seconds: u32) -> String {
  let (h, m, s) = (seconds / 3600, seconds / 60 % 60, seconds % 60);
  if h > 0 { format!("{h}:{m:02}:{s:02}") } else { format!("{m}:{s:02}") }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn flat(v: f32, n: usize) -> Vec<[f32; 2]> {
    vec![[v; 2]; n]
  }

  fn mixed(t: &mut Track, n: usize) -> Vec<f32> {
    let mut out = flat(0.0, n);
    t.mix(&mut out);
    out.iter().map(|s| s[0]).collect()
  }

  #[test]
  fn sound_lands_at_its_own_time_and_silence_fills_the_rest() {
    let mut t = Track::default();
    t.put(-2, &flat(1.0, 4));
    assert_eq!(mixed(&mut t, 4), [1.0, 1.0, 0.0, 0.0]);
    t.put(6, &flat(0.5, 2));
    assert_eq!(mixed(&mut t, 4), [0.0, 0.0, 0.5, 0.5]);
    assert_eq!(t.end(), 8);
  }

  #[test]
  fn small_clock_jitter_does_not_cut_the_sound_and_a_long_gap_does_realign() {
    let mut t = Track::default();
    t.put(0, &flat(1.0, 10));
    t.put(13, &flat(1.0, 10));
    t.put(18, &flat(1.0, 10));
    assert_eq!(t.end(), 30);
    t.put(30 + SLACK + 1, &flat(1.0, 1));
    assert_eq!(t.end(), 30 + SLACK + 2);
    t.put(0, &flat(1.0, 5));
    assert_eq!(t.end(), 30 + SLACK + 2);
  }

  #[test]
  fn two_sources_add_up() {
    let (mut a, mut b) = (Track::default(), Track::default());
    a.put(0, &flat(0.25, 3));
    b.put(1, &flat(0.5, 1));
    let mut out = flat(0.0, 3);
    a.mix(&mut out);
    b.mix(&mut out);
    assert_eq!(out.iter().map(|s| s[1]).collect::<Vec<_>>(), [0.25, 0.75, 0.25]);
  }

  #[test]
  fn an_area_is_cut_to_one_screen_with_even_sides() {
    let screen = RECT { left: -1920, top: 200, right: 0, bottom: 1280 };
    assert_eq!(crop(RECT { left: -1000, top: 300, right: 501, bottom: 601 }, screen), Some(RECT { left: 920, top: 100, right: 1920, bottom: 400 }));
    assert_eq!(crop(screen, screen), Some(RECT { left: 0, top: 0, right: 1920, bottom: 1080 }));
    assert_eq!(crop(RECT { left: 10, top: 300, right: 400, bottom: 600 }, screen), None);
  }

  #[test]
  fn the_film_stays_inside_what_encoders_take() {
    assert_eq!(film_size(1920, 1080), (1920, 1080));
    assert_eq!(film_size(7680, 2160), (4096, 1152));
    assert_eq!(film_size(40, 20), (320, 160));
    for (w, h) in [(5000, 30), (20, 20), (2, 4000), (1366, 768)] {
      let (a, b) = film_size(w, h);
      assert!(a % 2 == 0 && b % 2 == 0 && a <= 4096 && b <= 4096 && a >= 64 && b >= 64, "{w} {h}");
    }
  }

  #[test]
  fn a_still_screen_is_written_rarely_and_a_moving_one_at_most_sixty_times() {
    assert_eq!(wait_for(0, true), SHORTEST);
    assert_eq!(wait_for(SECOND / 60, true), 0);
    assert_eq!(wait_for(SECOND / 60, false), LONGEST - SECOND / 60);
  }

  #[test]
  fn the_two_programs_understand_each_other() {
    for t in [Told::Time(61), Told::Done("C:\\a b\\c.mp4".into()), Told::Failed(NO_FILE), Told::Failed(CANCELLED)] {
      assert_eq!(Told::read(&t.line()), Some(t));
    }
    assert_eq!(Told::read("hello"), None);
    let o = Order { area: RECT { left: -5, top: 1, right: 9, bottom: 7 }, sound: true, mic: false };
    let args: Vec<String> = o.args().into_iter().chain(["x y.mp4".into()]).collect();
    assert_eq!(Order::read(&args), Some((o, "x y.mp4".into())));
    assert_eq!(Order::read(&args[..6]), None);
    assert_eq!((clock(61).as_str(), clock(3661).as_str()), ("1:01", "1:01:01"));
  }
}
