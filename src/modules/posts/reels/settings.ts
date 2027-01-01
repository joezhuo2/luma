import { useSyncExternalStore } from "react";
import { isDesktop } from "@/lib/native/platform";
import { createListeners } from "@/lib/data/store";
import { readStored, writeStored } from "@/lib/data/stored";

export interface ReelSettings {
  dir: string;
  name: string;
  film: boolean;
}

const KEY = "luna-posts-reels";
const { emit, subscribe } = createListeners();
const str = (v: unknown) => (typeof v === "string" ? v : "");
let now: ReelSettings | null = null;

const read = (): ReelSettings => {
  const saved = readStored<Partial<ReelSettings> | null>(KEY, null) ?? {};
  return { dir: str(saved.dir), name: str(saved.name), film: saved.film === true };
};

export const cleanDir = (value: string) => value.trim().replace(/^"|"$/g, "").replace(/[\\/]+$/, "");
export const cleanName = (value: string) => value.trim().replace(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/[/?#].*$/, "").toLowerCase();

export const NOT_A_PATH = "Paste the full path of a folder";

export function dirProblem(dir: string): string | null {
  if (!dir) return null;
  if (!/^(?:[a-z]:[\\/]|\\\\[^\\]+\\[^\\]+\\|\/)[^\\/]/i.test(dir)) return NOT_A_PATH;
  return /[()[\]{}*?!]/.test(dir) ? "Folder names with ( ) [ ] { } * ? ! can't be used" : null;
}

export const nameProblem = (name: string) => (!name || /^[a-z0-9._]{1,30}$/.test(name) ? null : "An Instagram name has only letters, numbers, dots and underscores");

export const reelSettings = {
  get: () => (now ??= read()),
  set(patch: Partial<ReelSettings>) {
    now = { ...reelSettings.get(), ...patch };
    writeStored(KEY, now);
    emit();
  },
  subscribe,
  _reset: () => (now = null),
};

export const useReelSettings = () => useSyncExternalStore(reelSettings.subscribe, reelSettings.get);

export const canFilm = () => isDesktop() && !!reelSettings.get().dir && reelSettings.get().film;
