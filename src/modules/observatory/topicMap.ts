import { createVaultNote, saveVaultNote, vaultErrorCode } from "@/hooks/useVault";
import type { AiStreamEvent } from "@/lib/ai/ai";
import { parseFrontmatter } from "@/lib/native/vaultNative";
import { plural } from "@/lib/values";
import { patchNote } from "./model";
import { readOrNull } from "./resources/process";

export interface MapEntry { path: string; title: string; type: string; count?: number; overview: string; pages: Map<string, string> }
export interface MapNote { overview?: string; pages: Record<string, string> }
export interface MapFile { path: string; title: string; type: string; count?: number }

const OPEN = "<topic-map>";
const CLOSE = "</topic-map>";
const UNREAD = "_Not explored yet._";
const MAX_OVERVIEW = 400;
const MAX_LINE = 200;
const MAX_LINES = 60;

const topicMapPath = (folder: string, code: string) => `${folder}/${code}/_map.md`;

const oneLine = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);
const firstPage = (range: string) => Number(/\d+/.exec(range)?.[0] ?? 0);

export const MAP_PROMPT = `After the whole answer, on a new line, write ${OPEN}, then JSON notes about the pages you were given, then ${CLOSE}. The app hides this block and keeps it so later chats know what each file holds without reading it again. Use {"<resource id, such as r1>": {"overview": "<what the whole file covers, one or two sentences>", "pages": {"12-14": "<what these pages hold, under 15 words>"}}}. Only describe what you read, improve an earlier overview rather than repeat it, and never mention the block in the answer.`;

export function hideMapNotes(emit: (e: AiStreamEvent) => void) {
  let held = "";
  let notes: string | null = null;
  return {
    onEvent: (e: AiStreamEvent) => {
      if (e.type !== "text") {
        if (e.type === "done" && notes === null && held) emit({ type: "text", text: held });
        return emit(e);
      }
      if (notes !== null) {
        notes += e.text;
        return;
      }
      held += e.text;
      const at = held.indexOf(OPEN);
      if (at >= 0) {
        notes = held.slice(at + OPEN.length);
        held = held.slice(0, at);
      }
      let keep = 0;
      if (notes === null) for (let n = Math.min(OPEN.length - 1, held.length); n > 0 && !keep; n--) if (OPEN.startsWith(held.slice(-n))) keep = n;
      const ready = held.slice(0, held.length - keep);
      held = held.slice(held.length - keep);
      if (ready) emit({ type: "text", text: ready });
    },
    notes: () => (notes === null ? "" : notes.split(CLOSE)[0]!),
  };
}

export function parseMapNotes(raw: unknown): Record<string, MapNote> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, MapNote> = {};
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== "object") continue;
    const { overview, pages } = v as { overview?: unknown; pages?: unknown };
    const lines = pages && typeof pages === "object" && !Array.isArray(pages) ? Object.entries(pages as Record<string, unknown>) : [];
    out[id] = {
      ...(typeof overview === "string" && overview.trim() && { overview: oneLine(overview, MAX_OVERVIEW) }),
      pages: Object.fromEntries(lines.flatMap(([range, text]) => (/^\d+(\s*[-,–]\s*\d+)*$/.test(range.trim()) && typeof text === "string" && text.trim() ? [[range.replace(/\s+/g, "").replace(/–/g, "-"), oneLine(text, MAX_LINE)]] : []))),
    };
  }
  return out;
}

export function parseTopicMap(raw: string): { entries: Map<string, MapEntry>; extra: string[] } {
  const entries = new Map<string, MapEntry>();
  const extra: string[] = [];
  for (const section of parseFrontmatter(raw).content.replace(/\r\n/g, "\n").split(/^(?=## )/m)) {
    if (!section.startsWith("## ")) continue;
    const [head = "", ...rest] = section.split("\n");
    const at = rest.findIndex((l) => /^`[^`]+`/.test(l));
    const m = at < 0 ? null : /^`([^`]+)`(?: · ([^·]*?))?(?: · (\d+) pages?)?\s*$/.exec(rest[at]!);
    if (!m) {
      extra.push(section.trimEnd());
      continue;
    }
    const pages = new Map<string, string>();
    const overview: string[] = [];
    for (const line of rest.slice(at + 1)) {
      const p = /^- p\. ([\d,-]+): (.+)$/.exec(line);
      if (p) pages.set(p[1]!, p[2]!);
      else if (line.trim() !== UNREAD) overview.push(line);
    }
    entries.set(m[1]!, { path: m[1]!, title: head.slice(3).trim(), type: m[2]?.trim() ?? "", ...(m[3] && { count: Number(m[3]) }), overview: overview.join("\n").trim(), pages });
  }
  return { entries, extra };
}

export function mergeTopicMap(raw: string | null, code: string, files: MapFile[], notes: Map<string, MapNote>): string {
  const { entries, extra } = parseTopicMap(raw ?? "");
  const sections = files.map((f) => {
    const old = entries.get(f.path);
    const note = notes.get(f.path);
    const pages = new Map([...(old?.pages ?? []), ...Object.entries(note?.pages ?? {})]);
    const lines = [...pages].sort((a, b) => firstPage(a[0]) - firstPage(b[0])).slice(0, MAX_LINES);
    const count = f.count ?? old?.count;
    return [
      `## ${oneLine(f.title, MAX_LINE)}`,
      "",
      `\`${f.path}\` · ${f.type}${count ? ` · ${plural(count, "page")}` : ""}`,
      "",
      note?.overview || old?.overview || (lines.length ? "" : UNREAD),
      ...(lines.length ? ["", ...lines.map(([range, text]) => `- p. ${range}: ${text}`)] : []),
    ].join("\n").replace(/\n{3,}/g, "\n\n");
  });
  const body = [`# ${code} map`, "What each file holds, written by the Observatory AI from the pages it has read. Later chats read this first. You can edit it.", ...sections, ...extra].join("\n\n");
  const head = raw ? raw.slice(0, raw.length - parseFrontmatter(raw).content.length) : "";
  return `${patchNote(head, { type: "topic-map" })}\n${body}\n`;
}

export async function readTopicMap(folder: string, code: string): Promise<Map<string, MapEntry>> {
  const raw = await readOrNull(topicMapPath(folder, code)).catch(() => null);
  return raw ? parseTopicMap(raw.content).entries : new Map();
}

export async function updateTopicMap(folder: string, code: string, files: MapFile[], notes: Map<string, MapNote>): Promise<void> {
  const path = topicMapPath(folder, code);
  for (let attempt = 0; ; attempt++) {
    const raw = await readOrNull(path);
    const content = mergeTopicMap(raw?.content ?? null, code, files, notes);
    if (raw?.content === content) return;
    try {
      if (raw) await saveVaultNote({ path, content, expectedMtime: raw.mtime });
      else await createVaultNote({ path, content, overwrite: false });
      return;
    } catch (err) {
      if (attempt > 1 || vaultErrorCode(err) !== "conflict") throw err;
    }
  }
}
