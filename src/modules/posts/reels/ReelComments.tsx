import { useState } from "react";
import { Check, CheckCheck, Copy, ExternalLink, EyeOff, Loader2, Pencil, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { MorphButton } from "@/components/ui/morph-button";
import { Textarea } from "@/components/ui/textarea";
import { formatWhen } from "@/modules/jobs/noteBody";
import { openLink } from "@/modules/jobs/ui";
import { useStored } from "@/modules/jobs/stored";
import { PostText } from "../CardDetails";
import { reelOfComment } from "./answers";
import { asksFor, type ReelComment } from "./comments";
import { reelTitle, reelUrl, type Reel } from "./model";
import type { ReelStudio } from "./useReelStudio";

const MAX_AT_ONCE = 20;

export function ReelCommentCard({ comment, reel, studio }: { comment: ReelComment; reel: Reel | undefined; studio: ReelStudio }) {
  const [edit, setEdit] = useStored<string | null>(`luna-posts-reel-answer:${comment.id}`, null);
  const [saving, setSaving] = useState(false);
  const open = comment.state === "open";
  const asks = !!reel && asksFor(comment.text, reel.keyword);
  const answer = comment.answer || (asks ? (reel?.link_message ?? "") : "");
  return (
    <li className="space-y-3 rounded-lg border border-border/50 bg-background/20 p-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{comment.from}</span>
        {comment.at && <span>{formatWhen(comment.at)}</span>}
        <span className="min-w-0 truncate">on {reel ? reelTitle(reel, 60) : "a reel"}</span>
        {asks && <span className={open ? "font-medium text-primary" : ""}>{open ? "Wants the link in a message" : "Asked for the link"}</span>}
        {!open && <span>{comment.state === "answered" ? "Answered" : "Skipped"}</span>}
      </div>
      <PostText text={comment.text} />
      {edit !== null ? (
        <form
          className="space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            const saved = await studio.setComment(comment, { answer: edit.trim() });
            setSaving(false);
            if (saved) setEdit(null);
          }}
        >
          <Textarea autoFocus aria-label={`Answer to ${comment.from}`} rows={3} value={edit} onChange={(e) => setEdit(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              Save
            </Button>
          </div>
        </form>
      ) : (
        <>
          {answer && open && <div className="border-l-2 border-primary/60 pl-3"><PostText text={answer} /></div>}
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <IconButton icon={ExternalLink} label="Open the reel" variant="ghost" onClick={() => openLink(reel?.url || reelUrl(comment.reel))} />
            {open && (
              <>
                <IconButton icon={EyeOff} label="Skip" hint="Needs no answer" variant="ghost" onClick={() => void studio.setComment(comment, { state: "skipped" }, `${comment.from} is off your list`)} />
                <IconButton icon={Pencil} label={answer ? "Edit the answer" : "Write an answer"} variant="ghost" onClick={() => setEdit(answer)} />
                {answer && <MorphButton icon={Copy} done={Check} label="Copy the answer" doneLabel="Copied" onPress={() => studio.actions.copy(answer)} />}
                <IconButton icon={CheckCheck} label="Mark as answered" variant="ghost" onClick={() => void studio.setComment(comment, { state: "answered" }, `${comment.from} is answered`)} />
              </>
            )}
          </div>
        </>
      )}
    </li>
  );
}

export function DraftAnswers({ studio }: { studio: ReelStudio }) {
  const { draftAnswers, comments, reels } = studio;
  const open = comments.value
    .filter((c) => {
      const reel = reelOfComment(c, reels);
      return c.state === "open" && !c.answer && !(reel?.link_message && asksFor(c.text, reel.keyword));
    })
    .slice(0, MAX_AT_ONCE);
  if (!open.length) return null;
  const off = !draftAnswers.can || draftAnswers.busy;
  return (
    <div className="mb-3 flex items-center justify-end">
      <IconButton
        icon={draftAnswers.busy ? Loader2 : Sparkles}
        spinning={draftAnswers.busy}
        label={draftAnswers.busy ? "Drafting answers..." : `Draft ${open.length} ${open.length === 1 ? "answer" : "answers"}`}
        hint={draftAnswers.can ? undefined : "Pick an AI in Settings, The assistant"}
        variant="default"
        aria-disabled={off}
        className={off ? "opacity-50" : ""}
        onClick={() => !off && draftAnswers.run(open)}
      />
    </div>
  );
}
