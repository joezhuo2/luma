import { createVaultNote, vaultErrorCode } from "@/hooks/useVault";
import { toLocalDateStr } from "@/lib/utils";

const pad = (n: number) => String(n).padStart(2, "0");

export const localNow = (d = new Date()) => `${toLocalDateStr(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function plain(value: unknown): string {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : plain(value.toISOString());
  if (Array.isArray(value)) return value.map(plain).filter(Boolean).join(", ");
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value !== "string") return "";
  const text = value.trim();
  const utc = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}):\d{2}(?:\.\d+)?Z$/.exec(text);
  if (!utc) return text;
  return utc[2] === "00:00" ? utc[1] : `${utc[1]}T${utc[2]}`;
}

export function realDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T12:00:00`);
  return !Number.isNaN(d.getTime()) && toLocalDateStr(d) === value;
}

export function dayOf(value: unknown): string {
  const day = plain(value).slice(0, 10);
  return realDay(day) ? day : "";
}

export function timeOf(value: unknown): string {
  const text = plain(value);
  const day = dayOf(text);
  if (!day) return "";
  const time = /^[T ]([01]\d|2[0-3]):([0-5]\d)/.exec(text.slice(10));
  return `${day}T${time ? `${time[1]}:${time[2]}` : "09:00"}`;
}

export const formatWhen = (local: string) =>
  new Date(local).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const LINES = /[^\n]*\n|[^\n]+/g;
const FENCE = /^\s*(```|~~~)/;

function bounds(body: string, name: string): [number, number] | null {
  const wanted = `## ${name}`.toLowerCase();
  let at = 0;
  let start = -1;
  let fenced = false;
  for (const line of body.match(LINES) ?? []) {
    if (FENCE.test(line)) fenced = !fenced;
    else if (!fenced && /^#{1,2} /.test(line)) {
      if (start >= 0) return [start, at];
      if (line.trim().toLowerCase() === wanted) start = at + line.length;
    }
    at += line.length;
  }
  return start < 0 ? null : [start, body.length];
}

export function section(body: string, name: string): string {
  const found = bounds(body, name);
  return found ? body.slice(...found).trim() : "";
}

export function setSection(body: string, name: string, text: string): string {
  const found = bounds(body, name);
  if (!found) {
    const before = body.trimEnd();
    return `${before}${before ? "\n\n" : ""}## ${name}\n\n${text.trim()}\n`;
  }
  const head = body.slice(0, found[0]);
  const rest = body.slice(found[1]);
  return `${head}${head.endsWith("\n") ? "" : "\n"}\n${text.trim()}\n${rest ? `\n${rest}` : ""}`;
}

export function addLog(body: string, text: string, day: string, time = ""): string {
  const bullet = `- ${time ? `**${time}** ` : ""}${text.trim().replace(/\r?\n/g, "\n  ")}`;
  const log = section(body, "Log");
  const last = [...log.matchAll(/^### (\d{4}-\d{2}-\d{2})\s*$/gm)].pop()?.[1];
  return setSection(body, "Log", last === day ? `${log}\n${bullet}` : `${log}\n\n### ${day}\n\n${bullet}`);
}

export function demote(markdown: string): string {
  let fenced = false;
  const lines = markdown.trim().split(/\r?\n/).map((line) => {
    if (FENCE.test(line)) fenced = !fenced;
    return fenced ? line : line.replace(/^(#{1,4}) /, "##$1 ");
  });
  return [...lines, ...(fenced ? ["```"] : [])].join("\n");
}

export const slug = (text: string, max = 80) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .slice(0, max)
    .replace(/^-+|-+$/g, "");

export async function createNote(folder: string, name: string, content: string, paths: Iterable<string>): Promise<string> {
  const taken = new Set([...paths].map((p) => p.toLowerCase()));
  for (let n = 1; ; n++) {
    const path = `${folder}/${name || "untitled"}${n > 1 ? `-${n}` : ""}.md`;
    if (taken.has(path.toLowerCase())) continue;
    try {
      await createVaultNote({ path, content, overwrite: false });
      return path;
    } catch (err) {
      if (vaultErrorCode(err) !== "conflict" || n > 50) throw err;
    }
  }
}
