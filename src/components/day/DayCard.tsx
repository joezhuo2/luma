import { useEffect, useMemo, useRef } from "react";
import { CalendarRange, CheckCheck, Timer, type LucideIcon } from "lucide-react";
import { CardFrame } from "@/components/cards/CardFrame";
import type { CardProps } from "@/components/cards/card";
import { appUi } from "@/lib/app/appUi";
import { DAY_SECTIONS, isPast, nextRow, SECTION_LABEL, SECTION_PAGE, type DayRow } from "@/lib/calendar/dayTimeline";
import { KINDS } from "@/lib/items/items";
import { openItem } from "@/lib/items/openItem";
import { cn } from "@/lib/utils";
import { useClock, useDay } from "./useDay";

const ICONS: Record<DayRow["section"], LucideIcon> = {
  events: KINDS.event.icon,
  tasks: KINDS.task.icon,
  bills: KINDS.subscription.icon,
  trades: KINDS.trade.icon,
  posts: KINDS.post.icon,
  jobs: KINDS.job.icon,
  habits: CheckCheck,
  focus: Timer,
};

const FOCUS = "transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60 active:opacity-80";
const when = (r: DayRow) => (r.time ? (r.section === "events" && r.end ? `${r.time} to ${r.end}` : r.time) : "Any time");
const open = (r: DayRow) => (r.ref ? openItem(r.ref) : appUi.setGoTo(SECTION_PAGE[r.section]));

export default function DayCard({ w, h, settings }: CardProps) {
  const shown = useMemo(() => DAY_SECTIONS.filter((s) => settings[s] !== false), [settings]);
  const { rows, loading, failed } = useDay(shown);
  const clock = useClock(rows);
  const next = nextRow(rows, clock);
  const small = w * h === 1;
  const listed = settings.past === false ? rows.filter((r) => !isPast(r, clock)) : rows;
  const list = useRef<HTMLUListElement>(null);
  const nextKey = next?.key;
  const nextAt = listed.findIndex((r) => r.key === nextKey);

  useEffect(() => {
    const box = list.current?.parentElement;
    const row = nextKey && list.current?.querySelector<HTMLElement>("[data-next]");
    if (box && row) box.scrollTop = Math.max(0, row.offsetTop - row.offsetHeight);
  }, [nextKey, nextAt, loading]);

  const Icon = next && ICONS[next.section];
  return (
    <CardFrame icon={CalendarRange} loading={loading}>
      {failed.length > 0 && (!small || !next) && (
        <p role="alert" className="mb-2 text-xs text-destructive">
          Could not read: {failed.map((s) => SECTION_LABEL[s].toLowerCase()).join(", ")}.
        </p>
      )}
      {small ? (
        next && Icon ? (
          <button type="button" onClick={() => open(next)} className={cn("block w-full rounded-md text-left", FOCUS)}>
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden />
              {when(next)}
            </span>
            <span data-private className="mt-1 line-clamp-2 break-words text-lg font-semibold leading-6">
              {next.title}
            </span>
            {next.detail && (
              <span data-private className="mt-1 block truncate text-sm text-muted-foreground">
                {next.detail}
              </span>
            )}
          </button>
        ) : (
          <p className="text-sm text-muted-foreground">{rows.length ? "Nothing else today." : "Nothing today."}</p>
        )
      ) : listed.length ? (
        <ul ref={list} aria-label="Today in order" className="space-y-1">
          {listed.map((r) => {
            const RowIcon = ICONS[r.section];
            const past = isPast(r, clock);
            return (
              <li key={r.key} data-next={r.key === nextKey || undefined}>
                <button type="button" onClick={() => open(r)} aria-current={r.key === nextKey ? "time" : undefined} className={cn("flex h-7 w-full items-center gap-2 rounded-md text-left text-sm", past && "opacity-50", r.key === nextKey && "font-medium", FOCUS)}>
                  <span className="w-10 shrink-0 text-xs font-normal tabular-nums text-muted-foreground">{r.time || <span className="sr-only">Any time</span>}</span>
                  <RowIcon className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                  <span data-private className="min-w-0 flex-1 truncate">
                    {r.title}
                  </span>
                  <span data-private className="max-w-[40%] shrink-0 truncate text-xs font-normal tabular-nums text-muted-foreground">
                    {r.detail}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{rows.length ? "Nothing else today." : "Nothing today."}</p>
      )}
    </CardFrame>
  );
}
