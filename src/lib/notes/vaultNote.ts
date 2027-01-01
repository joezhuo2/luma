import { pad2 } from "../values";

export const MAX_TAGS = 12;
export const MAX_TAG_LENGTH = 60;
/** Obsidian tags: letters, digits, and - _ / only. */
export const TAG_PATTERN = /^[\p{L}\p{N}_\-/]+$/u;
const EXCERPT_LENGTH = 200;

/** Where quick-add appends when no note is chosen. */
export const DEFAULT_NOTE_PATH = "Inbox.md";

/** An error carrying the HTTP status the middleware should reply with. */
export class VaultError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "VaultError";
    this.status = status;
  }
}

export interface VaultNote {
  /** Vault-relative path, always forward-slashed: "Projects/Anamnesis.md". */
  path: string;
  title: string;
  tags: string[];
  /** ISO date from frontmatter when present, otherwise the file mtime. */
  date: string | null;
  status: string | null;
  /** Frontmatter keys beyond the four we model explicitly. */
  frontmatter: Record<string, unknown>;
  excerpt: string;
  mtime: number;
  size: number;
  /**
   * Local day (YYYY-MM-DD) the note was written: frontmatter `created` or
   * `date`, else a date in the file name, else the file's creation time.
   */
  created: string | null;
  /** Wikilink targets in the body, lowercased and deduplicated, "#heading" stripped. */
  links: string[];
}

export interface VaultNoteDetail extends VaultNote {
  content: string;
}

export interface SearchHit extends VaultNote {
  score: number;
  /** Snippet around a body match, so the UI can show why the note matched. */
  matchContext: string | null;
}

export interface VaultNotesResponse {
  notes: SearchHit[];
  allTags: string[];
  total: number;
}

export interface VaultQuery {
  q?: string;
  tag?: string;
  limit?: number;
}

/**
 * Normalise a vault-relative note path: forward slashes, no leading "./",
 * ".md" appended. Refuses absolute paths; containment against a real root is
 * the caller's job (resolveVaultPath on Node, vault.rs on desktop).
 */
export function normalizeNotePath(relPath: unknown): string {
  if (typeof relPath !== "string" || !relPath.trim()) {
    throw new VaultError("notePath must be a non-empty string");
  }

  let rel = relPath.replace(/\\/g, "/").trim();

  if (rel.startsWith("/") || /^[a-zA-Z]:/.test(rel)) {
    throw new VaultError("notePath must be relative to the vault root");
  }

  rel = rel.replace(/^(\.\/)+/, "");
  if (!rel) throw new VaultError("notePath must be a non-empty string");
  if (!rel.toLowerCase().endsWith(".md")) rel += ".md";
  return rel;
}

export function basenameWithoutExt(relPath: string): string {
  const base = relPath.slice(relPath.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

export function normalizeTags(raw: unknown): string[] {
  if (raw === null || raw === undefined || raw === "") return [];
  const list = Array.isArray(raw) ? raw : String(raw).split(/[,\n]+/);
  const cleaned = list
    .map((t) => String(t).trim().replace(/^#/, ""))
    .filter(Boolean);
  return [...new Set(cleaned)];
}

export function normalizeDate(raw: unknown, fallbackMs: number): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.valueOf())) {
    return raw.toISOString();
  }
  if (typeof raw === "string" || typeof raw === "number") {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.valueOf())) return parsed.toISOString();
  }
  return fallbackMs ? new Date(fallbackMs).toISOString() : null;
}

export function deriveTitle(
  data: Record<string, unknown>,
  content: string,
  relPath: string,
): string {
  if (typeof data.title === "string" && data.title.trim()) {
    return data.title.trim();
  }
  const heading = content.match(/^#\s+(.+)$/m);
  if (heading) return heading[1].trim();
  return basenameWithoutExt(relPath);
}

/** Flatten markdown to plain-ish text for excerpts and body search. */
export function stripMarkdown(content: string): string {
  return content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target, alias) => alias || target)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildExcerpt(content: string): string {
  const text = stripMarkdown(content);
  return text.length > EXCERPT_LENGTH
    ? `${text.slice(0, EXCERPT_LENGTH).trimEnd()}...`
    : text;
}

