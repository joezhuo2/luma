import { localNow } from "@/modules/jobs/noteBody";
import { EMPTY_POST, type Platform, type Post, type PostFields } from "./model";

export interface SeenPost {
  id: string;
  text: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
}

export interface SyncPlan {
  edits: { path: string; fields: Partial<PostFields> }[];
  adds: { fields: PostFields; text: string }[];
}

const X_EPOCH = 1288834974657n;
const NO_TEXT = "(no text)";
const MIN_PREFIX = 60;

/** Both sites put the time in the first bits of the id. */
export const seenAt = (platform: Platform, id: string) => localNow(new Date(Number((BigInt(id) >> 22n) + (platform === "x" ? X_EPOCH : 0n))));

export const seenUrl = (platform: Platform, id: string) => (platform === "x" ? `https://x.com/i/status/${id}` : `https://www.linkedin.com/feed/update/urn:li:activity:${id}/`);

const idIn = (url: string) => /\d{15,}/.exec(url)?.[0] ?? "";
const key = (text: string) =>
  text
    .replace(/https?:\/\/\S+/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
const starts = (a: string, b: string) => Math.min(a.length, b.length) >= MIN_PREFIX && (a.startsWith(b) || b.startsWith(a));

export function planSync(posts: Post[], platform: Platform, seen: SeenPost[], now: Date): SyncPlan {
  const plan: SyncPlan = { edits: [], adds: [] };
  const left = new Set(posts.filter((p) => p.platform === platform));
  const claim = (test: (p: Post) => boolean) => {
    const found = [...left].filter(test).sort((a, b) => Number(b.status === "posted") - Number(a.status === "posted"))[0];
    if (found) left.delete(found);
    return found;
  };
  const unique = [...new Map(seen.map((s) => [s.id, s])).values()];
  const byId = new Map(unique.map((s) => [s.id, claim((p) => idIn(p.url) === s.id)]));
  for (const s of unique) {
    const text = key(s.text);
    const match = byId.get(s.id) ?? (text ? claim((p) => key(p.text) === text) ?? claim((p) => p.status === "posted" && starts(key(p.text), text)) : undefined);
    const numbers = Object.fromEntries((["views", "likes", "comments"] as const).filter((k) => s[k] !== null).map((k) => [k, s[k]])) as Partial<PostFields>;
    const read = s.views === null ? {} : { read_at: localNow(now) };
    if (!match) {
      plan.adds.push({ fields: { ...EMPTY_POST, platform, status: "posted", posted_at: seenAt(platform, s.id), url: seenUrl(platform, s.id), ...numbers, ...read }, text: s.text.trim() || NO_TEXT });
      continue;
    }
    const fields: Partial<PostFields> = { ...numbers, status: "posted", posted_at: (match.status === "posted" && match.posted_at) || seenAt(platform, s.id), url: match.url || seenUrl(platform, s.id) };
    if ((Object.keys(fields) as (keyof PostFields)[]).some((k) => fields[k] !== match[k])) plan.edits.push({ path: match.path, fields: { ...fields, ...read } });
  }
  return plan;
}
