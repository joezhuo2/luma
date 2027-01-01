import { note, splitNote } from "@/lib/notes/frontmatter";
import { localNow, timeOf } from "@/modules/jobs/noteBody";
import { commentUrl, type SeenComment } from "./comments";
import { idIn, PLATFORM_LABEL, PLATFORMS, type Platform, type Post } from "./model";
import { seenAt, seenUrl } from "./syncPlan";

export const REPLIES_FILE = "_replies.md";
export const repliesPath = (folder: string) => `${folder}/${REPLIES_FILE}`;

export const REPLY_DAYS = 30;

const STATES = ["open", "answered", "skipped"] as const;
export type ReplyState = (typeof STATES)[number];

export interface SeenReply extends SeenComment {
  from?: string | null;
  answered?: boolean;
}

export interface Reply {
  platform: Platform;
  at: string;
  from: string;
  url: string;
  on: string;
  text: string;
  state: ReplyState;
}

const INTRO = "What people wrote under your X and LinkedIn posts, newest first. Luna adds to this list when it syncs. End a heading with \"answered\" or \"skipped\" to take it off the Replies tab.";

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export const replyId = (r: Pick<Reply, "url">) => r.url.match(/\d{15,}/g)?.pop() ?? "";

function onUrl(platform: Platform, parent: string | null | undefined): string {
  const [kind, id] = (parent ?? "").split(":");
  if (!id) return "";
  if (kind === "ugcPost") return `https://www.linkedin.com/feed/update/urn:li:ugcPost:${id}/`;
  return seenUrl(platform, id);
}

export const replyFrom = (platform: Platform, seen: SeenReply): Reply => ({
  platform,
  at: seenAt(platform, seen.id),
  from: oneLine(seen.from ?? "") || "Someone",
  url: commentUrl(platform, seen),
  on: onUrl(platform, seen.parent),
  text: seen.text.trim(),
  state: seen.answered ? "answered" : "open",
});

export function readReplies(raw: string | null): Reply[] {
  if (!raw) return [];
  return splitNote(raw)
    .body.replace(/\r\n/g, "\n")
    .split(/^## /m)
    .slice(1)
    .flatMap((part) => {
      const [head, ...lines] = part.split("\n");
      const [, when, name, from, state] = /^(\S+) · (\S+) · from (.+?)(?: · (answered|skipped))?$/.exec(head.trim()) ?? [];
      const platform = PLATFORMS.find((p) => PLATFORM_LABEL[p] === name);
      const at = timeOf(when);
      const about = lines.find((l) => l.startsWith("[Open]")) ?? "";
      const url = /^\[Open\]\((https:\/\/\S+?)\)/.exec(about)?.[1];
      if (!platform || !at || !url) return [];
      const text = lines.filter((l) => l.startsWith(">")).map((l) => l.replace(/^> ?/, "")).join("\n");
      return [{ platform, at, from, url, on: /\[your post\]\((https:\/\/\S+?)\)/.exec(about)?.[1] ?? "", text, state: (state as ReplyState | undefined) ?? "open" }];
    });
}

const replyText = (r: Reply) =>
  [
    `## ${r.at} · ${PLATFORM_LABEL[r.platform]} · from ${r.from}${r.state === "open" ? "" : ` · ${r.state}`}`,
    "",
    `[Open](${r.url})${r.on ? ` · on [your post](${r.on})` : ""}`,
    "",
    ...r.text.split("\n").map((l) => `> ${l}`.trimEnd()),
  ].join("\n");

/** Adds what is new from the last days, and marks what the user answered on the site. */
export function mergeReplies(known: Reply[], seen: Reply[], answered: ReadonlySet<string>, now: Date): { list: Reply[]; added: number; changed: boolean } {
  const oldest = localNow(new Date(now.getTime() - REPLY_DAYS * 86_400_000));
  const all = new Map(known.map((r) => [r.url, r]));
  let [added, changed] = [0, false];
  for (const next of seen) {
    const old = all.get(next.url);
    if (!next.url || !next.text || (!old && next.at < oldest)) continue;
    const merged: Reply = old ? { ...old, text: next.text, on: old.on || next.on, state: old.state === "open" ? next.state : old.state } : next;
    if (!old && next.state === "open" && !answered.has(replyId(next))) added++;
    if (!old || replyText(old) !== replyText(merged)) changed = true;
    all.set(next.url, merged);
  }
  for (const [url, r] of all) {
    if (r.state !== "open" || !answered.has(replyId(r))) continue;
    all.set(url, { ...r, state: "answered" });
    changed = true;
  }
  return { list: [...all.values()].sort((a, b) => b.at.localeCompare(a.at)), added, changed };
}

export function repliesNote(raw: string | null, list: Reply[], now = new Date()): string {
  return note({ ...(raw ? splitNote(raw).data : {}), type: "post-replies", updated: localNow(now) }, [INTRO, ...list.map(replyText)].join("\n\n"));
}

export const setReplyState = (raw: string | null, url: string, state: ReplyState) =>
  repliesNote(raw, readReplies(raw).map((r) => (r.url === url ? { ...r, state } : r)));

export const postOf = (reply: Pick<Reply, "on">, posts: Post[]): Post | undefined => {
  const id = idIn(reply.on);
  return id ? posts.find((p) => idIn(p.url) === id) : undefined;
};
