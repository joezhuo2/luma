import type { GithubActivity, GithubLink } from "@/lib/activity";
import { parseJsonReply, type AskAiInput } from "@/lib/ai";
import type { AssistantAi } from "@/lib/assistantSettings";
import { DATA_RULE, wrap } from "@/modules/jobs/prompt";
import { OPENING_LABEL, OPENINGS, PLATFORM_LABEL, POST_LIMIT, toOpening, type Opening, type Platform, type Post } from "./model";
import type { Lessons, Rated } from "./lessons";

export function activityText(a: GithubActivity): string {
  const links = (title: string, items: GithubLink[]) => (items.length ? [`${title}:`, ...items.slice(0, 25).map((l) => `- ${l.repo}: ${l.title}`)] : []);
  return [
    ...a.commits.slice(0, 12).flatMap((r) => [`${r.repo}, ${r.count} commits:`, ...r.titles.slice(0, 20).map((t) => `- ${t}`)]),
    ...links("Releases", a.releases),
    ...links("Merged pull requests", a.merged),
    ...links("Closed issues", a.closed),
  ].join("\n");
}

export const postLine = (p: Post) =>
  `${p.date.slice(0, 10)} ${PLATFORM_LABEL[p.platform]}, opens with ${OPENING_LABEL[p.opening].toLowerCase()}, ${p.text.length} characters${p.views === null ? "" : `, ${p.views} views, ${p.likes ?? "?"} likes, ${p.comments ?? "?"} comments`}:\n${p.text.slice(0, 500)}`;

export const MAX_RULES = 15_000;
export const ruleList = (rules: string[]) => rules.map((r) => `- ${r}`).join("\n");

export interface DraftSources {
  count: number;
  platform: Platform;
  idea: string;
  facts: string;
  lessons: string;
  rules: string[];
  numbers: string;
  best: Rated[];
  worst: Rated[];
  notes: { path: string; text: string }[];
}

export const VOICE = "First person, casual, plain words, short sentences. No hype, no em dashes, at most one hashtag and usually none.";

const draftSystem = (platform: Platform, count: number) =>
  [
    `You draft ${PLATFORM_LABEL[platform]} posts for the user, about work they really did.`,
    DATA_RULE,
    "Rules for every post:",
    "- Claim only what <facts> or <idea> says. Never invent a number, a result, a reason or a feeling. A post without a number is fine.",
    `- ${VOICE}`,
    "- The first line has to work alone: the point or a question, never background.",
    platform === "x" ? `- Aim for under ${POST_LIMIT.x} characters.` : `- Aim for 400 to 1300 characters, with blank lines between short paragraphs. Never over ${POST_LIMIT.linkedin}.`,
    `Write ${count} ${count === 1 ? "draft" : "drafts about different things or with different openings"}. Keep to <rules>, which the user picked, wherever they do not clash with the rules above. Follow <lessons>, <numbers> and the user's own <note>s about what works: lean on what did well, avoid what failed or was dropped.`,
    `Reply with JSON only: an array of {"idea": string, "opening": ${OPENINGS.map((o) => `"${o}"`).join(" | ")}, "text": string, "media": string, "first_comment": string}. idea is a label of up to 8 words. media is the one image or recording to make for this post, in one or two sentences, or none, then a comma and the reason. first_comment is what the user adds under the post right after posting, such as a link, the test conditions or the strongest objection, or none.`,
  ].join("\n");

export function draftInput(ai: AssistantAi, s: DraftSources): AskAiInput {
  const parts = [
    s.idea && wrap("idea", s.idea, 4000),
    wrap("facts", s.facts, 12_000),
    s.rules.length && wrap("rules", ruleList(s.rules), MAX_RULES),
    s.lessons && wrap("lessons", s.lessons, 5000),
    wrap("numbers", s.numbers, 4000),
    s.best.length && wrap("posts", `Best:\n${s.best.map(postLine).join("\n\n")}`, 4000),
    s.worst.length && wrap("posts", `Worst:\n${s.worst.map(postLine).join("\n\n")}`, 4000),
    ...s.notes.map((n) => wrap("note", `${n.path}\n${n.text}`, 6000)),
  ].filter(Boolean);
  return { ...ai, system: draftSystem(s.platform, s.count), messages: [{ role: "user", content: `Draft ${s.count} ${PLATFORM_LABEL[s.platform]} ${s.count === 1 ? "post" : "posts"}.\n\n${parts.join("\n\n")}` }], maxTokens: Math.max(8000, s.count * 1600) };
}

export interface Draft {
  text: string;
  idea: string;
  opening: Opening;
  media: string;
  first_comment: string;
}

export const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
export const noDashes = (text: string) => text.replace(/[ \t]*—[ \t]*/g, ", ");

export const extra = (v: unknown) => [...noDashes(str(v))].slice(0, POST_LIMIT.linkedin).join("");

export const fitsPlatform = (platform: Platform, text: string) => !!text && [...text].length <= (platform === "linkedin" ? POST_LIMIT.linkedin : 4000);

