import { createStore } from "@/lib/data/store";
import { PLATFORMS } from "./model";
import type { Site } from "./reels/model";

export type SyncPart = "posts" | "comments" | "replies";

interface SyncProgress {
  posts: number;
  comments: number;
  replies: number;
  part: number;
}

export const POST_STEPS = PLATFORMS.length * 3;
const NONE: SyncProgress = { posts: 0, comments: 0, replies: 0, part: 0 };
const store = createStore(NONE);
const seen = new Map<string, { what: SyncPart; found: number; done: boolean }>();
let steps = POST_STEPS;

const tell = () => {
  const parts = [...seen.values()];
  const sum = (what: SyncPart) => parts.reduce((n, s) => n + (s.what === what ? s.found : 0), 0);
  store.setState({ posts: sum("posts"), comments: sum("comments"), replies: sum("replies"), part: parts.filter((s) => s.done).length / steps });
};

export const syncProgress = {
  subscribe: store.subscribe,
  get: store.getState,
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
