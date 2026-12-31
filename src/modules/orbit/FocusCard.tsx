import { useMemo } from "react";
import { Flame } from "lucide-react";
import { bodyPx, LINE_PX } from "@/components/cards/cardRows";
import type { ChartData, ChartStyle } from "@/components/charts/data";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { formatMinutes, type FocusSlice } from "@/lib/orbitReview";
import { ICE, itemsOf, MoreRows, Plot, rowsIn, Stat, STATS_PX } from "@/modules/orbit/bits";
import { OrbitFrame, reviewCard, type ReviewCardProps } from "@/modules/orbit/view";

const SLICE_COLORS = [
  ICE,
  "hsl(var(--orbit-mauve))",
  "hsl(var(--orbit-ice))",
  "hsl(var(--orbit-rust))",
  "hsl(var(--orbit-slate))",
  "hsl(255 60% 78%)",
  "hsl(172 55% 62%)",
  "hsl(36 80% 68%)",
];
const MEMBERS_SHOWN = 8;
const PIE_PX = 112;

const sliceColor = (slice: FocusSlice, i: number) =>
  slice.kind === "none" ? "hsl(var(--muted-foreground) / 0.35)" : slice.kind === "other" ? "hsl(var(--orbit-slate) / 0.55)" : SLICE_COLORS[i % SLICE_COLORS.length];

const detail = (s: FocusSlice) => `${s.share > 0 && s.share < 0.01 ? "<1" : Math.round(s.share * 100)}% of focus, ${s.sessions} session${s.sessions === 1 ? "" : "s"}`;

function Members({ slice }: { slice: FocusSlice }) {
  if (!slice.members) return null;
  const more = slice.members.length - MEMBERS_SHOWN;
  return (
    <span className="orbit-pie-tip-members">
      {slice.members.slice(0, MEMBERS_SHOWN).map((m) => (
        <span key={m.label}>
          <span className="truncate">{m.label}</span>
          <span className="tabular-nums">{formatMinutes(m.minutes)}</span>
        </span>
      ))}
      {more > 0 && <span>+{more} more</span>}
    </span>
  );
}

function Split({ slices, style, room, max }: { slices: FocusSlice[]; style: ChartStyle; room: number; max: number }) {
  const data = useMemo<ChartData>(
    () => ({ kind: "category", keys: slices.map((s) => s.label), series: [{ id: "focus", name: "Focus", color: ICE, values: slices.map((s) => s.minutes) }], colors: slices.map(sliceColor) }),
    [slices],
  );
  const list = (
    <MoreRows
      label="Focus by task"
      className="orbit-pie-legend min-w-0"
      items={slices}
      cap={rowsIn(slices.length, room, max)}
      row={(slice, i) => (
        <GlassTip key={slice.key} label={slice.label} hint={detail(slice)} detail={slice.members && <Members slice={slice} />} tone="orbit">
          <li tabIndex={0}>
            <span className="orbit-pie-swatch" style={{ background: sliceColor(slice, i) }} />
            <span data-private className={`min-w-0 flex-1 truncate ${slice.kind === "none" ? "italic text-muted-foreground" : ""}`}>
              {slice.label}
            </span>
            <span className="tabular-nums text-muted-foreground">{formatMinutes(slice.minutes)}</span>
          </li>
        </GlassTip>
      )}
    />
  );
  if (style !== "radial") return <Plot data={data} style={style} height={Math.min(room, Math.max(2, slices.length) * LINE_PX)} title="Focus by task" format={formatMinutes} />;
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-4">
      <Plot data={data} style="radial" height={PIE_PX} title="Focus by task" format={formatMinutes} />
      {list}
    </div>
  );
}

function Focus({ w, h, settings, review }: ReviewCardProps) {
  const yearly = review.period.kind === "yearly";
  const data = useMemo<ChartData>(() => {
    const points = yearly ? review.focusByMonth.map((m) => [m.month, m.minutes] as const) : review.focusByDay.map((d) => [d.day, d.minutes] as const);
    return { kind: "time", keys: points.map(([key]) => key), series: [{ id: "focus", name: "Focus", color: ICE, values: points.map(([, minutes]) => minutes) }] };
  }, [yearly, review.focusByMonth, review.focusByDay]);
  const split = w * h > 1 && settings.split !== false && review.focusByTask.length > 0;
  const wide = w > 1;
  const body = bodyPx(h);
  const chartPx = split && !wide ? Math.round((body - STATS_PX) * 0.38) : Math.min(320, body - STATS_PX);
  return (
    <OrbitFrame icon={Flame}>
      <div className={split && wide ? "grid grid-cols-2 gap-6" : "space-y-4"}>
        <div className="min-w-0">
          <div className="mb-3 flex gap-x-6 overflow-hidden">
            <Stat value={formatMinutes(review.stats.focusMinutes)} label="total" />
            <Stat value={formatMinutes(review.focusPerDay)} label="per day" tone="mauve" />
            {review.period.kind !== "weekly" && <Stat value={formatMinutes(review.focusPerWeek)} label="per week" tone="mauve" />}
            {yearly && <Stat value={formatMinutes(review.focusPerMonth)} label="per month" tone="mauve" />}
          </div>
          <Plot data={data} style={settings.style as ChartStyle} height={chartPx} title={yearly ? "Focus per month" : "Focus per day"} format={formatMinutes} />
        </div>
        {split && <Split slices={review.focusByTask} style={settings.splitStyle as ChartStyle} room={wide ? body : body - STATS_PX - chartPx - 16} max={itemsOf(settings)} />}
      </div>
    </OrbitFrame>
  );
}

export const FocusCard = reviewCard(Focus, { icon: Flame, history: true });
export default FocusCard;
