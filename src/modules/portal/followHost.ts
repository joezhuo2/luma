import type { PortalBounds } from "@/lib/native/portalNative";

/** How long bounds are re-measured every frame after mounting (the page slides in). */
const MOUNT_TRACK_MS = 400;

/** Calls `place` with the host's bounds whenever they change; bounds it answers `false` to are offered again on the next `push`. */
export function followHost(host: HTMLElement, place: (bounds: PortalBounds) => boolean | void) {
  let stopped = false;
  let lastKey = "";
  const push = () => {
    if (stopped) return;
    const r = host.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const bounds = { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) };
    const key = `${bounds.x},${bounds.y},${bounds.width},${bounds.height}`;
    if (key === lastKey) return;
    if (place(bounds) !== false) lastKey = key;
  };
  const until = performance.now() + MOUNT_TRACK_MS;
  let frame = 0;
  const follow = () => {
    push();
    if (performance.now() < until) frame = requestAnimationFrame(follow);
  };
  frame = requestAnimationFrame(follow);
  const observer = new ResizeObserver(push);
  observer.observe(host);
  window.addEventListener("resize", push);
  return {
    push,
    stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", push);
    },
  };
}
