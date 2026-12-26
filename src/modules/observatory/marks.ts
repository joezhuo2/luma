import type { PdfPage } from "./resources/types";

export const MARK_SHAPES = ["highlight", "box", "circle", "underline", "pin"] as const;
export type MarkShape = (typeof MARK_SHAPES)[number];
export interface Rect { x: number; y: number; w: number; h: number }
export interface Mark extends Rect { id: string; page: number; note: string; shape: MarkShape }
export interface Capture extends Rect { page: number }

const KEY = "luna-observatory-marks";
const MAX_NEW = 12;
const MAX_MARKS = 200;
const MAX_NOTE = 200;
const MAX_QUOTE = 300;
const MAX_BLOCK = 20_000;
const FENCE = "```";

export const PDF_MARKS_PROMPT = `You may point at things on the PDF itself. To do so, end your reply with one fenced block that starts with ${FENCE}marks and holds a JSON array of at most ${MAX_NEW} objects like {"page": 12, "quote": "a short phrase copied exactly from that page's text", "note": "what to notice, under ${MAX_NOTE} characters", "shape": "highlight"}. The shape is one of ${MARK_SHAPES.join(", ")}. Quote at most 12 words, exactly as written on the page. Leave the block out when nothing needs pointing at, and never mention it in the reply.`;

export const REGION_MARKS_PROMPT = `You may point at things inside the image. To do so, end your reply with one fenced block that starts with ${FENCE}marks and holds a JSON array of at most ${MAX_NEW} objects like {"x": 0.1, "y": 0.2, "w": 0.3, "h": 0.1, "note": "what to notice, under ${MAX_NOTE} characters", "shape": "box"}. x, y, w and h are fractions from 0 to 1 of the image's width and height, measured from its top left corner. The shape is one of ${MARK_SHAPES.join(", ")}. Leave the block out when nothing needs pointing at, and never mention it in the reply.`;

