import { useState, type ReactNode } from "react";
import { ChartFrame, ChartPlot } from "@/components/charts/Chart";
import { resolveStyle, type ChartData, type ChartStyle } from "@/components/charts/data";
import { fitRows } from "@/components/cards/cardRows";
import type { CardValues } from "@/lib/cards/cardLayout";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { MAIN } from "@/lib/settings/palette";

export const ICE = MAIN;
export const MAUVE = "hsl(var(--orbit-mauve))";
export const SLATE = "hsl(var(--orbit-slate))";

export const STATS_PX = 64;

export const dayLabel = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export const longDate = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });

export const itemsOf = (settings: CardValues) => (typeof settings.items === "number" ? settings.items : 20);

export const rowsIn = (total: number, room: number, max: number, rowPx?: number) => Math.max(1, fitRows(total, room, { max, rowPx }).shown);

export function Stat({ value, label, tone }: { value: string; label: string; tone?: "mauve" }) {
  return (
    <div className="min-w-0">
      <div className={`orbit-stat ${tone === "mauve" ? "orbit-stat-mauve" : ""}`}>{value}</div>
      <div className="orbit-stat-label">{label}</div>
    </div>
  );
}

export function MoreRows<T>({ items, cap, row, className = "orbit-names", label }: { items: readonly T[]; cap: number; row: (item: T, i: number) => ReactNode; className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const hidden = items.length - cap;
  return (
    <ul className={className} aria-label={label}>
      {(open ? items : items.slice(0, cap)).map(row)}
      {hidden > 0 && (
        <li>
          <button type="button" className="orbit-more" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? "Show less" : `+${hidden} more`}
          </button>
        </li>
      )}
    </ul>
  );
}

export function NameList({ names, empty, cap, onOpen }: { names: string[]; empty: string; cap: number; onOpen?: (index: number) => void }) {
  if (!names.length) return <p className="orbit-empty">{empty}</p>;
  return (
    <MoreRows
      items={names}
      cap={cap}
      row={(name, i) => (
        <GlassTip key={`${name}-${i}`} label={name} tone="orbit">
          <li className="truncate">
            {onOpen ? (
              <button type="button" onClick={() => onOpen(i)} className="block w-full truncate rounded-sm text-left transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60 active:opacity-80">
                {name}
              </button>
            ) : (
              name
            )}
          </li>
        </GlassTip>
      )}
    />
  );
}

export function Plot({ data, style, height, title, format }: { data: ChartData; style: ChartStyle; height: number; title: string; format: (value: number) => string }) {
  const label = `${title}: ${data.series.map((s) => data.keys.flatMap((k, i) => (s.values[i] === null ? [] : [`${k} ${format(s.values[i]!)}`])).join(", ")).join("; ")}`;
  return (
    <ChartFrame height={height}>
      {(width, animate) => <ChartPlot data={data} style={resolveStyle(data, style)} width={width} height={height} animate={animate} label={label} format={format} />}
    </ChartFrame>
  );
}
