import { useMemo } from "react";
import { MoonStar } from "lucide-react";
import { CardLine } from "@/components/cards/CardFrame";
import { bodyPx } from "@/components/cards/cardRows";
import type { ChartData, ChartStyle } from "@/components/charts/data";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { useTrades } from "@/hooks/useTrades";
import { useIsInstalled } from "@/lib/settings/installedModules";
import { mailWasConnected } from "@/lib/mail/mail";
import { correlate, pairDays, type Correlation } from "@/lib/orbit/moodCorrelation";
import { dayOfInstant, formatClockTime, formatMinutes, formatMoney } from "@/lib/orbit/orbitReview";
import { usesSidecar } from "@/lib/native/platform";
import { estimateSlept, sleepStats, type Slept } from "@/lib/orbit/sleep";
import { buildLedger, inUsd, usdPerCad } from "@/lib/trades/tradeLedger";
import { toLocalDateStr } from "@/lib/utils";
import { dayLabel, ICE, itemsOf, MoreRows, Plot, rowsIn, STATS_PX } from "@/modules/orbit/bits";
import { usePcTimes } from "@/modules/orbit/sources";
import { useDayEntries } from "@/modules/orbit/useDayEntries";
import { OrbitFrame, reviewCard, type ReviewCardProps } from "@/modules/orbit/view";

const LINK_PX = 47;
const GAP_PX = 12;
const NOTE_PX = 17;

const driftText = (minutes: number | null) => {
  if (minutes === null) return "not enough nights";
  if (Math.abs(minutes) < 10) return "steady";
  return `${formatMinutes(Math.abs(minutes))} ${minutes > 0 ? "later" : "earlier"}`;
};

function Link({ title, c, format, hidden }: { title: string; c: Correlation; format: (n: number) => string; hidden?: boolean }) {
  return (
    <li>
      <div className="flex items-baseline justify-between gap-3">
        <span className="shrink-0 text-xs">{title}</span>
        <GlassTip
          label={c.r === null ? "No correlation yet" : `${c.label}, r = ${c.r.toFixed(2)}`}
          hint={`${c.paired} ${c.paired === 1 ? "day" : "days"} with both`}
          tone="orbit"
        >
          <span className="orbit-stat orbit-stat-sm min-w-0 truncate" tabIndex={0}>
            {c.label}
          </span>
        </GlassTip>
      </div>
      {c.lowMood !== null && c.highMood !== null && (
        <GlassTip label={`${format(c.lowMood)} after short nights`} hint={`${format(c.highMood)} after long ones`} tone="orbit">
          <p tabIndex={0} data-private={hidden || undefined} className="truncate text-[11px] leading-4 text-muted-foreground tabular-nums">
            Short nights {format(c.lowMood)} · long {format(c.highMood)}
          </p>
        </GlassTip>
      )}
    </li>
  );
}

function Sleep({ w, h, settings, review }: ReviewCardProps) {
  const yearly = review.period.kind === "yearly";
  const times = usePcTimes(!yearly);
  const { entries, loading, failed } = useDayEntries(review, !yearly);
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
    const moods = new Map([...entries].flatMap(([day, e]) => (e.mood ? [[day, e.mood] as const] : [])));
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

  const data = useMemo<ChartData>(() => {
    const days = review.focusByDay.map((d) => d.day);
    return { kind: "time", keys: days, series: [{ id: "sleep", name: "Sleep", color: ICE, values: days.map((day) => (nights.has(day) ? Math.round(nights.get(day)!.hours * 60) : null)) }] };
  }, [review.focusByDay, nights]);

  const big = w * h > 1;
  const links = big && settings.links !== false;
  const wide = w > 1;
  const body = bodyPx(h);
  const chartPx = wide || !big ? Math.min(320, body - STATS_PX) : 108;
  const list = [...nights].reverse();
  const room = (wide ? body : body - STATS_PX - chartPx - GAP_PX) - (links ? LINK_PX * (result ? 3 : 2) + GAP_PX - 8 : 0) - GAP_PX - NOTE_PX;

  return (
    <OrbitFrame icon={MoonStar} loading={(loading && !failed) || times.isLoading}>
      {yearly ? (
        <p className="orbit-empty">Sleep shows on weekly and monthly reviews.</p>
      ) : !stats ? (
        <p className="orbit-empty">
          {times.isError
            ? "The PC times could not be read, and no sleep is set in Today."
            : "No nights yet. Luna reads them from PC use while its taskbar is on, or set them in Today."}
        </p>
      ) : (
        <div className={wide ? "grid grid-cols-2 gap-6" : "space-y-3"}>
          <div className="min-w-0">
            <div className="mb-3 flex gap-6">
              <div className="shrink-0">
                <div className="orbit-stat">{stats.hours} h</div>
                <div className="orbit-stat-label">
                  average of {stats.nights} {stats.nights === 1 ? "night" : "nights"}
                </div>
              </div>
              <GlassTip
                label={`Average bedtime ${formatClockTime(stats.bedtime)}`}
                hint={stats.drift === null ? "Drift shows from four nights" : "The later half of the nights against the earlier half"}
                tone="orbit"
              >
                <div tabIndex={0} className="min-w-0">
                  <div className="orbit-stat orbit-stat-mauve truncate">{formatClockTime(stats.bedtime)}</div>
                  <div className="orbit-stat-label truncate">bedtime, {driftText(stats.drift)}</div>
                </div>
              </GlassTip>
            </div>
            <Plot data={data} style={settings.style as ChartStyle} height={chartPx} title="Sleep per night" format={formatMinutes} />
          </div>
          {big && (
            <div className="min-w-0 space-y-3">
              {links && (
                <ul className="space-y-2">
                  <Link title="Mood" c={mood} format={(n) => `${n.toFixed(1)} of 10`} />
                  {result && <Link title="Trading result" c={result} format={(n) => `${formatMoney(n)} USD`} hidden />}
                  <Link title="Focus" c={focus} format={formatMinutes} />
                </ul>
              )}
              <MoreRows
                label="Nights"
                className=""
                items={list}
                cap={rowsIn(list.length, room, itemsOf(settings))}
                row={([day, slept]) => (
                  <CardLine key={day} end={`${slept.from} to ${slept.to} · ${slept.hours} h`}>
                    {dayLabel(day)}
                  </CardLine>
                )}
              />
              <p className="truncate text-[11px] text-muted-foreground">From PC use, unless set in Today.</p>
            </div>
          )}
        </div>
      )}
    </OrbitFrame>
  );
}

export const SleepCard = reviewCard(Sleep, { icon: MoonStar });
export default SleepCard;
