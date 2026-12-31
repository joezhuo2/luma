import { useSyncExternalStore } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { ICON_LOOK } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";
import { syncProgress } from "./syncProgress";

const GLIDE = "duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

export function SyncButton({ busy, onSync }: { busy: boolean; onSync: () => void }) {
  const { posts, comments, replies, part } = useSyncExternalStore(syncProgress.subscribe, syncProgress.get);
  const text = part >= 1 ? "Saving" : !posts && !comments && !replies ? "Opening your pages" : [posts && many(posts, "post"), comments && many(comments, "comment"), replies && many(replies, "reply", "replies")].filter(Boolean).join(", ");
  return (
    <GlassTip label={busy ? "Syncing" : "Sync posts and comments"} hint={busy ? "You can keep working" : "Reads your own X, LinkedIn and Instagram pages, the replies to you, and new GitHub stars"}>
      <Button
        type="button"
        variant="outline"
        aria-label={busy ? `Syncing, ${text}` : "Sync posts and comments"}
        aria-busy={busy}
        aria-disabled={busy}
        onClick={() => !busy && onSync()}
        className={cn(ICON_LOOK.outline, "relative h-8 gap-0 overflow-hidden px-[7px] py-0 text-xs", busy && "cursor-progress")}
      >
        <span aria-hidden="true" className={`absolute inset-0 origin-left bg-primary/20 transition-[transform,opacity] ${GLIDE} ${busy ? "" : "opacity-0"}`} style={{ transform: `scaleX(${busy ? Math.max(part, 0.06) : 0})` }} />
        <RefreshCw className={`relative ${busy ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" />
        <span aria-hidden="true" className={`relative grid transition-[grid-template-columns,opacity] ${GLIDE} ${busy ? "grid-cols-[1fr]" : "grid-cols-[0fr] opacity-0"}`}>
          <span className="min-w-0 overflow-hidden whitespace-nowrap tabular-nums">
            <span className="px-2">{text}</span>
          </span>
        </span>
      </Button>
    </GlassTip>
  );
}
