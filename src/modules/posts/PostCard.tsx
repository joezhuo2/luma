import { useState } from "react";
import { AlertTriangle, CalendarCheck, CalendarClock, CircleCheck, CircleDashed, Clock, ExternalLink, FileText, ImagePlay, MessageCircleQuestion, Pencil, PencilLine, RotateCcw, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { MorphButton } from "@/components/ui/morph-button";
import { morphed } from "@/lib/motion";
import { formatWhen, localNow } from "@/modules/jobs/noteBody";
import { openLink } from "@/modules/jobs/ui";
import { useStored } from "@/modules/jobs/stored";
import { Counter, PostEditor, type PostForm } from "./PostEditor";
import { firstLine, OPENING_LABEL, parseCount, PLATFORM_LABEL, timePart, type EditPart, type Post, type PostFields } from "./model";
import { stillUnknown } from "./postsAi";

export interface PostActions {
  save: (post: Post, form: PostForm, status: PostFields["status"]) => Promise<boolean>;
  send: (post: Post) => void;
  posted: (post: Post) => Promise<boolean>;
  drop: (post: Post) => void;
  restore: (post: Post) => void;
  results: (post: Post, values: Pick<PostFields, "views" | "likes" | "comments">) => Promise<boolean>;
  open: (post: Post) => void;
  ask: (post: Post) => void;
}

const COUNTS = ["views", "likes", "comments"] as const;
type CountForm = Record<(typeof COUNTS)[number], string>;

export function ResultFields({ post, onSave }: { post: Post; onSave: PostActions["results"] }) {
  const [edits, setEdits] = useStored<Partial<CountForm>>(`luna-posts-results:${post.path}`, {});
  const [wrong, setWrong] = useState(false);
  const form = Object.fromEntries(COUNTS.map((k) => [k, edits[k] ?? (post[k] === null ? "" : String(post[k]))])) as CountForm;
  const changed = COUNTS.some((k) => edits[k] !== undefined && edits[k] !== (post[k] === null ? "" : String(post[k])));

  const save = async () => {
    if (!changed) return setEdits(null);
    const values = { views: parseCount(form.views), likes: parseCount(form.likes), comments: parseCount(form.comments) };
    const bad = COUNTS.some((k) => form[k].trim() !== "" && values[k] === null);
    setWrong(bad);
    if (!bad && (await onSave(post, values))) setEdits(null);
  };

  return (
    <div
      role="group"
      aria-label={`Results of ${firstLine(post.text, 40)}`}
      className="flex shrink-0 flex-wrap items-center gap-1.5"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) void save();
      }}
    >
      {COUNTS.map((key) => (
        <Input
          key={key}
          inputMode="decimal"
          aria-label={key}
          aria-invalid={wrong || undefined}
          placeholder={key}
          value={form[key]}
          onChange={(e) => setEdits((now) => ({ ...now, [key]: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key === "Enter") void save();
          }}
          className={`h-8 w-24 text-right text-xs tabular-nums ${wrong ? "border-destructive" : ""}`}
        />
      ))}
      {wrong && <span role="alert" className="text-xs text-destructive">Numbers only, like 215 or 1.2k</span>}
    </div>
  );
}

export function PostText({ text }: { text: string }) {
  const [full, setFull] = useState(false);
  const long = text.length > 420 || text.split("\n").length > 7;
  return (
    <div>
      <p className={`whitespace-pre-wrap break-words text-sm ${long && !full ? "line-clamp-6" : ""}`}>{text || "This post is empty."}</p>
      {long && (
        <button type="button" aria-expanded={full} onClick={() => setFull((v) => !v)} className="mt-1 rounded text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
          {full ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}

export function PostCard({ post, actions, editing, onEdit, now, sent = false, spot = false }: { spot?: boolean; sent?: boolean; post: Post; actions: PostActions; editing: EditPart | null; onEdit: (path: string | null) => void; now: Date }) {
  const openPart = (path: string) =>
    morphed().then(() => {
      onEdit(path);
      return true;
    });
  const check = stillUnknown(post);
  const queueLabel = post.status === "queued" ? "Change the time" : "Queue";
  const late = post.status === "queued" && post.scheduled <= localNow(now);
  return (
    <li data-path={post.path} className={`space-y-3 rounded-lg border border-border/50 bg-background/20 p-4 transition-shadow duration-300 ${spot ? "ring-2 ring-primary/60" : ""}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <span>{OPENING_LABEL[post.opening]}</span>
        {post.idea && <span className="min-w-0 truncate">{post.idea}</span>}
        {post.status === "queued" && (
          <span className={`flex items-center gap-1 ${late ? "font-medium text-primary" : ""}`}>
            <Clock className="h-3 w-3" aria-hidden /> {late ? "Due since" : ""} {formatWhen(post.scheduled)}
          </span>
        )}
        {post.status === "posted" && post.posted_at && <span>Posted {formatWhen(post.posted_at)}</span>}
      </div>
      {editing !== "text" && <PostText text={post.text} />}
      {editing ? (
        <PostEditor key={editing} post={post} part={editing} onSave={(form, status) => actions.save(post, form, status)} onClose={() => onEdit(null)} />
      ) : (
        <>
          {post.media && (post.status === "draft" || post.status === "queued") && (
            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <ImagePlay className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">Add: {post.media}</span>
            </p>
          )}
          {check.length > 0 && (post.status === "draft" || post.status === "queued") && (
            <p className="flex items-start gap-1.5 text-xs text-amber-400">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden /> Not in your recent work, check before posting: {check.join(", ")}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {post.status === "posted" ? <ResultFields post={post} onSave={actions.results} /> : <Counter platform={post.platform} text={post.text} />}
            <div className="flex flex-wrap items-center gap-1.5">
              <IconButton icon={MessageCircleQuestion} label="Ask about this post" variant="ghost" onClick={() => actions.ask(post)} />
              <IconButton icon={FileText} label="Open the note" hint={post.path} variant="ghost" onClick={() => actions.open(post)} />
              {post.url && <IconButton icon={ExternalLink} label="Open the post" variant="ghost" onClick={() => openLink(post.url)} />}
              {post.status === "dropped" ? (
                <Button size="sm" variant="outline" onClick={() => actions.restore(post)}>
                  <RotateCcw /> Bring back
                </Button>
              ) : (
                post.status !== "posted" && (
                  <>
                    <IconButton icon={Trash2} label="Drop" hint="Kept under Dropped, and learned from" variant="ghost" onClick={() => actions.drop(post)} />
                    <MorphButton icon={Pencil} done={PencilLine} label="Edit" doneLabel="Edit" onPress={() => openPart(post.path)} />
                    <MorphButton icon={CalendarClock} done={CalendarCheck} label={queueLabel} doneLabel={queueLabel} disabled={!post.text} onPress={() => openPart(timePart(post))} />
                    {sent && <MorphButton icon={CircleDashed} done={CircleCheck} label="Mark as posted" doneLabel="Posted" onPress={() => morphed().then(() => actions.posted(post))} />}
                    <Button size="sm" disabled={!post.text} onClick={() => actions.send(post)}>
                      <Send /> Send
                    </Button>
                  </>
                )
              )}
            </div>
          </div>
        </>
      )}
    </li>
  );
}
