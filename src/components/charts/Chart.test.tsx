import { Profiler } from "react";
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

  it("stops the halo pulse once the hover marker has faded out, and restarts it on the next hover", () => {
    const { container } = render(plot(single, "area", 300, true));
    const hit = [...container.querySelectorAll("rect")].at(-1)!;
    hit.getBoundingClientRect = () => ({ left: 0, top: 0, width: 232 }) as DOMRect;
    const halo = () => container.querySelector(".chart-hover-halo");
    const ended = (propertyName: string) => Object.assign(new Event("transitionend", { bubbles: true }), { propertyName });
    fireEvent.pointerMove(hit, { clientX: 10 });
    expect(halo()).not.toBeNull();
    fireEvent.pointerLeave(hit);
    const marker = halo()!.closest<SVGGElement>("g[style*='opacity']")!;
    expect(marker.style.opacity).toBe("0");
    act(() => void marker.querySelector("line")!.dispatchEvent(ended("transform")));
    expect(halo()).not.toBeNull();
    act(() => void marker.dispatchEvent(ended("opacity")));
    expect(halo()).toBeNull();
    fireEvent.pointerMove(hit, { clientX: 10 });
    expect(halo()).not.toBeNull();
  });

  it("keeps the tooltip while the pointer crosses the gaps between dots", () => {
    const { container } = render(plot(single, "dots"));
    const hit = [...container.querySelectorAll("rect")].at(-1)!;
    hit.getBoundingClientRect = () => ({ left: 0, top: 0 }) as DOMRect;
    const dot = container.querySelectorAll("rect")[0];
    const x = Number(dot.getAttribute("x")) + 2;
    const from = Number(dot.getAttribute("y")) + 2;
    for (let y = from; y < from + 30; y += 0.5) {
      fireEvent.pointerMove(hit, { clientX: x, clientY: y });
      expect((container.querySelector(".glass-tooltip") as HTMLElement).style.opacity).toBe("1");
    }
    fireEvent.pointerMove(hit, { clientX: 290, clientY: 5 });
    expect((container.querySelector(".glass-tooltip") as HTMLElement).style.opacity).toBe("0");
  });

  it("does not redraw while the pointer moves over the empty part", () => {
    const redraw = vi.fn();
    const { container } = render(<Profiler id="dots" onRender={redraw}>{plot(single, "dots")}</Profiler>);
    const hit = [...container.querySelectorAll("rect")].at(-1)!;
    hit.getBoundingClientRect = () => ({ left: 0, top: 0 }) as DOMRect;
    const dot = container.querySelectorAll("rect")[0];
    fireEvent.pointerMove(hit, { clientX: Number(dot.getAttribute("x")) + 2, clientY: Number(dot.getAttribute("y")) + 2 });
    fireEvent.pointerMove(hit, { clientX: 200, clientY: 5 });
    redraw.mockClear();
    for (let x = 200; x < 290; x++) fireEvent.pointerMove(hit, { clientX: x, clientY: 5 });
    expect(redraw.mock.calls.length).toBeLessThanOrEqual(1);
  });

  for (const style of fittingStyles(flow)) {
    it(`reads each point of ${style} with the keyboard`, () => {
      const { container } = render(plot(flow, style));
      const chart = screen.getByRole("slider", { name: "Chart" });
      expect(chart).toHaveAttribute("tabindex", "0");
      fireEvent.keyDown(chart, { key: "Home" });
      expect(chart.getAttribute("aria-valuetext")).toMatch(/^Tue, Dec 30, 2025: Income \$10/);
      expect(container.querySelector(".glass-tooltip")).toHaveTextContent("Tue, Dec 30, 2025");
      fireEvent.keyDown(chart, { key: "ArrowLeft" });
      expect(chart).toHaveAttribute("aria-valuenow", "1");
      fireEvent.keyDown(chart, { key: "ArrowRight" });
      expect(chart.getAttribute("aria-valuetext")).toContain("Wed, Dec 31, 2025");
      fireEvent.blur(chart);
      expect((container.querySelector(".glass-tooltip") as HTMLElement).style.opacity).toBe("0");
    });
  }

  it("prints the numbers above bars where they fit, on a fixed scale", () => {
    const rain: ChartData = { kind: "time", keys: ["1 PM", "2 PM"], series: [{ id: "r", name: "Rain", color: "blue", values: [10, 5] }] };
    const draw = (width: number) => (
      <ChartPlot data={rain} style="bars" width={width} height={160} animate={false} label="Rain" format={(v) => `${v}%`} max={100} numbers />
    );
    const { container, rerender } = render(draw(300));
    const texts = () => [...container.querySelectorAll("text")].map((t) => t.textContent);
    expect(texts()).toEqual(expect.arrayContaining(["10%", "5%", "100"]));
    rerender(draw(60));
    expect(texts()).not.toContain("10%");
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
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
  });

  it("holds the space while loading", () => {
    const { container } = render(<Chart data={single} style="line" height={100} title="Savings" loading />);
    expect(container.querySelector(".skeleton-shimmer")).toHaveStyle({ height: "100px" });
  });

  it("draws a style that fits when asked for one that does not", () => {
    const { container } = render(<Chart data={spending} style="ridgeline" height={100} title="Spending" />);
    act(() => void vi.advanceTimersByTime(200));
    expect(screen.getByRole("slider")).toHaveAccessibleName("Spending: Food 30, Rent 90");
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

  it("is one Tab stop and moves with the arrow keys", () => {
    const onChange = vi.fn();
    render(
      <TooltipProvider>
        <StylePicker data={spending} value="radial" onChange={onChange} />
      </TooltipProvider>,
    );
    expect(screen.getAllByRole("radio").map((r) => r.tabIndex)).toEqual([-1, 0, -1]);
    const radial = screen.getByRole("radio", { name: "Radial" });
    radial.focus();
    fireEvent.keyDown(radial, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("lollipop");
    expect(screen.getByRole("radio", { name: "Lollipop" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("radio", { name: "Lollipop" }), { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("bars");
  });
});
