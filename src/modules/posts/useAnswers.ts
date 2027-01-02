import type { SignalFolders } from "./folders";
import { guideRule } from "./guide";
import { useIsMutating, useMutation } from "@tanstack/react-query";
import { toast } from "@/lib/app/toast";
import { askAi } from "@/lib/ai/ai";
import { type AssistantAi } from "@/lib/settings/assistantSettings";
import { useTaskAi } from "@/lib/settings/taskAi";
import { toLocalDateStr } from "@/lib/utils";
import { plural } from "@/lib/values";
import { createNote } from "@/modules/jobs/noteBody";
import { openLink } from "@/modules/jobs/ui";
import type { NoteActions } from "@/modules/jobs/useNoteActions";
import type { AnswerActions } from "./AnswerCard";
import { answerFields, answersInput, answerTo, applyActions, parseAnswers, readStudio } from "./chatAi";
import { signalChats } from "./chatStore";
import { answerUrl, editPost, noteId, PLATFORM_LABEL, postNote, postSlug, reword, wordings, type Platform, type Post } from "./model";
import { CHECK_RULE } from "./postsAi";
import { replyId, repliesPath, setReplyState, type Reply, type ReplyState } from "./replies";
import { askInVault, onClaudeCode } from "./viaClaude";

const ANSWERING = ["posts", "answers"];
export const MAX_AT_ONCE = 20;

const counts = (p: Post) => (p.views === null ? "" : `, ${p.views} views, ${p.likes ?? "?"} likes, ${p.comments ?? "?"} comments`);

export const askAboutPost = (p: Post) => signalChats[p.platform].attach(`${PLATFORM_LABEL[p.platform]} ${p.kind}, ${p.status}${counts(p)}, id ${noteId(p.path)}\n${p.text}`);
const askAboutReply = (r: Reply) => signalChats[r.platform].attach(`${r.from} wrote on ${PLATFORM_LABEL[r.platform]}, id ${replyId(r)}\n${r.text}`);

interface Request {
  ai: AssistantAi;
  platform: Platform;
  waiting: Reply[];
}

export function useAnswers({ folders, paths, guides, notes, onSent, onOpen }: { folders: SignalFolders; paths: string[]; guides: Record<Platform, string[]>; notes: NoteActions; onSent: (path: string) => void; onOpen: (path: string) => void }) {
  const ai = useTaskAi("signal-drafts");
  const { run, change, undoable } = notes;
  const busy = useIsMutating({ mutationKey: ANSWERING }) > 0;
  const draft = useMutation({
    mutationKey: ANSWERING,
    mutationFn: ({ ai, platform, waiting }: Request) =>
      run("Could not draft the responses", async () => {
        const studio = await readStudio(folders, platform, guides[platform]);
        const now = waiting.filter((r) => !answerTo(r, studio.answers));
        const input = answersInput(ai, studio, now, platform);
        const reply = (await onClaudeCode(ai))
          ? await askInVault({ mode: "draft", folders, text: `${input.system}\n${guideRule(folders, [platform])}\n${CHECK_RULE}\n\n${input.messages[0]!.content as string}` })
          : await askAi(input);
        const actions = parseAnswers(reply, now);
        if (!actions.length) throw new Error("The AI had no response to suggest. Write one yourself, or ask in the chat.");
        return applyActions(actions, studio, "", new Date());
      }),
    onSuccess: (done) => {
      if (!done) return;
      if (done.problems.length) toast.error("Not every response was saved", { description: done.problems.join(" ") });
      if (done.changes.length) undoable(done.changes, `${plural(done.changes.length, "response")} drafted`);
    },
  });

  const mark = (platform: Platform, url: string, state: ReplyState, done?: string) => change(repliesPath(folders, platform), (raw) => setReplyState(raw, url, state), done);

  const actions: AnswerActions = {
    write: async (reply, text) => {
      const fields = answerFields(reply, [], "");
      return !!(await run("Could not save the response", () => createNote(folders[reply.platform], postSlug({ idea: `response ${reply.from}` }, text, toLocalDateStr()), postNote(fields, text), paths)));
    },
    edit: async (answer, text) => !!(await change(answer.path, (raw) => editPost(raw, { options: reword(answer, text) }, text), "Response saved")),
    pick: async (answer, text) => !!(await change(answer.path, (raw) => editPost(raw, { options: wordings(answer) }, text), "Wording changed")),
    send: (answer) => {
      const { url, filled } = answerUrl(answer);
      navigator.clipboard.writeText(answer.text).then(
        () => toast.success("Response copied", { description: filled ? "X opens with the text filled in. If it is empty, paste it." : url ? "Paste it under the comment that opens." : "It has no link, so open the post yourself and paste it." }),
        () => toast.error("Could not copy the response", { description: "Copy it from the note instead." }),
      );
      if (url) openLink(url);
      onSent(answer.path);
    },
    copy: (answer) =>
      navigator.clipboard.writeText(answer.text).then(
        () => {
          onSent(answer.path);
          return true;
        },
        () => {
          toast.error("Could not copy the response", { description: "Copy it from the note instead." });
          return false;
        },
      ),
    drop: (answer) => void change(answer.path, (raw) => editPost(raw, { status: "dropped" }), "Comment dropped"),
    restore: (answer) => void change(answer.path, (raw) => editPost(raw, { status: "draft" }), "Back in your drafts"),
    skip: (reply) => void mark(reply.platform, reply.url, "skipped", `${reply.from} is off your list`),
    open: (post) => onOpen(post.path),
    ask: ({ answer, reply }) => (answer ? askAboutPost(answer) : reply && askAboutReply(reply)),
  };

  return {
    actions,
    mark,
    busy,
    draft: (platform: Platform, waiting: Reply[]) => ai && !busy && draft.mutate({ ai, platform, waiting }),
    canDraft: !!ai,
  };
}
