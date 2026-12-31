import { useMemo } from "react";
import { ListChecks } from "lucide-react";
import { bodyPx } from "@/components/cards/cardRows";
import type { ChartData, ChartStyle } from "@/components/charts/data";
import { ICE, itemsOf, MAUVE, NameList, Plot, rowsIn, Stat } from "@/modules/orbit/bits";
import { TaskOrbit } from "@/modules/orbit/TaskOrbit";
import { OrbitFrame, reviewCard, type ReviewCardProps } from "@/modules/orbit/view";

const CHART_PX = 96;
const HEAD_PX = 24;
const count = (n: number) => String(n);

function Tasks({ w, h, settings, review }: ReviewCardProps) {
  const { done, added } = review.stats;
  const data = useMemo<ChartData>(() => ({ kind: "category", keys: ["Completed", "Added"], series: [{ id: "tasks", name: "Tasks", color: ICE, values: [done, added] }], colors: [ICE, MAUVE] }), [done, added]);
  const chart = settings.chart as ChartStyle | "rings";
  const beside = w > 1 && h === 1;
  const names = w * h > 1 && settings.names !== false;
  const room = beside ? bodyPx(h) - HEAD_PX : (bodyPx(h) - CHART_PX - 16) / (w > 1 ? 1 : 2) - HEAD_PX;
  const list = (title: string, tone: string, titles: string[], empty: string) => (
    <div className="min-w-0">
      <h3 className={`orbit-subhead ${tone}`}>{title}</h3>
      <NameList names={titles} empty={empty} cap={rowsIn(titles.length, room, itemsOf(settings))} />
    </div>
  );
  return (
    <OrbitFrame icon={ListChecks}>
      <div className={beside && names ? "grid grid-cols-2 gap-6" : "space-y-4"}>
        <div className="flex items-center gap-4">
          {chart === "rings" ? (
            <TaskOrbit done={done} added={added} />
          ) : (
            <div className="min-w-0 max-w-sm flex-1">
              <Plot data={data} style={chart} height={CHART_PX} title="Tasks" format={count} />
            </div>
          )}
          <div className={chart === "rings" ? "flex min-w-0 gap-8" : "space-y-2"}>
            <Stat value={count(done)} label="completed" />
            <Stat value={count(added)} label="added" tone="mauve" />
          </div>
        </div>
        {names && (
          <div className={`grid gap-4 ${w > 1 ? "grid-cols-2" : ""}`}>
            {list("Completed", "orbit-subhead-ice", review.completedTitles, "Nothing ticked off.")}
            {list("Added", "orbit-subhead-mauve", review.addedTitles, "No new tasks.")}
          </div>
        )}
      </div>
    </OrbitFrame>
  );
}

export const TasksCard = reviewCard(Tasks, { icon: ListChecks, history: true });
export default TasksCard;
