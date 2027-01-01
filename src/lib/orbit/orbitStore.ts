/**
 * The Orbit's per-device state, in localStorage: the auto-export setting,
 * which reviews have been seen (the ready badge), announced (the ready
 * toast) and auto-exported. Every change applies at once; blocked storage only means
 * nothing is remembered past this session.
 */

import { createListeners, useStore } from "@/lib/data/store";
import { readText, writeText } from "@/lib/data/stored";
import { REVIEW_KINDS, type ReviewKind } from "@/lib/orbit/orbitReview";
import { DEFAULT_MOOD_LABELS, MOOD_TAGS, MOOD_WORDS, type MoodWord } from "@/lib/notes/dailyNote";

const AUTO_EXPORT_KEY = "luna-orbit-auto-export";
const SEEN_KEY = "luna-orbit-seen";
const EXPORTED_KEY = "luna-orbit-auto-exported";
const NOTIFIED_KEY = "luna-orbit-notified";
const VIEW_KEY = "luna-orbit-view";
const MOOD_LABELS_KEY = "luna-orbit-mood-labels";
const MOOD_TAGS_KEY = "luna-orbit-mood-tags";
const AUTO_SAVE_KEY = "luna-orbit-auto-save-daily";

type ByKind = Partial<Record<ReviewKind, string>>;

/**
 * Where the next visit to The Orbit should open, set by the Home card just
 * before it navigates: this week so far, or the Today card. Not persisted.
 */
export type OrbitLanding = "current" | "today" | "finished" | null;

export interface OrbitState {
  autoExport: boolean;
  /** Newest period key opened on The Orbit, per kind. */
  seen: ByKind;
  /** Newest period key auto-export has handled, per kind. */
  autoExported: ByKind;
  /** Newest period key the ready toast has announced, per kind. */
  notified: ByKind;
  /** The Weekly/Monthly/Yearly switch, remembered. */
  view: ReviewKind;
  landing: OrbitLanding;
  moodLabels: Record<MoodWord, string>;
  moodTags: string[];
  /** Saves an unsaved Today entry to its daily note once its day is over. */
  autoSaveDaily: boolean;
}

function readByKind(key: string): ByKind {
  try {
    const parsed = JSON.parse(readText(key) ?? "{}");
    const out: ByKind = {};
    for (const kind of REVIEW_KINDS) if (typeof parsed?.[kind] === "string") out[kind] = parsed[kind];
    return out;
  } catch {
    return {};
  }
}

function readMoodLabels(): Record<MoodWord, string> {
  try {
    const parsed = JSON.parse(readText(MOOD_LABELS_KEY) ?? "{}");
    const out = { ...DEFAULT_MOOD_LABELS };
    for (const mood of MOOD_WORDS) if (typeof parsed?.[mood] === "string" && parsed[mood].trim()) out[mood] = parsed[mood];
    return out;
  } catch {
    return { ...DEFAULT_MOOD_LABELS };
  }
}

function readMoodTags(): string[] {
  try {
    const parsed = JSON.parse(readText(MOOD_TAGS_KEY) ?? "null");
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === "string") : [...MOOD_TAGS];
  } catch {
    return [...MOOD_TAGS];
  }
}

function load(): OrbitState {
  return {
    autoExport: readText(AUTO_EXPORT_KEY) === "1",
    seen: readByKind(SEEN_KEY),
    autoExported: readByKind(EXPORTED_KEY),
    notified: readByKind(NOTIFIED_KEY),
    view: REVIEW_KINDS.find((kind) => kind === readText(VIEW_KEY)) ?? "weekly",
    landing: null,
    moodLabels: readMoodLabels(),
    moodTags: readMoodTags(),
    autoSaveDaily: readText(AUTO_SAVE_KEY) === "1",
  };
}

let state: OrbitState = load();
const { emit, subscribe } = createListeners();

function set(next: OrbitState) {
  state = next;
  emit();
}

export const orbitStore = {
  getState: () => state,

  subscribe,

  setAutoExport(on: boolean) {
    writeText(AUTO_EXPORT_KEY, on ? "1" : "0");
    set({ ...state, autoExport: on });
  },

  markSeen(kind: ReviewKind, key: string) {
    if (state.seen[kind] === key) return;
    const seen = { ...state.seen, [kind]: key };
    writeText(SEEN_KEY, JSON.stringify(seen));
    set({ ...state, seen });
  },

  markAutoExported(kind: ReviewKind, key: string) {
    const autoExported = { ...state.autoExported, [kind]: key };
    writeText(EXPORTED_KEY, JSON.stringify(autoExported));
    set({ ...state, autoExported });
  },

  /** Records that these periods' ready toast has been shown. */
  markNotified(periods: readonly { kind: ReviewKind; key: string }[]) {
    if (periods.length === 0) return;
    const notified = { ...state.notified };
    for (const { kind, key } of periods) notified[kind] = key;
    writeText(NOTIFIED_KEY, JSON.stringify(notified));
    set({ ...state, notified });
  },

  setView(view: ReviewKind) {
    writeText(VIEW_KEY, view);
    set({ ...state, view });
  },

  setMoodLabels(moodLabels: Record<MoodWord, string>) {
    writeText(MOOD_LABELS_KEY, JSON.stringify(moodLabels));
    set({ ...state, moodLabels });
  },

  setMoodTags(moodTags: string[]) {
    writeText(MOOD_TAGS_KEY, JSON.stringify(moodTags));
    set({ ...state, moodTags });
  },

  setAutoSaveDaily(on: boolean) {
    writeText(AUTO_SAVE_KEY, on ? "1" : "0");
    set({ ...state, autoSaveDaily: on });
  },

  land(landing: OrbitLanding) {
    if (state.landing === landing) return;
    set({ ...state, landing });
  },

  /** Test hook: reread storage. */
  _reload() {
    set(load());
  },
};

export function useOrbitStore(): OrbitState {
  return useStore(orbitStore);
}
