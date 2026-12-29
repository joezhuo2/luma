import { toast } from "sonner";
import { fetchGithubActivity, NO_ACTIVITY } from "@/lib/activity";
import { askAi } from "@/lib/ai";
import type { AssistantAi } from "@/lib/assistantSettings";
import { readNoteOrNull } from "@/lib/noteFiles";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { createNote } from "@/modules/jobs/noteBody";
import { errorText } from "@/modules/observatory/errorText";
import { numbers, numbersText, readLessons, rejectedText } from "./lessons";
import { EMPTY_POST, postNote, postSlug, type Platform, type Post } from "./model";
import { activityText, draftInput, parseDrafts, sentText, unknownNumbers } from "./postsAi";
import { readRules } from "./rules";
import { lessonsPath, readGuides } from "./usePosts";

export interface DraftRequest {
  count: number;
  ai: AssistantAi;
  platform: Platform;
  idea: string;
  posts: Post[];
  paths: string[];
  folder: string;
  guides: string[];
}

export async function draftPosts({ count, ai, platform, idea, posts, paths, folder, guides }: DraftRequest): Promise<number> {
  const today = toLocalDateStr();
  const activity = await fetchGithubActivity(addDays(today, -6), today).catch((err) => {
    if (!idea) throw new Error(`GitHub could not be read (${errorText(err)}). Type an idea to draft from that instead.`);
    toast("Drafting from your idea only", { description: `GitHub could not be read: ${errorText(err)}` });
    return NO_ACTIVITY;
  });
  const facts = activityText(activity);
  if (!facts && !idea) throw new Error("There is no GitHub activity from the last 7 days to draft from. Type an idea instead.");
  const stats = numbers(posts);
  const learned = (await readNoteOrNull(lessonsPath(folder)))?.content ?? null;
  const rejected = rejectedText(posts);
  const reply = await askAi(
    draftInput(ai, {
      count,
      platform,
      idea,
      facts,
      rules: readRules(learned),
      lessons: [readLessons(learned).learned, rejected].filter(Boolean).join("\n\n"),
      numbers: numbersText(stats),
      best: stats.best,
      worst: stats.worst,
      notes: await readGuides(guides),
    }),
  );
  const drafts = parseDrafts(reply, platform, count);
  const used = [...paths];
  for (const d of drafts) {
    const fields = { ...EMPTY_POST, platform, idea: d.idea, opening: d.opening, media: d.media, first_comment: d.first_comment, drafted_by: "assistant", check: unknownNumbers(sentText(d), `${facts}\n${idea}`) };
    used.push(await createNote(folder, postSlug(fields, d.text, today), postNote(fields, d.text), used));
  }
  return drafts.length;
}
