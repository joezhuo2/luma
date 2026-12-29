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
  first_comment: string;
  best_time: string;
  hold_back: string;
  hold_until: string;
  why: string;
  warning: string;
  options: string[];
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
  first_comment: "",
  best_time: "",
  hold_back: "",
  hold_until: "",
  why: "",
  warning: "",
  options: [],
  check: [],
};

export const NONE = "none";

export const isNone = (value: string) => /^(?:none|no first (?:comment|reply))\.?$/i.test(value.trim());

export function mediaOf(value: string): { none: boolean; text: string } | null {
  if (!value) return null;
  const none = /^(?:none(?: needed)?|no (?:image|picture|photo|video|recording|media))(?=$|[\s.,:;(-])(?! of\b)[\s.,:;-]*/i.exec(value);
  return none ? { none: true, text: value.slice(none[0].length) } : { none: false, text: value };
}

type Worded = Pick<Post, "text" | "options">;

export const wordings = ({ text, options }: Worded) => [...new Set(options.includes(text) ? options : [text, ...options])].filter(Boolean);

export const reword = ({ text, options }: Worded, next: string) => options.map((o) => (o === text ? next : o));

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

const FRONTMATTER = /^\uFEFF?---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;

const unquote = (text: string) => {
  const found = /^(["'])([\s\S]*)\1$/.exec(text.trim());
  if (!found) return text.trim();
  return found[1] === '"' ? found[2].replace(/\\n/g, "\n").replace(/\\(["\\])/g, "$1") : found[2].replace(/''/g, "'");
};

function looseValue(first: string, rest: string[]): unknown {
  const lines = rest.map((l) => l.trim());
  const text = lines.join("\n").trim();
  if (!first && text.startsWith("- ")) return text.split(/^- /m).map((item) => unquote(item.replace(/^[|>][-+]?\n/, ""))).filter(Boolean);
  return unquote([first.replace(/^[|>][-+]?$/, ""), ...lines].join("\n"));
}

function readNote(raw: string): { data: Record<string, unknown>; body: string; broken: boolean } {
  try {
    return { ...splitNote(raw), broken: false };
  } catch (err) {
    const text = raw.replace(/\r\n/g, "\n");
    const found = FRONTMATTER.exec(text);
    if (!found) throw err;
    const fields: { key: string; first: string; rest: string[] }[] = [];
    for (const line of found[1].split("\n")) {
      const key = /^([A-Za-z_][\w-]*):(?:[ \t]+(.*))?$/.exec(line);
      if (key) fields.push({ key: key[1], first: (key[2] ?? "").trim(), rest: [] });
      else fields[fields.length - 1]?.rest.push(line);
    }
    const data = Object.fromEntries(
      fields.map(({ key, first, rest }) => {
        try {
          return [key, splitNote(`---\n${[`${key}: ${first}`, ...rest].join("\n")}\n---\n`).data[key]];
        } catch {
          return [key, looseValue(first, rest)];
        }
      }),
    );
    return { data, body: text.slice(found[0].length), broken: true };
  }
}

export function repairNote(raw: string): string | null {
  try {
    const { data, body, broken } = readNote(raw);
    return broken ? note(data, body) : null;
  } catch {
    return null;
  }
}

const textOf = (value: unknown) => plain(value).replace(/\r\n/g, "\n");
const saidOf = (value: unknown) => (isNone(textOf(value)) ? "" : textOf(value));

export function postFrom(path: string, raw: string): Post | null {
  let data: Record<string, unknown>;
  let body: string;
  try {
    ({ data, body } = readNote(raw));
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
    text: body.replace(/\r\n/g, "\n").trim(),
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
    media: textOf(data.media),
    first_comment: textOf(data.first_comment),
    best_time: saidOf(data.best_time),
    hold_back: saidOf(data.hold_back),
    hold_until: saidOf(data.hold_until),
    why: saidOf(data.why),
    warning: saidOf(data.warning),
    options: (Array.isArray(data.options) ? data.options : [data.options]).map(saidOf).filter(Boolean),
    rewritten_from: typeof data.rewritten_from === "string" ? data.rewritten_from : "",
    check: Array.isArray(data.check) ? data.check.map(plain).filter(Boolean) : [],
  };
}

const clean = ({ kind: _kind, ...fields }: Partial<PostFields>) =>
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v === "" || v === null || (Array.isArray(v) && !v.length) ? undefined : v]));

export const postNote = (fields: PostFields, text: string) => note({ type: fields.kind === "comment" ? COMMENT_TYPE : "post", ...clean(fields) }, `${text.trim()}\n`);

export function editPost(raw: string | null, fields: Partial<PostFields>, text?: string): string {
  if (raw === null) throw new Error("This post is no longer in your vault");
  const { data, body } = readNote(raw);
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

export type EditPart = "text" | "time" | "first";

export const timePart = (post: Post) => `time:${post.path}`;
export const firstPart = (post: Post) => `first:${post.path}`;
export const editingPart = (post: Post, editing: string | null): EditPart | null => (editing === post.path ? "text" : editing === timePart(post) ? "time" : editing === firstPart(post) ? "first" : null);
