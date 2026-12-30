import { PLATFORMS } from "./model";
import type { Site } from "./reels/model";

export type SyncPart = "posts" | "comments" | "replies";

export interface SyncProgress {
  posts: number;
  comments: number;
  replies: number;
  part: number;
}

export const POST_STEPS = PLATFORMS.length * 3;
const NONE: SyncProgress = { posts: 0, comments: 0, replies: 0, part: 0 };
const listeners = new Set<() => void>();
const seen = new Map<string, { what: SyncPart; found: number; done: boolean }>();
let now = NONE;
let steps = POST_STEPS;

const tell = () => {
  const parts = [...seen.values()];
  const sum = (what: SyncPart) => parts.reduce((n, s) => n + (s.what === what ? s.found : 0), 0);
  now = { posts: sum("posts"), comments: sum("comments"), replies: sum("replies"), part: parts.filter((s) => s.done).length / steps };
  listeners.forEach((l) => l());
};

export const syncProgress = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  get: () => now,
  start: (count = POST_STEPS) => {
    steps = count;
    seen.clear();
    tell();
  },
  found: (platform: Site, what: SyncPart, found: number) => {
    if (seen.get(`${platform} ${what}`)?.done) return;
    seen.set(`${platform} ${what}`, { what, found, done: false });
    tell();
  },
  finish: (platform: Site, what: SyncPart, found: number) => {
    seen.set(`${platform} ${what}`, { what, found, done: true });
    tell();
  },
};
