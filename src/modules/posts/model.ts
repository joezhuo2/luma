import { note, splitNote } from "@/lib/obsidian/frontmatter";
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
  sent_at: string;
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
  sent_at: "",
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

const isNone = (value: string) => /^none\.?$/i.test(value.trim());

const orNone = (none: RegExp) => (value: string): { none: boolean; text: string } | null => {
  if (!value) return null;
  const found = none.exec(value);
  return found ? { none: true, text: value.slice(found[0].length).replace(/^\(([\s\S]*)\)\.?$/, "$1") } : { none: false, text: value };
};

export const mediaOf = orNone(/^(?:none(?: needed)?|no (?:image|picture|photo|video|recording|media))(?=$|[\s.,:;(-])(?! of\b)[\s.,:;-]*/i);
export const firstCommentOf = orNone(/^\s*(?:none(?: needed)?|no first (?:comment|reply)(?: needed)?)\s*(?:$|[.,:;\u2013\u2014-][\s.,:;-]*|(?=\(|(?:because|since)\b))/i);

const SITE = /^https?:\/\/(?:[\w-]+\.)*(x|twitter|linkedin)\.com(?:[/?#]|$)/i;

export const siteOf = (url: string): Platform | null => {
  const found = SITE.exec(url)?.[1].toLowerCase();
  return found ? (found === "linkedin" ? "linkedin" : "x") : null;
};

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
export const REEL_TYPE = "post-reel";

const KEY = /^([A-Za-z_][\w -]*):(?:[ \t]+([\s\S]*))?$/;
const LINK = /^([^:#\s][^:]*):[ \t]+(<?https?:\/\/[\s\S]*)$/i;
const REEL_PROSE = ["hook", "based_on", "plan", "openings", "pinned_comment", "link_message", "alt_text"];
const REEL_KEYS = ["project", "repo", "style", "video", "picked", "seconds", "keyword", "location", "collaborators", "ai_label", "shares", "saves", "watch", "stars_usual", "stars_day", "stars_week", "remix_of"];
const KNOWN = new Set(["type", ...Object.keys(EMPTY_POST), ...REEL_PROSE, ...REEL_KEYS]);
const PROSE = new Set([...REEL_PROSE, "about", "media", "first_comment", "best_time", "hold_back", "hold_until", "why", "warning", "options", "rewritten_from"]);

const isText = (key: string, value: string) => /\s/.test(key) || /^<?https?:\/\//i.test(value) || (/[A-Z]/.test(key) && /^[^[{"'\d]\S*\s+\S/.test(value));

interface Field {
  key: string;
  first: string;
  rest: string[];
  stray: boolean;
}

function fieldsIn(front: string): Field[] {
  const fields: Field[] = [];
  for (const line of front.split("\n")) {
    const last = fields[fields.length - 1];
    const prose = !!last && PROSE.has(last.key);
    const [, key = "", value = ""] = KEY.exec(line) ?? [];
    const text = prose && (KNOWN.has(key) ? fields.some((f) => f.key === key) : isText(key, value.trim()));
    if (key && !text) fields.push({ key, first: value.trim(), rest: [], stray: false });
    else if (last) {
      last.rest.push(line);
      if (prose && /^(?!-|#\s)\S/.test(line)) last.stray = true;
    }
  }
  return fields;
}

const inBlock = ({ first, rest }: Field) => BLOCK.test(first) || rest.some((l) => /^\s*- [|>][\d+-]*$/.test(l));

const FRONTMATTER = /^\uFEFF?---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;

const unquote = (text: string) => {
  const found = /^(["'])([\s\S]*)\1$/.exec(text.trim());
  if (!found) return text.trim();
  return found[1] === '"' ? found[2].replace(/\\n/g, "\n").replace(/\\(["\\])/g, "$1") : found[2].replace(/''/g, "'");
};

const BLOCK = /^[|>][\d+-]*$/;

function itemsIn(rest: string[]): string[] | null {
  const base = /^([ \t]*)- /.exec(rest.find((l) => l.trim()) ?? "")?.[1];
  if (base === undefined) return null;
  const items: string[][] = [];
  for (const line of rest) {
    if (line.startsWith(`${base}- `)) items.push([line.slice(base.length + 2).trim()]);
    else items[items.length - 1]?.push(line.trim());
  }
  return items.map((lines) => lines.join("\n").trim());
}

function looseValue(first: string, rest: string[]): unknown {
  const items = first ? null : itemsIn(rest);
  if (items) return items.map((item) => unquote(item.replace(/^[|>][\d+-]*(?:\n|$)/, ""))).filter(Boolean);
  return unquote([first.replace(BLOCK, ""), ...rest.map((l) => l.trim())].join("\n"));
}

const losesHash = (text: string) => !/^["'|>[{]/.test(text) && /^#\S|\S[ \t]+#|\n[ \t]*#\S/.test(text);

function cutShort({ key, first, rest }: Field): boolean {
  if (!PROSE.has(key) && key !== "idea" && key !== "to") return false;
  const items = first ? null : itemsIn(rest);
  return items ? items.some(losesHash) : losesHash([first, ...rest].join("\n").trim());
}

function restored(front: string, data: Record<string, unknown>): Record<string, unknown> | null {
  const next = { ...data };
  let changed = false;
  for (const field of fieldsIn(front)) {
    const { key, first, rest } = field;
    const end = rest.findIndex((l) => /^[^\s-]/.test(l));
    const own = end < 0 ? rest : rest.slice(0, end);
    if (cutShort({ ...field, rest: own })) {
      next[key] = looseValue(first, own);
      changed = true;
    }
    if (end < 0 || !inBlock(field)) continue;
    const blank = [...own].reverse().findIndex((l) => l.trim());
    let gap = "\n".repeat((blank < 0 ? own.length : blank) + 1);
    for (const line of rest.slice(end)) {
      const [, name = "", url = ""] = LINK.exec(line) ?? [];
      const link = !!name && !KNOWN.has(name) && data[name] === url.trim();
      if (!line.trim()) {
        gap += "\n";
        continue;
      }
      if (!link && !/^#\S/.test(line)) break;
      const value = next[key];
      next[key] = Array.isArray(value) ? [...value.slice(0, -1), `${plain(value[value.length - 1])}${gap}${line}`] : `${plain(value)}${gap}${line}`;
      if (link) delete next[name];
      gap = "\n";
      changed = true;
    }
  }
  return changed ? next : null;
}

export function readNote(raw: string): { data: Record<string, unknown>; body: string; broken: boolean } {
  const text = raw.replace(/\r\n?/g, "\n");
  const found = FRONTMATTER.exec(text);
  try {
    const split = splitNote(raw);
    const data = found && restored(found[1], split.data);
    return data ? { data, body: split.body, broken: true } : { ...split, broken: false };
  } catch (err) {
    if (!found) throw err;
  }
  const data = Object.fromEntries(
    fieldsIn(found[1]).map((field) => {
      const { key, first, rest, stray } = field;
      if (stray || cutShort(field)) return [key, looseValue(first, rest)];
      try {
        return [key, splitNote(`---\n${[`${key}: ${first}`, ...rest].join("\n")}\n---\n`).data[key]];
      } catch {
        return [key, looseValue(first, rest)];
      }
    }),
  );
  return { data, body: text.slice(found[0].length), broken: true };
}

const isPost = (type: unknown) => type === "post" || type === COMMENT_TYPE;
const isCard = (type: unknown) => isPost(type) || type === REEL_TYPE;

export function repairNote(raw: string): string | null {
  try {
    const { data, body, broken } = readNote(raw);
    return broken && isCard(data.type) ? note(data, body) : null;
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
  if (!isPost(data.type)) return null;
  const status = plain(data.status).split("\n")[0].trim() as PostStatus;
  const target = plain(data.target);
  const posted_at = timeOf(data.posted_at);
  const scheduled = timeOf(data.scheduled);
  return {
    path,
    kind: data.type === COMMENT_TYPE ? "comment" : "post",
    to: plain(data.to),
    target,
    about: typeof data.about === "string" ? data.about : "",
    text: body.replace(/\r\n/g, "\n").trim(),
    date: posted_at || scheduled || (/\d{4}-\d{2}-\d{2}/.exec(path.split("/").pop() ?? "")?.[0] ?? ""),
    platform: (data.type === COMMENT_TYPE && siteOf(target)) || (plain(data.platform).toLowerCase() === "linkedin" ? "linkedin" : "x"),
    status: STATUSES.includes(status) ? status : "draft",
    scheduled,
    posted_at,
    sent_at: timeOf(data.sent_at),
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
  return note({ ...data, ...clean(fields), ...(fields.status === "posted" && { sent_at: undefined }) }, text === undefined ? body : `${text.trim()}\n`);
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

const RESULT_DAYS = 2;

export const needsResults = (posts: Post[], now: Date): Post[] => {
  const cutoff = localNow(new Date(now.getTime() - RESULT_DAYS * 86_400_000));
  return posts.filter((p) => p.status === "posted" && p.views === null && p.posted_at <= cutoff).sort((a, b) => a.posted_at.localeCompare(b.posted_at));
};

export type EditPart = "text" | "time" | "first";

export const timePart = (post: Post) => `time:${post.path}`;
export const firstPart = (post: Post) => `first:${post.path}`;
export const editingPart = (post: Post, editing: string | null): EditPart | null => (editing === post.path ? "text" : editing === timePart(post) ? "time" : editing === firstPart(post) ? "first" : null);

export const editKey = (path: string | null, part?: EditPart) => `luna-posts-${part === "time" ? "time" : "edit"}:${path ?? "new"}`;
