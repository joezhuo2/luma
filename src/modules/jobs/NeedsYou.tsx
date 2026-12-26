import { CalendarClock, Check, MessageSquareReply, Mic, Reply, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LazyList } from "@/components/ui/lazy-list";
import { SectionTitle } from "./shared";
import { ROW } from "./ui";
import { needText, type Need, type NeedKind } from "./model";

const ICON: Record<NeedKind, LucideIcon> = { call: CalendarClock, debrief: Mic, reply: Reply, next: Check, follow: MessageSquareReply };
const NEED_DONE: Record<NeedKind, string> = { call: "", debrief: "", reply: "I replied", next: "Done", follow: "I followed up" };

export function NeedsYou({ needs, now, busy, onOpen, onDone }: { needs: Need[]; now: Date; busy: boolean; onOpen: (need: Need) => void; onDone: (need: Need) => void }) {
  return (
    <section className="glass-card space-y-3 p-5">
      <SectionTitle>Needs you{needs.length > 0 && ` · ${needs.length}`}</SectionTitle>
      {needs.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing is waiting on you.</p>
      ) : (
        <LazyList
          className="max-h-80"
          rows={needs.map((need) => {
            const Icon = ICON[need.kind];
            return (
              <li key={need.job.path} className="flex items-center gap-2">
                <button type="button" onClick={() => onOpen(need)} className={`flex min-w-0 flex-1 items-center gap-3 ${ROW}`}>
                  <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span data-private className="block truncate text-sm font-medium">
                      {[need.job.company, need.job.role].filter(Boolean).join(" · ")}
                    </span>
                    <span data-private className="block truncate text-xs text-muted-foreground">
                      {needText(need, now)}
                    </span>
                  </span>
                </button>
                {NEED_DONE[need.kind] ? (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDone(need)} aria-label={`${NEED_DONE[need.kind]}: ${need.job.company}`}>
                    {NEED_DONE[need.kind]}
                  </Button>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => onOpen(need)} aria-label={`${need.kind === "call" ? "Prepare" : "Add notes"}: ${need.job.company}`}>
                    {need.kind === "call" ? "Prepare" : "Add notes"}
                  </Button>
                )}
              </li>
            );
          })}
        />
      )}
    </section>
  );
}
