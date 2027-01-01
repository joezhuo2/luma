/**
 * Starts the desktop sidecar (luna-api) on the first `/api/*` request
 * instead of with the app (src-tauri/src/sidecar.rs). Only called in the
 * packaged desktop app, where `apiUrl` points at the sidecar.
 */

const MAY_BE_GONE_MS = 45_000;

let ready: Promise<string> | null = null;
let restedAt = 0;

/** Resolves with the sidecar's access token once it accepts connections. Shared by concurrent callers. */
export function ensureSidecar(): Promise<string> {
  if (restedAt && Date.now() - restedAt > MAY_BE_GONE_MS) sidecarLost();
  if (!ready) {
    ready = import("@tauri-apps/api/core")
      .then(({ invoke }) => invoke<string>("sidecar_ensure"))
      .catch((err) => {
        ready = null;
        throw err;
      });
  }
  return ready;
}

/** A request failed to connect: ask Rust again next time, which restarts a sidecar that died. */
export function sidecarLost() {
  ready = null;
  restedAt = 0;
}

export function sidecarUsed(resting: boolean) {
  restedAt = resting ? Date.now() : 0;
}

export function wakeSidecar() {
  if (restedAt) ensureSidecar().catch(() => undefined);
}
