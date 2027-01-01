import { useState, type ReactNode } from "react";
import { AlertTriangle, Clock, Copy, Hourglass, ImageOff, ImagePlay, Lightbulb, MessageSquareOff, MessageSquarePlus, Pencil, PencilLine, type LucideIcon } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { morphed } from "@/lib/motion/motion";
import { firstCommentOf, firstPart, mediaOf, type Post } from "./model";
import { stillUnknown } from "./postsAi";
import { TextEditor } from "./TextEditor";

export function PostText({ text, small = false }: { text: string; small?: boolean }) {
  const [full, setFull] = useState(false);
  const long = text.length > 420 || text.split("\n").length > 7;
  return (
    <div className="min-w-0">
      <p className={`whitespace-pre-wrap break-words ${small ? "text-xs" : "text-sm"} ${long && !full ? "line-clamp-6" : ""}`}>{text || "This post is empty."}</p>
      {long && (
        <button type="button" aria-expanded={full} onClick={() => setFull((v) => !v)} className="mt-1 rounded text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
          {full ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}

export function Line({ icon: Icon, warn = false, children }: { icon: LucideIcon; warn?: boolean; children: ReactNode }) {
  return (
    <p className={`flex items-start gap-1.5 text-xs ${warn ? "text-amber-400" : "text-muted-foreground"}`}>
      <Icon className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 whitespace-pre-wrap break-words">{children}</span>
    </p>
  );
}

export function Why({ post }: { post: Post }) {
  return post.why ? <Line icon={Lightbulb}>Why: {post.why}</Line> : null;
}

export function Warnings({ post }: { post: Post }) {
  const check = stillUnknown(post);
  return (
    <>
      {post.warning && (
        <Line icon={AlertTriangle} warn>
          {post.warning}
        </Line>
      )}
      {check.length > 0 && (
        <Line icon={AlertTriangle} warn>
          Not in your recent work, check before posting: {check.join(", ")}
        </Line>
      )}
    </>
  );
}

export function Later({ icon: Icon, title, text, editor, children }: { icon: LucideIcon; title: string; text?: string; editor?: ReactNode; children?: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2 border-l-2 border-border pl-3">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <p className="flex min-w-0 items-start gap-1.5 text-xs text-muted-foreground">
          <Icon className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">{title}</span>
        </p>
        <div className="flex shrink-0 items-center gap-1.5">{children}</div>
      </div>
      {editor ?? (text && <PostText text={text} />)}
    </section>
  );
}

const FIRST_TITLE = "First comment, right after posting";

export interface DetailActions {
  copy: (text: string) => Promise<boolean>;
  firstComment: (post: Post, text: string) => Promise<boolean>;
}

export function PostDetails({ post, actions, editing, onEdit }: { post: Post; actions: DetailActions; editing: boolean; onEdit: (path: string | null) => void }) {
  const open = post.status === "draft" || post.status === "queued";
  const media = open ? mediaOf(post.media) : null;
  const first = firstCommentOf(post.first_comment);
  const none = !!first?.none;
  const edit = (
    <IconButton variant="ghost"
      icon={Pencil}
      done={PencilLine}
      label={none ? "Write a first comment" : "Edit the first comment"}
      doneLabel="Edit"
      early
      action={() =>
        morphed().then(() => {
          onEdit(firstPart(post));
          return true;
        })
      }
    />
  );
  return (
    <>
      {open && <Why post={post} />}
      {post.status === "draft" && post.best_time && <Line icon={Clock}>Best time: {post.best_time}</Line>}
      {media && <Line icon={media.none ? ImageOff : ImagePlay}>{media.none ? `No image${media.text ? `: ${media.text}` : ""}` : `Add: ${media.text}`}</Line>}
      {editing ? (
        <Later
          icon={MessageSquarePlus}
          title={FIRST_TITLE}
          editor={<TextEditor id={firstPart(post)} label="First comment" platform={post.platform} text={none ? "" : post.first_comment} canBeEmpty onSave={(text) => actions.firstComment(post, text)} onClose={() => onEdit(null)} />}
        />
      ) : (
        first &&
        (none ? (
          open && (
            <Later icon={MessageSquareOff} title={`No first comment${first.text ? `: ${first.text}` : ""}`}>
              {edit}
            </Later>
          )
        ) : (
          <Later icon={MessageSquarePlus} title={FIRST_TITLE} text={post.first_comment}>
            {edit}
            <IconButton variant="ghost" icon={Copy} label="Copy the first comment" doneLabel="Copied" action={() => actions.copy(post.first_comment)} />
          </Later>
        ))
      )}
      {post.hold_back && (
        <Later icon={Hourglass} title={`Hold back${post.hold_until ? ` until: ${post.hold_until}` : " for later"}`} text={post.hold_back}>
          <IconButton variant="ghost" icon={Copy} label="Copy the held back answer" doneLabel="Copied" action={() => actions.copy(post.hold_back)} />
        </Later>
      )}
      {open && <Warnings post={post} />}
    </>
  );
}
