import type { CardField } from "@/components/cards/card";
import { CHART_STYLES, fittingStyles, type ChartData, type ChartStyle } from "@/components/charts/data";

type StyleField = CardField & { type: "choice" };

export const chartField = (sample: ChartData, fallback: ChartStyle, more: Pick<StyleField, "key" | "label" | "when"> = { key: "style", label: "Chart style" }): StyleField => {
  const fits = fittingStyles(sample);
  return { ...more, type: "choice", options: CHART_STYLES.filter((s) => fits.includes(s.id)).map(({ id, label }) => ({ id, label })), default: fallback };
};

const DAYS = ["2026-01-01", "2026-01-02", "2026-01-03"];

export const DAILY: ChartData = { kind: "time", keys: DAYS, series: [{ id: "a", name: "", color: "", values: [1, 2, 3] }] };
export const PARTS: ChartData = { kind: "category", keys: ["a", "b"], series: [{ id: "a", name: "", color: "", values: [1, 2] }] };
export const PAIRS: ChartData = { kind: "category", keys: ["a", "b"], series: [{ id: "a", name: "", color: "", values: [1, 2] }, { id: "b", name: "", color: "", values: [1, 2] }] };
