/**
 * Which day The Orbit offers to write up, and the drafts kept on this device
 * until they are accepted or dismissed.
 *
 * A day runs until 5 AM, so a late night still belongs to the day before. Its
 * draft is offered from 8 PM, and again as yesterday from 5 AM if it was not
 * used. Past days go back three, newest first, one at a time.
 */

import { useEffect, useState, useSyncExternalStore } from "react";
import { toMood, type Mood } from "@/lib/notes/dailyNote";
import type { Slept } from "@/lib/orbit/sleep";
import { addDays, toLocalDateStr } from "@/lib/utils";

export const DAY_START_HOUR = 5;
export const EVENING_HOUR = 20;
const MISSED_DAYS = 3;
const KEY = "luna-orbit-day-drafts";

export interface DayDraft {
  text: string;
  notes: string;
  by: "ai" | "plain";
  aiFailed: boolean;
  missing: string[];
  edited: boolean;
  /** When the facts were read, in milliseconds. */
  at: number;
  /** Set once changed on the card; until then the note's own value shows. */
  mood?: Mood | null;
  moodTags?: string[];
  slept?: Slept | null;
}

interface DraftState {
  on: boolean;
  /** The first day ever offered, so a new install does not ask about days before it. */
  since: string | null;
  /** Days accepted or dismissed. */
  done: string[];
  /** The newest day announced with a toast. */
  announced: string | null;
  drafts: Record<string, DayDraft>;
}

const DEFAULTS: DraftState = { on: true, since: null, done: [], announced: null, drafts: {} };

const dayString = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const isDraft = (v: unknown): v is DayDraft => {
  const d = v as Partial<DayDraft> | null;
  return !!d && typeof d.text === "string" && typeof d.notes === "string" && typeof d.at === "number" && Array.isArray(d.missing);
};

function load(): DraftState {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<DraftState>;
    return {
      on: saved.on !== false,
      since: dayString(saved.since),
      done: Array.isArray(saved.done) ? saved.done.filter((d) => dayString(d)) : [],
      announced: dayString(saved.announced),
      drafts: Object.fromEntries(
        Object.entries(saved.drafts ?? {})
          .filter(([day, d]) => dayString(day) && isDraft(d))
          .map(([day, d]) => [day, d.mood === undefined ? d : { ...d, mood: toMood(d.mood) }]),
      ),
    };
  } catch {
    return DEFAULTS;
  }
}

let state = load();
const listeners = new Set<() => void>();

function set(patch: Partial<DraftState>) {
  state = { ...state, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage blocked: the draft lives only as long as the app is open.
  }
  listeners.forEach((l) => l());
}

export const dayDrafts = {
  getState: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  setOn: (on: boolean) => set({ on }),
  begin(day: string) {
    if (!state.since) set({ since: day });
  },
  save: (day: string, draft: DayDraft) => set({ drafts: { ...state.drafts, [day]: draft } }),
  edit(day: string, patch: Partial<DayDraft>) {
    const draft = state.drafts[day];
    if (draft) set({ drafts: { ...state.drafts, [day]: { ...draft, ...patch } } });
  },
  /** The day was accepted, dismissed or already in the note; drafts too old to be offered go with it. */
  finish(day: string) {
    const oldest = addDays(day, -14);
    const drafts = Object.fromEntries(Object.entries(state.drafts).filter(([d]) => d !== day && d >= oldest));
    set({ done: [...state.done.filter((d) => d !== day && d >= oldest), day], drafts });
  },
  reopen: (day: string, draft: DayDraft) => set({ done: state.done.filter((d) => d !== day), drafts: { ...state.drafts, [day]: draft } }),
  announce: (day: string) => set({ announced: day }),
  /** Test hook: reload from storage. */
  _reset() {
    state = load();
    listeners.forEach((l) => l());
  },
};

export const useDayDrafts = () => useSyncExternalStore(dayDrafts.subscribe, dayDrafts.getState);

/** The day still running at `now`: before 5 AM it is the one before. */
export const runningDay = (now: Date) => (now.getHours() < DAY_START_HOUR ? addDays(toLocalDateStr(now), -1) : toLocalDateStr(now));

const isEvening = (now: Date) => now.getHours() >= EVENING_HOUR || now.getHours() < DAY_START_HOUR;

/** The days to offer at `now`, newest first; the card shows the first one. */
export function daysToOffer(now: Date, { since, done }: Pick<DraftState, "since" | "done">): string[] {
  const running = runningDay(now);
  const first = since ?? addDays(running, -1);
  return [...(isEvening(now) ? [running] : []), ...Array.from({ length: MISSED_DAYS }, (_, i) => addDays(running, -(i + 1)))].filter(
    (day) => day >= first && !done.includes(day),
  );
}

/** A draft read while its day was still running, and not touched since, is written again once the day is over. */
export const isOutdated = (draft: DayDraft, day: string, now: Date) =>
  !draft.edited && day < runningDay(now) && runningDay(new Date(draft.at)) <= day;

/** Milliseconds to the next 5 AM or 8 PM, when the offered days change. */
export function msToNextOffer(now: Date): number {
  const next = [DAY_START_HOUR, EVENING_HOUR, DAY_START_HOUR + 24]
    .map((hour) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour).getTime())
    .find((at) => at > now.getTime())!;
  return next - now.getTime();
}

/** The time, renewed only at 5 AM, at 8 PM and when the window comes back to the front. */
export function useOfferClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timeout);
      const next = new Date();
      setNow((was) => (runningDay(was) === runningDay(next) && isEvening(was) === isEvening(next) ? was : next));
      timeout = setTimeout(refresh, msToNextOffer(next) + 1000);
    };
    const onVisible = () => document.visibilityState === "visible" && refresh();
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return now;
}

/** "Today", "Yesterday", or the weekday and date. */
export function offerLabel(day: string, now: Date): string {
  const running = runningDay(now);
  if (day === running) return "Today";
  if (day === addDays(running, -1)) return "Yesterday";
  return new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}
