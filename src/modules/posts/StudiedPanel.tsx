import { ExternalLink, FileText, FlaskConical, GraduationCap, Lightbulb, MessageCircleQuestion, Target, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { LazyList } from "@/components/ui/lazy-list";
import { useStored } from "@/lib/data/stored";
import { formatDay } from "@/lib/mail/mail";
import { openLink } from "@/modules/jobs/ui";
import { errorText } from "@/modules/observatory/errorText";
import { Line } from "./CardDetails";
import { INSTAGRAM, type Site } from "./reels/model";
import { bareLink, isOld, isPending, linksIn, linkSite, type Studied } from "./studied";
import { SITES } from "./tabs";
import type { useStudied } from "./useStudied";

export interface StudiedActions {
  study: (urls: string[]) => Promise<boolean>;
  forget: (item: Studied) => void;
  ask: (item: Studied) => void;
  open: () => void;
}

const fits = (url: string, site: Site) => (linkSite(url) ?? INSTAGRAM) === site;

function StudiedCard({ item, old, busy, actions }: { item: Studied; old: boolean; busy: boolean; actions: StudiedActions }) {
  const pending = isPending(item);
  const state = pending ? "Not studied yet" : old ? "Older" : item.lasts === "trend" ? "Trend" : "Lasting";
  return (
    <li className={`space-y-3 rounded-lg border border-border/50 bg-background/20 p-4 ${old ? "opacity-60 transition-opacity focus-within:opacity-100 hover:opacity-100" : ""}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <span className={`rounded-full px-2 py-0.5 font-medium ${pending || old ? "bg-foreground/5" : "bg-primary/10 text-primary"}`}>{state}</span>
        <span className="min-w-0 max-w-full truncate">{item.title || item.from || bareLink(item.url)}</span>
        {item.posted && <span>posted {formatDay(item.posted)}</span>}
      </div>
      {item.about && <p className="break-words text-sm">{item.about}</p>}
      {item.works && <Line icon={Lightbulb}>Why it worked: {item.works}</Line>}
      {item.use && <Line icon={Target}>For you: {item.use}</Line>}
      {item.next && <Line icon={FlaskConical}>Try next: {item.next}</Line>}
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 break-words text-xs tabular-nums text-muted-foreground">{item.numbers}</span>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {pending && item.url && <IconButton icon={GraduationCap} label="Study it" hint={busy ? "Claude is working in the chat" : undefined} variant="ghost" aria-disabled={busy} className={busy ? "opacity-50" : ""} onClick={() => !busy && void actions.study([item.url])} />}
          {!pending && <IconButton icon={MessageCircleQuestion} label="Ask about it" variant="ghost" onClick={() => actions.ask(item)} />}
          {item.url && <IconButton icon={ExternalLink} label="Open" variant="ghost" onClick={() => openLink(item.url)} />}
          <IconButton icon={X} label="Remove" hint="Claude will not study it again" variant="ghost" onClick={() => actions.forget(item)} />
        </div>
      </div>
    </li>
  );
}

export function StudiedPanel({ site, studied, busy, empty, actions }: { site: Site; studied: ReturnType<typeof useStudied>; busy: boolean; empty?: string; actions: StudiedActions }) {
  const [text, setText] = useStored(site === INSTAGRAM ? "luna-posts-reel-links" : `luna-posts-links-${site}`, "");
  const all = linksIn(text);
  const links = all.filter((u) => fits(u, site));
  const name = SITES.find((s) => s.id === site)!.label;
  const what = site === INSTAGRAM ? "reels" : `${name} posts`;
  const { list, today, loading, error } = studied;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <form
        className="flex items-center gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (links.length && (await actions.study(links))) setText(null);
        }}
      >
        <Input aria-label={`Links to ${what}`} aria-invalid={all.length > links.length} placeholder={`Paste links to ${what} that did well`} value={text} onChange={(e) => setText(e.target.value)} className="min-w-0 flex-1" />
        <Button type="submit" disabled={!links.length}>
          {busy ? "Save" : "Study"}
        </Button>
        {list.length > 0 && <IconButton icon={FileText} label="Open the note" variant="ghost" onClick={actions.open} />}
      </form>
      {all.length > links.length && (
        <p role="alert" className="text-xs text-amber-400">
          Only links to {what} can be studied here. Switch the platform at the top for the others.
        </p>
      )}
      {loading ? (
        <SkeletonLines count={6} />
      ) : error ? (
        <p role="alert" className="text-sm text-destructive">
          Your studied note could not be read. {errorText(error)}
        </p>
      ) : list.length ? (
        <LazyList key={site} className="min-h-0 flex-1 space-y-3 pr-2" rows={list.map((item) => <StudiedCard key={item.key} item={item} old={isOld(item, today)} busy={busy} actions={actions} />)} />
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </div>
  );
}
