/**
 * Per-habit reminder times, set in the habit manager and read by the
 * notification scheduler. Kept on this device in localStorage, like the
 * notification switches: a reminder is a desktop toast, not habit data.
 */

import { parseJson } from "@/lib/values";
import { createListeners, useStore } from "@/lib/data/store";
import { readText, writeText } from "@/lib/data/stored";

export const HABIT_REMINDERS_KEY = "luna-habit-reminders";

/** Most reminders a day a habit can be set to; 0 means no limit. */
export const MAX_HABIT_REMINDERS_PER_DAY = 24;

export interface HabitReminder {
  /** Local "HH:MM" of the first reminder. */
  time: string;
  /** Reminders a day while the habit is not ticked, an hour apart. 0 keeps going until midnight. */
  perDay: number;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function clampPerDay(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAX_HABIT_REMINDERS_PER_DAY, Math.max(0, Math.round(n)));
}

/** Stored reminders by habit id; entries that are malformed are dropped. */
export function parseHabitReminders(raw: string | null): Record<string, HabitReminder> {
  const data = parseJson(raw);
  const out: Record<string, HabitReminder> = {};
  if (!data || typeof data !== "object") return out;
  for (const [id, value] of Object.entries(data as Record<string, unknown>)) {
    const r = value as Partial<HabitReminder> | null;
    if (r && typeof r.time === "string" && TIME.test(r.time)) out[id] = { time: r.time, perDay: clampPerDay(r.perDay) };
  }
  return out;
}

const load = (): Record<string, HabitReminder> => parseHabitReminders(readText(HABIT_REMINDERS_KEY));

let state = load();
const { emit, subscribe } = createListeners();

function set(next: Record<string, HabitReminder>) {
  state = next;
  writeText(HABIT_REMINDERS_KEY, JSON.stringify(next));
  emit();
}

export const habitReminders = {
  getState: () => state,

  subscribe,

  /** Sets a habit's reminder time, or clears its reminder with null. */
  setTime(habitId: string, time: string | null) {
    const { [habitId]: current, ...rest } = state;
    if (time === null) {
      if (current) set(rest);
      return;
    }
    if (!TIME.test(time) || current?.time === time) return;
    set({ ...rest, [habitId]: { time, perDay: current?.perDay ?? 1 } });
  },

  setPerDay(habitId: string, value: unknown) {
    const current = state[habitId];
    const perDay = clampPerDay(value);
    if (!current || current.perDay === perDay) return;
    set({ ...state, [habitId]: { ...current, perDay } });
  },

  /** Test hook: reload from storage. */
  _reset() {
    state = load();
    emit();
  },
};

export function useHabitReminders() {
  return useStore(habitReminders);
}
