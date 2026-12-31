import { ChartArea, ChartColumn, ChartColumnStacked, ChartLine, ChartPie, Grip, Lollipop, Spline, Waves, type LucideIcon } from "lucide-react";
import { daysBetween, isDated, isDay } from "./axis";

export type ChartStyle = "line" | "area" | "bars" | "stacked" | "dots" | "radial" | "lollipop" | "ridgeline" | "sparkline";

export const CHART_STYLES: { id: ChartStyle; label: string; icon: LucideIcon }[] = [
  { id: "line", label: "Line", icon: ChartLine },
  { id: "area", label: "Area", icon: ChartArea },
  { id: "bars", label: "Bars", icon: ChartColumn },
  { id: "stacked", label: "Stacked bars", icon: ChartColumnStacked },
  { id: "dots", label: "Dots", icon: Grip },
  { id: "radial", label: "Radial", icon: ChartPie },
  { id: "lollipop", label: "Lollipop", icon: Lollipop },
  { id: "ridgeline", label: "Ridgeline", icon: Waves },
  { id: "sparkline", label: "Sparkline", icon: Spline },
];

export interface ChartSeries {
  id: string;
  name: string;
  color: string;
  values: (number | null)[];
  dashed?: boolean;
  fill?: number;
  stack?: 1 | -1;
}

export interface ChartData {
  kind: "time" | "category";
  keys: string[];
  series: ChartSeries[];
  colors?: string[];
}

const MAX_BARS = 120;
const MAX_LOLLIPOPS = 40;
const MAX_DOT_DAYS = 371;
const MAX_DOT_COLUMNS = 62;

export const isChartStyle = (value: unknown): value is ChartStyle => CHART_STYLES.some((s) => s.id === value);

export const isEmptyChart = (data: ChartData) => data.keys.length === 0 || data.series.every((s) => s.values.every((v) => v === null));

const positive = (series: ChartSeries[]) => series.every((s) => s.values.every((v) => v === null || v >= 0));

export function fittingStyles(data: ChartData): ChartStyle[] {
  if (isEmptyChart(data)) return [];
  const { keys, series } = data;
  const time = data.kind === "time";
  const marks = keys.length * series.length;
  const stack = series.filter((s) => s.stack);
  const fits: Record<ChartStyle, boolean> = {
    line: time,
    area: time,
    bars: !time || marks <= MAX_BARS,
    stacked: stack.length > 1 && positive(stack) && (!time || keys.length <= MAX_BARS),
    dots:
      time &&
      isDated(keys) &&
      (series.length === 1 && keys.every(isDay) ? daysBetween(keys[0], keys[keys.length - 1]) < MAX_DOT_DAYS : keys.length <= MAX_DOT_COLUMNS),
    radial: !time && series.length === 1 && positive(series) && series[0].values.some((v) => v),
    lollipop: !time || marks <= MAX_LOLLIPOPS,
    ridgeline: time && series.length > 1 && keys.length > 2,
    sparkline: time,
  };
  return CHART_STYLES.map((s) => s.id).filter((id) => fits[id]);
}

export function resolveStyle(data: ChartData, ...wanted: (ChartStyle | undefined)[]): ChartStyle {
  const fits = fittingStyles(data);
  return wanted.find((s) => s && fits.includes(s)) ?? fits[0] ?? wanted.find(Boolean) ?? "line";
}

export function foldRows(data: ChartData, max: number): ChartData {
  if (data.keys.length <= max) return data;
  const keep = Math.max(1, max - 1);
  return {
    ...data,
    keys: [...data.keys.slice(0, keep), "Other"],
    series: data.series.map((s) => ({ ...s, values: [...s.values.slice(0, keep), s.values.slice(keep).reduce<number>((sum, v) => sum + (v ?? 0), 0)] })),
    colors: data.colors && [...data.colors.slice(0, keep), "hsl(var(--muted-foreground))"],
  };
}
