/**
 * The Orbit's Today card: a focus line, a mood, and an end-of-day reflection,
 * kept in the vault's daily note (`YYYY-MM-DD.md`, tagged `daily`).
 *
 * The card owns one block between HTML comments and never touches anything
 * else in the note, so text written in Obsidian survives every save.
 */

import { upsertFrontmatterTags } from "@/lib/notes/vaultCore";
import { renameMarks } from "@/lib/native/legacy";
import { formatSlept, parseSlept, type Slept } from "@/lib/orbit/sleep";

export const MOOD_MAX = 10;
export const MOOD_WORDS = ["rough", "low", "okay", "good", "great"] as const;
export type MoodWord = (typeof MOOD_WORDS)[number];
/** A whole number from 1 to 10. */
export type Mood = number;

/** Reads "7" and "7/10", and the five words older notes hold as 2, 4, 6, 8 and 10. */
export function toMood(value: unknown): Mood | null {
  const text = String(value ?? "").trim().toLowerCase();
  const word = MOOD_WORDS.findIndex((w) => w === text);
  if (word >= 0) return (word + 1) * 2;
  const mood = Number(text.match(/^(\d{1,2})(?:\s*\/\s*10)?$/)?.[1]);
  return mood >= 1 && mood <= MOOD_MAX ? mood : null;
}

export const moodWord = (mood: Mood): MoodWord => MOOD_WORDS[Math.ceil(mood / 2) - 1];

export const DEFAULT_MOOD_LABELS: Record<MoodWord, string> = { rough: "Rough", low: "Low", okay: "Okay", good: "Good", great: "Great" };

export const MOOD_TAGS = [
  "tired", "rested", "stressed", "anxious", "overwhelmed", "calm", "focused", "motivated",
  "grateful", "hopeful", "irritable", "lonely", "social", "active", "productive", "sick",
] as const;

export interface TodayEntry {
  focus: string;
  mood: Mood | null;
  reflection: string;
  moodTags?: string[];
  moodNote?: string;
  tradingNotes?: string;
  /** Keyed by habit name, so the note reads on its own in Obsidian. */
  habitNotes?: Record<string, string>;
  /** The night before; null when cleared by hand. */
  slept?: Slept | null;
}

export const DAILY_TAG = "daily";
const FALLBACK_FOLDER = "Daily";
const OPEN = "<!-- luna:today -->";
const CLOSE = "<!-- /luna:today -->";
const TRADING_HEAD = "**Trading notes:**";
const HABIT_NOTE_RE = /^\*\*Habit note — (.+?):\*\*[ \t]*(.*)$/gm;
const BLOCK_RE = /<!-- luna:today -->[\s\S]*?<!-- \/luna:today -->/;
const DAY_FILE_RE = /^(?:(.*)\/)?(\d{4}-\d{2}-\d{2})\.md$/i;

export const EMPTY_ENTRY: TodayEntry = { focus: "", mood: null, reflection: "" };

/**
 * Where daily notes live: the folder of the newest `YYYY-MM-DD.md` already in
 * the vault ("" for the root), or `Daily` when there are none yet.
 */
export function pickDailyFolder(paths: string[]): string {
  let newest: { day: string; folder: string } | null = null;
  for (const path of paths) {
    const m = path.match(DAY_FILE_RE);
    if (m && (!newest || m[2] > newest.day)) newest = { day: m[2], folder: m[1] ?? "" };
  }
  return newest ? newest.folder : FALLBACK_FOLDER;
}

export function dailyNotePath(folder: string, day: string): string {
  return folder ? `${folder}/${day}.md` : `${day}.md`;
}

/** Unsaved changes on top of a newer note: `cur` keeps the fields that differ from the note it started from (`was`), the rest come from `note`. */
export function rebaseEntry(cur: TodayEntry, was: TodayEntry, note: TodayEntry): TodayEntry {
  const kept = Object.entries(cur).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(was[key as keyof TodayEntry]));
  return { ...note, ...Object.fromEntries(kept) };
}

/** One line per field, so the block stays readable and parseable. */
const oneLine = (text: string) => text.replace(/\s*\r?\n\s*/g, " ").trim();

function renderBlock({ focus, mood, reflection, moodTags, moodNote, tradingNotes, habitNotes, slept }: TodayEntry): string {
  const lines = [OPEN];
  if (oneLine(focus)) lines.push(`**Focus:** ${oneLine(focus)}`);
  if (mood) lines.push(`**Mood:** ${mood}/${MOOD_MAX}`);
  if (moodTags?.length) lines.push(`**Mood tags:** ${moodTags.join(", ")}`);
  if (oneLine(moodNote ?? "")) lines.push(`**Mood note:** ${oneLine(moodNote ?? "")}`);
  if (slept) lines.push(`**Slept:** ${formatSlept(slept)}`);
  if (oneLine(reflection)) lines.push(`**Reflection:** ${oneLine(reflection)}`);
  for (const [name, note] of Object.entries(habitNotes ?? {})) {
    if (oneLine(note)) lines.push(`**Habit note — ${oneLine(name)}:** ${oneLine(note)}`);
  }
  // Multi-line, so it goes last and runs to the end of the block.
  const trading = (tradingNotes ?? "").replace(/\r\n/g, "\n").trim();
  if (trading) lines.push(TRADING_HEAD, trading);
  lines.push(CLOSE);
  return lines.join("\n");
}

/** The note with the Today block written in (replaced, or appended) and the daily tag added. */
export function mergeToday(raw: string | null, entry: TodayEntry): string {
  const block = renderBlock(entry);
  const tagged = upsertFrontmatterTags(renameMarks(raw ?? ""), [DAILY_TAG]).content;
  if (BLOCK_RE.test(tagged)) return tagged.replace(BLOCK_RE, () => block);
  const body = tagged.replace(/\s*$/, "");
  return `${body}\n\n${block}\n`;
}

/** The Today block's fields, or an empty entry when the note has none. */
export function parseToday(raw: string): TodayEntry {
  const whole = renameMarks(raw).match(BLOCK_RE)?.[0];
  if (!whole) return { ...EMPTY_ENTRY };
  const body = whole.slice(OPEN.length, -CLOSE.length);
  const split = body.indexOf(`\n${TRADING_HEAD}`);
  const block = split < 0 ? body : body.slice(0, split);
  const tradingNotes = split < 0 ? "" : body.slice(split + 1 + TRADING_HEAD.length).trim();
  const habitNotes: Record<string, string> = {};
  for (const m of block.matchAll(HABIT_NOTE_RE)) if (m[2].trim()) habitNotes[m[1].trim()] = m[2].trim();
  const field = (name: string) => block.match(new RegExp(`^\\*\\*${name}:\\*\\*[ \\t]*(.*)$`, "m"))?.[1].trim() ?? "";
  const moodTags = field("Mood tags").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
  const moodNote = field("Mood note");
  const slept = parseSlept(field("Slept"));
  return {
    focus: field("Focus"),
    mood: toMood(field("Mood")),
    reflection: field("Reflection"),
    ...(moodTags.length ? { moodTags } : {}),
    ...(moodNote ? { moodNote } : {}),
    ...(slept ? { slept } : {}),
    ...(tradingNotes ? { tradingNotes } : {}),
    ...(Object.keys(habitNotes).length ? { habitNotes } : {}),
  };
}
