/**
 * The Engine's work window: the hours of the day that count as free time for
 * the "fits today?" bar (src/lib/tasks/capacity.ts). Persisted in localStorage as
 * one JSON object, per device; every change applies at once.
 */

import { createStore, useStore } from "@/lib/data/store";
import { readText, writeText } from "@/lib/data/stored";
import { timeToMinutes, type CapacityWindow } from "@/lib/tasks/capacity";

export const CAPACITY_SETTINGS_KEY = "luna-capacity";

export interface CapacitySettings {
  /** "HH:MM", when the work window opens. */
  dayStart: string;
  /** "HH:MM", when it closes. Always after dayStart. */
  dayEnd: string;
  autoSchedule: boolean;
}

export const DEFAULT_CAPACITY_SETTINGS: CapacitySettings = { dayStart: "09:00", dayEnd: "17:00", autoSchedule: false };

/**
 * Reads stored settings. A missing or malformed time, or a window that does
 * not end after it starts, falls back to the default window as a whole.
 */
export function parseCapacitySettings(raw: string | null): CapacitySettings {
  let data: unknown = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  const stored = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const dayStart = typeof stored.dayStart === "string" ? stored.dayStart : "";
  const dayEnd = typeof stored.dayEnd === "string" ? stored.dayEnd : "";
  const start = timeToMinutes(dayStart);
  const end = timeToMinutes(dayEnd);
  const autoSchedule = stored.autoSchedule === true;
  if (start === null || end === null || end <= start) return { ...DEFAULT_CAPACITY_SETTINGS, autoSchedule };
  return { dayStart, dayEnd, autoSchedule };
}

/** The window in minutes after midnight. */
export function capacityWindow(settings: CapacitySettings): CapacityWindow {
  return { start: timeToMinutes(settings.dayStart) ?? 540, end: timeToMinutes(settings.dayEnd) ?? 1020 };
}

const load = () => parseCapacitySettings(readText(CAPACITY_SETTINGS_KEY));

const store = createStore(load());

function set(next: CapacitySettings) {
  writeText(CAPACITY_SETTINGS_KEY, JSON.stringify(next));
  store.setState(next);
}

export const capacitySettings = {
  getState: store.getState,
  subscribe: store.subscribe,

  /**
   * Sets one end of the window. Returns false, changing nothing, when the
   * window would no longer end after it starts.
   */
  setTime(key: "dayStart" | "dayEnd", time: string): boolean {
    const state = store.getState();
    const next = { ...state, [key]: time };
    const start = timeToMinutes(next.dayStart);
    const end = timeToMinutes(next.dayEnd);
    if (start === null || end === null || end <= start) return false;
    if (next[key] !== state[key]) set(next);
    return true;
  },

  setAutoSchedule(on: boolean) {
    const state = store.getState();
    if (on !== state.autoSchedule) set({ ...state, autoSchedule: on });
  },

  /** Test hook: reload from storage. */
  _reset() {
    store.setState(load());
  },
};

export function useCapacitySettings() {
  return useStore(capacitySettings);
}
