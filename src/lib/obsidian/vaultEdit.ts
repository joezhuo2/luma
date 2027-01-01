import { pad2 } from "../values";
import { MAX_TAGS, MAX_TAG_LENGTH, TAG_PATTERN, VaultError, basenameWithoutExt, normalizeTags } from "./vaultNote";

const MAX_TEXT_LENGTH = 10_000;

/** Frontmatter block at the very top of a note, plus its trailing newline. */
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/;

/**
 * Validate caller-supplied tags. Whitespace inside a tag becomes a hyphen so
 * "quick note" is accepted rather than rejected; anything still outside the
 * Obsidian tag charset after that is an error.
 */
export function assertQuickAddTags(raw: unknown): string[] {
  if (raw === undefined || raw === null || raw === "") return [];
  if (!Array.isArray(raw) && typeof raw !== "string") {
    throw new VaultError("tags must be an array of strings");
  }

  const tags = normalizeTags(raw).map((t) => t.replace(/\s+/g, "-"));

  if (tags.length > MAX_TAGS) {
    throw new VaultError(`No more than ${MAX_TAGS} tags`);
  }
  for (const tag of tags) {
    if (tag.length > MAX_TAG_LENGTH) {
      throw new VaultError(`Tag exceeds ${MAX_TAG_LENGTH} characters: ${tag}`);
    }
    if (!TAG_PATTERN.test(tag)) {
      throw new VaultError(`Invalid tag: ${tag}`);
    }
  }

  // normalizeTags dedupes exactly; also fold case-insensitive duplicates.
  return mergeTags([], tags);
}

