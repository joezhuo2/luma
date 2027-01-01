import { createContext } from "react";
import { PLATFORM_LABEL, PLATFORMS, type PostStatus } from "./model";
import { INSTAGRAM, type ReelStatus, type Site } from "./reels/model";

export type Info = "last-run" | "priorities" | "results" | "lessons";
export type Tab = PostStatus | "comments" | "replies" | "studied" | Info;
export type ReelTab = ReelStatus | "posts" | "comments" | "studied" | Exclude<Info, "priorities">;

interface TabInfo<T> {
  id: T;
  label: string;
  empty?: string;
}

const NOT_STUDIED = "Nothing studied yet. Press Study above, or paste links to posts that did well.";

export const TABS: TabInfo<Tab>[] = [
  { id: "draft", label: "Drafts", empty: "No drafts. Ask for some in the chat, press Draft above, or write one yourself." },
  { id: "queued", label: "Queue", empty: "Nothing queued. Press Queue on a draft and give it a day and time." },
  { id: "posted", label: "Posted", empty: "Nothing posted yet. Send a draft and it lands here." },
  { id: "comments", label: "Comments", empty: "No comments yet. Sync brings in the ones you posted, and the chat can draft new ones." },
  { id: "replies", label: "Replies", empty: "Nobody is waiting for an answer. Sync looks for new replies to your posts." },
  { id: "dropped", label: "Dropped", empty: "Nothing dropped." },
  { id: "studied", label: "Studied", empty: NOT_STUDIED },
  { id: "last-run", label: "Last run" },
  { id: "priorities", label: "Priorities" },
  { id: "results", label: "Results" },
  { id: "lessons", label: "Lessons" },
];

export const REEL_TABS: TabInfo<ReelTab>[] = [
  { id: "idea", label: "Ideas", empty: "No ideas. Press Draft reel ideas above, then pick the ones Claude should make." },
  { id: "draft", label: "Ready", empty: "No finished reels. Make one from an idea, or put a video in your reels folder." },
  { id: "posted", label: "Reels", empty: "No reels posted yet. Sync brings in the reels of your account." },
  { id: "posts", label: "Posts", empty: "No picture or carousel posts yet. Sync brings in the ones on your account." },
  { id: "comments", label: "Comments", empty: "No comments yet. Sync looks for new ones on your reels." },
  { id: "dropped", label: "Dropped", empty: "Nothing dropped." },
  { id: "studied", label: "Studied", empty: NOT_STUDIED },
  { id: "last-run", label: "Last run" },
  { id: "results", label: "Results" },
  { id: "lessons", label: "Lessons" },
];

export const reelTabOf = (saved: string): ReelTab => REEL_TABS.find((t) => t.id === saved)?.id ?? (saved === "inspiration" ? "studied" : "idea");

const INFO: string[] = ["last-run", "priorities", "results", "lessons"];

export const countedTabs = <T extends string>(tabs: TabInfo<T>[], { info, dropped }: Record<string, unknown>, open: T, count: (tab: T) => number) =>
  tabs
    .filter((t) => t.id === open || ((info !== false || !INFO.includes(t.id)) && (dropped !== false || t.id !== "dropped")))
    .map(({ id, label }) => ({ id, label, count: count(id) }));

export const SITES: { id: Site; label: string }[] = [...PLATFORMS.map((p) => ({ id: p, label: PLATFORM_LABEL[p] })), { id: INSTAGRAM, label: "Instagram" }];
export const SITE_KEY = "luna-posts-platform";

export const SignalPage = createContext<{ site: Site; learning: { busy: boolean; error: string | null }; openReplies: (site: Site) => void } | null>(null);
