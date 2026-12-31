import { beforeEach, describe, expect, it } from "vitest";
import { CHART_STYLES_KEY, chartStyles, parseChartStyles } from "./chartStyles";
import { fittingStyles, foldRows, resolveStyle, type ChartData, type ChartSeries } from "./data";

const series = (id: string, values: (number | null)[], more: Partial<ChartSeries> = {}): ChartSeries => ({ id, name: id, color: "red", values, ...more });
const days = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
const time = (n: number, ...list: Partial<ChartSeries>[]): ChartData => ({ kind: "time", keys: days(n), series: list.map((s, i) => series(`s${i}`, days(n).map((_, d) => d + 1), s)) });
const spending: ChartData = { kind: "category", keys: ["Food", "Rent", "Fun"], series: [series("spent", [30, 90, 10])], colors: ["red", "blue", "green"] };

describe("fittingStyles", () => {
  it("offers time styles for one series over time", () => {
    expect(fittingStyles(time(30, {}))).toEqual(["line", "area", "bars", "dots", "lollipop", "sparkline"]);
  });

  it("adds stacked bars and a ridgeline when the series allow it", () => {
    expect(fittingStyles(time(10, { stack: 1 }, { stack: -1 }, {}))).toEqual(["line", "area", "bars", "stacked", "dots", "lollipop", "ridgeline", "sparkline"]);
    const negative = time(10, { stack: 1 }, { stack: 1 });
    negative.series[0].values[2] = -4;
    expect(fittingStyles(negative)).not.toContain("stacked");
    expect(fittingStyles(time(2, {}, {}))).not.toContain("ridgeline");
  });

  it("drops styles with too many marks to tell apart", () => {
    expect(fittingStyles(time(365, {}))).toEqual(["line", "area", "dots", "sparkline"]);
    expect(fittingStyles(time(500, {}))).not.toContain("dots");
    expect(fittingStyles(time(100, {}, {}))).not.toContain("dots");
  });

  it("offers category styles, and radial only for shares of a whole", () => {
    expect(fittingStyles(spending)).toEqual(["bars", "radial", "lollipop"]);
    expect(fittingStyles({ ...spending, series: [series("pnl", [30, -90, 10])] })).toEqual(["bars", "lollipop"]);
    expect(fittingStyles({ ...spending, series: [series("spent", [0, 0, 0])] })).not.toContain("radial");
  });

  it("offers nothing for empty data", () => {
    expect(fittingStyles(time(0, {}))).toEqual([]);
    expect(fittingStyles({ kind: "time", keys: days(2), series: [series("a", [null, null])] })).toEqual([]);
  });

  it("falls back when the wanted style cannot draw the data", () => {
    expect(resolveStyle(spending, "ridgeline", "radial")).toBe("radial");
    expect(resolveStyle(spending, "bars", "radial")).toBe("bars");
    expect(resolveStyle(spending, "line")).toBe("bars");
    expect(resolveStyle(time(0, {}), undefined, "area")).toBe("area");
  });
});

describe("foldRows", () => {
  it("sums what does not fit into Other", () => {
    const folded = foldRows(spending, 2);
    expect(folded.keys).toEqual(["Food", "Other"]);
    expect(folded.series[0].values).toEqual([30, 100]);
    expect(folded.colors).toHaveLength(2);
    expect(foldRows(spending, 3)).toBe(spending);
  });
});

describe("saved styles", () => {
  beforeEach(() => {
    localStorage.clear();
    chartStyles._reset();
  });

  it("ignores broken or unknown saved styles", () => {
    for (const raw of [null, "", "{", "null", "[]", "7", '"line"', '["line"]']) expect(parseChartStyles(raw)).toEqual({});
    expect(parseChartStyles('{"a":"line","b":"pie3d","c":4,"d":null}')).toEqual({ a: "line" });
  });

  it("remembers a style per chart", () => {
    chartStyles.set("a", "bars");
    chartStyles.set("b", "dots");
    chartStyles._reset();
    expect(chartStyles.getState()).toEqual({ a: "bars", b: "dots" });
    localStorage.setItem(CHART_STYLES_KEY, "{broken");
    chartStyles._reset();
    expect(chartStyles.getState()).toEqual({});
  });
});
