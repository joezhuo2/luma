import { note, splitNote } from "@/lib/obsidian/frontmatter";
import { section, setSection } from "@/modules/jobs/noteBody";
import { hasOwnFolder, siteNote, type SignalFolders } from "./folders";
import type { Platform } from "./model";

const RULES = "Rules";
const MAX_RULE = 300;
const KEYS = /\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[a-z]-[\w-]{10,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|nvapi-[\w-]{20,}|eyJ[\w-]{20,}\.[\w.-]+)/g;

export const hideKeys = (text: string) => text.replace(KEYS, "[key]");

export const isAboutPosts = (path: string) => !path.startsWith("Observatory/") && /(^|[^a-z])(posts?|linkedin|tweets?|scoreboard|social)([^a-z]|$)/i.test(path.split("/").pop() ?? "");

export const cleanRule = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, MAX_RULE);

/** The bullet and numbered lines of a text, outside code blocks. */
export function bulletLines(text: string): string[] {
  let fenced = false;
  const found: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const bullet = fenced ? null : /^\s*(?:[-*+•]|\d+[.)])\s+(?:\[.\]\s+)?(.+)$/.exec(line);
    if (bullet) found.push(cleanRule(bullet[1]));
  }
  return found;
}

const key = (rule: string) => rule.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function newRules(rules: string[], known: string[]): string[] {
  const seen = new Set(known.map(key));
  return rules.map(cleanRule).filter((rule) => {
    const k = key(rule);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export const rulesPath = (folders: SignalFolders, platform: Platform) => siteNote(folders, platform, hasOwnFolder(folders, platform) ? "rules" : "lessons");

export function readRules(raw: string | null, own = false): string[] {
  if (raw === null) return [];
  try {
    const { body } = splitNote(raw);
    return bulletLines(section(body, RULES) || (own ? body : ""));
  } catch {
    return [];
  }
}

export function addRules(raw: string | null, rules: string[], own = false): string {
  const { data, body } = raw === null ? { data: {}, body: "" } : splitNote(raw);
  const fresh = newRules(rules, readRules(raw, own));
  if (!fresh.length && raw !== null) return raw;
  if (own && body.trim() && !section(body, RULES)) return note(data, `${body.trimEnd()}\n${/^\s*(?:[-*+•]|\d+[.)])\s/.test(body.trimEnd().split("\n").at(-1)!) ? "" : "\n"}${fresh.map((r) => `- ${r}`).join("\n")}\n`);
  return note({ ...data, type: own ? (data.type ?? "post-rules") : "post-lessons" }, setSection(body, RULES, [section(body, RULES), ...fresh.map((r) => `- ${r}`)].filter(Boolean).join("\n")));
}