function localDay(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** "YYYY-MM-DD" when the parts make a real calendar day. */
function validDay(y: string, m: string, d: string): string | null {
  const date = new Date(Number(y), Number(m) - 1, Number(d));
  return date.getFullYear() === Number(y) && date.getMonth() === Number(m) - 1 && date.getDate() === Number(d)
    ? `${y}-${m}-${d}`
    : null;
}

const DAY_PREFIX = /^(\d{4})-(\d{2})-(\d{2})/;
const DAY_IN_NAME = /(\d{4})-(\d{2})-(\d{2})/;

function dayFromValue(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.valueOf())) {
    // YAML reads a bare 2026-10-03 as midnight UTC; that is a calendar day,
    // not an instant, so it must not shift to the 2nd west of Greenwich.
    const utcMidnight =
      raw.getUTCHours() === 0 && raw.getUTCMinutes() === 0 && raw.getUTCSeconds() === 0 && raw.getUTCMilliseconds() === 0;
    return utcMidnight
      ? `${raw.getUTCFullYear()}-${pad2(raw.getUTCMonth() + 1)}-${pad2(raw.getUTCDate())}`
      : localDay(raw);
  }
  if (typeof raw === "string") {
    const m = raw.trim().match(DAY_PREFIX);
    if (m) return validDay(m[1], m[2], m[3]);
  }
  return null;
}

/**
 * The local day a note was written. Frontmatter `created`, then `date`, then a
 * YYYY-MM-DD anywhere in the file name (daily notes), then the file's creation
 * time, then its modified time.
 */
export function noteCreatedDay(
  data: Record<string, unknown>,
  relPath: string,
  ctimeMs: number | undefined,
  mtimeMs: number,
): string | null {
  for (const key of ["created", "date"]) {
    const day = dayFromValue(data[key]);
    if (day) return day;
  }
  const name = relPath.split("/").pop() ?? relPath;
  const m = name.match(DAY_IN_NAME);
  const fromName = m && validDay(m[1], m[2], m[3]);
  if (fromName) return fromName;
  const time = ctimeMs && ctimeMs > 0 ? ctimeMs : mtimeMs;
  return time > 0 ? localDay(new Date(time)) : null;
}

/** `[[target]]`, `[[target|alias]]` and `[[target#heading]]` targets, in order. */
export function extractWikilinks(content: string): string[] {
  const links = new Set<string>();
  for (const match of content.matchAll(/\[\[([^\]|#]*)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)) {
    const target = match[1].trim().toLowerCase();
    if (target) links.add(target);
  }
  return [...links];
}

/** Build a note from already-split frontmatter data and body. */
export function buildNote(
  relPath: string,
  data: Record<string, unknown>,
  content: string,
  mtimeMs: number,
  size: number,
  ctimeMs?: number,
): VaultNoteDetail {
  const { title: _title, tags: _tags, date: _date, status: _status, ...rest } = data;

  return {
    path: relPath,
    title: deriveTitle(data, content, relPath),
    tags: normalizeTags(data.tags),
    date: normalizeDate(data.date, mtimeMs),
    status: typeof data.status === "string" ? data.status : null,
    frontmatter: rest,
    excerpt: buildExcerpt(content),
    mtime: mtimeMs,
    size,
    created: noteCreatedDay(data, relPath, ctimeMs, mtimeMs),
    links: extractWikilinks(content),
    content,
  };
}

/** Newest first, by frontmatter date when present, else mtime. */
export function sortNotesByDate<T extends VaultNote>(notes: T[]): T[] {
  return notes.sort((a, b) => {
    const at = a.date ? Date.parse(a.date) : a.mtime;
    const bt = b.date ? Date.parse(b.date) : b.mtime;
    return bt - at;
  });
}

/** Strip the body - list responses stay small. */
export function toSummary(note: VaultNoteDetail): VaultNote {
  const { content: _content, ...summary } = note;
  return summary;
}

/** The deduplicated tag list, most frequent first. */
export function collectTags(notes: VaultNote[]): string[] {
  const counts = new Map<string, number>();
  for (const note of notes) {
    for (const tag of note.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tag]) => tag);
}
