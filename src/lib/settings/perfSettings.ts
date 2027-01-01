/**
 * Performance settings, shared by Settings, the view loader, the Portal
 * unloader, and the query client. Persisted in localStorage; every change
 * applies at once.
 */

import { useSyncExternalStore } from "react";

export const PERF_MODE_KEY = "luna-performance-mode";
export const UNLOAD_DELAY_KEY = "luna-portal-unload-delay";
export const LAZY_VIEWS_KEY = "luna-perf-lazy-views";
export const FREE_CACHE_KEY = "luna-perf-free-cache";
export const CACHE_MINUTES_KEY = "luna-perf-cache-minutes";
export const REDUCE_TRANSITIONS_KEY = "luna-perf-no-transitions";
export const STILL_BACKDROPS_KEY = "luna-perf-still-backdrops";
export const REDUCE_BLUR_KEY = "luna-perf-reduce-blur";
export const BACKGROUND_REFRESH_KEY = "luna-perf-background-refresh";
export const BACKDROP_FRAME_SCALE_KEY = "luna-perf-backdrop-frame-scale";
export const STILL_BUTTONS_KEY = "luna-perf-still-buttons";
export const UNLOAD_COMMAND_BOX_KEY = "luna-perf-unload-command-box";
export const NO_CARD_GLOW_KEY = "luna-perf-no-card-glow";
export const CACHE_CALENDAR_KEY = "luna-perf-cache-calendar";
export const SMOOTH_SCROLL_KEY = "luna-perf-smooth-scroll";

export type BlurLevel = "full" | "reduced" | "off";

/** Seconds a Portal app with "Keep loaded" off may stay hidden before it is unloaded. */
export const DEFAULT_UNLOAD_DELAY = 60;
export const MAX_UNLOAD_DELAY = 3600;

/** Minutes unused data is kept when freeing cached data is on; CACHE_MINUTES_OFF is the time when it is off. */
export const DEFAULT_CACHE_MINUTES = 1;
export const MAX_CACHE_MINUTES = 60;
export const CACHE_MINUTES_OFF = 5;

export interface PerfSettings {
  /** Master switch: true only while all five frugal switches below are on. */
  performanceMode: boolean;
  /** Load the main views only when first opened, with no fetching ahead. */
  lazyViews: boolean;
  /** Drop data no view is using after `cacheMinutes` instead of five minutes. */
  freeCache: boolean;
  /** Minutes, 1 to MAX_CACHE_MINUTES. Used only while `freeCache` is on. */
  cacheMinutes: number;
  /** Page transitions and CSS animations jump to their end state. */
  reduceTransitions: boolean;
  /** The page backdrops hold still. */
  stillBackdrops: boolean;
  blur: BlurLevel;
  backgroundRefresh: boolean;
  backdropFrameScale: number;
  stillButtons: boolean;
  unloadCommandBox: boolean;
  noCardGlow: boolean;
  /** Keep the last Google Calendar events on disk and show them at launch. */
  cacheCalendar: boolean;
  smoothScroll: boolean;
  /** Seconds, 0 to MAX_UNLOAD_DELAY. */
  unloadDelay: number;
}

type Switch =
  | "lazyViews"
  | "freeCache"
  | "reduceTransitions"
  | "stillBackdrops"
  | "backgroundRefresh"
  | "stillButtons"
  | "unloadCommandBox"
  | "noCardGlow"
  | "cacheCalendar"
  | "smoothScroll";

const SWITCH_KEYS: Record<Switch, string> = {
  lazyViews: LAZY_VIEWS_KEY,
  freeCache: FREE_CACHE_KEY,
  reduceTransitions: REDUCE_TRANSITIONS_KEY,
  stillBackdrops: STILL_BACKDROPS_KEY,
  backgroundRefresh: BACKGROUND_REFRESH_KEY,
  stillButtons: STILL_BUTTONS_KEY,
  unloadCommandBox: UNLOAD_COMMAND_BOX_KEY,
  noCardGlow: NO_CARD_GLOW_KEY,
  cacheCalendar: CACHE_CALENDAR_KEY,
  smoothScroll: SMOOTH_SCROLL_KEY,
};

const SWITCHES: Switch[] = ["lazyViews", "freeCache", "reduceTransitions", "stillBackdrops"];

const BLUR_STORED: Record<BlurLevel, string> = { full: "0", reduced: "reduced", off: "1" };

function readBlur(): BlurLevel {
  const v = read(REDUCE_BLUR_KEY);
  return v === "1" ? "off" : v === "reduced" ? "reduced" : "full";
}

/** Whole seconds within range. Anything unreadable falls back to the default. */
export function clampUnloadDelay(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(n)) return DEFAULT_UNLOAD_DELAY;
  return Math.min(MAX_UNLOAD_DELAY, Math.max(0, Math.round(n)));
}

/** Whole minutes within range. Anything unreadable falls back to the default. */
export function clampCacheMinutes(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(n)) return DEFAULT_CACHE_MINUTES;
  return Math.min(MAX_CACHE_MINUTES, Math.max(1, Math.round(n)));
}

