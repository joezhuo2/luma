import { useMemo } from "react";
import { Orbit, Smile } from "lucide-react";
import { GlassTip } from "@/components/ui/glass-tooltip";
import type { TodayEntry } from "@/lib/dailyNote";
import { correlate, pairDays, type Correlation } from "@/lib/moodCorrelation";
import { type Review } from "@/lib/orbitReview";
import { useOrbitStore } from "@/lib/orbitStore";
import { moodColor, moodName } from "@/modules/orbit/moodScale";
import { useDayEntries } from "@/modules/orbit/useDayEntries";

const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

/** The period's days, Monday first, each in the colour of its mood (1 to 10). */
function MoodGrid({ days, entries, wide }: { days: string[]; entries: Map<string, TodayEntry>; wide: boolean }) {
  const { moodLabels } = useOrbitStore();
  if (!days.length) return null;
  const pad = (new Date(`${days[0]}T12:00:00`).getDay() + 6) % 7;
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

function Split({ title, c, low, high }: { title: string; c: Correlation; low: string; high: string }) {
  const rows = [
    { label: low, mood: c.lowMood },
    { label: high, mood: c.highMood },
  ];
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
      {c.lowMood !== null && c.highMood !== null && (
        <svg
          viewBox="0 0 280 40"
          className="orbit-chart graph-glide w-full h-auto"
          role="img"
          aria-label={`Average mood: ${rows.map((r) => `${r.label} ${(r.mood ?? 0).toFixed(1)} of 10`).join(", ")}`}
        >
          {rows.map((r, i) => (
            <g key={r.label}>
              <rect x={0} y={i * 20} width={280} height={14} rx={3} className="orbit-chart-track" />
              <rect x={0} y={i * 20} width={((r.mood ?? 0) / 10) * 280} height={14} rx={3} fill="hsl(var(--orbit-ice))" fillOpacity={i ? 0.95 : 0.55} />
              <text x={6} y={i * 20 + 10.5} className="orbit-chart-label">
                {r.label} · {(r.mood ?? 0).toFixed(1)}
              </text>
            </g>
          ))}
        </svg>
      )}
    </div>
  );
}

export function MoodCard({ review, onYear }: { review: Review; onYear: () => void }) {
  const { entries: days, loading, failed } = useDayEntries(review);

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
    return { habits, focus, entries, topTags };
  }, [days, review.habitsByDay, review.focusByDay]);

  if (failed) return null;

  return (
    <section className="orbit-card" aria-labelledby="orbit-mood">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="orbit-card-title">
          <Smile className="w-3.5 h-3.5" aria-hidden="true" />
          <span id="orbit-mood">Mood</span>
        </h2>
        <button type="button" className="orbit-chip inline-flex items-center gap-1.5" onClick={onYear}>
          <Orbit className="w-3 h-3" aria-hidden="true" />
          See the year
        </button>
      </div>
      {loading ? (
        <div className="space-y-4" role="status" aria-busy="true" aria-label="Reading daily notes">
          {[0, 1].map((i) => (
            <div key={i} aria-hidden="true">
              <div className="orbit-skeleton-bar w-32 mb-2" />
              <div className="orbit-skeleton-bar w-full h-8" />
            </div>
          ))}
          <span className="sr-only">Reading daily notes…</span>
        </div>
      ) : (
        <div className="space-y-4">
          <MoodGrid days={review.focusByDay.map((d) => d.day)} entries={result.entries} wide={review.period.kind === "weekly"} />
          {result.topTags.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Most tagged: {result.topTags.map(([tag, n]) => `${tag} ×${n}`).join(" · ")}
            </p>
          )}
          <Split title="Mood vs habits done" c={result.habits} low="Fewer habits" high="More habits" />
          <Split title="Mood vs focus time" c={result.focus} low="Less focus" high="More focus" />
          {result.habits.r === null && result.focus.r === null && (
            <p className="orbit-empty">Log a mood in Today on at least 5 days to see how it moves with habits and focus.</p>
          )}
        </div>
      )}
    </section>
  );
}
