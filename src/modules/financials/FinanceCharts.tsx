import { useMemo } from "react";
import { ChartPlot } from "@/components/charts/Chart";
import type { ChartData } from "@/components/charts/data";
import { money } from "@/lib/finance";

export { ChartFrame } from "@/components/charts/Chart";
export { Tip } from "@/components/charts/Tip";

export interface Series<K extends string> {
  key: K;
  name: string;
  color: string;
  fillOpacity?: number;
  dashed?: boolean;
}

export function LineAreaChart<K extends string, R extends { [key in K]: number }>({
  width,
  height,
  data,
  labelKey,
  series,
  animate,
  label,
}: {
  width: number;
  height: number;
  data: (R & Record<string, unknown>)[];
  labelKey: keyof R & string;
  series: Series<K>[];
  animate: boolean;
  label: string;
  labelGap?: number;
}) {
  const chart = useMemo<ChartData>(
    () => ({
      kind: "time",
      keys: data.map((row) => String(row[labelKey])),
      series: series.map((s) => ({ id: s.key, name: s.name, color: s.color, dashed: s.dashed, fill: s.fillOpacity ?? 0, values: data.map((row) => row[s.key] as number) })),
    }),
    [data, labelKey, series],
  );
  return <ChartPlot data={chart} style="area" width={width} height={height} animate={animate} label={label} format={money} />;
}
