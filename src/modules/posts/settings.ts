import { useSyncExternalStore } from "react";
import { readStored, writeStored } from "@/modules/jobs/stored";

export const MAX_DRAFTS = 10;
const DEFAULT_DRAFTS = 5;
const KEY = "luma-posts-draft-count";

const clean = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.min(MAX_DRAFTS, Math.max(1, Math.round(v))) : DEFAULT_DRAFTS);

const listeners = new Set<() => void>();

export const draftCount = {
  get: () => clean(readStored<unknown>(KEY, DEFAULT_DRAFTS)),
  set(count: string) {
    if (!count.trim()) return;
    writeStored(KEY, clean(Number(count)));
    listeners.forEach((l) => l());
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

export const useDraftCount = () => useSyncExternalStore(draftCount.subscribe, draftCount.get);
