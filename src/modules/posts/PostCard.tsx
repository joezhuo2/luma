import { useState } from "react";
import { CalendarCheck, CalendarClock, CircleCheck, CircleDashed, Clock, ExternalLink, FileText, MessageCircleQuestion, Pencil, PencilLine, RotateCcw, Send, Trash2 } from "lucide-react";
import { ItemActions } from "@/components/links/Related";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { MorphButton } from "@/components/ui/morph-button";
import { morphed } from "@/lib/motion";
import { formatWhen, localNow } from "@/modules/jobs/noteBody";
import { openLink } from "@/modules/jobs/ui";
import { useStored } from "@/modules/jobs/stored";
import { PostDetails, PostText, type DetailActions } from "./CardDetails";
import { Counter, PostEditor, type PostForm } from "./PostEditor";
import { firstLine, OPENING_LABEL, parseCount, PLATFORM_LABEL, timePart, type EditPart, type Post, type PostFields } from "./model";

export interface PostActions extends DetailActions {
  save: (post: Post, form: PostForm, status: PostFields["status"]) => Promise<boolean>;
  send: (post: Post) => void;
  posted: (post: Post) => Promise<boolean>;
  drop: (post: Post) => void;
  restore: (post: Post) => void;
  results: (post: Post, values: Pick<PostFields, "views" | "likes" | "comments">) => Promise<boolean>;
  open: (post: Post) => void;
  ask: (post: Post) => void;
}

interface CountProps<K extends string> {
  id: string;
  title: string;
  keys: readonly K[];
  values: Record<K, number | null>;
  read: (key: K, text: string) => number | null;
  onSave: (values: Record<K, number | null>) => Promise<boolean>;
}

export function CountFields<K extends string>({ id, title, keys, values, read, onSave }: CountProps<K>) {
  const [edits, setEdits] = useStored<Partial<Record<K, string>>>(`luna-posts-results:${id}`, {});
  const [wrong, setWrong] = useState(false);
  const saved = (k: K) => (values[k] === null ? "" : String(values[k]));
  const form = Object.fromEntries(keys.map((k) => [k, edits[k] ?? saved(k)])) as Record<K, string>;
  const changed = keys.some((k) => edits[k] !== undefined && edits[k] !== saved(k));

  const save = async () => {
    if (!changed) return setEdits(null);
    const next = Object.fromEntries(keys.map((k) => [k, read(k, form[k])])) as Record<K, number | null>;
    const bad = keys.some((k) => form[k].trim() !== "" && next[k] === null);
    setWrong(bad);
    if (!bad && (await onSave(next))) setEdits(null);
  };

  return (
    <div
      role="group"
      aria-label={`Results of ${title}`}
      className="flex min-w-0 flex-wrap items-center gap-1.5"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) void save();
      }}
    >
      {keys.map((key) => (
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

const COUNTS = ["views", "likes", "comments"] as const;

export const ResultFields = ({ post, onSave }: { post: Post; onSave: PostActions["results"] }) => (
  <CountFields id={post.path} title={firstLine(post.text, 40)} keys={COUNTS} values={post} read={(_, text) => parseCount(text)} onSave={(values) => onSave(post, values)} />
);

export function PostCard({ post, actions, editing, onEdit, now, sent = false, spot = false }: { spot?: boolean; sent?: boolean; post: Post; actions: PostActions; editing: EditPart | null; onEdit: (path: string | null) => void; now: Date }) {
  const openPart = (path: string) =>
    morphed().then(() => {
      onEdit(path);
      return true;
    });
  const queueLabel = post.status === "queued" ? "Change the time" : "Queue";
  const late = post.status === "queued" && post.scheduled <= localNow(now);
  return (
    <li data-path={post.path} className={`space-y-3 rounded-lg border border-border/50 bg-background/20 p-4 transition-shadow duration-300 ${spot ? "ring-2 ring-inset ring-primary/60" : ""}`}>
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
      {editing && editing !== "first" ? (
        <PostEditor key={editing} post={post} part={editing} onSave={(form, status) => actions.save(post, form, status)} onClose={() => onEdit(null)} />
      ) : (
        <>
          <PostDetails post={post} actions={actions} editing={editing === "first"} onEdit={onEdit} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            {post.status === "posted" ? <ResultFields post={post} onSave={actions.results} /> : editing === "first" ? <span /> : <Counter platform={post.platform} text={post.text} />}
            <div className="flex flex-wrap items-center gap-1.5">
              <ItemActions item={{ kind: "post", id: post.path, title: firstLine(post.text) || post.idea }} className="flex h-8 w-8 items-center justify-center p-0 [&_svg]:h-4 [&_svg]:w-4" />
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