const BLOCK = /```[ \t]*marks\b([\s\S]*?)(```|$)/gi;
const PARTIAL = /`{1,3}[ \t]*(?:m(?:a(?:r(?:k)?)?)?)?$/i;

export function splitMarks(text: string, live = false): { text: string; blocks: string[] } {
  const blocks = [...text.matchAll(BLOCK)].flatMap((m) => (m[2] ? [m[1]!] : []));
  const rest = text.replace(BLOCK, "").trimEnd();
  return { text: live ? rest.replace(PARTIAL, "").trimEnd() : rest, blocks };
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const unit = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null);
const shapeOf = (v: unknown): MarkShape => (MARK_SHAPES.includes(v as MarkShape) ? (v as MarkShape) : "highlight");
const noteOf = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, MAX_NOTE) : "");
const fit = (r: Rect): Rect => {
  const x = Math.min(1, Math.max(0, r.x));
  const y = Math.min(1, Math.max(0, r.y));
  return { x, y, w: Math.min(Math.max(0, r.w), 1 - x), h: Math.min(Math.max(0, r.h), 1 - y) };
};

export interface Edges { l?: boolean; r?: boolean; t?: boolean; b?: boolean }
const MIN_SIDE = 0.01;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(hi, lo), Math.max(lo, v));

export function edgesAt(box: { left: number; top: number; width: number; height: number }, x: number, y: number): Edges {
  const zx = Math.min(7, box.width / 4);
  const zy = Math.min(7, box.height / 4);
  return { l: x - box.left < zx, r: box.left + box.width - x < zx, t: y - box.top < zy, b: box.top + box.height - y < zy };
}

export function edgeCursor({ l, r, t, b }: Edges): string {
  if ((l && t) || (r && b)) return "nwse-resize";
  if ((r && t) || (l && b)) return "nesw-resize";
  if (l || r) return "ew-resize";
  return t || b ? "ns-resize" : "move";
}

export function dragRect(from: Rect, { l, r, t, b }: Edges, dx: number, dy: number): Rect {
  if (!l && !r && !t && !b) return { ...from, x: clamp(from.x + dx, 0, 1 - from.w), y: clamp(from.y + dy, 0, 1 - from.h) };
  const right = from.x + from.w;
  const bottom = from.y + from.h;
  const x0 = l ? clamp(from.x + dx, 0, right - MIN_SIDE) : from.x;
  const y0 = t ? clamp(from.y + dy, 0, bottom - MIN_SIDE) : from.y;
  const x1 = r ? clamp(right + dx, from.x + MIN_SIDE, 1) : right;
  const y1 = b ? clamp(bottom + dy, from.y + MIN_SIDE, 1) : bottom;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function turnRect({ x, y, w, h }: Rect, quarterTurnsLeft: number): Rect {
  let out = { x, y, w, h };
  for (let i = 0; i < ((quarterTurnsLeft % 4) + 4) % 4; i++) out = { x: out.y, y: 1 - out.x - out.w, w: out.h, h: out.w };
  return out;
}

export const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function parseMarkBlocks(blocks: string[]): unknown[] {
  return blocks.flatMap((b) => {
    try {
      const v: unknown = JSON.parse(b.trim().slice(0, MAX_BLOCK));
      const list = isObj(v) ? v.marks : v;
      return Array.isArray(list) ? list.slice(0, MAX_NEW) : [];
    } catch {
      return [];
    }
  });
}

const squash = (s: string) =>
  s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, "");

export function anchorQuote(page: Pick<PdfPage, "items" | "width" | "height">, quote: string): Rect | null {
  const needle = squash(quote);
  if (!needle || !page.width || !page.height) return null;
  let hay = "";
  const owner: number[] = [];
  page.items.forEach((it, i) => {
    const s = squash(it.str);
    hay += s;
    for (let k = 0; k < s.length; k++) owner.push(i);
  });
  const at = hay.indexOf(needle);
  if (at < 0) return null;
  const hit = new Set(owner.slice(at, at + needle.length));
  const items = page.items.filter((_, i) => hit.has(i));
  const x0 = Math.min(...items.map((it) => it.x));
  const y0 = Math.min(...items.map((it) => it.y));
  const x1 = Math.max(...items.map((it) => it.x + it.w));
  const y1 = Math.max(...items.map((it) => it.y + it.h));
  const r = fit({ x: x0 / page.width, y: y0 / page.height, w: (x1 - x0) / page.width, h: (y1 - y0) / page.height });
  return r.w > 0 && r.h > 0 ? r : null;
}

export async function anchorPdfMarks(raw: unknown[], pageOf: (n: number) => Promise<Pick<PdfPage, "items" | "width" | "height"> | null>): Promise<Mark[]> {
  const out: Mark[] = [];
  for (const e of raw.slice(0, MAX_NEW)) {
    if (!isObj(e)) continue;
    const note = noteOf(e.note);
    const quote = typeof e.quote === "string" ? e.quote.trim().slice(0, MAX_QUOTE) : "";
    const page = e.page;
    if (!note || !quote || typeof page !== "number" || !Number.isInteger(page) || page < 1) continue;
    const found = await pageOf(page).catch(() => null);
    const rect = found && anchorQuote(found, quote);
    if (rect) out.push({ id: uid(), page, ...rect, note, shape: shapeOf(e.shape) });
  }
  return out;
}

export function regionMarks(raw: unknown[], cap: Capture): Mark[] {
  const out: Mark[] = [];
  for (const e of raw.slice(0, MAX_NEW)) {
    if (!isObj(e)) continue;
    const note = noteOf(e.note);
    const shape = shapeOf(e.shape);
    const x = unit(e.x);
    const y = unit(e.y);
    const w = shape === "pin" ? 0 : unit(e.w);
    const h = shape === "pin" ? 0 : unit(e.h);
    if (!note || x === null || y === null || w === null || h === null) continue;
    const px = cap.x + x * cap.w;
    const py = cap.y + y * cap.h;
    const pw = w * cap.w;
    const ph = h * cap.h;
    if (px + pw < 0 || py + ph < 0 || px > 1 || py > 1) continue;
    const r = { x: Math.max(0, px), y: Math.max(0, py), w: Math.min(1, px + pw) - Math.max(0, px), h: Math.min(1, py + ph) - Math.max(0, py) };
    if (shape !== "pin" && (r.w <= 0 || r.h <= 0)) continue;
    out.push({ id: uid(), page: cap.page, ...r, note, shape });
  }
  return out;
}

export const mergeMarks = (old: Mark[], fresh: Mark[]) => [...old, ...fresh].slice(-MAX_MARKS);

const span = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);

export function cleanCapture(v: unknown): Capture | undefined {
  if (!isObj(v) || typeof v.page !== "number" || !Number.isInteger(v.page) || v.page < 1) return undefined;
  const [x, y, w, h] = [span(v.x, -1, 2), span(v.y, -1, 2), span(v.w, 0.001, 3), span(v.h, 0.001, 3)];
  return x === null || y === null || w === null || h === null ? undefined : { page: v.page, x, y, w, h };
}

function cleanMark(v: unknown): Mark[] {
  if (!isObj(v) || typeof v.id !== "string" || typeof v.page !== "number" || !Number.isInteger(v.page) || v.page < 1) return [];
  const note = noteOf(v.note);
  const [x, y, w, h] = [unit(v.x), unit(v.y), unit(v.w), unit(v.h)];
  return !note || x === null || y === null || w === null || h === null ? [] : [{ id: v.id, page: v.page, ...fit({ x, y, w, h }), note, shape: shapeOf(v.shape) }];
}

function readAll(): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return isObj(v) ? v : {};
  } catch {
    return {};
  }
}

export function loadMarks(pdf: string): Mark[] {
  const list = readAll()[pdf];
  return Array.isArray(list) ? list.flatMap(cleanMark).slice(-MAX_MARKS) : [];
}

export function saveMarks(pdf: string, marks: Mark[]) {
  const all = readAll();
  if (marks.length) all[pdf] = marks;
  else delete all[pdf];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    return;
  }
}
