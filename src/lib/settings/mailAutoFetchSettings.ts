import { createListeners, useStore } from "@/lib/data/store";
import { readText, writeText } from "@/lib/data/stored";

export const MAIL_AUTO_FETCH_KEY = "luna-mail-auto-fetch";
export const MAX_MAIL_AUTO_FETCH_MINUTES = 1440;

export function parseMailAutoFetchMinutes(raw: string | null): number | null {
  const text = raw?.trim() ?? "";
  if (!/^\d+$/.test(text)) return null;
  return Math.min(Number(text), MAX_MAIL_AUTO_FETCH_MINUTES);
}

const load = (): number => parseMailAutoFetchMinutes(readText(MAIL_AUTO_FETCH_KEY)) ?? 0;

let state = load();
const { emit, subscribe } = createListeners();

export const mailAutoFetchSettings = {
  getState: () => state,

  subscribe,

  setMinutes(draft: string): boolean {
    const minutes = parseMailAutoFetchMinutes(draft);
    if (minutes === null) return false;
    if (minutes === state) return true;
    state = minutes;
    writeText(MAIL_AUTO_FETCH_KEY, String(minutes));
    emit();
    return true;
  },

  _reset() {
    state = load();
    emit();
  },
};

export function useMailAutoFetchMinutes() {
  return useStore(mailAutoFetchSettings);
}
