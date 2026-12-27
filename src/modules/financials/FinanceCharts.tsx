/**
 * The Financials charts, drawn as plain SVG (like the Orbit's, see
 * OrbitCharts.tsx) instead of with Recharts, which was most of the page's
 * chunk. Each takes its width from ChartFrame and a fixed height.
 *
 * The entrance is CSS: a left-to-right wipe for the area and line charts and a
 * sweep for the donut (`.fin-chart-wipe`, `.fin-chart-sweep` in index.css),
 * played once on mount and skipped when `animate` is false.
 */
import { useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useTween } from "@/hooks/useTween";
import { useAppActivity } from "@/lib/appActivity";
import {
  arcPath,
  areaPath,
  labelIndexes,
  linear,
  monotonePath,
  nearestIndex,
  niceTicks,
  pieAngles,
} from "@/lib/chartGeometry";

/** How long a chart's box must hold one width before the chart draws into it. */
const SETTLE_MS = 120;

/**
 * Holds a chart back, behind a skeleton, until its box has kept one width for
 * SETTLE_MS, then draws it at that width.
 *
 * The charts play their entrance once, on mount, so drawing them only after
 * the page has finished laying out keeps the wipe from running at one width
 * and landing at another. Later resizes pass straight through. Performance
 * mode and reduced motion skip the entrance.
 */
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

const AXIS_TEXT = "hsl(215 20% 55%)";
const TIP_STYLE = {
  background: "hsl(217 33% 15%)",
  border: "1px solid hsl(217 33% 24%)",
  borderRadius: 8,
  fontSize: 12,
  color: "hsl(210 40% 96%)",
} as const;

/** Room left of the plot for the y-axis labels, and below it for the x-axis. */
const Y_AXIS_WIDTH = 60;
const X_AXIS_HEIGHT = 22;
const PAD_TOP = 6;
const PAD_RIGHT = 8;
/** Narrowest gap between two x-axis labels before some are skipped. */
const LABEL_GAP = 44;

const money = (v: number) => `$${v.toFixed(2)}`;

export interface Series<K extends string> {
  key: K;
  name: string;
  color: string;
  /** Fill under the line, as a vertical gradient from this opacity to none. */
  fillOpacity?: number;
  dashed?: boolean;
}

const GLIDE = "180ms cubic-bezier(0.22, 1, 0.36, 1)";

export function Tip({ x, y, width, title, rows, visible = true, glide = false }: { x: number; y: number; width: number; title: string; rows: { name: string; value: string; color: string }[]; visible?: boolean; glide?: boolean }) {
  // Flip to the left of the pointer near the right edge.
  const left = x > width - 150;
  return (
    <div
      className="pointer-events-none absolute z-10 whitespace-nowrap px-2.5 py-1.5"
      style={{
        ...TIP_STYLE,
        top: y,
        left: x,
        opacity: visible ? 1 : 0,
        transform: `translate(${left ? "calc(-100% - 12px)" : "12px"}, -50%)`,
        transition: glide ? `left ${GLIDE}, top ${GLIDE}, transform ${GLIDE}, opacity 160ms ease-out` : undefined,
      }}
    >
      <p className="font-semibold">{title}</p>
      {rows.map((r) => (
        <p key={r.name} style={{ color: "hsl(215 20% 75%)" }}>
          <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: r.color }} />
          {r.name}: <span data-private>{r.value}</span>
        </p>
      ))}
    </div>
  );
}

/**
 * Smooth lines (with optional fills) over a category x-axis: one point per
 * row, spread edge to edge. Hovering shows every series' value at the nearest
 * row.
 */
