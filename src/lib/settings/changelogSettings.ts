/**
 * Whether the "What's new" changelog dialog opens after an update, shared by
 * Settings and src/components/ChangelogNotice.tsx. Persisted in localStorage;
 * off by default.
 */

import { createListeners, useStore } from "@/lib/data/store";
import { readText, writeText } from "@/lib/data/stored";

export const SHOW_CHANGELOG_KEY = "luna-show-changelog";

/** Only a stored "true" is on, so the popup stays hidden until it is switched on. */
export function parseShowChangelog(raw: string | null): boolean {
  return raw === "true";
}

const load = (): boolean => parseShowChangelog(readText(SHOW_CHANGELOG_KEY));

let state = load();
const { emit, subscribe } = createListeners();

export const changelogSettings = {
  getState: () => state,

  subscribe,

  setEnabled(on: boolean) {
    if (on === state) return;
    state = on;
    writeText(SHOW_CHANGELOG_KEY, String(on));
    emit();
  },

  /** Test hook: reload from storage. */
  _reset() {
    state = load();
    emit();
  },
};

export function useShowChangelog() {
  return useStore(changelogSettings);
}
