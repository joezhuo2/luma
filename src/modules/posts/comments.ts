import { siteNote, type SignalFolders } from "./folders";
import { note, splitNote } from "@/lib/obsidian/frontmatter";
import { localNow, timeOf } from "@/modules/jobs/noteBody";
import { PLATFORM_LABEL, PLATFORMS, type Platform } from "./model";
import { seenAt, type SeenPost } from "./syncPlan";

export const commentsPath = (folders: SignalFolders, platform: Platform) => siteNote(folders, platform, "comments");

export interface SeenComment extends SeenPost {
  to?: string | null;
  parent?: string | null;
}

export interface Comment {
  platform: Platform;
  at: string;
  to: string;
  url: string;
  text: string;
  views: number | null;
  likes: number | null;
  replies: number | null;
}

const INTRO = "Comments you posted, newest first. Luna adds to this list when it syncs.";
const COUNTS = ["views", "likes", "replies"] as const;
export const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export function commentUrl(platform: Platform, { id, parent }: SeenComment): string {
  if (platform === "x") return `https://x.com/i/status/${id}`;
  if (!parent) return "";
  return `https://www.linkedin.com/feed/update/urn:li:${parent}?commentUrn=${`urn%3Ali%3Acomment%3A%28${encodeURIComponent(parent)}%2C${id}%29`}`;
}

export const commentFrom = (platform: Platform, seen: SeenComment): Comment => ({
  platform,
  at: seenAt(platform, seen.id),
  to: oneLine(seen.to ?? ""),
  url: commentUrl(platform, seen),
  text: seen.text.trim(),
  views: seen.views,
  likes: seen.likes,
  replies: seen.comments,
});

export function readComments(raw: string | null): Comment[] {
  if (!raw) return [];
  return splitNote(raw)
    .body
    .replace(/\r\n/g, "\n")
    .split(/^## /m)
    .slice(1)
    .flatMap((part) => {
      const [head, ...lines] = part.split("\n");
      const [, when, name, to] = /^(\S+) · (\S+)(?: · to (.+))?$/.exec(head.trim()) ?? [];
      const platform = PLATFORMS.find((p) => PLATFORM_LABEL[p] === name);
      const at = timeOf(when);
      if (!platform || !at) return [];
      const about = lines.find((l) => l.startsWith("[Open]")) ?? "";
      const count = (key: string) => {
        const m = new RegExp(`(\\d+) ${key}`).exec(about.replace(/\(\S+?\)/, ""));
        return m ? Number(m[1]) : null;
      };
      const text = lines.filter((l) => l.startsWith(">")).map((l) => l.replace(/^> ?/, "")).join("\n");
      return [{ platform, at, to: to ?? "", url: /\((https:\/\/\S+?)\)/.exec(about)?.[1] ?? "", text, views: count("views"), likes: count("likes"), replies: count("replies") }];
    });
}

const commentText = (c: Comment) =>
  [
    `## ${c.at} · ${PLATFORM_LABEL[c.platform]}${c.to ? ` · to ${c.to}` : ""}`,
    "",
    [`[Open](${c.url})`, ...COUNTS.filter((k) => c[k] !== null).map((k) => `${c[k]} ${k}`)].join(" · "),
    "",
    ...c.text.split("\n").map((l) => `> ${l}`.trimEnd()),
  ].join("\n");

const key = (c: Comment) => c.url || `${c.platform} ${c.at} ${c.text}`;

export function mergeComments(known: Comment[], seen: Comment[]): { list: Comment[]; added: number; updated: number } {
  const all = new Map(known.map((c) => [key(c), c]));
  let [added, updated] = [0, 0];
  for (const next of new Map(seen.map((c) => [key(c), c])).values()) {
    const old = all.get(key(next));
    if (!old) {
      all.set(key(next), next);
      added++;
      continue;
    }
    const now = { ...old, text: next.text || old.text, to: next.to || old.to, views: next.views ?? old.views, likes: next.likes ?? old.likes, replies: next.replies ?? old.replies };
    if (commentText(now) === commentText(old)) continue;
    all.set(key(next), now);
    updated++;
  }
  return { list: [...all.values()].sort((a, b) => b.at.localeCompare(a.at)), added, updated };
}

export function commentsNote(raw: string | null, list: Comment[], now = new Date()): string {
  return note({ ...(raw ? splitNote(raw).data : {}), type: "post-comments", updated: localNow(now) }, [INTRO, ...list.map(commentText)].join("\n\n"));
}
