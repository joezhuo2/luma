import { ExternalLink, GraduationCap, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { LazyList } from "@/components/ui/lazy-list";
import { openLink } from "@/modules/jobs/ui";
import { useStored } from "@/modules/jobs/stored";
import { linksIn } from "./inspiration";
import type { ReelStudio } from "./useReelStudio";

const nameOf = (url: string) => url.replace(/^https:\/\/(?:www\.)?/, "").replace(/\/$/, "");

export function ReelInspiration({ studio }: { studio: ReelStudio }) {
  const [text, setText] = useStored("luna-posts-reel-links", "");
  const links = linksIn(text);
  const list = studio.inspiration.value;
  const busy = !!studio.running;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (links.length && (await studio.study(links))) setText(null);
        }}
      >
        <Input aria-label="Links to reels" placeholder="Paste links to reels that did well" value={text} onChange={(e) => setText(e.target.value)} className="min-w-0 flex-1" />
        <Button type="submit" disabled={!links.length}>
          {busy ? "Save" : "Study"}
        </Button>
      </form>
      {list.length ? (
        <LazyList
          className="-mr-2 min-h-0 flex-1 space-y-3 pr-2"
          rows={list.map((i) => (
            <li key={i.url} className="flex items-start gap-3 rounded-lg border border-border/50 bg-background/20 p-4">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="truncate text-xs text-muted-foreground">{nameOf(i.url)}</p>
                <p className={`break-words text-sm ${i.finding ? "" : "text-muted-foreground"}`}>{i.finding || "Not studied yet"}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {!i.finding && <IconButton icon={GraduationCap} label="Study it" hint={busy ? "Claude is working in the chat" : undefined} variant="ghost" disabled={busy} onClick={() => void studio.study([i.url])} />}
                <IconButton icon={ExternalLink} label="Open" variant="ghost" onClick={() => openLink(i.url)} />
                <IconButton icon={X} label="Remove" variant="ghost" onClick={() => studio.forget(i.url)} />
              </div>
            </li>
          ))}
        />
      ) : (
        <p className="text-sm text-muted-foreground">No links yet. Claude reads each one, writes what makes it work, and copies its format when you draft.</p>
      )}
    </div>
  );
}
