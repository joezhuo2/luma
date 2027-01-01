import { note, splitNote } from "@/lib/notes/frontmatter";
import { section, setSection } from "@/modules/jobs/noteBody";
import { firstLine, OPENING_LABEL, PLATFORM_LABEL, type Post } from "./model";

export const LESSONS_FILE = "_lessons.md";
export const MIN_RATED = 5;
export const LEARN_EVERY_MS = 60 * 60 * 1000;

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export type Rated = Post & { views: number };

export const ratedPosts = (posts: Post[]): Rated[] => posts.filter((p): p is Rated => p.status === "posted" && p.views !== null).sort((a, b) => b.views - a.views);

export const lengthBand = (text: string) => (text.length <= 280 ? "Up to 280 characters" : text.length <= 700 ? "281 to 700 characters" : "Over 700 characters");

export interface Group {
  label: string;
  count: number;
  median: number;
}

function groupBy(rated: Rated[], label: (p: Rated) => string): Group[] {
  const views = new Map<string, number[]>();
  for (const p of rated) views.set(label(p), [...(views.get(label(p)) ?? []), p.views]);
  return [...views].map(([l, v]) => ({ label: l, count: v.length, median: median(v) })).sort((a, b) => b.median - a.median || b.count - a.count || a.label.localeCompare(b.label));
}

export interface Numbers {
  rated: Rated[];
  best: Rated[];
  worst: Rated[];
  openings: Group[];
  platforms: Group[];
  lengths: Group[];
}

export function numbers(posts: Post[]): Numbers {
  const rated = ratedPosts(posts);
  const best = rated.slice(0, Math.min(3, Math.ceil(rated.length / 2)));
  return {
    rated,
    best,
    worst: rated.slice(best.length).slice(-3).reverse(),
    openings: groupBy(rated, (p) => `${OPENING_LABEL[p.opening]}, ${PLATFORM_LABEL[p.platform]}`),
    platforms: groupBy(rated, (p) => PLATFORM_LABEL[p.platform]),
    lengths: groupBy(rated, (p) => `${lengthBand(p.text)}, ${PLATFORM_LABEL[p.platform]}`),
  };
}

const views = (n: number) => `${Math.round(n)} ${Math.round(n) === 1 ? "view" : "views"}`;

export function numbersText(n: Numbers): string {
  if (!n.rated.length) return "No posts with views yet.";
  const group = (title: string, rows: Group[]) => [`**${title}**`, "", ...rows.map((g) => `- ${g.label}: median ${views(g.median)} over ${g.count} ${g.count === 1 ? "post" : "posts"}`), ""];
  const list = (title: string, rows: Rated[]) => (rows.length ? [`**${title}**`, "", ...rows.map((p) => `- ${views(p.views)}, ${OPENING_LABEL[p.opening]}, ${PLATFORM_LABEL[p.platform]}: ${firstLine(p.text, 100)}`), ""] : []);
  return [
    `${n.rated.length} ${n.rated.length === 1 ? "post" : "posts"} with views, median ${views(median(n.rated.map((p) => p.views)))}.`,
    "",
    ...group("By opening", n.openings),
    ...group("By platform", n.platforms),
    ...group("By length", n.lengths),
    ...list("Best", n.best),
    ...list("Worst", n.worst),
  ]
    .join("\n")
    .trim();
}

const newestFirst = (a: Post, b: Post) => b.date.localeCompare(a.date);

export function rejectedText(posts: Post[]): string {
  const dropped = posts.filter((p) => p.status === "dropped").sort(newestFirst).slice(0, 15);
  const rewritten = posts.filter((p) => p.rewritten_from).sort(newestFirst).slice(0, 10);
  return [
    ...dropped.map((p) => `- Dropped, ${OPENING_LABEL[p.opening]}, ${PLATFORM_LABEL[p.platform]}: ${firstLine(p.text, 140)}`),
    ...rewritten.map((p) => `- Rewritten, ${PLATFORM_LABEL[p.platform]}: "${firstLine(p.rewritten_from, 140)}" became "${firstLine(p.text, 140)}"`),
  ].join("\n");
}

export interface Lessons {
  works: string[];
  fails: string[];
  next: string[];
}

export const lessonsText = (l: Lessons) =>
  ([["Works", l.works], ["Fails", l.fails], ["Try next", l.next]] as const)
    .filter(([, items]) => items.length)
    .map(([title, items]) => `**${title}**\n\n${items.map((i) => `- ${i}`).join("\n")}`)
    .join("\n\n");

export const LEARNED = "What I learned";

export function lessonsNote(raw: string | null, posts: Post[], learned: Lessons | null, today: string): string {
  const { data, body } = raw === null ? { data: {}, body: "" } : splitNote(raw);
  let text = body;
  if (learned) text = setSection(text, LEARNED, lessonsText(learned));
  text = setSection(text, "Numbers", numbersText(numbers(posts)));
  const rejected = rejectedText(posts);
  if (rejected || section(text, "Dropped and rewritten")) text = setSection(text, "Dropped and rewritten", rejected || "Nothing yet.");
  return note({ ...data, type: "post-lessons", updated: today }, text);
}

export function readLessons(raw: string | null): { learned: string; updated: string } {
  if (raw === null) return { learned: "", updated: "" };
  try {
    const { data, body } = splitNote(raw);
    return { learned: section(body, LEARNED), updated: typeof data.updated === "string" ? data.updated : "" };
  } catch {
    return { learned: "", updated: "" };
  }
}

export const learnDelay = (lastRun: number, now: number, settle: number) => Math.max(settle, Math.min(lastRun, now) + LEARN_EVERY_MS - now);
