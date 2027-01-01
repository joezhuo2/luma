import { siteNote, type SignalFolders } from "../folders";
import { note, splitNote } from "@/lib/obsidian/frontmatter";
import type { AskAiInput } from "@/lib/ai/ai";
import type { AssistantAi } from "@/lib/settings/assistantSettings";
import { plural } from "@/lib/values";
import { DATA_RULE, wrap } from "@/modules/jobs/prompt";
import { setSection } from "@/modules/jobs/noteBody";
import { LEARNED, lessonsText, median, type Group, type Lessons } from "../lessons";
import { LEARN_REPLY } from "../postsAi";
import { MAX_STUDIED_TEXT } from "../studied";
import { INSTAGRAM, reelTitle, watched, type Reel, isPost } from "./model";

export const reelLessonsPath = (folders: SignalFolders) => siteNote(folders, INSTAGRAM, "lessons");
export const MIN_REELS = 3;

export type RatedReel = Reel & { views: number };

export const ratedReels = (reels: Reel[]) => reels.filter((r): r is RatedReel => r.status === "posted" && !isPost(r) && r.views !== null).sort((a, b) => b.views - a.views);

const lengthOf = (r: Reel) => (r.seconds === null ? "" : r.seconds < 11 ? "Up to 10 seconds" : r.seconds < 16 ? "11 to 15 seconds" : r.seconds < 21 ? "16 to 20 seconds" : "Over 20 seconds");

function groups(rated: RatedReel[], label: (r: Reel) => string): Group[] {
  const views = new Map<string, number[]>();
  for (const r of rated) if (label(r)) views.set(label(r), [...(views.get(label(r)) ?? []), r.views]);
  return [...views].map(([l, v]) => ({ label: l, count: v.length, median: median(v) })).sort((a, b) => b.median - a.median || a.label.localeCompare(b.label));
}

export interface ReelNumbers {
  rated: RatedReel[];
  best: RatedReel[];
  worst: RatedReel[];
  projects: Group[];
  lengths: Group[];
  styles: Group[];
}

export function reelNumbers(reels: Reel[]): ReelNumbers {
  const rated = ratedReels(reels);
  const best = rated.slice(0, Math.min(3, Math.ceil(rated.length / 2)));
  return {
    rated,
    best,
    worst: rated.slice(best.length).slice(-3).reverse(),
    projects: groups(rated, (r) => r.project),
    lengths: groups(rated, lengthOf),
    styles: groups(rated, (r) => (r.style === "copy" ? "Copied from a reel that worked" : r.style === "original" ? "Original" : "")),
  };
}

export const starsGained = (r: Pick<Reel, "stars_usual" | "stars_day" | "stars_week">) =>
  r.stars_day === null ? "" : `${r.stars_day} new stars in the first day, ${r.stars_week ?? r.stars_day} in the first week, usually ${r.stars_usual ?? 0} a day before`;

export const reelLine = (r: Reel) =>
  [
    `${r.date.slice(0, 10)} ${r.status}${r.project ? `, ${r.project}` : ""}${r.style ? `, ${r.style}` : ""}${r.seconds === null ? "" : `, ${r.seconds} s`}: ${reelTitle(r)}`,
    [
      ...(["views", "likes", "comments", "shares", "saves"] as const).filter((k) => r[k] !== null).map((k) => `${r[k]} ${k}`),
      watched(r) !== null && `watched ${r.watch} s on average, ${watched(r)}% of it`,
      starsGained(r),
      r.based_on && `based on ${r.based_on}`,
    ]
      .filter(Boolean)
      .join(", "),
    r.text && `Caption: ${r.text.slice(0, 300)}`,
  ]
    .filter(Boolean)
    .join("\n");

function reelNumbersText(n: ReelNumbers): string {
  if (!n.rated.length) return "No reels with views yet.";
  const group = (title: string, rows: Group[]) => (rows.length ? [`**${title}**`, "", ...rows.map((g) => `- ${g.label}: median ${Math.round(g.median)} views over ${plural(g.count, "reel")}`), ""] : []);
  return [
    `${plural(n.rated.length, "reel")} with views, median ${Math.round(median(n.rated.map((r) => r.views)))}.`,
    "",
    ...group("By project", n.projects),
    ...group("By length", n.lengths),
    ...group("By style", n.styles),
    "**Every reel**",
    "",
    ...n.rated.map((r) => `- ${reelLine(r).split("\n").slice(0, 2).join(". ")}`),
  ].join("\n");
}

const newest = (reels: Reel[]) => reels.slice().sort((a, b) => b.date.localeCompare(a.date));

const droppedReels = (reels: Reel[]) =>
  newest(reels.filter((r) => r.status === "dropped"))
    .slice(0, 15)
    .map((r) => `- Dropped${r.project ? `, ${r.project}` : ""}: ${reelTitle(r)}`)
    .join("\n");

export function reelLessonsNote(raw: string | null, reels: Reel[], learned: Lessons | null, today: string): string {
  const { data, body } = raw === null ? { data: {}, body: "" } : splitNote(raw);
  const text = learned ? setSection(body, LEARNED, lessonsText(learned)) : body;
  return note({ ...data, type: "reel-lessons", updated: today }, setSection(text, "Numbers", reelNumbersText(reelNumbers(reels))));
}

const SYSTEM = [
  "You keep the lessons of the user's Instagram reels: short vertical videos that should get their projects seen, starred and used.",
  DATA_RULE,
  "The samples are small and one reel can go up by luck: treat patterns as hints, and say so with counts. Views say whether the hook and the cover work, watch time whether the first seconds do, comments and saves whether the offer does, and new stars whether the right people saw it. New stars are not proof, since other things bring stars too. A reel posted less than two days ago is still growing.",
  "Learn from what failed and what was dropped too. Cover everything that was tried: hook, picture, length, voice, music, cover, caption, request, time of posting, wherever <reels>, <note> or <lessons> says something about it. <studied> holds what made other people's best reels work: use it for what to try next, never as proof of what works for the user. Keep earlier lessons that still hold and remove the ones the numbers now contradict.",
  LEARN_REPLY,
].join("\n");

export function reelLearnInput(ai: AssistantAi, s: { reels: Reel[]; lessons: string; studied: string; notes: { path: string; text: string }[] }): AskAiInput {
  const dropped = droppedReels(s.reels);
  const parts = [
    wrap("reels", newest(ratedReels(s.reels)).slice(0, 40).map(reelLine).join("\n\n"), 24_000),
    dropped && wrap("dropped", dropped, 4000),
    s.lessons && wrap("lessons", s.lessons, 4000),
    s.studied && wrap("studied", s.studied, MAX_STUDIED_TEXT),
    ...s.notes.map((n) => wrap("note", `${n.path}\n${n.text}`, 8000)),
  ].filter(Boolean);
  return { ...ai, system: SYSTEM, messages: [{ role: "user", content: `Update the lessons.\n\n${parts.join("\n\n")}` }], maxTokens: 3000 };
}
