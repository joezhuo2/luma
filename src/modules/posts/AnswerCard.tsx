import { useRef, useState } from "react";
import { Check, CheckCheck, Circle, CircleCheck, CircleDashed, Clock, Copy, ExternalLink, FileText, Loader2, MessageCircleQuestion, Pencil, RotateCcw, Send, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { MorphButton } from "@/components/ui/morph-button";
import { morphed } from "@/lib/motion";
import { formatWhen } from "@/modules/jobs/noteBody";
import { openLink } from "@/modules/jobs/ui";
import { PostText, Warnings, Why } from "./CardDetails";
import { firstLine, idIn, PLATFORM_LABEL, wordings, type Post } from "./model";
import { Counter } from "./PostEditor";
import type { Reply } from "./replies";
import { TextEditor } from "./TextEditor";

export interface AnswerActions {
  write: (reply: Reply, text: string) => Promise<boolean>;
  edit: (answer: Post, text: string) => Promise<boolean>;
  pick: (answer: Post, text: string) => Promise<boolean>;
  send: (answer: Post) => void;
  copy: (answer: Post) => Promise<boolean>;
  drop: (answer: Post) => void;
  restore: (answer: Post) => void;
  skip: (reply: Reply) => void;
  open: (post: Post) => void;
  ask: (about: { answer?: Post; reply?: Reply }) => void;
}

function Wordings({ answer, onPick }: { answer: Post; onPick: (text: string) => Promise<boolean> }) {
  const all = wordings(answer);
  const busy = useRef(false);
  const [saving, setSaving] = useState<string | null>(null);
  const pick = async (text: string) => {
    if (busy.current || text === answer.text) return;
    busy.current = true;
    setSaving(text);
    await onPick(text).catch(() => false);
    busy.current = false;
    setSaving(null);
  };
  if (all.length < 2) return <PostText text={answer.text} />;
  return (
    <ul aria-label="Wordings" aria-busy={saving !== null} className="space-y-2">
      {all.map((text, i) => {
        const used = text === answer.text;
        return (
          <li key={text} className="flex items-start gap-2">
            <IconButton
              icon={saving === text ? Loader2 : used ? CircleCheck : Circle}
              spinning={saving === text}
              label={saving === text ? "Saving this wording" : used ? "This wording is used" : "Use this wording"}
              variant="ghost"
              className={`shrink-0 ${used || saving === text ? "text-primary" : ""} ${saving !== null && saving !== text ? "opacity-50" : ""}`}
              aria-pressed={used}
              aria-disabled={used || saving !== null}
              onClick={() => void pick(text)}
            />
            <div className={`min-w-0 flex-1 space-y-1 py-1.5 transition-colors duration-200 ${used ? "" : "text-muted-foreground"}`}>
              {i === 0 && <p className="text-xs font-medium text-primary">Recommended</p>}
              <PostText text={text} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function AnswerBody({ answer, linked = false, actions, editing, onEdit, sent, onPosted, onNotYet }: Omit<EditProps, "spot"> & { answer: Post; linked?: boolean }) {
  if (editing === answer.path) return <TextEditor id={answer.path} platform={answer.platform} text={answer.text} onSave={(text) => actions.edit(answer, text)} onClose={() => onEdit(null)} />;
  return (
    <>
      <Why post={answer} />
      <Wordings answer={answer} onPick={(text) => actions.pick(answer, text)} />
      {answer.status !== "posted" && <Warnings post={answer} />}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Counter platform={answer.platform} text={answer.text} />
        <div className="flex flex-wrap items-center gap-1.5">
          <IconButton icon={MessageCircleQuestion} label="Ask about this" variant="ghost" onClick={() => actions.ask({ answer })} />
          <IconButton icon={FileText} label="Open the note" hint={answer.path} variant="ghost" onClick={() => actions.open(answer)} />
          {linked && /^https?:\/\//i.test(answer.target) && <IconButton icon={ExternalLink} label={idIn(answer.target) ? "Open their post" : "Open their profile"} variant="ghost" onClick={() => openLink(answer.target)} />}
          {answer.status === "dropped" ? (
            <Button size="sm" variant="outline" onClick={() => actions.restore(answer)}>
              <RotateCcw /> Bring back
            </Button>
          ) : answer.status === "posted" ? (
            <MorphButton icon={Copy} done={Check} label="Copy the response" doneLabel="Copied" onPress={() => actions.copy(answer)} />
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
const spotRing = (spot: boolean) => (spot ? "ring-2 ring-inset ring-primary/60" : "");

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
        <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">{answer.status === "dropped" ? "Dropped comment" : answer.status === "posted" ? "Posted comment" : "Draft comment"}</span>
        {answer.to && <span className="min-w-0 max-w-64 truncate">to {answer.to}</span>}
      </div>
      {answer.about && (
        <div className="border-l-2 border-border pl-3 text-muted-foreground">
          <PostText text={answer.about} small />
        </div>
      )}
      <AnswerBody answer={answer} linked {...edits} />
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
            <TextEditor id={reply.url} platform={reply.platform} text="" onSave={(text) => actions.write(reply, text)} onClose={() => onEdit(null)} />
          )}
        </div>
      )}
    </li>
  );
}
