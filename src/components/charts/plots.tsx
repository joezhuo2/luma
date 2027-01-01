import { useId, useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useTween } from "@/hooks/useTween";
import { arcPath, areaPath, barPath, linear, monotonePath, niceTicks, pieAngles, type Point } from "@/lib/charts/chartGeometry";
import { toLocalDateStr } from "@/lib/utils";
import { BAD } from "@/lib/settings/palette";
import { AXIS_FONT, axisLabels, daysBetween, fitText, fullKey, isDay, nearestPoint, pointXs, textWidth, tickLabels, type AxisLabel } from "./axis";
import { foldRows, type ChartData, type ChartSeries, type ChartStyle } from "./data";
import { PlotBox } from "./PlotBox";
import { Tip, type TipRow } from "./Tip";

export interface PlotProps {
  data: ChartData;
  style: ChartStyle;
  width: number;
  height: number;
  animate: boolean;
  enter?: string;
  label: string;
  format: (value: number) => string;
  max?: number;
  numbers?: boolean;
}

const AXIS_TEXT = "hsl(var(--muted-foreground))";
const RULE = "hsl(var(--border))";
const TRACK = "hsl(var(--secondary) / 0.5)";
const LOSS = BAD;
const GLIDE = "180ms cubic-bezier(0.22, 1, 0.36, 1)";

const X_AXIS_HEIGHT = 22;
const PAD = 8;
const NAME_MAX = 112;
const ROW_MIN = 18;
const BAR_MAX = 24;
const NUMBER_TOP = 20;
const DOT_MAX = 22;

interface Hover {
  i: number;
  on: boolean;
  rest?: boolean;
}

function useHover() {
  const [hover, setHover] = useState<Hover | null>(null);
  return {
    hover,
    show: (i: number) => setHover((h) => (i < 0 ? null : h?.on && h.i === i ? h : { i, on: true })),
    hide: () => setHover((h) => (h?.on ? { ...h, on: false } : h)),
    rest: () => setHover((h) => (h && !h.on && !h.rest ? { ...h, rest: true } : h)),
  };
}

const known = (s: ChartSeries) => s.values.filter((v): v is number => v !== null);

const nameGutter = (names: string[], width: number) => Math.min(NAME_MAX, width * 0.35, Math.max(...names.map((n) => textWidth(n)))) + PAD;

const tipRows = (data: ChartData, i: number, format: PlotProps["format"]) =>
  data.series.map((s) => {
    const v = s.values[i];
    return { name: s.name, value: v === null ? "none" : format(v), color: data.colors?.[i] ?? s.color };
  });

const spoken = (title: string, rows: TipRow[]) => `${title}: ${rows.map((r) => (r.value ? `${r.name} ${r.value}` : r.name)).join(", ")}`;

function XLabels({ labels, height }: { labels: AxisLabel[]; height: number }) {
  return labels.map((l) => (
    <text key={l.i} x={l.x} y={height - 6} textAnchor="middle" fontSize={AXIS_FONT} fill={AXIS_TEXT}>
      {l.text}
    </text>
  ));
}

function YLabels({ ticks, y, x }: { ticks: number[]; y: (v: number) => number; x: number }) {
  const texts = tickLabels(ticks);
  return ticks.map((t, i) => (
    <text data-private key={t} x={x} y={y(t)} dy="0.32em" textAnchor="end" fontSize={AXIS_FONT} fill={AXIS_TEXT}>
      {texts[i]}
    </text>
  ));
}

const yGutter = (ticks: number[]) => Math.max(...tickLabels(ticks).map((t) => textWidth(t))) + PAD;