export function LineAreaChart<K extends string, R extends { [key in K]: number }>({
  width,
  height,
  data,
  labelKey,
  series,
  animate,
  label,
  labelGap = LABEL_GAP,
}: {
  width: number;
  height: number;
  data: (R & Record<string, unknown>)[];
  labelKey: keyof R & string;
  series: Series<K>[];
  animate: boolean;
  /** Read by screen readers in place of the picture. */
  label: string;
  labelGap?: number;
}) {
  const id = useId();
  const [hover, setHover] = useState<{ i: number; on: boolean; rest?: boolean } | null>(null);

  const plotW = Math.max(1, width - Y_AXIS_WIDTH - PAD_RIGHT);
  const plotH = Math.max(1, height - X_AXIS_HEIGHT - PAD_TOP);

  const { ticks, y, x, heights } = useMemo(() => {
    const values = data.flatMap((row) => series.map((s) => row[s.key] as number));
    // Zero always on the axis, as Recharts' default [0, "auto"] domain did.
    const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values));
    const y = linear(ticks[0], ticks[ticks.length - 1], PAD_TOP + plotH, PAD_TOP);
    return {
      ticks,
      y,
      heights: [[y(Math.max(ticks[0], Math.min(0, ticks[ticks.length - 1])))], ...series.map((s) => data.map((row) => y(row[s.key] as number)))],
      x: (i: number) => Y_AXIS_WIDTH + (data.length > 1 ? (i / (data.length - 1)) * plotW : plotW / 2),
    };
  }, [data, series, plotW, plotH]);

  const drawn = useTween(heights, animate);
  const paths = useMemo(
    () =>
      series.map((s, n) => {
        const points = drawn[n + 1].map((at, i) => ({ x: x(i), y: at }));
        return { s, line: monotonePath(points), area: s.fillOpacity ? areaPath(points, drawn[0][0]) : null };
      }),
    [series, x, drawn],
  );

  const shown = useMemo(() => new Set(labelIndexes(data.length, plotW, labelGap)), [data.length, plotW, labelGap]);

  const onMove = (e: ReactPointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = data.length ? nearestIndex(e.clientX - box.left, box.width, data.length) : -1;
    setHover((h) => (i < 0 ? null : h?.on && h.i === i ? h : { i, on: true }));
  };

  const row = hover ? data[hover.i] : undefined;
  const glide = animate ? `transform ${GLIDE}` : undefined;

  return (
    <div className="relative" style={{ width, height }}>
      <svg width={width} height={height} role="img" aria-label={label}>
        <defs>
          {series.map((s, i) =>
            s.fillOpacity ? (
              <linearGradient key={s.key} id={`${id}-g${i}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity={s.fillOpacity} />
                <stop offset="100%" stopColor={s.color} stopOpacity={0} />
              </linearGradient>
            ) : null,
          )}
        </defs>
        {ticks.map((t) => (
          <text data-private key={t} x={Y_AXIS_WIDTH - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={10} fill={AXIS_TEXT}>
            {t.toFixed(2)}
          </text>
        ))}
        {data.map((r, i) =>
          shown.has(i) ? (
            <text
              key={i}
              x={x(i)}
              y={height - 6}
              textAnchor={data.length > 1 && i === 0 ? "start" : data.length > 1 && i === data.length - 1 ? "end" : "middle"}
              fontSize={10}
              fill={AXIS_TEXT}
            >
              {String(r[labelKey])}
            </text>
          ) : null,
        )}
        <g className={animate ? "fin-chart-wipe" : undefined}>
          {paths.map(({ s, area }, i) => area && <path key={`a-${s.key}`} d={area} fill={`url(#${id}-g${i})`} />)}
          {paths.map(({ s, line }) => (
            <path
              key={`l-${s.key}`}
              d={line}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              strokeDasharray={s.dashed ? "5 3" : undefined}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
        </g>
        {hover && row && (
          <g
            pointerEvents="none"
            style={{ opacity: hover.on ? 1 : 0, transition: animate ? "opacity 160ms ease-out" : undefined }}
            onTransitionEnd={(e) => {
              if (e.target === e.currentTarget && e.propertyName === "opacity") setHover((h) => (h && !h.on && !h.rest ? { ...h, rest: true } : h));
            }}
          >
            <line
              x1={0}
              x2={0}
              y1={PAD_TOP}
              y2={PAD_TOP + plotH}
              stroke="hsl(215 20% 55%)"
              strokeOpacity={0.4}
              style={{ transform: `translateX(${x(hover.i)}px)`, transition: glide }}
            />
            {series.map((s) => (
              <g key={s.key} style={{ transform: `translate(${x(hover.i)}px, ${y(row[s.key] as number)}px)`, transition: glide }}>
                <circle r={9} fill={s.color} opacity={0.18} className={animate && !hover.rest ? "chart-hover-halo" : undefined} />
                <circle r={3.5} fill={s.color} stroke="hsl(222 47% 11%)" strokeWidth={1.5} />
              </g>
            ))}
          </g>
        )}
        <rect
          x={Y_AXIS_WIDTH}
          y={PAD_TOP}
          width={plotW}
          height={plotH}
          fill="transparent"
          onPointerMove={onMove}
          onPointerLeave={() => setHover((h) => (h ? { ...h, on: false } : h))}
        />
      </svg>
      {hover && row && (
        <Tip
          visible={hover.on}
          glide={animate}
          x={x(hover.i)}
          y={PAD_TOP + plotH / 2}
          width={width}
          title={String(row[labelKey])}
          rows={series.map((s) => ({ name: s.name, value: money(row[s.key] as number), color: s.color }))}
        />
      )}
    </div>
  );
}

export interface Slice {
  name: string;
  value: number;
  color: string;
}

/** A ring of slices, in the order given, clockwise from twelve o'clock. */
export function DonutChart({
  width,
  height,
  data,
  inner,
  outer,
  animate,
  label,
}: {
  width: number;
  height: number;
  data: Slice[];
  inner: number;
  outer: number;
  animate: boolean;
  label: string;
}) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const cx = width / 2;
  const cy = height / 2;
  const shares = useMemo(() => {
    const all = data.reduce((sum, d) => sum + Math.max(0, d.value), 0) || 1;
    return data.map((d) => [Math.max(0, d.value) / all]);
  }, [data]);
  const drawn = useTween(shares, animate, 0);
  const angles = useMemo(() => pieAngles(drawn.map((d) => d[0])), [drawn]);
  const mid = (inner + outer) / 2;
  const slice = hover !== null ? data[hover] : undefined;

  return (
    <div className="relative" style={{ width, height }}>
      <svg width={width} height={height} role="img" aria-label={label}>
        {animate && (
          <defs>
            <mask id={`${id}-sweep`}>
              {/* A ring stroke drawn from twelve o'clock uncovers the slices. */}
              <circle
                cx={cx}
                cy={cy}
                r={mid}
                fill="none"
                stroke="white"
                strokeWidth={outer - inner + 4}
                pathLength={1}
                transform={`rotate(-90 ${cx} ${cy})`}
                className="fin-chart-sweep"
              />
            </mask>
          </defs>
        )}
        <g mask={animate ? `url(#${id}-sweep)` : undefined}>
          {data.map((d, i) =>
            angles[i].end > angles[i].start ? (
              <path
                key={d.name}
                d={arcPath(cx, cy, inner, outer, angles[i].start, angles[i].end)}
                fill={d.color}
                opacity={hover === null || hover === i ? 1 : 0.6}
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover((h) => (h === i ? null : h))}
              />
            ) : null,
          )}
        </g>
      </svg>
      {slice && hover !== null && (
        <Tip
          x={cx + mid * Math.sin((angles[hover].start + angles[hover].end) / 2)}
          y={cy - mid * Math.cos((angles[hover].start + angles[hover].end) / 2)}
          width={width}
          title={slice.name}
          rows={[{ name: "Spent", value: money(slice.value), color: slice.color }]}
        />
      )}
    </div>
  );
}
