/**
 * Whether anyone can see the app, and whether it should animate. Drives the
 * backdrops, CSS animations, and background polling.
 *
 * "Visible" needs both the document to be visible (false when minimised or
 * covered) and the main window not to be hidden in the tray. Rust reports the
 * second with `app://visibility`, because a window hidden with `hide()` does
 * not always mark its document hidden.
 *
 * "Still" is reduced motion: the OS setting, or the transitions switch.
 * "Backdrop still" is the OS setting, or the backdrops switch.
 */

import { useSyncExternalStore } from "react";
import { focusManager } from "@tanstack/react-query";
import { perfSettings } from "@/lib/settings/perfSettings";
import { privacySettings } from "@/lib/settings/privacySettings";
import { themeSettings } from "@/lib/settings/themeSettings";
import { look, transitionsOff } from "@/lib/settings/look";
import { isDesktop } from "@/lib/native/platform";
import { wakeSidecar } from "@/lib/native/sidecarNative";

export const VISIBILITY_EVENT = "app://visibility";
export const REST_EVENT = "app://rest";

export interface AppActivity {
  visible: boolean;
  seen: boolean;
  resting: boolean;
  still: boolean;
  backdropStill: boolean;
}

const TRIM_AFTER_MS = 60_000;
const LONGEST_WAKE_MS = 300;
let trimTimer = 0;

let windowShown = typeof window === "undefined" || !("__LUNA_IN_TRAY__" in window);
let seen = windowShown;
let rested = !windowShown;
const listeners = new Set<() => void>();

const osReducedMotion = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function compute(): AppActivity {
  return {
    seen,
    resting: rested && !windowShown,
    visible: windowShown && (typeof document === "undefined" || !document.hidden),
    still: osReducedMotion() || transitionsOff(perfSettings.getState().reduceTransitions),
    backdropStill: osReducedMotion() || perfSettings.getState().stillBackdrops,
  };
}

let state = compute();

function update() {
  seen ||= windowShown;
  const next = compute();
  if (next.visible === state.visible && next.seen === state.seen && next.resting === state.resting && next.still === state.still && next.backdropStill === state.backdropStill) return;
  state = next;
  listeners.forEach((l) => l());
}

export const appActivity = {
  getState: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** Test hook. */
  _setWindowShown(shown: boolean, rest = false, everSeen = true) {
    [windowShown, rested, seen] = [shown, rest, everSeen];
    update();
  },
};

export function useAppActivity() {
  return useSyncExternalStore(appActivity.subscribe, appActivity.getState);
}

function trimSoon() {
  clearTimeout(trimTimer);
  trimTimer = window.setTimeout(trim, TRIM_AFTER_MS);
}

function trim() {
  if (!state.resting || document.querySelector("canvas")) return;
  import("@tauri-apps/api/core")
    .then(({ invoke }) => invoke<boolean>("window_trim"))
    .then((done) => {
      if (!done && state.resting) trimSoon();
    })
    .catch(() => undefined);
}

let stopWaking: (() => void) | null = null;

export function showWindow(shown: boolean) {
  const waking = shown && (state.resting || !!stopWaking);
  if (waking && stopWaking) return;
  stopWaking?.();
  const finish = () => {
    stopWaking?.();
    [windowShown, rested] = [shown, false];
    update();
  };
  if (!waking) return finish();
  const root = document.documentElement;
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(finish);
  });
  const timer = window.setTimeout(finish, LONGEST_WAKE_MS);
  stopWaking = () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    root.classList.remove("app-waking");
    stopWaking = null;
  };
  root.classList.remove("app-resting", "app-hidden");
  root.classList.add("app-waking");
}

let started = false;

/**
 * Starts tracking, once. Also:
 * - puts `app-hidden` / `perf-still` / `perf-backdrop-still` on <html>, which pause or stop CSS
 *   animations (index.css), `perf-no-blur`, which swaps frosted glass for solid panels,
 *   `perf-reduced-blur`, which shrinks every blur radius, `perf-no-card-glow`, which stops cards
 *   lighting up under the cursor,
 *   `perf-still-buttons`, which stops the button border ring, and `privacy-mode`, which
 *   blurs private content;
 * - tells React Query the app is unfocused while hidden, which stops
 *   `refetchInterval` polling (except queries with `refetchIntervalInBackground`, which
 *   follow the background refresh switch) and refetches stale data on return.
 */
export function startAppActivity() {
  if (started || typeof document === "undefined") return;
  started = true;

  const root = document.documentElement;
  const apply = () => {
    root.classList.toggle("app-hidden", !state.visible);
    root.classList.toggle("app-resting", state.resting);
    root.classList.toggle("perf-still", transitionsOff(perfSettings.getState().reduceTransitions));
    root.classList.toggle("perf-backdrop-still", perfSettings.getState().stillBackdrops);
    root.classList.toggle("perf-no-blur", perfSettings.getState().blur === "off");
    root.classList.toggle("perf-reduced-blur", perfSettings.getState().blur === "reduced");
    root.classList.toggle("perf-no-card-glow", perfSettings.getState().noCardGlow);
    root.classList.toggle("perf-still-buttons", perfSettings.getState().stillButtons);
    root.classList.toggle("privacy-mode", privacySettings.blurred());
    root.dataset.theme = themeSettings.getState().theme;
  };
  appActivity.subscribe(apply);
  privacySettings.subscribe(apply);
  themeSettings.subscribe(apply);
  const updateAndApply = () => {
    update();
    apply();
  };
  perfSettings.subscribe(updateAndApply);
  look.subscribe(updateAndApply);
  apply();

  document.addEventListener("visibilitychange", update);
  window.matchMedia?.("(prefers-reduced-motion: reduce)").addEventListener?.("change", update);

  focusManager.setEventListener((setFocused) => {
    const sync = () => setFocused(state.visible);
    return appActivity.subscribe(sync);
  });

  if (isDesktop()) {
    import("@tauri-apps/api/event")
      .then(({ listen }) =>
        Promise.all([
          listen<boolean>(VISIBILITY_EVENT, ({ payload }) => {
            clearTimeout(trimTimer);
            if (payload) wakeSidecar();
            showWindow(payload);
          }),
          listen(REST_EVENT, () => {
            rested = true;
            update();
            trimSoon();
          }),
        ]),
      )
      .catch((err) => console.warn("[activity] could not track window visibility", err))
      .then(() => import("@tauri-apps/api/window"))
      .then(({ getCurrentWindow }) => getCurrentWindow().isVisible())
      .then((shown) => {
        if (shown !== windowShown) showWindow(shown);
      })
      .catch(() => undefined);
  }
}
