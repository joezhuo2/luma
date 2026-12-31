import { useMemo } from "react";
import { Orbit, Smile } from "lucide-react";
import { useCard } from "@/components/cards/card";
import type { ChartData } from "@/components/charts/data";
import { GlassTip } from "@/components/ui/glass-tooltip";
import type { TodayEntry } from "@/lib/dailyNote";
import { correlate, pairDays, type Correlation } from "@/lib/moodCorrelation";
import { orbitStore, useOrbitStore } from "@/lib/orbitStore";
import { toLocalDateStr } from "@/lib/utils";
import { dayLabel, ICE, Plot } from "@/modules/orbit/bits";
import { moodColor, moodName } from "@/modules/orbit/moodScale";
import { useDayEntries } from "@/modules/orbit/useDayEntries";
import { OrbitFrame, reviewCard, useOrbitPage, type ReviewCardProps } from "@/modules/orbit/view";

function MoodGrid({ days, entries, wide, aligned }: { days: string[]; entries: Map<string, TodayEntry>; wide: boolean; aligned: boolean }) {
  const { moodLabels } = useOrbitStore();
  if (!days.length) return null;
  const pad = !aligned ? 0 : (new Date(`${days[0]}T12:00:00`).getDay() + 6) % 7;
  return (
    <div className={wide ? "orbit-habit-grid-week" : "orbit-habit-grid-month"}>
      <ol className="orbit-habit-grid" aria-label="Mood by day">
        {Array.from({ length: pad }, (_, i) => (
          <li key={`pad-${i}`} className="orbit-habit-cell orbit-habit-cell-pad" aria-hidden="true" />
        ))}
        {days.map((day) => {
          const entry = entries.get(day);
          const mood = entry?.mood;
          const tags = entry?.moodTags?.join(", ");
          const label = `${dayLabel(day)}${mood ? ` · ${mood}/10 ${moodName(mood, moodLabels)}` : ""}`;
          return (
            <GlassTip key={day} label={label} hint={mood ? tags : "No mood logged"} detail={entry?.moodNote} tone="orbit">
              <li
                tabIndex={0}
                aria-label={[label, tags, entry?.moodNote].filter(Boolean).join(": ")}
                className={`orbit-habit-cell ${mood && mood > 3 ? "orbit-habit-cell-bright" : ""}`}
                style={mood ? { background: moodColor(mood) } : undefined}
              >
                {Number(day.slice(8))}
              </li>
            </GlassTip>
          );
        })}
      </ol>
    </div>
  );
}

const outOfTen = (n: number) => n.toFixed(1);
const FEWER_COLORS = ["hsl(var(--primary) / 0.55)", ICE];

function Split({ title, c, low, high }: { title: string; c: Correlation; low: string; high: string }) {
  const data = useMemo<ChartData>(
    () => ({ kind: "category", keys: [low, high], series: [{ id: "mood", name: "Average mood", color: ICE, values: [c.lowMood, c.highMood] }], colors: FEWER_COLORS }),
    [low, high, c.lowMood, c.highMood],
  );
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs">{title}</span>
        <GlassTip label={c.r === null ? "No correlation yet" : `r = ${c.r.toFixed(2)}`} hint={`${c.paired} days with a mood`} tone="orbit">
          <span className="orbit-stat orbit-stat-sm" tabIndex={0}>
            {c.label}
          </span>
        </GlassTip>
      </div>
      {c.lowMood !== null && c.highMood !== null && <Plot data={data} style="bars" height={40} title="Average mood" format={outOfTen} />}
    </div>
  );
}

function Mood({ w, h, settings, review }: ReviewCardProps) {
  const { entries: days, loading, failed } = useDayEntries(review);
  const page = useOrbitPage();
  const { onOpen } = useCard();
  const seeYear =
    page?.onYear ??
    (() => {
      orbitStore.setView("yearly");
      onOpen?.();
    });

  const result = useMemo(() => {
    const moods = new Map<string, number>();
    const entries = new Map<string, TodayEntry>();
    const tagCounts = new Map<string, number>();
    for (const [day, entry] of days) {
      if (!entry.mood) continue;
      moods.set(day, entry.mood);
      entries.set(day, entry);
      for (const tag of entry.moodTags ?? []) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
    const topTags = [...tagCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 4);
    const habits = correlate(pairDays(moods, review.habitsByDay.map((d) => ({ day: d.day, value: d.done }))));
    const focus = correlate(pairDays(moods, review.focusByDay.map((d) => ({ day: d.day, value: d.minutes }))));
    const average = moods.size ? [...moods.values()].reduce((a, b) => a + b, 0) / moods.size : null;
    return { habits, focus, entries, topTags, average, count: moods.size };
  }, [days, review.habitsByDay, review.focusByDay]);

  const all = review.focusByDay.map((d) => d.day);
  const short = h === 1 && all.length > 7;
  const today = toLocalDateStr();
  const past = all.filter((d) => d <= today);
  const shown = short ? (past.length >= 7 ? past.slice(-7) : all.slice(0, 7)) : all;
  const compared = w * h > 1 && [
    settings.habits !== false && <Split key="habits" title="Mood vs habits done" c={result.habits} low="Fewer habits" high="More habits" />,
    settings.focus !== false && <Split key="focus" title="Mood vs focus time" c={result.focus} low="Less focus" high="More focus" />,
  ].filter(Boolean);

  return (
    <OrbitFrame
      icon={Smile}
      loading={loading && !failed}
      actions={
        <button type="button" className="orbit-chip inline-flex items-center gap-1.5" onClick={seeYear}>
          <Orbit className="w-3 h-3" aria-hidden="true" />
          See the year
        </button>
      }
    >
      {failed ? (
        <p className="orbit-empty">Your notes could not be read. Connect a vault in Settings to see your moods.</p>
      ) : (
        <div className={w > 1 && compared && compared.length ? "grid grid-cols-2 gap-6" : "space-y-4"}>
          <div className="min-w-0 space-y-4">
            {h === 1 && result.average !== null && (
              <p className="flex items-baseline gap-2">
                <span className="orbit-stat">{result.average.toFixed(1)}</span>
                <span className="orbit-stat-label">
                  average of {result.count} {result.count === 1 ? "day" : "days"}
                </span>
              </p>
            )}
            <MoodGrid days={shown} entries={result.entries} wide={shown.length <= 7} aligned={!short} />
            {settings.tags !== false && result.topTags.length > 0 && (
              <p className="text-xs text-muted-foreground">Most tagged: {result.topTags.map(([tag, n]) => `${tag} ×${n}`).join(" · ")}</p>
            )}
          </div>
          {compared && compared.length > 0 && (
            <div className="min-w-0 space-y-4">
              {compared}
              {result.habits.r === null && result.focus.r === null && (
                <p className="orbit-empty">Log a mood in Today on at least 5 days to see how it moves with habits and focus.</p>
              )}
            </div>
          )}
        </div>
      )}
    </OrbitFrame>
  );
}

export const MoodCard = reviewCard(Mood, { icon: Smile });
export default MoodCard;
