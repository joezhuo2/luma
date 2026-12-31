import { CalendarClock, Check, MessageSquareReply, Mic, Reply, type LucideIcon, ClipboardList, NotebookPen } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { LazyList } from "@/components/ui/lazy-list";
import { ROW } from "./ui";
import { needText, type Need, type NeedKind } from "./model";

const ICON: Record<NeedKind, LucideIcon> = { call: CalendarClock, debrief: Mic, reply: Reply, next: Check, follow: MessageSquareReply };
const NEED_DONE: Record<NeedKind, string> = { call: "", debrief: "", reply: "I replied", next: "Done", follow: "I followed up" };

export function NeedsYou({ needs, now, busy, onOpen, onDone }: { needs: Need[]; now: Date; busy: boolean; onOpen?: (need: Need) => void; onDone?: (need: Need) => void }) {
  if (!needs.length) return <p className="text-sm text-muted-foreground">Nothing is waiting on you.</p>;
  const Row = onOpen ? "button" : "div";
  return (
    <LazyList
      className="h-full"
      rows={needs.map((need) => {
        const Icon = ICON[need.kind];
        return (
          <li key={need.job.path} className="flex items-center gap-2">
            <Row type={onOpen ? "button" : undefined} onClick={onOpen && (() => onOpen(need))} className={`flex min-w-0 flex-1 items-center gap-3 ${onOpen ? ROW : "px-2 py-2"}`}>
              <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0 flex-1">
                <span data-private className="block truncate text-sm font-medium">
                  {[need.job.company, need.job.role].filter(Boolean).join(" · ")}
                </span>
                <span data-private className="block truncate text-xs text-muted-foreground">
                  {needText(need, now)}
                </span>
              </span>
            </Row>
            {!onOpen || !onDone ? null : NEED_DONE[need.kind] ? (
              <IconButton icon={Check} label={`${NEED_DONE[need.kind]}: ${need.job.company}`} variant="ghost" small disabled={busy} onClick={() => onDone(need)} />
            ) : (
              <IconButton
                icon={need.kind === "call" ? ClipboardList : NotebookPen}
                label={`${need.kind === "call" ? "Prepare" : "Add notes"}: ${need.job.company}`}
                variant="ghost"
                small
                onClick={() => onOpen(need)}
              />
            )}
          </li>
        );
      })}
    />
  );
}
