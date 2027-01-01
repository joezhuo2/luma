import { useEffect, useMemo, useRef, useState } from "react";
import { Orbit } from "lucide-react";
import { CardLine } from "@/components/cards/CardFrame";
import { bodyPx } from "@/components/cards/cardRows";
import { MOOD_MAX } from "@/lib/notes/dailyNote";
import type { Review } from "@/lib/orbit/orbitReview";
import { useOrbitStore } from "@/lib/orbit/orbitStore";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { MOOD_COLORS, moodColor, moodName } from "@/modules/orbit/moodScale";
import { useDayEntries } from "@/modules/orbit/useDayEntries";
import { OrbitFrame, reviewCard, useOrbitPage, type ReviewCardProps } from "@/modules/orbit/view";
import { RING, RING_LABEL, monthAngle, ringPoint, yearRing } from "@/modules/orbit/yearRing";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const STEPS: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 };

const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export function MoodYear({ review, showOnMount, h = 3, months = false }: { review: Review; showOnMount: boolean; h?: number; months?: boolean }) {
  const { entries, loading, failed } = useDayEntries(review);
  const { moodLabels } = useOrbitStore();
  const [picked, setPicked] = useState<string | null>(null);
  const year = review.period.key;
  const today = toLocalDateStr();

  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (showOnMount) card.current?.closest("[data-card]")?.scrollIntoView({ block: "start" });
  }, [showOnMount]);

  const ring = useMemo(() => yearRing(year), [year]);
  const dots = useMemo(
    () =>
      ring.map(({ day, x, y, r }) => {
        const mood = entries.get(day)?.mood;
        return (
          <circle
            key={day}
            data-day={day}
            cx={x}
            cy={y}
            r={mood ? r : 2}
            fill={mood ? moodColor(mood) : undefined}
            className={mood ? undefined : day > today ? "orbit-year-ahead" : "orbit-year-none"}
          />
        );
      }),
    [ring, entries, today],
  );
  const moods = useMemo(() => [...entries.values()].flatMap((e) => e.mood ?? []), [entries]);
  const average = moods.length ? moods.reduce((a, b) => a + b, 0) / moods.length : null;

  const byMonth = useMemo(
    () =>
      months && !failed
        ? MONTHS.map((name, i) => {
            const inMonth = [...entries].flatMap(([day, e]) => (Number(day.slice(5, 7)) === i + 1 && e.mood ? [e.mood] : []));
            return { name, mood: inMonth.length ? inMonth.reduce((a, b) => a + b, 0) / inMonth.length : null };
          })
        : null,
    [months, failed, entries],
  );

  const entry = picked ? entries.get(picked) : undefined;
  const shown = picked ? entry?.mood : average;
  const at = (day: string | null) => ring.find((d) => d.day === day);
  const [here, now] = [at(picked), at(today)];

  const step = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return setPicked(null);
    if (!(e.key in STEPS)) return;
    e.preventDefault();
    const next = picked ? addDays(picked, STEPS[e.key]) : today.startsWith(year) ? today : review.period.start;
    if (next >= review.period.start && next <= review.period.end) setPicked(next);
  };

  return (
    <OrbitFrame
      icon={Orbit}
      actions={
        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums" role="img" aria-label="Colours run from 1, dark plum, to 10, moonlight">
          1
          {MOOD_COLORS.map((color) => (
            <span key={color} className="w-3 h-3 rounded-full" style={{ background: color }} />
          ))}
          {MOOD_MAX}
        </div>
      }
    >
      <div ref={card} className={byMonth ? "grid grid-cols-[minmax(0,1fr)_14rem] items-center gap-6" : undefined}>
      {failed ? (
        <p className="orbit-empty">Your notes could not be read. Connect a vault in Settings to see your moods.</p>
      ) : (
        <div
          className="orbit-year"
          style={{ maxWidth: `min(38rem, ${bodyPx(h)}px)` }}
          role="group"
          aria-label={`Moods of ${year}. Use the arrow keys to move between days.`}
          aria-busy={loading}
          tabIndex={0}
          onKeyDown={step}
          onBlur={() => setPicked(null)}
          onPointerMove={(e) => setPicked((e.target as Element).getAttribute("data-day"))}
          onPointerDown={(e) => setPicked((e.target as Element).getAttribute("data-day"))}
          onPointerLeave={() => setPicked(null)}
        >
          <svg viewBox={`0 0 ${RING} ${RING}`} className="block w-full h-full" aria-hidden="true">
            <circle
              cx={RING / 2}
              cy={RING / 2}
              r={150}
              className="orbit-year-moon"
              fill={shown ? moodColor(Math.max(1, Math.round(shown))) : "hsl(var(--orbit-slate))"}
              fillOpacity={0.14}
            />
            {MONTHS.map((name, i) => (
              <text key={name} {...ringPoint(RING_LABEL, monthAngle(i))} className="orbit-year-month">
                {name}
              </text>
            ))}
            {dots}
            {now && <circle cx={now.x} cy={now.y} r={now.r + 2.5} className="orbit-year-ring" strokeOpacity={0.55} />}
            {here && <circle cx={here.x} cy={here.y} r={here.r + 2.5} className="orbit-year-ring" />}
          </svg>
          <div className="orbit-year-middle" aria-live="polite">
            {loading ? (
              <>
                <div className="orbit-skeleton-bar w-16 h-8" aria-hidden="true" />
                <span className="sr-only">Reading daily notes</span>
              </>
            ) : picked ? (
              <>
                <span className="text-xs text-muted-foreground">{dayLabel(picked)}</span>
                {entry?.mood ? (
                  <>
                    <span className="orbit-stat">{entry.mood}</span>
                    <span className="text-xs">{moodName(entry.mood, moodLabels)}</span>
                    {!!entry.moodTags?.length && <span className="text-[11px] text-muted-foreground line-clamp-2">{entry.moodTags.join(", ")}</span>}
                    {entry.moodNote && <span className="text-[11px] line-clamp-3 break-words max-w-full">{entry.moodNote}</span>}
                  </>
                ) : (
                  <span className="text-xs">{picked > today ? "Still to come" : "No mood logged"}</span>
                )}
              </>
            ) : average ? (
              <>
                <span className="orbit-stat">{average.toFixed(1)}</span>
                <span className="orbit-stat-label">average of {moods.length} {moods.length === 1 ? "day" : "days"}</span>
              </>
            ) : (
              <span className="orbit-empty">No moods logged in {year}</span>
            )}
          </div>
        </div>
      )}
      {byMonth && (
        <ul aria-label={`Average mood by month of ${year}`}>
          {byMonth.map(({ name, mood }) => (
            <CardLine key={name} icon={<span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: mood ? moodColor(Math.max(1, Math.round(mood))) : "hsl(var(--orbit-ice) / 0.12)" }} aria-hidden />} end={mood ? mood.toFixed(1) : "No moods"}>
              {name}
            </CardLine>
          ))}
        </ul>
      )}
      </div>
    </OrbitFrame>
  );
}

function Year({ w, h, settings, review }: ReviewCardProps) {
  return <MoodYear review={review} showOnMount={!!useOrbitPage()?.toMoods} h={h} months={w === 3 && settings.months === true} />;
}

export const MoodYearCard = reviewCard(Year, { icon: Orbit, keyed: true, kind: "yearly" });
export default MoodYearCard;
