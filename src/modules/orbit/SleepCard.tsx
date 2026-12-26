import { useMemo } from "react";
import { MoonStar } from "lucide-react";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { useTrades } from "@/hooks/useTrades";
import { useIsInstalled } from "@/lib/installedModules";
import { mailWasConnected } from "@/lib/mail";
import { correlate, moodScore, pairDays, type Correlation } from "@/lib/moodCorrelation";
import { dayOfInstant, formatClockTime, formatMinutes, formatMoney, type Review } from "@/lib/orbitReview";
import { usesSidecar } from "@/lib/platform";
import { estimateSlept, formatSlept, sleepStats, type Slept } from "@/lib/sleep";
import { buildLedger, inUsd, usdPerCad } from "@/lib/tradeLedger";
import { toLocalDateStr } from "@/lib/utils";
import { Bars } from "@/modules/orbit/OrbitCharts";
import { usePcTimes } from "@/modules/orbit/sources";
import { useDayEntries } from "@/modules/orbit/useDayEntries";

const WEEKDAY_INITIAL = ["S", "M", "T", "W", "T", "F", "S"];
const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

const driftText = (minutes: number | null) => {
  if (minutes === null) return "not enough nights";
  if (Math.abs(minutes) < 10) return "steady";
  return `${formatMinutes(Math.abs(minutes))} ${minutes > 0 ? "later" : "earlier"}`;
};

function Link({ title, c, format, hidden }: { title: string; c: Correlation; format: (n: number) => string; hidden?: boolean }) {
  return (
    <li className="flex items-baseline justify-between gap-3">
      <span className="min-w-0">
        <span className="block text-xs">{title}</span>
        {c.lowMood !== null && c.highMood !== null && (
          <span data-private={hidden || undefined} className="block text-[11px] text-muted-foreground tabular-nums">
            {format(c.lowMood)} after short nights · {format(c.highMood)} after long ones
          </span>
        )}
      </span>
      <GlassTip label={c.r === null ? "No correlation yet" : `r = ${c.r.toFixed(2)}`} hint={`${c.paired} ${c.paired === 1 ? "day" : "days"} with both`} tone="orbit">
        <span className="orbit-stat orbit-stat-sm shrink-0" tabIndex={0}>
          {c.label}
        </span>
      </GlassTip>
    </li>
  );
}

export function SleepCard({ review }: { review: Review }) {
  const yearly = review.period.kind === "yearly";
  const times = usePcTimes(!yearly);
  const { entries, loading, failed } = useDayEntries(review);
  const trading = useIsInstalled("trades");
  const trades = useTrades(trading && !yearly && (!usesSidecar() || mailWasConnected())).data;

  const { nights, stats, mood, focus, result } = useMemo(() => {
    const today = toLocalDateStr();
    const nights = new Map<string, Slept>();
    for (const { day } of review.focusByDay) {
      const slept = day <= today ? (entries.get(day)?.slept ?? estimateSlept(times.data, day)) : null;
      if (slept) nights.set(day, slept);
    }
    const hours = [...nights].map(([day, s]) => ({ day, value: s.hours }));
    const moods = new Map([...entries].flatMap(([day, e]) => (e.mood ? [[day, moodScore(e.mood)] as const] : [])));
    const minutes = new Map(review.focusByDay.map((d) => [d.day, d.minutes]));
    const pnl = new Map<string, number>();
    if (trades) {
      const closed = buildLedger(trades.events, today).positions.filter((p) => p.closedAt && p.status !== "open" && !p.incomplete);
      for (const p of inUsd(closed, usdPerCad(trades.fx))) {
        const day = dayOfInstant(p.closedAt!);
        pnl.set(day, (pnl.get(day) ?? 0) + p.realizedPnl);
      }
    }
    return {
      nights,
      stats: sleepStats([...nights].map(([day, slept]) => ({ day, slept }))),
      mood: correlate(pairDays(moods, hours)),
      focus: correlate(pairDays(minutes, hours)),
      result: trades ? correlate(pairDays(pnl, hours)) : null,
    };
  }, [review.focusByDay, entries, times.data, trades]);

  if (yearly) return null;
  const monthly = review.period.kind === "monthly";

  return (
    <section className="orbit-card" aria-labelledby="orbit-sleep">
      <h2 className="orbit-card-title mb-3">
        <MoonStar className="w-3.5 h-3.5" aria-hidden="true" />
        <span id="orbit-sleep">Sleep and energy</span>
      </h2>
      {(loading && !failed) || times.isLoading ? (
        <div role="status" aria-busy="true" aria-label="Loading sleep">
          <div className="orbit-skeleton-bar w-16 h-7 mb-3" />
          <div className="orbit-skeleton-bar w-full h-16" />
        </div>
      ) : !stats ? (
        <p className="orbit-empty">
          {times.isError
            ? "The PC times could not be read, and no sleep is set in Today."
            : "No nights yet. Luma reads them from PC use while its taskbar is on, or set them in Today."}
        </p>
      ) : (
        <>
          <div className="flex gap-6 mb-3 flex-wrap">
            <div>
              <div className="orbit-stat">{stats.hours} h</div>
              <div className="orbit-stat-label">average of {stats.nights} {stats.nights === 1 ? "night" : "nights"}</div>
            </div>
            <GlassTip
              label={`Average bedtime ${formatClockTime(stats.bedtime)}`}
              hint={stats.drift === null ? "Drift shows from four nights" : "The later half of the nights against the earlier half"}
              tone="orbit"
            >
              <div tabIndex={0}>
                <div className="orbit-stat orbit-stat-mauve">{formatClockTime(stats.bedtime)}</div>
                <div className="orbit-stat-label">bedtime, {driftText(stats.drift)}</div>
              </div>
            </GlassTip>
          </div>
          <Bars
            bars={review.focusByDay.map(({ day }) => {
              const date = new Date(`${day}T12:00:00`);
              const slept = nights.get(day);
              const tick = !monthly ? WEEKDAY_INITIAL[date.getDay()] : date.getDate() === 1 || date.getDay() === 1 ? String(date.getDate()) : null;
              return { key: day, label: slept ? `${dayLabel(day)}, ${formatSlept(slept)}` : dayLabel(day), tick, minutes: Math.round((slept?.hours ?? 0) * 60) };
            })}
            gap={monthly ? 2 : 6}
            ariaLabel="Sleep per night"
            format={(n) => (n ? formatMinutes(n) : "Not known")}
          />
          <ul className="mt-3 space-y-2">
            <Link title="Sleep and mood" c={mood} format={(n) => `${n.toFixed(1)} of 5`} />
            {result && <Link title="Sleep and trading result" c={result} format={(n) => `${formatMoney(n)} USD`} hidden />}
            <Link title="Sleep and focus" c={focus} format={formatMinutes} />
          </ul>
          <p className="text-[11px] text-muted-foreground mt-3">Estimated from when you stop and start using the PC, unless you set the times.</p>
        </>
      )}
    </section>
  );
}