export function parseDrafts(reply: string, platform: Platform, count: number): Draft[] {
  const parsed = parseJsonReply<unknown>(reply);
  const list = Array.isArray(parsed) ? parsed : Array.isArray((parsed as Record<string, unknown>)?.drafts) ? ((parsed as Record<string, unknown>).drafts as unknown[]) : [];
  const seen = new Set<string>();
  const drafts = list
    .filter((d): d is Record<string, unknown> => !!d && typeof d === "object")
    .map((d) => ({ text: noDashes(str(d.text)), idea: noDashes(str(d.idea)).replace(/\s+/g, " ").slice(0, 100), opening: toOpening(d.opening), media: extra(d.media), first_comment: extra(d.first_comment) }))
    .filter((d) => {
      const fits = fitsPlatform(platform, d.text) && !seen.has(d.text);
      seen.add(d.text);
      return fits;
    })
    .slice(0, count);
  if (!drafts.length) throw new Error("The AI reply had no usable drafts");
  return drafts;
}

const NUMBER = /\d+(?:[.,]\d+)*/g;
const bare = (n: string) => n.replace(/,/g, "");

export function unknownNumbers(text: string, facts: string): string[] {
  const known = new Set((facts.match(NUMBER) ?? []).map(bare));
  return [...new Set(text.match(NUMBER) ?? [])].filter((n) => !known.has(bare(n)));
}

export const sentText = (p: { text?: string; first_comment?: string; hold_back?: string; options?: string[] }) => [p.text, p.first_comment, p.hold_back, ...(p.options ?? [])].filter(Boolean).join("\n");

export const stillUnknown = (post: Pick<Post, "text" | "check"> & Partial<Pick<Post, "first_comment" | "hold_back" | "options">>) => {
  const inText = new Set(sentText(post).match(NUMBER) ?? []);
  return post.check.filter((n) => inText.has(n));
};

const LEARN_SYSTEM = [
  "You study how the user's posts did and write short lessons for the next drafts.",
  DATA_RULE,
  "The samples are small: treat patterns as hints, and say so with counts. Compare posts on the same platform. Learn from what failed, what was dropped and how drafts were rewritten. Keep earlier lessons that still hold, remove the ones the numbers now contradict. Do not repeat what <rules> already says; say so when the numbers go against one of them.",
  'Reply with JSON only: {"works": string[], "fails": string[], "next": string[]}. Up to 5 items each, one sentence per item, naming the evidence. next holds things to test.',
].join("\n");

export function learnInput(ai: AssistantAi, s: { posts: Rated[]; numbers: string; rejected: string; lessons: string; rules: string[]; notes: { path: string; text: string }[] }): AskAiInput {
  const parts = [
    wrap("posts", s.posts.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40).map(postLine).join("\n\n"), 24_000),
    wrap("numbers", s.numbers, 4000),
    s.rejected && wrap("dropped", s.rejected, 5000),
    s.rules.length && wrap("rules", ruleList(s.rules), MAX_RULES),
    s.lessons && wrap("lessons", s.lessons, 4000),
    ...s.notes.map((n) => wrap("note", `${n.path}\n${n.text}`, 6000)),
  ].filter(Boolean);
  return { ...ai, system: LEARN_SYSTEM, messages: [{ role: "user", content: `Update the lessons.\n\n${parts.join("\n\n")}` }], maxTokens: 3000 };
}

export function parseLessons(reply: string): Lessons {
  const v = parseJsonReply<Record<string, unknown> | null>(reply);
  const list = (x: unknown) => (Array.isArray(x) ? x.map((i) => noDashes(str(i)).replace(/\s+/g, " ").replace(/^[-*•]\s*/, "").slice(0, 300)).filter(Boolean).slice(0, 5) : []);
  const lessons = { works: list(v?.works), fails: list(v?.fails), next: list(v?.next) };
  if (!lessons.works.length && !lessons.fails.length && !lessons.next.length) throw new Error("The AI reply had no lessons in it");
  return lessons;
}

const RULES_SYSTEM = [
  "You collect the rules the user has learned about writing and publishing their X and LinkedIn posts, from their own notes and their chats with Claude.",
  DATA_RULE,
  "Keep what the user decided or corrected, what their results showed, and advice they accepted. Leave out advice they turned down, job search advice, one-off tasks, drafts and anything <rules> already says.",
  "Each rule is one short sentence that tells a writer what to do or avoid, with its evidence when there is a number for it. Name the site when it holds for only one. Join rules that say the same. When two disagree, keep the newer one.",
  "Never invent a rule. Leave out names of private people, addresses, keys and passwords.",
  'Reply with JSON only: {"rules": string[]}, the most useful first, at most 40. An empty list is fine.',
].join("\n");

export interface RuleSource {
  name: string;
  text: string;
  max: number;
}

export function rulesInput(ai: AssistantAi, s: { sources: RuleSource[]; rules: string[] }): AskAiInput {
  const parts = [s.rules.length && wrap("rules", ruleList(s.rules), MAX_RULES), ...s.sources.map((n) => wrap("source", `${n.name}\n${n.text}`, n.max + n.name.length + 1))].filter(Boolean);
  return { ...ai, system: RULES_SYSTEM, messages: [{ role: "user", content: `Collect the rules.\n\n${parts.join("\n\n")}` }], maxTokens: 8000 };
}

export function parseRules(reply: string): string[] {
  const v = parseJsonReply<unknown>(reply);
  const list = Array.isArray(v) ? v : (v as Record<string, unknown> | null)?.rules;
  if (!Array.isArray(list)) throw new Error("The AI reply had no list of rules");
  return list.map((r) => noDashes(str(r)).replace(/^[-*•]\s*/, "")).filter(Boolean).slice(0, 40);
}
