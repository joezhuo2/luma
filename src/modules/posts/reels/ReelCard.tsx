import { AlertTriangle, Bot, Check, CircleCheck, CircleDashed, Clapperboard, Clock, Copy, ExternalLink, FileText, Lightbulb, Link2, MapPin, MessageCircleQuestion, MessageSquarePlus, PenLine, Pencil, PencilLine, Quote, RotateCcw, Send, Share2, Shuffle, Star, TextCursorInput, Trash2, Type, Users, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { MorphButton } from "@/components/ui/morph-button";
import { morphed } from "@/lib/motion";
import { formatWhen } from "@/modules/jobs/noteBody";
import { openLink } from "@/modules/jobs/ui";
import { Later, Line, PostText } from "../CardDetails";
import { parseCount } from "../model";
import { CountFields } from "../PostCard";
import { filesOf, type Found } from "./files";
import { starsGained } from "./lessons";
import { codeIn, decimal, isPost, REEL_COUNTS, reelTitle, watched, type Reel } from "./model";
import { ReelEditor } from "./ReelEditor";
import { ReelMedia, ReelPreview } from "./ReelMedia";
import type { ReelStudio } from "./useReelStudio";

const COPIED: { key: "pinned_comment" | "link_message" | "location" | "collaborators" | "alt_text"; title: string; icon: LucideIcon }[] = [
  { key: "pinned_comment", title: "Pinned comment", icon: MessageSquarePlus },
  { key: "link_message", title: "Message for people who ask for the link", icon: Link2 },
  { key: "location", title: "Location", icon: MapPin },
  { key: "collaborators", title: "Collaborators", icon: Users },
  { key: "alt_text", title: "Alt text", icon: Type },
];

const WANTED = ["pinned_comment", "alt_text", "ai_label"] as const;

interface Props {
  reel: Reel;
  dir: string;
  found: Found[] | undefined;
  actions: ReelStudio["actions"];
  busy: boolean;
  sent: boolean;
  spot: boolean;
  editing: boolean;
  onEdit: (path: string | null) => void;
}

export function ReelCard({ reel, dir, found, actions, busy, sent, spot, editing, onEdit }: Props) {
  const files = found && filesOf(reel, found);
  const picked = Math.min(reel.picked, files?.openings.length ?? 1);
  const opening = files?.openings[picked - 1];
  const title = reelTitle(reel, 60);
  const open = reel.status === "idea" || reel.status === "draft";
  const lacking = reel.status === "draft" && (!reel.text || WANTED.some((k) => !reel[k]));
  const stars = starsGained(reel);
  const share = watched(reel);
  const post = isPost(reel);
  const busyHint = busy ? "Claude is working in the chat" : undefined;
  return (
    <li data-path={reel.path} className={`flex flex-col gap-4 rounded-lg border border-border/50 bg-background/20 p-4 transition-shadow duration-300 sm:flex-row ${spot ? "ring-2 ring-inset ring-primary/60" : ""}`}>
      {!opening && reel.url && <ReelPreview code={codeIn(reel.url)} url={reel.url} title={title} post={post} />}
      {opening && <ReelMedia key={opening.video} dir={dir} opening={opening} seconds={files.seconds} title={title} version={files.changed} onShow={(path) => void actions.showIn(path)} />}
      <div className="min-w-0 flex-1 space-y-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {reel.project && <span className="font-medium text-foreground">{reel.project}</span>}
          {reel.style && <span>{reel.style === "copy" ? "Copies a format that works" : "Original"}</span>}
          {reel.keyword && <span>Comment {reel.keyword}</span>}
          {reel.status === "posted" && reel.posted_at && <span>Posted {formatWhen(reel.posted_at)}</span>}
        </div>
        {editing ? (
          <ReelEditor reel={reel} onSave={(fields, caption) => actions.edit(reel, fields, caption)} onClose={() => onEdit(null)} />
        ) : (
          <>
            {reel.hook && <p className="break-words text-sm font-semibold">{reel.hook}</p>}
            {!reel.hook && reel.idea && <p className="break-words text-sm font-semibold">{reel.idea}</p>}
            {reel.text && (
              <Later icon={TextCursorInput} title="Caption" text={reel.text}>
                <MorphButton icon={Copy} done={Check} label="Copy the caption" doneLabel="Copied" onPress={() => actions.copy(reel.text)} />
              </Later>
            )}
            {reel.status === "idea" && reel.plan && <PostText text={reel.plan} small />}
            {reel.video && reel.status !== "idea" && found && !files && (
              <Line icon={AlertTriangle} warn>
                {reel.video} is not in your reels folder any more.
              </Line>
            )}
            {files && files.openings.length > 1 && (
              <div role="radiogroup" aria-label="Opening to post" className="space-y-1">
                {files.openings.map((o, i) => (
                  <button
                    key={o.video}
                    type="button"
                    role="radio"
                    aria-checked={picked === i + 1}
                    onClick={() => actions.pick(reel, i + 1)}
                    className={`flex w-full min-w-0 items-baseline gap-2 rounded-lg border px-3 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${picked === i + 1 ? "border-primary/50 bg-primary/10" : "border-border/50 hover:border-primary/50 hover:bg-primary/5"}`}
                  >
                    <span className="shrink-0 text-muted-foreground">Opening {i + 1}</span>
                    <span className="min-w-0 truncate">{reel.openings[i] ?? (i ? "" : reel.hook)}</span>
                  </button>
                ))}
              </div>
            )}
            {COPIED.map(({ key, title: name, icon }) =>
              reel[key] ? (
                <Later key={key} icon={icon} title={name} text={reel[key]}>
                  <MorphButton icon={Copy} done={Check} label={`Copy: ${name}`} doneLabel="Copied" onPress={() => actions.copy(reel[key])} />
                </Later>
              ) : null,
            )}
            {reel.ai_label && <Line icon={Bot}>AI label: {reel.ai_label}</Line>}
            {open && reel.best_time && <Line icon={Clock}>Best time: {reel.best_time}</Line>}
            {open && reel.why && <Line icon={Lightbulb}>Why: {reel.why}</Line>}
            {reel.based_on && <Line icon={Quote}>Based on {reel.based_on}</Line>}
            {open && reel.warning && (
              <Line icon={AlertTriangle} warn>
                {reel.warning}
              </Line>
            )}
            {stars && <Line icon={Star}>{stars}</Line>}
            {reel.status === "posted" && (
              <div className="flex flex-wrap items-center gap-2">
                <CountFields id={reel.path} title={title} keys={post ? REEL_COUNTS.filter((k) => k !== "watch") : REEL_COUNTS} values={reel} read={(key, text) => (key === "watch" ? decimal(text) : parseCount(text))} onSave={(values) => actions.results(reel, values)} />
                {share !== null && <span className="text-xs tabular-nums text-muted-foreground">{share}% watched</span>}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <IconButton icon={MessageCircleQuestion} label={post ? "Ask about this post" : "Ask about this reel"} variant="ghost" onClick={() => actions.ask(reel)} />
              <IconButton icon={FileText} label="Open the note" hint={reel.path} variant="ghost" onClick={() => actions.open(reel)} />
              {reel.url && <IconButton icon={ExternalLink} label={post ? "Open the post" : "Open the reel"} variant="ghost" onClick={() => openLink(reel.url)} />}
              {reel.status !== "idea" && reel.status !== "dropped" && (
                <>
                  {!post && <IconButton icon={Shuffle} label="Remix" hint={busyHint ?? "3 ideas that keep what worked and change one thing"} variant="ghost" disabled={busy} onClick={() => actions.remix(reel)} />}
                  <IconButton icon={Share2} label="Reuse on X and LinkedIn" hint={busyHint ?? "Drafts one post for each"} variant="ghost" disabled={busy} onClick={() => actions.reuse(reel)} />
                </>
              )}
              {reel.status === "dropped" ? (
                <Button size="sm" variant="outline" onClick={() => actions.restore(reel)}>
                  <RotateCcw /> Bring back
                </Button>
              ) : (
                <>
                  {lacking && <IconButton icon={PenLine} label="Write what is missing" hint={busyHint ?? "Caption, pinned comment, alt text and the rest"} variant="ghost" disabled={busy} onClick={() => actions.fill(reel)} />}
                  {open && <IconButton icon={Trash2} label="Drop" hint="Kept under Dropped, and learned from. The files stay." variant="ghost" onClick={() => void actions.drop(reel)} />}
                  <MorphButton
                    icon={Pencil}
                    done={PencilLine}
                    label="Edit"
                    doneLabel="Edit"
                    onPress={() =>
                      morphed().then(() => {
                        onEdit(reel.path);
                        return true;
                      })
                    }
                  />
                  {reel.status === "idea" && (
                    <Button size="sm" disabled={busy} title={busyHint} onClick={() => actions.make(reel)}>
                      <Clapperboard /> Make this reel
                    </Button>
                  )}
                  {reel.status === "draft" && (
                    <>
                      {sent && <MorphButton icon={CircleDashed} done={CircleCheck} label="Mark as posted" doneLabel="Posted" onPress={() => morphed().then(() => actions.posted(reel))} />}
                      <Button size="sm" onClick={() => void actions.send(reel, opening?.video ?? "")}>
                        <Send /> Send
                      </Button>
                    </>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </li>
  );
}
