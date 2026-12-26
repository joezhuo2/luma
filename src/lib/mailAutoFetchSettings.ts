import { useSyncExternalStore } from "react";

export const MAIL_AUTO_FETCH_KEY = "luna-mail-auto-fetch";
export const MAX_MAIL_AUTO_FETCH_MINUTES = 1440;

export function parseMailAutoFetchMinutes(raw: string | null): number | null {
  const text = raw?.trim() ?? "";
  if (!/^\d+$/.test(text)) return null;
  return Math.min(Number(text), MAX_MAIL_AUTO_FETCH_MINUTES);
}

function load(): number {
  try {
    return parseMailAutoFetchMinutes(localStorage.getItem(MAIL_AUTO_FETCH_KEY)) ?? 0;
  } catch {
    return 0;
  }
}

let state = load();
const listeners = new Set<() => void>();

export const mailAutoFetchSettings = {
  getState: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  setMinutes(draft: string): boolean {
    const minutes = parseMailAutoFetchMinutes(draft);
    if (minutes === null) return false;
    if (minutes === state) return true;
    state = minutes;
    try {
      localStorage.setItem(MAIL_AUTO_FETCH_KEY, String(minutes));
    } catch {
      // Storage blocked: the change still applies for this session.
    }
    listeners.forEach((l) => l());
    return true;
  },

  _reset() {
    state = load();
    listeners.forEach((l) => l());
  },
};

export function useMailAutoFetchMinutes() {
  return useSyncExternalStore(mailAutoFetchSettings.subscribe, mailAutoFetchSettings.getState);
}
