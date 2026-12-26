use windows::core::w;
use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::Graphics::Gdi::{GetDC, GetPixel, ReleaseDC, CLR_INVALID};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_ESCAPE};
use windows::Win32::UI::WindowsAndMessaging::*;

pub fn at(p: POINT) -> Option<u32> {
  unsafe {
    let dc = GetDC(None);
    let c = GetPixel(dc, p.x, p.y);
    ReleaseDC(None, dc);
    (c.0 != CLR_INVALID).then(|| (c.0 & 0xff) << 16 | c.0 & 0xff00 | c.0 >> 16 & 0xff)
  }
}

unsafe extern "system" fn proc(w: HWND, m: u32, a: WPARAM, l: LPARAM) -> LRESULT {
  match m {
    WM_LBUTTONUP | WM_RBUTTONUP => {
      let _ = DestroyWindow(w);
      PostQuitMessage((m == WM_LBUTTONUP) as i32);
      LRESULT(0)
    }
    WM_TIMER if GetAsyncKeyState(VK_ESCAPE.0 as i32) < 0 => {
      let _ = DestroyWindow(w);
      PostQuitMessage(0);
      LRESULT(0)
    }
    _ => DefWindowProcW(w, m, a, l),
  }
}

pub fn pick() -> Option<u32> {
  unsafe {
    let me = GetModuleHandleW(None).ok()?;
    let class = WNDCLASSW { lpfnWndProc: Some(proc), hInstance: me.into(), lpszClassName: w!("LunaBarColour"), hCursor: LoadCursorW(None, IDC_CROSS).ok()?, ..Default::default() };
    RegisterClassW(&class);
    let m = |i| GetSystemMetrics(i);
    let area = (m(SM_XVIRTUALSCREEN), m(SM_YVIRTUALSCREEN), m(SM_CXVIRTUALSCREEN), m(SM_CYVIRTUALSCREEN));
    let w = CreateWindowExW(WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, w!("LunaBarColour"), w!(""), WS_POPUP, area.0, area.1, area.2, area.3, None, None, Some(me.into()), None).ok()?;
    let _ = SetLayeredWindowAttributes(w, COLORREF(0), 1, LWA_ALPHA);
    let _ = ShowWindow(w, SW_SHOWNOACTIVATE);
    SetTimer(Some(w), 1, 50, None);
    let mut msg = MSG::default();
    while GetMessageW(&mut msg, None, 0, 0).as_bool() {
      DispatchMessageW(&msg);
    }
    if msg.wParam.0 != 1 {
      return None;
    }
    let mut p = POINT::default();
    GetCursorPos(&mut p).ok()?;
    std::thread::sleep(std::time::Duration::from_millis(60));
    at(p)
  }
}
