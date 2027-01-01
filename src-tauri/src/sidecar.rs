//! The `luna-api` sidecar: a Node executable that serves `/api/obsidian`
//! and `/api/calendar` for the packaged app (see server/sidecar.ts).
//!
//! The webview starts it on its first `/api/*` request through
//! [`sidecar_ensure`] (src/lib/native/sidecarNative.ts), which returns the access
//! token every request must carry once the sidecar accepts connections. The
//! token is made fresh on each launch of the app. `dev:desktop` uses the Vite server's middleware, so
//! there the command does nothing.

use std::sync::Mutex;

use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_shell::process::CommandChild;

/// Port server/sidecar.ts listens on; SIDECAR_ORIGIN in src/lib/native/platform.ts.
#[cfg(not(debug_assertions))]
const PORT: u16 = 8787;

/// How long a fresh sidecar gets to start listening before the request fails.
#[cfg(not(debug_assertions))]
const START_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(15);

/// The running sidecar, kept so it can be killed on exit. Cleared when the
/// process ends, so the next request starts a new one.
pub struct SidecarState {
  child: Mutex<Option<CommandChild>>,
  token: String,
  #[cfg(not(debug_assertions))]
  job: Option<crate::harness::job::Job>,
}

impl Default for SidecarState {
  fn default() -> Self {
    Self {
      child: Mutex::new(None),
      token: format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple()),
      #[cfg(not(debug_assertions))]
      job: crate::harness::job::Job::new(),
    }
  }
}

/// Starts the sidecar unless it is already running. Reads `.env.local` from
/// the app config dir, e.g. `%APPDATA%\com.luna.desktop\.env.local`.
#[cfg(not(debug_assertions))]
fn spawn_if_stopped<R: Runtime>(app: &AppHandle<R>) -> Result<u32, String> {
  use tauri_plugin_shell::{process::CommandEvent, ShellExt};

  let state = app.state::<SidecarState>();
  let mut slot = state.child.lock().unwrap();
  if let Some(child) = slot.as_ref() {
    return Ok(child.pid());
  }

  let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
  std::fs::create_dir_all(&config_dir).map_err(|e| e.to_string())?;

  let (mut rx, child) = app
    .shell()
    .sidecar("luna-api")
    .map_err(|e| e.to_string())?
    .env("CRYSTAL_CONFIG_DIR", &config_dir)
    .env("LUNA_API_TOKEN", &state.token)
    .spawn()
    .map_err(|e| e.to_string())?;
  let pid = child.pid();
  log::info!("[luna-api] started (pid {pid})");
  if !state.job.as_ref().is_some_and(|job| job.assign_pid(pid)) {
    log::warn!("[luna-api] could not be tied to Luna, so it may outlive a crash");
  }

  let handle = app.clone();
  tauri::async_runtime::spawn(async move {
    while let Some(event) = rx.recv().await {
      match event {
        CommandEvent::Stdout(line) => log::info!("{}", String::from_utf8_lossy(&line).trim_end()),
        CommandEvent::Stderr(line) => log::warn!("{}", String::from_utf8_lossy(&line).trim_end()),
        CommandEvent::Terminated(status) => {
          if status.code == Some(0) {
            log::info!("[luna-api] left while idle");
          } else {
            log::error!("[luna-api] exited: {:?}", status.code);
          }
          let state = handle.state::<SidecarState>();
          let mut slot = state.child.lock().unwrap();
          if slot.as_ref().is_some_and(|c| c.pid() == pid) {
            *slot = None;
          }
        }
        _ => {}
      }
    }
  });

  *slot = Some(child);
  Ok(pid)
}

#[cfg(any(test, not(debug_assertions)))]
fn connects(port: u16) -> bool {
  let addr = std::net::SocketAddr::from((std::net::Ipv4Addr::LOCALHOST, port));
  std::net::TcpStream::connect_timeout(&addr, std::time::Duration::from_millis(200)).is_ok()
}

#[cfg(any(test, not(debug_assertions)))]
fn answers(port: u16, token: &str) -> bool {
  let agent: ureq::Agent = ureq::Agent::config_builder().proxy(None).timeout_global(Some(std::time::Duration::from_secs(2))).build().into();
  let reply = agent.get(format!("http://127.0.0.1:{port}/api/ai/status")).header("Authorization", format!("Bearer {token}")).call();
  reply
    .ok()
    .and_then(|mut r| r.body_mut().read_to_string().ok())
    .and_then(|body| serde_json::from_str::<serde_json::Value>(&body).ok())
    .is_some_and(|status| status["omniroute"].is_object())
}

/// Waits until our own sidecar answers a request that carries the token.
#[cfg(not(debug_assertions))]
async fn wait_until_ready<R: Runtime>(app: AppHandle<R>, pid: u32) -> Result<(), String> {
  tauri::async_runtime::spawn_blocking(move || {
    use std::time::{Duration, Instant};

    let state = app.state::<SidecarState>();
    let deadline = Instant::now() + START_TIMEOUT;
    loop {
      let ready = connects(PORT) && answers(PORT, &state.token);
      let alive = state.child.lock().unwrap().as_ref().is_some_and(|c| c.pid() == pid);
      if ready && alive {
        return Ok(());
      }
      if !alive {
        return Err(if connects(PORT) {
          format!("Port {PORT} is used by another program, so Luna cannot load your data. Close that program or restart your PC, then open Luna again.")
        } else {
          "The local API (luna-api) stopped while starting. Open Luna again. If it keeps happening, reinstall Luna.".to_string()
        });
      }
      if Instant::now() >= deadline {
        return Err("The local API (luna-api) did not start in time. See the app log for details.".to_string());
      }
      std::thread::sleep(Duration::from_millis(50));
    }
  })
  .await
  .map_err(|e| e.to_string())?
}

/// Starts the sidecar if needed and resolves once it answers. Cheap when it
/// already runs: one request to the loopback port.
#[tauri::command]
pub async fn sidecar_ensure<R: Runtime>(app: AppHandle<R>) -> Result<String, String> {
  #[cfg(not(debug_assertions))]
  {
    let pid = spawn_if_stopped(&app)?;
    if let Err(err) = wait_until_ready(app.clone(), pid).await {
      let again = spawn_if_stopped(&app)?;
      if again == pid {
        return Err(err);
      }
      wait_until_ready(app.clone(), again).await?;
    }
  }
  Ok(app.state::<SidecarState>().token.clone())
}

/// Kills the sidecar, if it was started. Called from `stop_children` in lib.rs.
pub fn stop<R: Runtime>(app: &AppHandle<R>) {
  if let Some(child) = app.state::<SidecarState>().child.lock().unwrap().take() {
    let _ = child.kill();
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::io::{Read, Write};

  fn serve(status: &'static str, body: &'static str) -> u16 {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    std::thread::spawn(move || {
      for stream in listener.incoming() {
        let mut stream = stream.unwrap();
        let _ = stream.read(&mut [0; 2048]);
        let _ = write!(stream, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
      }
    });
    port
  }

  #[test]
  fn only_our_own_api_counts_as_started() {
    let ours = serve("200 OK", r#"{"claude":{},"omniroute":{"configured":true}}"#);
    let old_token = serve("401 Unauthorized", r#"{"error":"Unauthorized"}"#);
    let other = serve("200 OK", "<!doctype html>");
    assert!(connects(ours) && answers(ours, "t"));
    assert!(connects(old_token) && !answers(old_token, "t"));
    assert!(connects(other) && !answers(other, "t"));
  }
}
