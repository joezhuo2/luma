import { note, splitNote } from "@/lib/frontmatter";
import { localNow, plain, slug, timeOf } from "@/modules/jobs/noteBody";

export const PLATFORMS = ["x", "linkedin"] as const;
export type Platform = (typeof PLATFORMS)[number];
export const PLATFORM_LABEL: Record<Platform, string> = { x: "X", linkedin: "LinkedIn" };
export const POST_LIMIT: Record<Platform, number> = { x: 280, linkedin: 3000 };

export type PostStatus = "draft" | "queued" | "posted" | "dropped";
const STATUSES: readonly PostStatus[] = ["draft", "queued", "posted", "dropped"];

export const OPENINGS = ["list", "comparison", "question", "puzzle", "story", "mechanism", "analogy", "other"] as const;
export type Opening = (typeof OPENINGS)[number];
export const OPENING_LABEL: Record<Opening, string> = {
  list: "List",
  comparison: "Comparison",
  question: "Question",
  puzzle: "Puzzle",
  story: "Story",
  mechanism: "Mechanism",
  analogy: "Analogy",
  other: "Other",
};

export interface PostFields {
  kind: "post" | "comment";
  to: string;
  target: string;
  about: string;
  platform: Platform;
  status: PostStatus;
  scheduled: string;
  posted_at: string;
  url: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  read_at: string;
  idea: string;
  opening: Opening;
  drafted_by: string;
  rewritten_from: string;
  media: string;
  check: string[];
}

export interface Post extends PostFields {
  path: string;
  text: string;
  date: string;
}

export const EMPTY_POST: PostFields = {
  kind: "post",
  to: "",
  target: "",
  about: "",
  platform: "x",
  status: "draft",
  scheduled: "",
  posted_at: "",
  url: "",
  views: null,
  likes: null,
  comments: null,
  read_at: "",
  idea: "",
  opening: "other",
  drafted_by: "",
  rewritten_from: "",
  media: "",
  check: [],
};

export function parseCount(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
  if (typeof value !== "string") return null;
  const m = /^(\d+(?:\.\d+)?)([km]?)$/i.exec(value.replace(/[,\s]/g, ""));
  return m ? Math.round(Number(m[1]) * (m[2] ? (m[2].toLowerCase() === "k" ? 1000 : 1_000_000) : 1)) : null;
}

export const toOpening = (value: unknown): Opening => {
  const text = plain(value).toLowerCase();
  return OPENINGS.find((o) => o === text) ?? "other";
};

export const COMMENT_TYPE = "post-comment";

export function postFrom(path: string, raw: string): Post | null {
  let data: Record<string, unknown>;
  let body: string;
  try {
    ({ data, body } = splitNote(raw));
  } catch {
    return null;
  }
  if (data.type !== "post" && data.type !== COMMENT_TYPE) return null;
  const status = plain(data.status) as PostStatus;
  const posted_at = timeOf(data.posted_at);
  const scheduled = timeOf(data.scheduled);
  return {
    path,
    kind: data.type === COMMENT_TYPE ? "comment" : "post",
    to: plain(data.to),
    target: plain(data.target),
    about: typeof data.about === "string" ? data.about : "",
    text: body.trim(),
    date: posted_at || scheduled || (/\d{4}-\d{2}-\d{2}/.exec(path.split("/").pop() ?? "")?.[0] ?? ""),
    platform: plain(data.platform).toLowerCase() === "linkedin" ? "linkedin" : "x",
    status: STATUSES.includes(status) ? status : "draft",
    scheduled,
    posted_at,
    url: plain(data.url),
    views: parseCount(data.views),
    likes: parseCount(data.likes),
    comments: parseCount(data.comments),
    read_at: timeOf(data.read_at),
    idea: plain(data.idea),
    opening: toOpening(data.opening),
    drafted_by: plain(data.drafted_by),
    media: plain(data.media),
    rewritten_from: typeof data.rewritten_from === "string" ? data.rewritten_from : "",
    check: Array.isArray(data.check) ? data.check.map(plain).filter(Boolean) : [],
  };
}

const clean = ({ kind: _kind, ...fields }: Partial<PostFields>) =>
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v === "" || v === null || (Array.isArray(v) && !v.length) ? undefined : v]));

export const postNote = (fields: PostFields, text: string) => note({ type: fields.kind === "comment" ? COMMENT_TYPE : "post", ...clean(fields) }, `${text.trim()}\n`);

export function editPost(raw: string | null, fields: Partial<PostFields>, text?: string): string {
  if (raw === null) throw new Error("This post is no longer in your vault");
  const { data, body } = splitNote(raw);
  return note({ ...data, ...clean(fields) }, text === undefined ? body : `${text.trim()}\n`);
}

export const firstLine = (text: string, max = 80) => {
  const line = text.trim().split("\n")[0].trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

export const postSlug = (fields: Pick<PostFields, "idea">, text: string, today: string) => `${today}-${slug(fields.idea || firstLine(text), 50) || "post"}`;

export const postLength = (platform: Platform, text: string) => [...(platform === "x" ? text.replace(/https?:\/\/\S+/g, "x".repeat(23)) : text)].length;

const URL_MAX = 1900;

export const idIn = (url: string) => /\d{15,}/.exec(url)?.[0] ?? "";

export const noteId = (path: string) => (path.split("/").pop() ?? path).replace(/\.md$/i, "");

export function answerUrl({ platform, target, text }: Pick<Post, "platform" | "target" | "text">): { url: string; filled: boolean } {
  const id = platform === "x" ? idIn(target) : "";
  if (!id) return { url: target, filled: false };
  const base = `https://x.com/intent/post?in_reply_to=${id}`;
  const url = `${base}&text=${encodeURIComponent(text)}`;
  return url.length <= URL_MAX ? { url, filled: true } : { url: base, filled: false };
}

export function composeUrl(platform: Platform, text: string): { url: string; filled: boolean } {
  const base = platform === "x" ? "https://x.com/intent/post" : "https://www.linkedin.com/feed/?shareActive=true";
  const url = `${base}${platform === "x" ? "?" : "&"}text=${encodeURIComponent(text)}`;
  return url.length <= URL_MAX ? { url, filled: true } : { url: base, filled: false };
}

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

export function heavyEdit(before: string, after: string): boolean {
  const a = words(before);
  const b = words(after);
  if (!a.length || !b.length) return a.length !== b.length;
  const left = new Map<string, number>();
  for (const w of a) left.set(w, (left.get(w) ?? 0) + 1);
  let shared = 0;
  for (const w of b) {
    const n = left.get(w) ?? 0;
    if (n) {
      shared++;
      left.set(w, n - 1);
    }
  }
  return (2 * shared) / (a.length + b.length) < 0.6;
}

export const RESULT_DAYS = 2;

export const needsResults = (posts: Post[], now: Date): Post[] => {
  const cutoff = localNow(new Date(now.getTime() - RESULT_DAYS * 86_400_000));
  return posts.filter((p) => p.status === "posted" && p.views === null && p.posted_at <= cutoff).sort((a, b) => a.posted_at.localeCompare(b.posted_at));
};

export type EditPart = "text" | "time";

export const timePart = (post: Post) => `time:${post.path}`;
export const editingPart = (post: Post, editing: string | null): EditPart | null => (editing === post.path ? "text" : editing === timePart(post) ? "time" : null);
