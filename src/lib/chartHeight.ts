import { bodyPx } from "@/components/cards/cardRows";
import type { ChartData, ChartStyle } from "@/components/charts/data";

const LEGEND_GAP_PX = 12;
const LEGEND_ROW_PX = 24;
const EDGE_PX = 4;
const MIN_PX = 96;

export function chartHeight({ w, h }: { w: number; h: number }, data: ChartData, style: ChartStyle, usedPx = 0): number {
  const names = style === "radial" ? data.keys.length : data.series.length > 1 && style !== "dots" && style !== "ridgeline" ? data.series.length : 0;
  const rows = Math.ceil(names / (style === "radial" ? 2 * w : 3 * w));
  return Math.max(MIN_PX, bodyPx(h) - EDGE_PX - usedPx - (rows ? LEGEND_GAP_PX + rows * LEGEND_ROW_PX : 0));
}
