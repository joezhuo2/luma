import { PLATFORMS, type Platform } from "./model";

export type SyncPart = "posts" | "comments" | "replies";

export interface SyncProgress {
  posts: number;
  comments: number;
  replies: number;
  part: number;
}

const STEPS = PLATFORMS.length * 3;
const NONE: SyncProgress = { posts: 0, comments: 0, replies: 0, part: 0 };
const listeners = new Set<() => void>();
const seen = new Map<string, { what: SyncPart; found: number; done: boolean }>();
let now = NONE;

const tell = () => {
  const steps = [...seen.values()];
  const sum = (what: SyncPart) => steps.reduce((n, s) => n + (s.what === what ? s.found : 0), 0);
  now = { posts: sum("posts"), comments: sum("comments"), replies: sum("replies"), part: steps.filter((s) => s.done).length / STEPS };
  listeners.forEach((l) => l());
};

export const syncProgress = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  get: () => now,
  start: () => {
    seen.clear();
    tell();
  },
  found: (platform: Platform, what: SyncPart, found: number) => {
    if (seen.get(`${platform} ${what}`)?.done) return;
    seen.set(`${platform} ${what}`, { what, found, done: false });
    tell();
  },
  finish: (platform: Platform, what: SyncPart, found: number) => {
    seen.set(`${platform} ${what}`, { what, found, done: true });
    tell();
  },
};
