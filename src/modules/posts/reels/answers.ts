import { parseJsonReply, type AskAiInput } from "@/lib/ai/ai";
import type { AssistantAi } from "@/lib/settings/assistantSettings";
import { DATA_RULE, wrap } from "@/modules/jobs/prompt";
import { noDashes, str, VOICE } from "../postsAi";
import type { ReelComment } from "./comments";
import { codeIn, type Reel } from "./model";
import { reelLine } from "./lessons";

export const reelOfComment = (c: ReelComment, reels: Reel[]) => reels.find((r) => codeIn(r.url) === c.reel);

export function reelAnswersInput(ai: AssistantAi, comments: ReelComment[], reels: Reel[]): AskAiInput {
  const about = [...new Set(comments.map((c) => reelOfComment(c, reels)))].flatMap((r) => (r ? [`${reelLine(r)}${r.pinned_comment ? `\nPinned comment: ${r.pinned_comment}` : ""}${r.link_message ? `\nLink message: ${r.link_message}` : ""}`] : []));
  const system = [
    "You write the user's answers to people who commented on their Instagram reels.",
    DATA_RULE,
    "- Answer what the person said, like one person talking to another. One or two short sentences, never only a thank you when there is something to answer. A question back keeps the talk going.",
    "- Claim only what <reels> says. Never invent a number, a result or a reason. When you do not know, say what you would check or ask back.",
    `- ${VOICE} No hashtags and no links, since links do not work in Instagram comments.`,
    'Reply with JSON only: an array of {"id": id from <comments>, "text": string}. Leave a person out when the comment is spam or needs no answer.',
  ].join("\n");
  return { ...ai, system, messages: [{ role: "user", content: `Write the answers.\n\n${wrap("comments", comments.map((c) => `id ${c.id}, from ${c.from}, on reel ${c.reel}\n${c.text.slice(0, 1000)}`).join("\n\n"), 16_000)}\n\n${wrap("reels", about.join("\n\n"), 12_000)}` }], maxTokens: 6000 };
}

export function parseReelAnswers(reply: string, comments: ReelComment[]): Map<string, { answer: string }> {
  const parsed = parseJsonReply<unknown>(reply);
  const list = (Array.isArray(parsed) ? parsed : []) as (Record<string, unknown> | null)[];
  return new Map(
    comments.flatMap((c) => {
      const answer = noDashes(str(list.find((v) => String(v?.id) === c.id)?.text));
      return answer ? [[c.id, { answer }] as const] : [];
    }),
  );
}
