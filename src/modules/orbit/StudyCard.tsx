import { useMemo } from "react";
import { GraduationCap } from "lucide-react";
import { bodyPx } from "@/components/cards/cardRows";
import type { ChartData, ChartStyle } from "@/components/charts/data";
import { formatMinutes } from "@/lib/orbit/orbitReview";
import { plural } from "@/lib/values";
import { ICE, itemsOf, MoreRows, Plot, rowsIn, Stat, STATS_PX } from "@/modules/orbit/bits";
import { useOrbitStudy } from "@/modules/orbit/useOrbitStudy";
import { OrbitFrame, reviewCard, type ReviewCardProps } from "@/modules/orbit/view";

const HEAD_PX = 32;
const count = (n: number) => plural(n, "review");

function Study({ w, h, settings, review }: ReviewCardProps) {
  const { stats, loading, hasCourses } = useOrbitStudy(review.period, true);
  const yearly = review.period.kind === "yearly";
  const data = useMemo<ChartData>(() => {
    const days = stats?.reviewsPerDay ?? [];
    return { kind: "time", keys: days.map((d) => d.day), series: [{ id: "reviews", name: "Reviews", color: ICE, values: days.map((d) => d.count) }] };
  }, [stats]);
  const topics = w * h > 1 && settings.topics !== false && stats?.minutesByCourse.some((c) => c.minutes > 0) ? stats.minutesByCourse : [];
  const wide = w > 1 && topics.length > 0;
  const body = bodyPx(h);
  const chartPx = yearly ? 0 : topics.length && !wide ? 112 : Math.min(320, body - STATS_PX);
  return (
    <OrbitFrame icon={GraduationCap} loading={loading}>
      {!hasCourses || !stats ? (
        <p className="orbit-empty">No topics yet. Add one in The Observatory.</p>
      ) : (
        <div className={wide ? "grid grid-cols-2 gap-6" : "space-y-3"}>
          <div className="min-w-0">
            <div className="mb-3 flex justify-between gap-3">
              <Stat value={String(stats.totalReviews)} label="reviews" />
              <Stat value={String(stats.streak)} label="day streak" tone="mauve" />
              <Stat value={`${Math.round(stats.goalHitRate * 100)}%`} label="goal hit" tone="mauve" />
              <Stat value={String(stats.mastered)} label="mastered" />
            </div>
            {!yearly && <Plot data={data} style={settings.style as ChartStyle} height={chartPx} title="Reviews per day" format={count} />}
          </div>
          {topics.length > 0 && (
            <div className="min-w-0">
              <p className="orbit-stat-label mb-1">Focus per topic</p>
              <MoreRows
                className="orbit-pie-legend"
                items={topics}
                cap={rowsIn(topics.length, (wide ? body : body - STATS_PX - chartPx) - HEAD_PX, itemsOf(settings))}
                row={(c) => (
                  <li key={c.code}>
                    <span className="min-w-0 flex-1 truncate" data-private>
                      {c.code} {c.name}
                    </span>
                    <span className="tabular-nums text-muted-foreground">{formatMinutes(c.minutes)}</span>
                  </li>
                )}
              />
            </div>
          )}
        </div>
      )}
    </OrbitFrame>
  );
}

export const StudyCard = reviewCard(Study, { icon: GraduationCap });
export default StudyCard;