export function LinePlot({ data, style, width, height, animate, enter, label, format, max = 0 }: PlotProps) {
  const id = useId();
  const { hover, show, hide, rest } = useHover();
  const { keys, series } = data;
  const ridge = style === "ridgeline";
  const spark = style === "sparkline";

  const plot = useMemo(() => {
    const values = series.flatMap(known);
    const top = PAD;
    const bottom = Math.max(top + 1, height - (spark ? PAD : X_AXIS_HEIGHT));
    const lo = Math.min(0, ...values);
    const hi = Math.max(0, max, ...values);
    let ticks: number[] = [];
    let left = PAD;
    let right = width - PAD;
    let scales: ((v: number) => number)[];
    if (ridge) {
      left = nameGutter(series.map((s) => s.name), width);
      const row = (bottom - top) / (series.length + 0.4);
      scales = series.map((_, r) => {
        const base = top + row * (r + 1.4);
        return linear(lo, hi > lo ? hi : lo + 1, base, base - row * 1.4);
      });
    } else if (spark) {
      const min = Math.min(...values);
      const max = Math.max(...values);
      const y = min === max ? () => (top + bottom) / 2 : linear(min, max, bottom, top);
      scales = series.map(() => y);
      const end = series.length === 1 ? known(series[0]).at(-1) : undefined;
      if (end !== undefined) right -= textWidth(format(end), 12) + PAD;
    } else {
      ticks = niceTicks(lo, hi);
      left = yGutter(ticks);
      const y = linear(ticks[0], ticks[ticks.length - 1], bottom, top);
      scales = series.map(() => y);
    }
    right = Math.max(left + 1, right);
    const at = series.map((s) => s.values.flatMap((v, i) => (v === null ? [] : [i])));
    return {
      top,
      bottom,
      left,
      right,
      ticks,
      scales,
      at,
      xs: pointXs(keys, left, right),
      heights: [scales.map((y) => y(ridge ? lo : 0)), ...series.map((s, n) => known(s).map(scales[n]))],
    };
  }, [keys, series, width, height, ridge, spark, format, max]);

  const drawn = useTween(plot.heights, animate);
  const lines = useMemo(
    () =>
      series.map((s, n) => {
        const points: Point[] = plot.at[n].map((i, j) => ({ x: plot.xs[i], y: drawn[n + 1][j] }));
        const fill = ridge ? 0.25 : style === "area" ? (s.fill ?? 0.25) : 0;
        return { s, points, fill, line: monotonePath(points), area: fill ? areaPath(points, drawn[0][n]) : "" };
      }),
    [series, plot, drawn, ridge, style],
  );
  const labels = useMemo(() => (spark ? [] : axisLabels(keys, plot.xs, plot.left, plot.right)), [spark, keys, plot]);

  const onMove = (e: ReactPointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    show(nearestPoint(plot.xs, e.clientX - box.left + plot.left));
  };
  const on = hover && hover.i < keys.length ? hover : null;
  const glide = animate ? `transform ${GLIDE}` : undefined;
  const end = spark && series.length === 1 ? lines[0].points.at(-1) : undefined;

  return (
    <PlotBox label={label} width={width} height={height} count={keys.length} at={on?.i} read={(i) => spoken(fullKey(keys[i]), tipRows(data, i, format))} show={show} hide={hide}>
      <svg width={width} height={height} aria-hidden="true">
        <defs>
          {lines.map(({ s, fill }, n) =>
            fill ? (
              <linearGradient key={s.id} id={`${id}-g${n}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity={fill} />
                <stop offset="100%" stopColor={s.color} stopOpacity={ridge ? 0.05 : 0} />
              </linearGradient>
            ) : null,
          )}
        </defs>
        {plot.ticks.length > 0 && <YLabels ticks={plot.ticks} y={plot.scales[0]} x={plot.left - PAD} />}
        {ridge &&
          series.map((s, n) => (
            <text key={s.id} x={0} y={plot.scales[n](0)} dy="-0.2em" fontSize={AXIS_FONT} fill={AXIS_TEXT}>
              {fitText(s.name, plot.left - PAD)}
            </text>
          ))}
        <XLabels labels={labels} height={height} />
        <g className={enter}>
          {lines.map(({ s, area, points }, n) => points.length > 1 && area && <path key={`a-${s.id}`} d={area} fill={`url(#${id}-g${n})`} />)}
          {lines.map(({ s, line, points }) =>
            points.length === 1 ? (
              <circle key={s.id} cx={points[0].x} cy={points[0].y} r={5} fill={s.color} />
            ) : (
              <path key={s.id} d={line} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? "5 3" : undefined} strokeLinejoin="round" strokeLinecap="round" />
            ),
          )}
          {end && (
            <>
              <circle cx={end.x} cy={end.y} r={4} fill={series[0].color} />
              <text data-private x={end.x + PAD} y={end.y} dy="0.35em" fontSize={12} fontWeight={600} fill="hsl(var(--foreground))">
                {format(known(series[0]).at(-1)!)}
              </text>
            </>
          )}
        </g>
        {on && (
          <g
            pointerEvents="none"
            style={{ opacity: on.on ? 1 : 0, transition: animate ? "opacity 160ms ease-out" : undefined }}
            onTransitionEnd={(e) => {
              if (e.target === e.currentTarget && e.propertyName === "opacity") rest();
            }}
          >
            <line x1={0} x2={0} y1={plot.top} y2={plot.bottom} stroke={AXIS_TEXT} strokeOpacity={0.4} style={{ transform: `translateX(${plot.xs[on.i]}px)`, transition: glide }} />
            {series.map((s, n) => {
              const v = s.values[on.i];
              return v === null ? null : (
                <g key={s.id} style={{ transform: `translate(${plot.xs[on.i]}px, ${plot.scales[n](v)}px)`, transition: glide }}>
                  <circle r={9} fill={s.color} opacity={0.18} className={animate && !on.rest ? "chart-hover-halo" : undefined} />
                  <circle r={4} fill={s.color} stroke="hsl(var(--background))" strokeWidth={2} />
                </g>
              );
            })}
          </g>
        )}
        <rect x={plot.left} y={plot.top} width={plot.right - plot.left} height={plot.bottom - plot.top} fill="transparent" onPointerMove={onMove} onPointerLeave={hide} />
      </svg>
      {on && <Tip visible={on.on} glide={animate} x={plot.xs[on.i]} y={(plot.top + plot.bottom) / 2} width={width} title={fullKey(keys[on.i])} rows={tipRows(data, on.i, format)} />}
    </PlotBox>
  );
}

export function BarPlot({ data: full, style, width, height, animate, enter, label, format, max = 0, numbers: wanted = false }: PlotProps) {
  const { hover, show, hide } = useHover();
  const across = full.kind === "category";
  const stacked = style === "stacked";

  const plot = useMemo(() => {
    const data = across ? foldRows(full, Math.max(2, Math.floor(height / Math.max(ROW_MIN, stacked ? 0 : 10 * full.series.length)))) : full;
    const { keys, series } = data;
    const bars = stacked ? series.filter((s) => s.stack) : series;
    const lines = stacked ? series.filter((s) => !s.stack) : [];
    const spans = keys.map((_, i) => {
      const reach = { up: 0, down: 0 };
      return bars.map((s) => {
        const v = s.values[i];
        if (v === null) return null;
        if (!stacked) return { from: 0, to: v };
        const side = s.stack === -1 ? "down" : "up";
        const from = reach[side];
        reach[side] += side === "down" ? -v : v;
        return { from, to: reach[side] };
      });
    });
    const values = [...spans.flat().flatMap((s) => (s ? [s.to] : [])), ...lines.flatMap(known)];
    const lo = Math.min(0, ...values);
    const hi = Math.max(0, max, ...values);
    const single = across && series.length === 1;
    const numbers = single ? series[0].values.map((v) => (v === null ? "" : format(v))) : [];
    const ticks = across ? [] : niceTicks(lo, hi);
    const left = across ? nameGutter(keys, width) : yGutter(ticks);
    const right = Math.max(left + 1, width - (single ? Math.max(...numbers.map((n) => textWidth(n))) + PAD : PAD));
    const slotAcross = (right - left) / keys.length;
    const above = wanted && !across && series.length === 1 ? series[0].values.flatMap((v, i) => (v === null ? [] : [{ i, v, text: format(v) }])) : [];
    const numbered = above.length > 0 && above.every((n) => textWidth(n.text) + 2 <= slotAcross);
    const top = across ? 0 : numbered ? NUMBER_TOP : PAD;
    const bottom = Math.max(top + 1, across ? height : height - X_AXIS_HEIGHT);
    const scale = across ? linear(lo, hi > lo ? hi : lo + 1, left, right) : linear(ticks[0], ticks[ticks.length - 1], bottom, top);
    const start = across ? top : left;
    const slot = across ? (bottom - top) / keys.length : slotAcross;
    const beside = stacked ? 1 : Math.max(1, bars.length);
    const gap = slot / beside > 6 ? 2 : slot / beside > 3 ? 1 : 0;
    const thick = Math.min(BAR_MAX, Math.max(1, (slot * 0.8 - gap * (beside - 1)) / beside));
    const middle = keys.map((_, i) => start + slot * (i + 0.5));
    const marks = spans.flatMap((row, i) =>
      row.flatMap((span, n) => {
        if (!span) return [];
        const at = middle[i] - (thick * beside + gap * (beside - 1)) / 2 + (stacked ? 0 : n * (thick + gap));
        const to = scale(span.to);
        const base = scale(span.from);
        const nudge = span.from === 0 ? 0 : Math.sign(to - base) * Math.min(2, Math.abs(to - base) / 2);
        const covered = stacked && bars.some((s, m) => m > n && s.stack === bars[n].stack && s.values[i]);
        return [{ key: `${bars[n].id}-${i}`, at, from: base + nudge, to, round: !covered, color: data.colors?.[i] ?? bars[n].color }];
      }),
    );
    return { data, lines, numbers, above: numbered ? above : [], ticks, left, right, top, bottom, scale, slot, thick, middle, marks, zero: scale(0) };
  }, [full, across, stacked, width, height, format, max, wanted]);

  const { data, left, right, top, bottom, slot, thick, middle, scale, zero } = plot;
  const labels = useMemo(() => (across ? [] : axisLabels(data.keys, middle, left, right)), [across, data, middle, left, right]);

  const onMove = (e: ReactPointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((across ? e.clientY - box.top : e.clientX - box.left) / slot);
    show(Math.min(data.keys.length - 1, Math.max(0, i)));
  };
  const on = hover && hover.i < data.keys.length ? hover : null;
  const radius = Math.min(5, Math.max(2, thick / 2));

  return (
    <PlotBox label={label} width={width} height={height} count={data.keys.length} at={on?.i} read={(i) => spoken(fullKey(data.keys[i]), tipRows(data, i, format))} show={show} hide={hide}>
      <svg width={width} height={height} aria-hidden="true">
        {on && (
          <rect
            x={across ? 0 : middle[on.i] - slot / 2}
            y={across ? middle[on.i] - slot / 2 : top}
            width={across ? width : slot}
            height={across ? slot : bottom - top}
            rx={4}
            fill="hsl(var(--foreground))"
            fillOpacity={0.06}
            style={{ opacity: on.on ? 1 : 0, transition: animate ? `x ${GLIDE}, y ${GLIDE}, opacity 160ms ease-out` : undefined }}
          />
        )}
        {!across && <YLabels ticks={plot.ticks} y={scale} x={left - PAD} />}
        {across &&
          data.keys.map((key, i) => (
            <text key={i} x={0} y={middle[i]} dy="0.32em" fontSize={AXIS_FONT} fill={AXIS_TEXT}>
              {fitText(key, left - PAD)}
            </text>
          ))}
        {plot.numbers.map((n, i) => (
          <text data-private key={i} x={width} y={middle[i]} dy="0.32em" textAnchor="end" fontSize={AXIS_FONT} fill="hsl(var(--foreground))">
            {n}
          </text>
        ))}
        <XLabels labels={labels} height={height} />
        <line x1={across ? zero : left} x2={across ? zero : right} y1={across ? top : zero} y2={across ? bottom : zero} stroke={RULE} />
        <g className={enter}>
          <g className={animate ? "graph-glide" : undefined}>
            {style === "lollipop"
              ? plot.marks.map((m) => {
                  const mid = m.at + thick / 2;
                  return (
                    <g key={m.key} fill={m.color}>
                      <path d={barPath(mid - 1, 2, m.from, m.to, 0, across)} fillOpacity={0.6} />
                      <circle cx={across ? m.to : mid} cy={across ? mid : m.to} r={radius} />
                    </g>
                  );
                })
              : plot.marks.map((m) => <path key={m.key} d={barPath(m.at, thick, m.from, m.to, m.round ? 4 : 0, across)} fill={m.color} />)}
          </g>
          {plot.above.map((n) => (
            <text data-private key={n.i} x={middle[n.i]} y={scale(Math.max(0, n.v)) - (style === "lollipop" ? radius : 0) - 4} textAnchor="middle" fontSize={AXIS_FONT} fill="hsl(var(--foreground))">
              {n.text}
            </text>
          ))}
          {!across &&
            plot.lines.map((s) => {
              const points = s.values.flatMap((v, i) => (v === null ? [] : [{ x: middle[i], y: scale(v) }]));
              return points.length === 1 ? (
                <circle key={s.id} cx={points[0].x} cy={points[0].y} r={4} fill={s.color} stroke="hsl(var(--background))" strokeWidth={2} />
              ) : (
                <path key={s.id} d={monotonePath(points)} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? "5 3" : undefined} strokeLinecap="round" strokeLinejoin="round" />
              );
            })}
        </g>
        <rect x={across ? 0 : left} y={top} width={across ? width : right - left} height={bottom - top} fill="transparent" onPointerMove={onMove} onPointerLeave={hide} />
      </svg>
      {on && (
        <Tip
          visible={on.on}
          glide={animate}
          x={across ? (left + right) / 2 : middle[on.i]}
          y={across ? middle[on.i] : (top + bottom) / 2}
          width={width}
          title={fullKey(data.keys[on.i])}
          rows={tipRows(data, on.i, format)}
        />
      )}
    </PlotBox>
  );
}

interface Cell {
  key: string;
  name: string;
  value: number | null;
  color: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Cells {
  cells: Cell[];
  labels: AxisLabel[];
  reach: { x: number; y: number };
}

const cellRow = (c: Cell, format: PlotProps["format"]): TipRow =>
  c.value === null ? { name: `${c.name}: nothing recorded`, value: "", color: TRACK } : { name: c.name, value: format(c.value), color: c.value < 0 ? LOSS : c.color };

const inner = (slot: number) => Math.max(1, slot - (slot > 8 ? 3 : 1));

function calendarCells(data: ChartData, width: number, height: number): Cells {
  const { keys, series } = data;
  const byDay = new Map(keys.map((k, i) => [k, series[0].values[i]]));
  const first = new Date(`${keys[0]}T12:00:00`);
  const lead = first.getDay();
  const days = daysBetween(keys[0], keys[keys.length - 1]) + 1;
  const weeks = Math.ceil((lead + days) / 7);
  const slot = Math.min(DOT_MAX, width / weeks, (height - X_AXIS_HEIGHT) / 7);
  const size = inner(slot);
  const starts: string[] = [];
  const cells = Array.from({ length: days }, (_, d) => {
    const key = toLocalDateStr(new Date(first.getFullYear(), first.getMonth(), first.getDate() + d, 12));
    const week = Math.floor((lead + d) / 7);
    starts[week] ??= key;
    return { key, name: series[0].name, value: byDay.get(key) ?? null, color: series[0].color, x: week * slot, y: ((lead + d) % 7) * slot, w: size, h: size };
  });
  return { cells, reach: { x: slot / 2, y: slot / 2 }, labels: axisLabels(starts, starts.map((_, w) => w * slot + size / 2), 0, width) };
}

function matrixCells(data: ChartData, width: number, height: number): Cells {
  const { keys, series } = data;
  const left = nameGutter(series.map((s) => s.name), width);
  const slot = Math.min(DOT_MAX, (width - left) / keys.length);
  const row = Math.min(DOT_MAX * 1.5, (height - X_AXIS_HEIGHT) / series.length);
  const w = inner(slot);
  const h = Math.max(1, Math.min(row - 4, Math.max(w, 12)));
  const cells = series.flatMap((s, r) => keys.map((key, i) => ({ key, name: s.name, value: s.values[i], color: s.color, x: left + i * slot, y: r * row + (row - h) / 2, w, h })));
  return { cells, reach: { x: slot / 2, y: row / 2 }, labels: axisLabels(keys, keys.map((_, i) => left + i * slot + w / 2), left, width) };
}

export function DotPlot({ data, width, height, animate, enter, label, format }: PlotProps) {
  const { hover, show, hide } = useHover();
  const calendar = data.series.length === 1 && data.keys.every(isDay);
  const { cells, labels, reach, bottom } = useMemo(() => {
    const drawn = calendar ? calendarCells(data, width, height) : matrixCells(data, width, height);
    return { ...drawn, bottom: Math.max(...drawn.cells.map((c) => c.y + c.h)) + X_AXIS_HEIGHT };
  }, [calendar, data, width, height]);
  const max = Math.max(...cells.map((c) => Math.abs(c.value ?? 0))) || 1;
  const on = hover && cells[hover.i] ? hover : null;
  const cell = on && cells[on.i];

  const onMove = (e: ReactPointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    const i = cells.findIndex((c) => Math.abs(c.x + c.w / 2 - x) <= reach.x + 0.01 && Math.abs(c.y + c.h / 2 - y) <= reach.y + 0.01);
    if (i < 0) hide();
    else show(i);
  };

  return (
    <PlotBox label={label} width={width} height={height} count={cells.length} at={on?.i} read={(i) => spoken(fullKey(cells[i].key), [cellRow(cells[i], format)])} across={calendar ? 7 : 1} down={calendar ? 1 : data.keys.length} show={show} hide={hide}>
      <svg width={width} height={height} aria-hidden="true">
        {!calendar &&
          data.series.map((s, r) => {
            const c = cells[r * data.keys.length];
            return (
              <text key={s.id} x={0} y={c.y + c.h / 2} dy="0.32em" fontSize={AXIS_FONT} fill={AXIS_TEXT}>
                {fitText(s.name, c.x - PAD)}
              </text>
            );
          })}
        <g className={enter}>
          {cells.map((c, i) => (
            <rect
              key={i}
              x={c.x}
              y={c.y}
              width={c.w}
              height={c.h}
              rx={Math.min(c.w, c.h) * 0.3}
              fill={!c.value ? TRACK : c.value < 0 ? LOSS : c.color}
              fillOpacity={c.value ? 0.25 + 0.75 * (Math.abs(c.value) / max) : undefined}
            />
          ))}
        </g>
        {on && cell && (
          <rect
            pointerEvents="none"
            x={cell.x - 1}
            y={cell.y - 1}
            width={cell.w + 2}
            height={cell.h + 2}
            rx={Math.min(cell.w, cell.h) * 0.3 + 1}
            fill="none"
            stroke="hsl(var(--foreground))"
            strokeWidth={1.5}
            style={{ opacity: on.on ? 1 : 0, transition: animate ? "opacity 160ms ease-out" : undefined }}
          />
        )}
        <XLabels labels={labels} height={Math.min(height, bottom)} />
        <rect width={width} height={height} fill="transparent" onPointerMove={onMove} onPointerLeave={hide} />
      </svg>
      {on && cell && (
        <Tip
          visible={on.on}
          glide={animate}
          x={cell.x + cell.w / 2}
          y={cell.y + cell.h / 2}
          width={width}
          title={fullKey(cell.key)}
          rows={[cellRow(cell, format)]}
        />
      )}
    </PlotBox>
  );
}

export function RadialPlot({ data, width, height, animate, enter, label, format }: PlotProps) {
  const id = useId();
  const { hover, show, hide } = useHover();
  const sweep = enter === "fin-chart-sweep";
  const { cx, cy, r0, r1, mid, slices } = useMemo(() => {
    const cx = width / 2;
    const cy = height / 2;
    const r1 = Math.max(4, Math.min(cx, cy) * 0.8);
    const r0 = r1 * 0.69;
    const mid = (r0 + r1) / 2;
    const angles = pieAngles(data.series[0].values.map((v) => v ?? 0));
    const several = angles.filter((a) => a.end > a.start).length > 1;
    return {
      cx,
      cy,
      r0,
      r1,
      mid,
      slices: angles.map(({ start, end }) => {
        const pad = several ? Math.min(1 / mid, (end - start) / 4) : 0;
        return end > start ? { d: arcPath(cx, cy, r0, r1, start + pad, end - pad), hit: arcPath(cx, cy, r0, r1, start, end), at: (start + end) / 2 } : null;
      }),
    };
  }, [data, width, height]);
  const color = (i: number) => data.colors?.[i] ?? data.series[0].color;
  const on = hover && slices[hover.i] ? hover : null;
  const slice = on && slices[on.i];

  return (
    <PlotBox label={label} width={width} height={height} count={data.keys.length} at={hover?.i} read={(i) => spoken(data.keys[i], tipRows(data, i, format))} show={show} hide={hide}>
      <svg width={width} height={height} aria-hidden="true">
        {sweep && (
          <defs>
            <mask id={`${id}-sweep`}>
              <circle cx={cx} cy={cy} r={mid} fill="none" stroke="white" strokeWidth={r1 - r0 + 4} pathLength={1} transform={`rotate(-90 ${cx} ${cy})`} className="fin-chart-sweep" />
            </mask>
          </defs>
        )}
        <g className={sweep ? undefined : enter} mask={sweep ? `url(#${id}-sweep)` : undefined}>
          {slices.map(
            (s, i) =>
              s && (
                <path
                  key={i}
                  d={s.d}
                  fill={color(i)}
                  opacity={!on?.on || on.i === i ? 1 : 0.6}
                  style={{ transition: animate ? "opacity 160ms ease-out" : undefined }}
                />
              ),
          )}
        </g>
        <g fill="transparent" onPointerLeave={hide}>
          {slices.map((s, i) => s && <path key={i} d={s.hit} onPointerEnter={() => show(i)} />)}
        </g>
      </svg>
      {on && slice && (
        <Tip
          visible={on.on}
          glide={animate}
          x={cx + mid * Math.sin(slice.at)}
          y={cy - mid * Math.cos(slice.at)}
          width={width}
          title={data.keys[on.i]}
          rows={[{ name: data.series[0].name, value: format(data.series[0].values[on.i] ?? 0), color: color(on.i) }]}
        />
      )}
    </PlotBox>
  );
}
