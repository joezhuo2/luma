import { useMemo } from "react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { LazyList } from "@/components/ui/lazy-list";
import { Markdown } from "@/components/Markdown";
import { useAssistantAi } from "@/lib/settings/assistantSettings";
import { formatDay } from "@/lib/mail/mail";
import { AssistantHint } from "@/modules/jobs/shared";
import { PROSE } from "@/modules/jobs/ui";
import { firstLine, PLATFORM_LABEL, type Post } from "./model";
import { median, MIN_RATED, numbers, type Group, type Rated } from "./lessons";
import type { CardSize } from "@/lib/cards/cardLayout";
import { PanelBody, ShortNote } from "./RoutineCards";

const DIGITS = new Intl.NumberFormat("en-US");

export function Table({ title, rows, unit = "Posts" }: { title: string; rows: Group[]; unit?: string }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs text-muted-foreground">
          <th scope="col" className="py-1.5 pr-3 font-medium">
            {title}
          </th>
          <th scope="col" className="py-1.5 pr-3 text-right font-medium">
            {unit}
          </th>
          <th scope="col" className="py-1.5 text-right font-medium">
            Median views
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((g) => (
          <tr key={g.label} className="border-t border-border/40">
            <td className="py-1.5 pr-3">{g.label}</td>
            <td className="py-1.5 pr-3 text-right tabular-nums text-muted-foreground">{g.count}</td>
            <td className="py-1.5 text-right font-medium tabular-nums">{DIGITS.format(Math.round(g.median))}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Ranked({ title, rows }: { title: string; rows: Rated[] }) {
  if (!rows.length) return null;
  return (
    <div className="min-w-0 space-y-1">
      <h3 className="text-xs text-muted-foreground">{title}</h3>
      <ul className="space-y-1">
        {rows.map((p) => (
          <li key={p.path} className="flex items-baseline gap-3 text-sm">
            <span className="w-14 shrink-0 text-right font-medium tabular-nums">{DIGITS.format(p.views)}</span>
            <span className="min-w-0 truncate" title={firstLine(p.text, 200)}>
              {firstLine(p.text, 120)} <span className="text-xs text-muted-foreground">{PLATFORM_LABEL[p.platform]}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Results({ posts, tables = true }: { posts: Post[]; tables?: boolean }) {
  const n = useMemo(() => numbers(posts), [posts]);
  if (!n.rated.length) return <p className="text-sm text-muted-foreground">No results yet. Add views to a post and the numbers show here.</p>;
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Median <AnimatedNumber className="font-medium text-foreground" value={Math.round(median(n.rated.map((p) => p.views)))} /> views over {n.rated.length} {n.rated.length === 1 ? "post" : "posts"}
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <Ranked title="Best" rows={n.best} />
        <Ranked title="Worst" rows={n.worst} />
      </div>
      {tables && (
        <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
          <Table title="Opens with" rows={n.openings} />
          <Table title="Length" rows={n.lengths} />
        </div>
      )}
    </div>
  );
}

export function Lessons({ rules, learned, updated, rated, busy, error, onOpen, need = MIN_RATED, unit = "post", size }: { size?: CardSize; need?: number; unit?: string; rules: string[]; learned: string; updated: string; rated: number; busy: boolean; error: string | null; onOpen: () => void }) {
  const ai = useAssistantAi("signal");
  if (size?.h === 1 && !error && (learned || rules.length)) return <ShortNote {...size} detail={busy ? `Learning from your ${unit}s...` : updated && `Updated ${formatDay(updated)}`} text={[learned, ...rules].filter(Boolean).join("\n")} />;
  return (
    <PanelBody
      detail={busy ? `Learning from your ${unit}s...` : updated ? `Updated ${formatDay(updated)}. Every new draft reads this.` : "Written by itself from your results, drops and rewrites"}
      open={updated || rules.length > 0 ? "Open the lessons note" : undefined}
      onOpen={onOpen}
    >
      {error && (
        <p role="alert" className="text-xs text-amber-400">
          Could not refresh the lessons: {error}
        </p>
      )}
      {rules.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-xs text-muted-foreground">Your rules</h3>
          <LazyList className="list-disc pl-5 text-sm" rows={rules.map((r) => <li key={r} className="break-words">{r}</li>)} />
        </div>
      )}
      {learned ? (
        <div className={PROSE}>
          <Markdown>{learned}</Markdown>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {rated < need ? `Add views to ${need - rated} more ${need - rated === 1 ? unit : `${unit}s`} and patterns start to show.` : updated ? "The numbers are in the lessons note." : "The first lessons are written in under a minute."}
        </p>
      )}
      {!ai && <AssistantHint what="An AI can turn the numbers into advice." />}
    </PanelBody>
  );
}
