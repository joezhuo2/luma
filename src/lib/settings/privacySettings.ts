/**
 * Privacy mode, shared by Settings and src/lib/app/appActivity.ts, which puts
 * `privacy-mode` on <html> while it is on. src/styles/performance.css then blurs every element
 * marked `data-private`: money amounts, and Archive note names and previews
 * until the note is opened. Persisted in localStorage; on by default.
 */

import { createListeners, useStore } from "@/lib/data/store";
import { readText, writeText } from "@/lib/data/stored";

export const PRIVACY_MODE_KEY = "luna-privacy-mode";

/** Anything but a stored "false" is on, so the default holds until it is switched off. */
export function parsePrivacyMode(raw: string | null): boolean {
  return raw !== "false";
}

const load = (): boolean => parsePrivacyMode(readText(PRIVACY_MODE_KEY));

let state = load();
let peeking = false;
const { emit, subscribe } = createListeners();

export const PEEK_HOLD_MS = 400;

export const privacySettings = {
  getState: () => state,

  subscribe,

  setEnabled(on: boolean) {
    if (on === state) return;
    state = on;
    writeText(PRIVACY_MODE_KEY, String(on));
    emit();
  },

  blurred: () => state && !peeking,

  setPeek(on: boolean) {
    if (on === peeking) return;
    peeking = on;
    emit();
  },

  /** Test hook: reload from storage. */
  _reset() {
    state = load();
    peeking = false;
    emit();
  },
};

export function createPrivacyKey(now: () => number = Date.now) {
  let pressedAt: number | null = null;
  return {
    down() {
      if (pressedAt !== null) return;
      pressedAt = now();
      if (state) privacySettings.setPeek(true);
    },
    up() {
      if (pressedAt === null) return;
      const tapped = now() - pressedAt < PEEK_HOLD_MS;
      pressedAt = null;
      privacySettings.setPeek(false);
      if (tapped) privacySettings.setEnabled(!state);
    },
    cancel() {
      pressedAt = null;
      privacySettings.setPeek(false);
    },
  };
}

export function usePrivacyMode() {
  return useStore(privacySettings);
}