export function clampBackdropFrameScale(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) && n < 0.75 ? 0.5 : 1;
}

/** Milliseconds unused data stays cached under these settings. */
export function cacheTimeMs(s: Pick<PerfSettings, "freeCache" | "cacheMinutes">): number {
  return (s.freeCache ? s.cacheMinutes : CACHE_MINUTES_OFF) * 60_000;
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the change still applies for this session.
  }
}

export function readUnloadCommandBox(): boolean {
  return read(UNLOAD_COMMAND_BOX_KEY) === "1";
}

function withMode(s: Omit<PerfSettings, "performanceMode">): PerfSettings {
  return { ...s, performanceMode: SWITCHES.every((k) => s[k]) && s.blur === "off" };
}

function load(): PerfSettings {
  // Before the individual switches existed, one flag held all four.
  const legacy = read(PERF_MODE_KEY) === "1";
  const flag = (key: string) => {
    const v = read(key);
    return v === null ? legacy : v === "1";
  };
  const delay = read(UNLOAD_DELAY_KEY);
  const minutes = read(CACHE_MINUTES_KEY);
  const frameScale = read(BACKDROP_FRAME_SCALE_KEY);
  return withMode({
    lazyViews: flag(LAZY_VIEWS_KEY),
    freeCache: flag(FREE_CACHE_KEY),
    cacheMinutes: minutes === null ? DEFAULT_CACHE_MINUTES : clampCacheMinutes(minutes),
    reduceTransitions: flag(REDUCE_TRANSITIONS_KEY),
    stillBackdrops: flag(STILL_BACKDROPS_KEY),
    blur: readBlur(),
    backgroundRefresh: read(BACKGROUND_REFRESH_KEY) !== "0",
    backdropFrameScale: frameScale === null ? 1 : clampBackdropFrameScale(frameScale),
    stillButtons: read(STILL_BUTTONS_KEY) === "1",
    unloadCommandBox: readUnloadCommandBox(),
    noCardGlow: read(NO_CARD_GLOW_KEY) === "1",
    cacheCalendar: read(CACHE_CALENDAR_KEY) !== "0",
    smoothScroll: read(SMOOTH_SCROLL_KEY) === "1",
    unloadDelay: delay === null ? DEFAULT_UNLOAD_DELAY : clampUnloadDelay(delay),
  });
}

let state: PerfSettings = load();
const listeners = new Set<() => void>();

function set(next: PerfSettings) {
  state = next;
  listeners.forEach((l) => l());
}

export const perfSettings = {
  getState: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Turns the four frugal switches on or off together, with blur off or full. */
  setPerformanceMode(on: boolean) {
    const blur: BlurLevel = on ? "off" : "full";
    if (on === state.performanceMode && SWITCHES.every((k) => state[k] === on) && state.blur === blur) return;
    write(PERF_MODE_KEY, on ? "1" : "0");
    for (const k of SWITCHES) write(SWITCH_KEYS[k], on ? "1" : "0");
    write(REDUCE_BLUR_KEY, BLUR_STORED[blur]);
    set(withMode({ ...state, lazyViews: on, freeCache: on, reduceTransitions: on, stillBackdrops: on, blur }));
  },

  setSwitch(key: Switch, on: boolean) {
    if (state[key] === on) return;
    write(SWITCH_KEYS[key], on ? "1" : "0");
    set(withMode({ ...state, [key]: on }));
  },

  setBlur(blur: BlurLevel) {
    if (blur === state.blur || !(blur in BLUR_STORED)) return;
    write(REDUCE_BLUR_KEY, BLUR_STORED[blur]);
    set(withMode({ ...state, blur }));
  },

  setCacheMinutes(value: unknown) {
    const cacheMinutes = clampCacheMinutes(value);
    if (cacheMinutes === state.cacheMinutes) return;
    write(CACHE_MINUTES_KEY, String(cacheMinutes));
    set(withMode({ ...state, cacheMinutes }));
  },

  setBackdropFrameScale(value: unknown) {
    const backdropFrameScale = clampBackdropFrameScale(value);
    if (backdropFrameScale === state.backdropFrameScale) return;
    write(BACKDROP_FRAME_SCALE_KEY, String(backdropFrameScale));
    set(withMode({ ...state, backdropFrameScale }));
  },

  setUnloadDelay(value: unknown) {
    const unloadDelay = clampUnloadDelay(value);
    if (unloadDelay === state.unloadDelay) return;
    write(UNLOAD_DELAY_KEY, String(unloadDelay));
    set(withMode({ ...state, unloadDelay }));
  },

  /** Test hook: reload from storage. */
  _reset() {
    set(load());
  },
};

export function backdropFps(base: number): number {
  return Math.max(1, Math.round(base * state.backdropFrameScale));
}

export function usePerfSettings() {
  return useSyncExternalStore(perfSettings.subscribe, perfSettings.getState);
}
