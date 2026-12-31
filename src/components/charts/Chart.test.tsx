import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Chart, ChartPlot } from "./Chart";
import { fittingStyles, type ChartData, type ChartStyle } from "./data";
import { StylePicker } from "./StylePicker";

if (!window.PointerEvent) window.PointerEvent = MouseEvent as unknown as typeof PointerEvent;

const DAYS = ["2025-12-30", "2025-12-31", "2026-01-01", "2026-01-04"];
const flow: ChartData = {
  kind: "time",
  keys: DAYS,
  series: [
    { id: "in", name: "Income", color: "green", stack: 1, values: [10, 0, 30, 5] },
    { id: "out", name: "Expenses", color: "red", stack: -1, values: [4, 8, 0, 9] },
    { id: "net", name: "Net", color: "blue", dashed: true, values: [6, -8, 30, null] },
  ],
};
const single: ChartData = { kind: "time", keys: DAYS, series: [{ id: "s", name: "Savings", color: "green", values: [5, -5, 0, 12] }] };
const spending: ChartData = { kind: "category", keys: ["Food", "Rent"], series: [{ id: "spent", name: "Spent", color: "red", values: [30, 90] }], colors: ["red", "blue"] };
const one = (data: ChartData): ChartData => ({ ...data, keys: data.keys.slice(0, 1), series: data.series.map((s) => ({ ...s, values: s.values.slice(0, 1) })) });
const plot = (data: ChartData, style: ChartStyle, width = 300, animate = false) => (
  <ChartPlot data={data} style={style} width={width} height={160} animate={animate} label="Chart" format={(v) => `$${v}`} />
);

describe("ChartPlot", () => {
  for (const [name, data] of Object.entries({ flow, single, spending, "one day": one(single), "one day of flow": one(flow), "one category": one(spending) })) {
    for (const style of fittingStyles(data)) {
      it(`draws ${name} as ${style} at any width`, () => {
        for (const width of [60, 300, 900]) {
          const { container, unmount } = render(plot(data, style, width));
          expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined/);
          const marks = container.querySelectorAll("g path, g circle, g rect");
          expect(marks.length).toBeGreaterThan(0);
          unmount();
        }
      });
    }
  }

  it("shows the full date and every value on hover, and hides again at once", () => {
    const { container } = render(plot(flow, "bars"));
    const hit = [...container.querySelectorAll("rect")].at(-1)!;
    hit.getBoundingClientRect = () => ({ left: 0, top: 0, width: 250 }) as DOMRect;
    fireEvent.pointerMove(hit, { clientX: 1 });
    const tip = container.querySelector(".glass-tooltip") as HTMLElement;
    expect(tip).toHaveTextContent("Tue, Dec 30, 2025");
    expect(tip).toHaveTextContent("Income: $10");
    fireEvent.pointerLeave(hit);
    expect(tip.style.opacity).toBe("0");
  });

  it("plays the entrance once, then a short switch, and nothing when still", () => {
    const { container, rerender } = render(plot(single, "line", 300, true));
    expect(container.querySelector(".fin-chart-wipe")).not.toBeNull();
    rerender(plot(single, "bars", 300, true));
    expect(container.querySelector(".chart-style-in")).not.toBeNull();
    rerender(plot(single, "line", 300, true));
    expect(container.querySelector(".fin-chart-wipe")).toBeNull();
    rerender(plot(single, "area", 300, false));
    expect(container.querySelector(".chart-style-in")).toBeNull();
  });
});

describe("Chart", () => {
  const original = globalThis.ResizeObserver;
  beforeEach(() => {
    vi.useFakeTimers();
    globalThis.ResizeObserver = class {
      constructor(private cb: ResizeObserverCallback) {}
      observe() {
        this.cb([{ contentRect: { width: 320 } } as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      unobserve() {}
      disconnect() {}
    };
  });
  afterEach(() => {
    vi.useRealTimers();
    globalThis.ResizeObserver = original;
  });

  it("says so when there is nothing to draw", () => {
    render(<Chart data={{ ...single, keys: [], series: [{ ...single.series[0], values: [] }] }} style="line" height={100} title="Savings" empty="No transactions" />);
    expect(screen.getByText("No transactions")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("holds the space while loading", () => {
    const { container } = render(<Chart data={single} style="line" height={100} title="Savings" loading />);
    expect(container.querySelector(".skeleton-shimmer")).toHaveStyle({ height: "100px" });
  });

  it("draws a style that fits when asked for one that does not", () => {
    const { container } = render(<Chart data={spending} style="ridgeline" height={100} title="Spending" />);
    act(() => void vi.advanceTimersByTime(200));
    expect(screen.getByRole("img")).toHaveAccessibleName("Spending: Food 30, Rent 90");
    expect(container).toHaveTextContent("Food");
  });
});

describe("StylePicker", () => {
  it("offers only what fits and reports the choice", () => {
    const onChange = vi.fn();
    render(
      <TooltipProvider>
        <StylePicker data={spending} value="radial" onChange={onChange} />
      </TooltipProvider>,
    );
    expect(screen.getAllByRole("radio").map((r) => r.getAttribute("aria-label"))).toEqual(["Bars", "Radial", "Lollipop"]);
    expect(screen.getByRole("radio", { name: "Radial" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "Bars" }));
    expect(onChange).toHaveBeenCalledWith("bars");
  });
});
