import type { CardField } from "@/components/cards/card";
import { bodyPx, LINE_PX, NUMBER_PX } from "@/components/cards/cardRows";
import { CHART_STYLES, fittingStyles, type ChartData } from "@/components/charts/data";
import { addDays } from "@/lib/utils";
import { MAIN } from "@/lib/settings/palette";

export const chartPx = (h: number) => Math.min(Math.max(96, bodyPx(h) - NUMBER_PX - 12 - (h > 1 ? 5 * LINE_PX : 0)), 320);

const PERIODS = [8, 12, 26];

export const weekStart = (day: string) => addDays(day, -((new Date(`${day}T12:00:00`).getDay() + 6) % 7));

export function weekData(points: { day: string; value: number }[], weeks: number, today: string, name: string): ChartData {
  const last = weekStart(today);
  const sums = new Map(Array.from({ length: weeks }, (_, i) => [addDays(last, (i + 1 - weeks) * 7), 0]));
  for (const { day, value } of points) {
    const week = weekStart(day);
    if (sums.has(week)) sums.set(week, sums.get(week)! + value);
  }
  return { kind: "time", keys: [...sums.keys()], series: [{ id: "value", name, color: MAIN, values: [...sums.values()] }] };
}

const fits = fittingStyles(weekData([], Math.max(...PERIODS), "2026-01-05", ""));

export const WEEK_FIELDS: readonly CardField[] = [
  { key: "weeks", type: "choice", label: "Period", options: PERIODS.map((n) => ({ id: String(n), label: `${n} weeks` })), default: "12" },
  { key: "style", type: "choice", label: "Chart style", options: CHART_STYLES.filter((s) => fits.includes(s.id)).map(({ id, label }) => ({ id, label })), default: "bars" },
];
