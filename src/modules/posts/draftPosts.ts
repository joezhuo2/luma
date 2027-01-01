import { toast } from "sonner";
import { fetchGithubActivity, NO_ACTIVITY } from "@/lib/orbit/activity";
import { askAi } from "@/lib/ai/ai";
import type { AssistantAi } from "@/lib/settings/assistantSettings";
import { readNoteOrNull } from "@/lib/obsidian/noteFiles";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { createNote } from "@/modules/jobs/noteBody";
import type { AskSource } from "@/modules/observatory/aiAsk";
import { errorText } from "@/modules/observatory/errorText";
import { draftRef } from "./chatAi";
import { numbers, numbersText, readLessons, rejectedText } from "./lessons";
import { EMPTY_POST, postNote, postSlug, type Platform, type Post } from "./model";
import { activityText, draftInput, draftRunPrompt, parseDrafts, sentText, unknownNumbers, type DraftSources } from "./postsAi";
import { readRules } from "./rules";
import { studiedFor } from "./studied";
import { lessonsPath, readGuides } from "./usePosts";
import { askInVault, onClaudeCode } from "./viaClaude";

export interface DraftRequest {
  count: number;
  ai: AssistantAi;
  platform: Platform;
  idea: string;
  posts: Post[];
  paths: string[];
  folder: string;
  guides: string[];
  signal?: AbortSignal;
}

export async function draftPosts({ count, ai, platform, idea, posts, paths, folder, guides, signal }: DraftRequest): Promise<AskSource[]> {
  const today = toLocalDateStr();
  const viaCode = await onClaudeCode(ai);
  const activity = await fetchGithubActivity(addDays(today, -6), today).catch((err) => {
    if (!idea && !viaCode) throw new Error(`GitHub could not be read (${errorText(err)}). Type an idea to draft from that instead.`);
    toast(idea ? "Drafting without your GitHub activity" : "Drafting from your notes only", { description: `GitHub could not be read: ${errorText(err)}` });
    return NO_ACTIVITY;
  });
  const facts = activityText(activity);
  if (!facts && !idea && !viaCode) throw new Error("There is no GitHub activity from the last 7 days to draft from. Type an idea instead.");
  const stats = numbers(posts);
  const learned = (await readNoteOrNull(lessonsPath(folder)))?.content ?? null;
  const rejected = rejectedText(posts);
  const sources: DraftSources = {
    count,
    platform,
    idea,
    facts,
    rules: readRules(learned),
    lessons: [readLessons(learned).learned, rejected].filter(Boolean).join("\n\n"),
    studied: await studiedFor(folder, platform),
    numbers: numbersText(stats),
    best: stats.best,
    worst: stats.worst,
    notes: viaCode ? [] : await readGuides(guides),
  };
  const reply = viaCode ? await askInVault({ mode: "draft", folder, text: draftRunPrompt(sources, folder, guides), signal }) : await askAi(draftInput(ai, sources));
  signal?.throwIfAborted();
  const drafts = parseDrafts(reply, platform, count);
  const used = [...paths];
  const refs: AskSource[] = [];
  for (const d of drafts) {
    const fields = { ...EMPTY_POST, platform, idea: d.idea, opening: d.opening, media: d.media, first_comment: d.first_comment, why: d.why, drafted_by: "assistant", check: unknownNumbers(sentText(d), `${facts}\n${idea}\n${d.checked}`) };
    const path = await createNote(folder, postSlug(fields, d.text, today), postNote(fields, d.text), used);
    used.push(path);
    refs.push(draftRef(path, fields, d.text));
  }
  return refs;
}