/** Union of two tag lists, keeping the casing already on the note. */
export function mergeTags(existing: string[], incoming: string[]): string[] {
  const out = [...existing];
  const seen = new Set(existing.map((t) => t.toLowerCase()));
  for (const tag of incoming) {
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

/** Tags from an inline `[a, b]`, quoted, or comma-separated YAML value. */
function parseInlineTagValue(value: string): string[] {
  const inner = value.trim().replace(/^\[/, "").replace(/\]$/, "");
  return normalizeTags(inner.replace(/["']/g, ""));
}

export interface TagUpsert {
  /** The note text with the frontmatter tag list updated. */
  content: string;
  /** The note's full tag list after the merge. */
  tags: string[];
  /** Tags that were not already on the note. */
  added: string[];
}

/**
 * Merge tags into a note's frontmatter, touching only the tag list itself.
 * Rewriting the file through a YAML serialiser would reformat every other
 * key, so the YAML is patched textually and the existing list style is kept.
 */
export function upsertFrontmatterTags(text: string, incoming: string[]): TagUpsert {
  const raw = text.replace(/^\uFEFF/, "");
  const add = incoming.filter(Boolean);
  const match = raw.match(FRONTMATTER_RE);

  // No frontmatter yet: give the note one.
  if (!match) {
    if (!add.length) return { content: raw, tags: [], added: [] };
    const lead = raw.startsWith("\n") ? "" : "\n";
    return {
      content: `---\ntags: [${add.join(", ")}]\n---\n${lead}${raw}`,
      tags: add,
      added: add,
    };
  }

  const [block, body] = match;
  const eol = block.includes("\r\n") ? "\r\n" : "\n";
  const lines = body.split(/\r?\n/);
  const keyIdx = lines.findIndex((line) => /^tags[ \t]*:/i.test(line));

  const rebuild = (next: string[], tags: string[], added: string[]): TagUpsert => ({
    // The block always matches at index 0, so the body is everything after it.
    content: `---${eol}${next.join(eol)}${eol}---${eol}` + raw.slice(block.length),
    tags,
    added,
  });

  // No tags key: append one to the end of the block.
  if (keyIdx === -1) {
    if (!add.length) return { content: raw, tags: [], added: [] };
    const next = [...lines, `tags: [${add.join(", ")}]`];
    return rebuild(next, add, add);
  }

  const value = lines[keyIdx].replace(/^tags[ \t]*:/i, "");

  // Block list style:  tags:\n  - one\n  - two
  if (!value.trim()) {
    let end = keyIdx + 1;
    const items: string[] = [];
    const itemRe = /^([ \t]*)-[ \t]+(.*)$/;
    let indent = "  ";

    while (end < lines.length) {
      const item = lines[end].match(itemRe);
      if (!item) break;
      if (items.length === 0 && item[1]) indent = item[1];
      items.push(...normalizeTags(item[2].replace(/["']/g, "")));
      end += 1;
    }

    const merged = mergeTags(items, add);
    const added = merged.slice(items.length);
    if (!added.length) return { content: raw, tags: merged, added: [] };

    const next = [
      ...lines.slice(0, keyIdx + 1),
      ...merged.map((tag) => `${indent}- ${tag}`),
      ...lines.slice(end),
    ];
    return rebuild(next, merged, added);
  }

  // Inline / comma-separated style.
  const existing = parseInlineTagValue(value);
  const merged = mergeTags(existing, add);
  const added = merged.slice(existing.length);
  if (!added.length) return { content: raw, tags: merged, added: [] };

  const next = [...lines];
  next[keyIdx] = `tags: [${merged.join(", ")}]`;
  return rebuild(next, merged, added);
}

export function assertQuickAddText(text: unknown): string {
  if (typeof text !== "string") {
    throw new VaultError("text must be a string");
  }
  const trimmed = text.trim();
  if (!trimmed) throw new VaultError("text must not be empty");
  if (trimmed.length > MAX_TEXT_LENGTH) {
    throw new VaultError(`text exceeds ${MAX_TEXT_LENGTH} characters`);
  }
  return trimmed;
}

function formatDay(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatTime(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** True when the last "## YYYY-MM-DD" heading in the file is already today. */
export function hasTrailingDayHeading(content: string, day: string): boolean {
  const matches = [...content.matchAll(/^##\s+(\d{4}-\d{2}-\d{2})\s*$/gm)];
  if (!matches.length) return false;
  return matches[matches.length - 1][1] === day;
}

export interface QuickAddResult {
  path: string;
  created: boolean;
  bytesWritten: number;
  /** The note's frontmatter tags after the append. */
  tags: string[];
  /** The subset of those tags this append introduced. */
  tagsAdded: string[];
}

interface QuickAddPlan {
  /** The full note text to write. */
  content: string;
  /** The appended bullet (and day heading), for byte accounting. */
  chunk: string;
  created: boolean;
  tags: string[];
  tagsAdded: string[];
}

/**
 * Work out the note text after a quick-add: a timestamped bullet under
 * today's "## YYYY-MM-DD" heading, with supplied tags merged into the
 * frontmatter. `existing` is null when the note does not exist yet.
 */
export function planQuickAdd(
  existing: string | null,
  relPath: string,
  rawText: unknown,
  rawTags: unknown,
  now: Date = new Date(),
): QuickAddPlan {
  const text = assertQuickAddText(rawText);
  const tags = assertQuickAddTags(rawTags);
  const day = formatDay(now);

  let content: string;
  let noteTags: string[];
  let tagsAdded: string[];

  if (existing === null) {
    // Fall back to the inbox tag so untagged captures stay findable.
    noteTags = tags.length ? tags : ["inbox"];
    tagsAdded = noteTags;
    content = `---\ntags: [${noteTags.join(", ")}]\ncreated: ${day}\n---\n\n# ${basenameWithoutExt(relPath)}\n`;
  } else {
    // Also runs with no new tags, so the result reports what the note carries.
    const upsert = upsertFrontmatterTags(existing, tags);
    noteTags = upsert.tags;
    tagsAdded = upsert.added;
    content = upsert.added.length ? upsert.content : existing;
  }

  // Indent continuation lines so multi-line captures stay inside the bullet.
  const bullet = `- **${formatTime(now)}** ${text.replace(/\r?\n/g, "\n  ")}\n`;

  let chunk = "";
  if (content.length && !content.endsWith("\n")) chunk += "\n";
  if (!hasTrailingDayHeading(content, day)) chunk += `\n## ${day}\n`;
  chunk += `\n${bullet}`;

  return {
    content: content + chunk,
    chunk,
    created: existing === null,
    tags: noteTags,
    tagsAdded,
  };
}

/** UTF-8 byte length, without Node's Buffer. */
export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}
