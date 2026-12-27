import { useState } from "react";
import { AlertTriangle, Check, CheckCheck, CircleCheck, CircleDashed, Clock, Copy, ExternalLink, FileText, MessageCircleQuestion, Pencil, RotateCcw, Send, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { MorphButton } from "@/components/ui/morph-button";
import { Textarea } from "@/components/ui/textarea";
import { formatWhen } from "@/modules/jobs/noteBody";
import { openLink } from "@/modules/jobs/ui";
import { useStored } from "@/modules/jobs/stored";
import { firstLine, PLATFORM_LABEL, POST_LIMIT, postLength, type Platform, type Post } from "./model";
import { Counter } from "./PostEditor";
import { PostText } from "./PostCard";
import { stillUnknown } from "./postsAi";
import type { Reply } from "./replies";

export interface AnswerActions {
  write: (reply: Reply, text: string) => Promise<boolean>;
  edit: (answer: Post, text: string) => Promise<boolean>;
  send: (answer: Post) => void;
  copy: (answer: Post) => Promise<boolean>;
  drop: (answer: Post) => void;
  restore: (answer: Post) => void;
  skip: (reply: Reply) => void;
  open: (post: Post) => void;
  ask: (about: { answer?: Post; reply?: Reply }) => void;
}

function AnswerEditor({ id, platform, text, onSave, onClose }: { id: string; platform: Platform; text: string; onSave: (text: string) => Promise<boolean>; onClose: () => void }) {
  const [edit, setEdit] = useStored<string | null>(`luna-posts-answer:${id}`, null);
  const [saving, setSaving] = useState(false);
  const value = edit ?? text;
  const tooLong = platform === "linkedin" && postLength(platform, value) > POST_LIMIT.linkedin;
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        const saved = await onSave(value.trim());
        setSaving(false);
        if (!saved) return;
        setEdit(null);
        onClose();
      }}
    >
      <Textarea autoFocus aria-label="Response" rows={3} value={value} onChange={(e) => setEdit(e.target.value)} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Counter platform={platform} text={value} />
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={saving}
            onClick={() => {
              setEdit(null);
              onClose();
            }}
          >
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={saving || !value.trim() || tooLong}>
            Save
          </Button>
        </div>
      </div>
    </form>
  );
}

const MORPH_MS = 300;
const morphed = () => new Promise((resolve) => window.setTimeout(resolve, MORPH_MS));

function AnswerBody({ answer, actions, editing, onEdit, sent, onPosted, onNotYet }: Omit<EditProps, "spot"> & { answer: Post }) {
  const check = stillUnknown(answer);
  if (editing === answer.path) return <AnswerEditor id={answer.path} platform={answer.platform} text={answer.text} onSave={(text) => actions.edit(answer, text)} onClose={() => onEdit(null)} />;
  return (
    <>
      <PostText text={answer.text} />
      {check.length > 0 && (
        <p className="flex items-start gap-1.5 text-xs text-amber-400">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden /> Not in your recent work, check before posting: {check.join(", ")}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Counter platform={answer.platform} text={answer.text} />
        <div className="flex flex-wrap items-center gap-1.5">
          <IconButton icon={MessageCircleQuestion} label="Ask about this" variant="ghost" onClick={() => actions.ask({ answer })} />
          <IconButton icon={FileText} label="Open the note" hint={answer.path} variant="ghost" onClick={() => actions.open(answer)} />
          {answer.status === "dropped" ? (
            <Button size="sm" variant="outline" onClick={() => actions.restore(answer)}>
              <RotateCcw /> Bring back
            </Button>
          ) : (
            <>
              <IconButton icon={Trash2} label="Drop" hint="Kept under Dropped" variant="ghost" onClick={() => actions.drop(answer)} />
              <IconButton icon={Pencil} label="Edit" variant="ghost" onClick={() => onEdit(answer.path)} />
              <MorphButton icon={Copy} done={Check} label="Copy the response" doneLabel="Copied" disabled={!answer.text} onPress={() => actions.copy(answer)} />
              {sent.includes(answer.path) && (
                <>
                  <MorphButton icon={CircleDashed} done={CircleCheck} label="Mark as posted" doneLabel="Posted" onPress={() => morphed().then(() => onPosted(answer))} />
                  <MorphButton icon={Clock} done={X} label="Not posted yet" doneLabel="Not posted yet" onPress={() => morphed().then(() => onNotYet(answer))} />
                </>
              )}
              <Button size="sm" disabled={!answer.text} onClick={() => actions.send(answer)}>
                <Send /> Send
              </Button>
            </>
          )}
        </div>
      </div>
    </>
  );
}

const CARD = "space-y-3 rounded-lg border border-border/50 bg-background/20 p-4 transition-shadow duration-300";
const spotRing = (spot: boolean) => (spot ? "ring-2 ring-primary/60" : "");

interface EditProps {
  actions: AnswerActions;
  editing: string | null;
  onEdit: (path: string | null) => void;
  spot: boolean;
  sent: string[];
  onPosted: (answer: Post) => Promise<boolean>;
  onNotYet: (answer: Post) => boolean;
}

export function AnswerCard({ answer, spot, ...edits }: EditProps & { answer: Post }) {
  return (
    <li data-path={answer.path} className={`${CARD} ${spotRing(spot)}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">{answer.status === "dropped" ? "Dropped comment" : "Draft comment"}</span>
        {answer.to && <span className="min-w-0 max-w-64 truncate">to {answer.to}</span>}
      </div>
      {answer.about && <p className="line-clamp-3 whitespace-pre-wrap break-words border-l-2 border-border pl-3 text-xs text-muted-foreground">{answer.about}</p>}
      <AnswerBody answer={answer} {...edits} />
    </li>
  );
}

export function ReplyCard({ reply, answer, post, spot, ...edits }: EditProps & { reply: Reply; answer?: Post; post?: Post }) {
  const { actions, editing, onEdit } = edits;
  const writing = editing === reply.url;
  return (
    <li data-path={answer?.path} className={`${CARD} ${spotRing(spot)}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <span className="min-w-0 max-w-64 truncate font-medium text-foreground">{reply.from}</span>
        <span>{formatWhen(reply.at)}</span>
        {post && <span className="min-w-0 max-w-full truncate">on {firstLine(post.text, 90)}</span>}
      </div>
      <PostText text={reply.text} />
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <IconButton icon={ExternalLink} label={`Open on ${PLATFORM_LABEL[reply.platform]}`} variant="ghost" onClick={() => openLink(reply.url)} />
        <IconButton icon={CheckCheck} label="No answer needed" variant="ghost" onClick={() => actions.skip(reply)} />
        {!answer && <IconButton icon={MessageCircleQuestion} label="Ask about this" variant="ghost" onClick={() => actions.ask({ reply })} />}
        {!answer && !writing && <IconButton icon={Pencil} label="Write a response" variant="ghost" onClick={() => onEdit(reply.url)} />}
      </div>
      {(answer || writing) && (
        <div className="space-y-3 border-l-2 border-primary/50 pl-4">
          {answer ? (
            <AnswerBody answer={answer} {...edits} />
          ) : (
            <AnswerEditor id={reply.url} platform={reply.platform} text="" onSave={(text) => actions.write(reply, text)} onClose={() => onEdit(null)} />
          )}
        </div>
      )}
    </li>
  );
}
