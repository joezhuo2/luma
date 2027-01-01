import { useSyncExternalStore } from "react";

export const HEADER_ACTIONS_KEY = "luna-header-actions";

type Hidden = Record<string, string[]>;

function read(): Hidden {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(HEADER_ACTIONS_KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed)
        .filter(([, ids]) => Array.isArray(ids))
        .map(([section, ids]) => [section, (ids as unknown[]).filter((id): id is string => typeof id === "string")]),
    );
  } catch {
    return {};
  }
}

let state = read();
const listeners = new Set<() => void>();

function set(next: Hidden) {
  state = next;
  try {
    localStorage.setItem(HEADER_ACTIONS_KEY, JSON.stringify(next));
  } finally {
    listeners.forEach((l) => l());
  }
}

const NONE: string[] = [];

export const headerActions = {
  hidden: (section: string) => state[section] ?? NONE,

  setShown(section: string, id: string, shown: boolean) {
    const rest = headerActions.hidden(section).filter((x) => x !== id);
    const { [section]: _old, ...others } = state;
    const next = shown ? rest : [...rest, id];
    try {
      set(next.length > 0 ? { ...others, [section]: next } : others);
    } catch {
      return;
    }
  },

  _reset() {
    state = read();
    listeners.forEach((l) => l());
  },
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useHiddenHeaderActions(section: string): string[] {
  return useSyncExternalStore(subscribe, () => headerActions.hidden(section));
}
