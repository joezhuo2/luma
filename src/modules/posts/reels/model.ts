import { note } from "@/lib/obsidian/frontmatter";
import { localNow, plain, slug, timeOf } from "@/modules/jobs/noteBody";
import { firstLine, parseCount, readNote, REEL_TYPE, type Platform, type PostStatus } from "../model";

export const INSTAGRAM = "instagram";
export type Site = Platform | typeof INSTAGRAM;

export type ReelStatus = "idea" | Exclude<PostStatus, "queued">;
const STATUSES: readonly ReelStatus[] = ["idea", "draft", "posted", "dropped"];

export interface ReelFields {
  status: ReelStatus;
  project: string;
  repo: string;
  idea: string;
  hook: string;
  style: "original" | "copy" | "";
  based_on: string;
  plan: string;
  why: string;
  warning: string;
  video: string;
  picked: number;
  openings: string[];
  seconds: number | null;
  keyword: string;
  pinned_comment: string;
  link_message: string;
  location: string;
  collaborators: string;
  ai_label: string;
  alt_text: string;
  best_time: string;
  url: string;
  posted_at: string;
  sent_at: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  watch: number | null;
  read_at: string;
  stars_usual: number | null;
  stars_day: number | null;
  stars_week: number | null;
  remix_of: string;
  drafted_by: string;
}

export interface Reel extends ReelFields {
  path: string;
  text: string;
  date: string;
}

export const EMPTY_REEL: ReelFields = {
  status: "draft",
  project: "",
  repo: "",
  idea: "",
  hook: "",
  style: "",
  based_on: "",
  plan: "",
  why: "",
  warning: "",
  video: "",
  picked: 1,
  openings: [],
  seconds: null,
  keyword: "",
  pinned_comment: "",
  link_message: "",
  location: "",
  collaborators: "",
  ai_label: "",
  alt_text: "",
  best_time: "",
  url: "",
  posted_at: "",
  sent_at: "",
  views: null,
  likes: null,
  comments: null,
  shares: null,
  saves: null,
  watch: null,
  read_at: "",
  stars_usual: null,
  stars_day: null,
  stars_week: null,
  remix_of: "",
  drafted_by: "",
};

export const REEL_COUNTS = ["views", "likes", "comments", "shares", "saves", "watch"] as const;
export type ReelCount = (typeof REEL_COUNTS)[number];


export const decimal = (value: unknown): number | null => {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value.trim().replace(/s$/i, "").replace(",", ".")) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};

export function insideFolder(value: string, dir: string): string {
  const at = value.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  const root = `${dir.replace(/\\/g, "/").replace(/\/+$/, "")}/`;
  return dir && at.toLowerCase().startsWith(root.toLowerCase()) ? at.slice(root.length) : at;
}

const said = (value: unknown) => {
  const text = plain(value).replace(/\r\n/g, "\n");
  return /^none\.?$/i.test(text) ? "" : text;
};

