import { useEffect, useRef, useState, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useAppActivity } from "@/lib/app/appActivity";
import { fullKey } from "./axis";
import { isEmptyChart, resolveStyle, type ChartData, type ChartStyle } from "./data";
import { BarPlot, DotPlot, LinePlot, RadialPlot, type PlotProps } from "./plots";

const SETTLE_MS = 120;

export function ChartFrame({ height, children }: { height: number; children: (width: number, animate: boolean) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [settled, setSettled] = useState(false);
  const { still } = useAppActivity();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.round(entry.contentRect.width));
      clearTimeout(timer);
      timer = setTimeout(() => setSettled(true), SETTLE_MS);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, []);

  return (
    <div ref={ref} style={{ height }}>
      {settled && width > 0 ? children(width, !still) : <Skeleton className="h-full w-full rounded-lg" />}
    </div>
  );
}

const PLOTS: Record<ChartStyle, (props: PlotProps) => ReactNode> = {
  line: LinePlot,
  area: LinePlot,
  ridgeline: LinePlot,
  sparkline: LinePlot,
  bars: BarPlot,
  stacked: BarPlot,
  lollipop: BarPlot,
  dots: DotPlot,
  radial: RadialPlot,
};

export function ChartPlot(props: Omit<PlotProps, "enter">) {
  const [seen, setSeen] = useState({ style: props.style, switched: false });
  if (seen.style !== props.style) setSeen({ style: props.style, switched: true });
  const Plot = PLOTS[props.style];
  const first = props.style === "radial" ? "fin-chart-sweep" : "fin-chart-wipe";
  const enter = !props.animate ? undefined : seen.switched || seen.style !== props.style ? "chart-style-in" : first;
  return <Plot key={props.style} {...props} enter={enter} />;
}

const NAMED_IN_PLOT: ChartStyle[] = ["dots", "ridgeline"];

function Legend({ data, style, format }: { data: ChartData; style: ChartStyle; format: (value: number) => string }) {
  const radial = style === "radial";
  if (!radial && (data.series.length < 2 || NAMED_IN_PLOT.includes(style))) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs font-medium text-foreground/70">
      {radial
        ? data.keys.map((key, i) => (
            <span key={i} className="flex min-w-0 items-center gap-1.5">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: data.colors?.[i] ?? data.series[0].color }} />
              <span className="truncate">{key}</span>
              <span data-private className="tabular-nums">{format(data.series[0].values[i] ?? 0)}</span>
            </span>
          ))
        : data.series.map((s) => (
            <span key={s.id} className="flex min-w-0 items-center gap-1.5">
              <span className={`w-3 shrink-0 border-t-2 ${s.dashed ? "border-dashed" : ""}`} style={{ borderColor: s.color }} />
              <span className="truncate">{s.name}</span>
            </span>
          ))}
    </div>
  );
}

function describe(title: string, data: ChartData, format: (value: number) => string) {
  const { keys, series } = data;
  if (data.kind === "category") return `${title}: ${keys.map((k, i) => `${k} ${series.map((s) => (s.values[i] === null ? "none" : format(s.values[i]!))).join(" and ")}`).join(", ")}`;
  const latest = series.map((s) => [s.name, s.values.filter((v) => v !== null).at(-1)] as const).flatMap(([name, v]) => (v === undefined || v === null ? [] : [`${name} ${format(v)}`]));
  return `${title}, ${fullKey(keys[0])} to ${fullKey(keys[keys.length - 1])}. Latest: ${latest.join(", ")}`;
}

const plain = (value: number) => (value || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });

export function Chart({
  data,
  style,
  height,
  title,
  format = plain,
  empty = "Nothing to show yet",
  loading = false,
}: {
  data: ChartData;
  style: ChartStyle;
  height: number;
  title: string;
  format?: (value: number) => string;
  empty?: string;
  loading?: boolean;
}) {
  if (loading) return <Skeleton className="w-full rounded-lg" style={{ height }} />;
  if (isEmptyChart(data)) {
    return (
      <div className="grid place-items-center rounded-lg border border-dashed border-border px-4 text-center text-sm text-muted-foreground" style={{ height }}>
        {empty}
      </div>
    );
  }
  const shown = resolveStyle(data, style);
  return (
    <>
      <ChartFrame height={height}>{(width, animate) => <ChartPlot data={data} style={shown} width={width} height={height} animate={animate} label={describe(title, data, format)} format={format} />}</ChartFrame>
      <Legend data={data} style={shown} format={format} />
    </>
  );
}
