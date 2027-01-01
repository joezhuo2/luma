import { siteNote, type SignalFolders } from "../folders";
import { note, splitNote } from "@/lib/obsidian/frontmatter";
import { localNow, plain, timeOf } from "@/modules/jobs/noteBody";
import { INSTAGRAM, wordsIn } from "./model";

export const reelCommentsPath = (folders: SignalFolders) => siteNote(folders, INSTAGRAM, "comments");

const STATES = ["open", "answered", "skipped"] as const;
type CommentState = (typeof STATES)[number];

export interface SaidOnReel {
  id: string;
  from: string;
  text: string;
  at: number;
  answered: boolean;
}

export interface ReelComment {
  id: string;
  reel: string;
  from: string;
  at: string;
  text: string;
  state: CommentState;
  answer: string;
}

const INTRO = "Comments on your reels, newest first. Luna adds to this list when it syncs.";

export function readReelComments(raw: string | null): ReelComment[] {
  if (!raw) return [];
  const { comments } = splitNote(raw).data;
  return (Array.isArray(comments) ? (comments as unknown[]) : []).flatMap((v) => {
    if (!v || typeof v !== "object") return [];
    const c = v as Record<string, unknown>;
    const id = plain(c.id);
    const state = STATES.find((s) => s === c.state) ?? "open";
    return id ? [{ id, reel: plain(c.reel), from: plain(c.from), at: timeOf(c.at), text: plain(c.text), state, answer: plain(c.answer) }] : [];
  });
}

export function mergeReelComments(known: ReelComment[], seen: { reel: string; said: SaidOnReel[] }[]): { list: ReelComment[]; added: number; changed: number } {
  const all = new Map(known.map((c) => [c.id, c]));
  let [added, changed] = [0, 0];
  for (const { reel, said } of seen) {
    for (const s of said) {
      const old = all.get(s.id);
      const state = s.answered ? "answered" : (old?.state ?? "open");
      if (old && old.state === state && old.text === s.text.trim()) continue;
      all.set(s.id, { id: s.id, reel, from: s.from, at: localNow(new Date(s.at * 1000)), text: s.text.trim(), state, answer: old?.answer ?? "" });
      changed++;
      if (!old && state === "open") added++;
    }
  }
  return { list: [...all.values()].sort((a, b) => b.at.localeCompare(a.at)), added, changed };
}

export function reelCommentsNote(raw: string | null, list: ReelComment[], now = new Date()): string {
  const comments = list.map(({ answer, ...c }) => ({ ...c, ...(answer && { answer }) }));
  return note({ ...(raw ? splitNote(raw).data : {}), type: "reel-comments", updated: localNow(now), comments }, `${INTRO}\n`);
}

export const editReelComments = (raw: string | null, edits: Map<string, Partial<Pick<ReelComment, "state" | "answer">>>) =>
  reelCommentsNote(raw, readReelComments(raw).map((c) => ({ ...c, ...edits.get(c.id) })));

export function asksFor(text: string, keyword: string): boolean {
  const word = keyword.trim().toLowerCase();
  return !!word && wordsIn(text).includes(word);
}