export function reelFrom(path: string, raw: string): Reel | null {
  let data: Record<string, unknown>;
  let body: string;
  try {
    ({ data, body } = readNote(raw));
  } catch {
    return null;
  }
  if (data.type !== REEL_TYPE) return null;
  const status = plain(data.status).split("\n")[0].trim() as ReelStatus;
  const style = plain(data.style).toLowerCase();
  const posted_at = timeOf(data.posted_at);
  const picked = Number(data.picked);
  return {
    path,
    text: body.replace(/\r\n/g, "\n").trim(),
    date: posted_at || (/\d{4}-\d{2}-\d{2}/.exec(path.split("/").pop() ?? "")?.[0] ?? ""),
    status: STATUSES.includes(status) ? status : "draft",
    project: said(data.project),
    repo: said(data.repo),
    idea: said(data.idea),
    hook: said(data.hook),
    style: style === "copy" || style === "original" ? style : "",
    based_on: said(data.based_on),
    plan: said(data.plan),
    why: said(data.why),
    warning: said(data.warning),
    video: said(data.video).replace(/\\/g, "/"),
    picked: Number.isInteger(picked) && picked > 0 ? picked : 1,
    openings: (Array.isArray(data.openings) ? data.openings : [data.openings]).map(said).filter(Boolean),
    seconds: decimal(data.seconds),
    keyword: said(data.keyword),
    pinned_comment: said(data.pinned_comment),
    link_message: said(data.link_message),
    location: said(data.location),
    collaborators: said(data.collaborators),
    ai_label: said(data.ai_label),
    alt_text: said(data.alt_text),
    best_time: said(data.best_time),
    url: plain(data.url),
    posted_at,
    sent_at: timeOf(data.sent_at),
    views: parseCount(data.views),
    likes: parseCount(data.likes),
    comments: parseCount(data.comments),
    shares: parseCount(data.shares),
    saves: parseCount(data.saves),
    watch: decimal(data.watch),
    read_at: timeOf(data.read_at),
    stars_usual: decimal(data.stars_usual),
    stars_day: parseCount(data.stars_day),
    stars_week: parseCount(data.stars_week),
    remix_of: said(data.remix_of),
    drafted_by: plain(data.drafted_by),
  };
}

const clean = (fields: Partial<ReelFields>) =>
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v === "" || v === null || (Array.isArray(v) && !v.length) || (k === "picked" && v === 1) ? undefined : v]));

export const reelNote = (fields: ReelFields, caption: string) => note({ type: REEL_TYPE, ...clean(fields) }, caption.trim() ? `${caption.trim()}\n` : "");

export function editReel(raw: string | null, fields: Partial<ReelFields>, caption?: string): string {
  if (raw === null) throw new Error("This reel is no longer in your vault");
  const { data, body } = readNote(raw);
  return note({ ...data, ...clean(fields), ...(fields.status === "posted" && { sent_at: undefined }) }, caption === undefined ? body : caption.trim() ? `${caption.trim()}\n` : "");
}

export const tabOf = (r: Pick<Reel, "status" | "url">) => (r.status === "posted" && isPost(r) ? "posts" : r.status);

export const reelTitle = (r: Pick<Reel, "hook" | "idea" | "text" | "video">, max = 90) => firstLine(r.hook || r.idea || r.text || r.video || "Reel", max);

export const reelLabel = (r: Pick<Reel, "status" | "hook" | "idea" | "text" | "video" | "project">) => `${r.status === "idea" ? "Reel idea" : "Reel"}${r.project ? ` for ${r.project}` : ""}: ${reelTitle(r)}`;

export const reelSlug = (r: Pick<Reel, "project" | "hook" | "idea" | "text" | "video">, today: string) => `${today}-${slug(`${r.project} ${reelTitle(r, 60)}`, 50) || "reel"}`;

export const wordsIn = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export const codeIn = (url: string) => /instagram\.com\/(?:[\w.]+\/)?(?:reels?|p)\/([\w-]{5,40})/i.exec(url)?.[1] ?? "";
export const reelUrl = (code: string, post = false) => `https://www.instagram.com/${post ? "p" : "reel"}/${code}/`;
export const isPost = (r: Pick<Reel, "url">) => /instagram\.com\/(?:[\w.]+\/)?p\//i.test(r.url);

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export const idIn = (url: string) => {
  const code = codeIn(url);
  return code ? String([...code].reduce((n, c) => n * 64n + BigInt(LETTERS.indexOf(c)), 0n)) : "";
};

const EPOCH = 1314220021721n;

export const reelAt = (id: string) => localNow(new Date(Number((BigInt(id) >> 23n) + EPOCH)));

export const watched = (r: Pick<Reel, "watch" | "seconds">) => (r.watch !== null && r.seconds ? Math.min(999, Math.round((r.watch / r.seconds) * 100)) : null);
