import { readStored } from "@/lib/data/stored";
import { createListeners } from "@/lib/data/store";
import { useSyncExternalStore } from "react";
import { HINT_KINDS, NO_HINTS, type HintIndex, type HintKind } from "@/lib/items/hints";

const SETTINGS_KEY = "luna-hints";
const DISMISSED_KEY = "luna-hints-dismissed";
const KEPT = 1000;

export interface HintSettings {
  on: boolean;
  off: HintKind[];
}

function readSettings(): HintSettings {
  const saved = readStored<Partial<HintSettings> | null>(SETTINGS_KEY, null);
  const off = saved && Array.isArray(saved.off) ? HINT_KINDS.filter((k) => saved.off!.includes(k)) : [];
  return { on: saved?.on !== false, off };
}

function readDismissed(): ReadonlySet<string> {
  const saved = readStored<unknown>(DISMISSED_KEY, null);
  return new Set(Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : []);
}

let settings = readSettings();
let dismissed = readDismissed();
let index: HintIndex = NO_HINTS;
const { emit, subscribe } = createListeners();

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn("[hints] the choice lasts for this session only:", err);
  }
  emit();
}

export const hintStore = {
  settings: () => settings,
  dismissed: () => dismissed,
  index: () => index,

  setOn(on: boolean) {
    settings = { ...settings, on };
    save(SETTINGS_KEY, settings);
  },

  setKind(kind: HintKind, on: boolean) {
    settings = { ...settings, off: on ? settings.off.filter((k) => k !== kind) : [...settings.off.filter((k) => k !== kind), kind] };
    save(SETTINGS_KEY, settings);
  },

  dismiss(id: string) {
    dismissed = new Set([...dismissed, id].slice(-KEPT));
    save(DISMISSED_KEY, [...dismissed]);
  },

  restore(id: string) {
    dismissed = new Set([...dismissed].filter((d) => d !== id));
    save(DISMISSED_KEY, [...dismissed]);
  },

  publish(next: HintIndex) {
    if (next === index) return;
    index = next;
    emit();
  },

  _reset() {
    settings = readSettings();
    dismissed = readDismissed();
    index = NO_HINTS;
    emit();
  },
};

export const useHintSettings = () => useSyncExternalStore(subscribe, hintStore.settings);
export const useDismissedHints = () => useSyncExternalStore(subscribe, hintStore.dismissed);
export const useHintIndex = <T>(pick: (index: HintIndex) => T): T => useSyncExternalStore(subscribe, () => pick(index));
