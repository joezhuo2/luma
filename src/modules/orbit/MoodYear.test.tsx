import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { TodayEntry } from "@/lib/obsidian/dailyNote";
import type { Review } from "@/lib/orbit/orbitReview";
import { MoodBar } from "@/modules/orbit/MoodBar";
import { moodColor } from "@/modules/orbit/moodScale";
import { MoodYear } from "@/modules/orbit/MoodYear";
import { RING, yearRing } from "@/modules/orbit/yearRing";

let result: { entries: Map<string, TodayEntry>; loading: boolean; failed: boolean };
vi.mock("@/modules/orbit/useDayEntries", () => ({ useDayEntries: () => result }));

const review = { period: { kind: "yearly", key: "2026", start: "2026-01-01", end: "2026-12-31" } } as Review;
const entry = (mood: number, extra: Partial<TodayEntry> = {}): TodayEntry => ({ focus: "", reflection: "", mood, ...extra });
const show = () => render(<MoodYear review={review} showOnMount={false} />);
const dot = (day: string) => document.querySelector(`[data-day="${day}"]`)!;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-29T12:00:00"), toFake: ["Date"] });
  result = { entries: new Map([["2026-12-28", entry(4)], ["2026-12-29", entry(9, { moodTags: ["calm"], moodNote: "Shipped it" })]]), loading: false, failed: false };
});

describe("yearRing", () => {
  it("gives every day its own place inside the ring", () => {
    for (const [year, days] of [["2026", 365], ["2028", 366]] as const) {
      const ring = yearRing(year);
      expect(ring).toHaveLength(days);
      expect(Math.max(...ring.map((a) => Math.hypot(a.x - RING / 2, a.y - RING / 2) + a.r))).toBeLessThan(RING / 2 - 24);
      const gaps = ring.flatMap((a, i) => ring.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r));
      expect(Math.min(...gaps.slice(0, 50_000))).toBeGreaterThan(0);
      expect(Math.min(...gaps.slice(50_000))).toBeGreaterThan(0);
    }
  });
});

describe("MoodYear", () => {
  it("colours logged days, shows the average, and a day's details on hover", () => {
    show();
    expect(dot("2026-12-29").getAttribute("fill")).toBe(moodColor(9));
    expect(dot("2026-12-27").getAttribute("fill")).toBeNull();
    expect(screen.getByText("6.5")).toBeTruthy();
    fireEvent.pointerMove(dot("2026-12-29"));
    expect(screen.getByText("Tue, Dec 29")).toBeTruthy();
    expect(screen.getByText("Great")).toBeTruthy();
    expect(screen.getByText("calm")).toBeTruthy();
    expect(screen.getByText("Shipped it")).toBeTruthy();
    fireEvent.pointerMove(dot("2026-12-31"));
    expect(screen.getByText("Still to come")).toBeTruthy();
  });

  it("moves by day and week with the arrow keys, and stays in the year", () => {
    show();
    const group = screen.getByRole("group");
    fireEvent.keyDown(group, { key: "ArrowLeft" });
    fireEvent.keyDown(group, { key: "ArrowUp" });
    expect(screen.getByText("Tue, Dec 22")).toBeTruthy();
    for (let i = 0; i < 3; i++) fireEvent.keyDown(group, { key: "ArrowDown" });
    expect(screen.getByText("Tue, Dec 29")).toBeTruthy();
  });

  it("says when nothing is logged or the notes cannot be read", () => {
    result = { entries: new Map(), loading: false, failed: false };
    const { unmount } = show();
    expect(screen.getByText("No moods logged in 2026")).toBeTruthy();
    unmount();
    result = { ...result, failed: true };
    show();
    expect(screen.getByText(/Connect a vault/)).toBeTruthy();
  });
});

describe("MoodBar", () => {
  const bar = (mood: number | null, disabled = false) => {
    const onMood = vi.fn();
    render(<TooltipProvider><MoodBar mood={mood} onMood={onMood} disabled={disabled} /></TooltipProvider>);
    const slider = screen.getByRole("slider");
    slider.getBoundingClientRect = () => ({ left: 100, width: 200 }) as DOMRect;
    return { onMood, slider };
  };

  it("sets the step under the pointer, and follows it only while held", () => {
    const { onMood, slider } = bar(null);
    let held = false;
    slider.setPointerCapture = () => void (held = true);
    slider.hasPointerCapture = () => held;
    const move = (type: "pointerDown" | "pointerMove", clientX: number) => {
      const e = new MouseEvent(type.toLowerCase(), { bubbles: true, clientX, button: 0 });
      fireEvent(slider, e);
    };
    move("pointerMove", 150);
    expect(onMood).not.toHaveBeenCalled();
    move("pointerDown", 239);
    move("pointerMove", 900);
    move("pointerMove", 20);
    expect(onMood.mock.calls.flat()).toEqual([7, 10, 1]);
  });

  it("works with the keyboard and leaves a disabled bar alone", () => {
    const { onMood, slider } = bar(7);
    for (const key of ["ArrowRight", "ArrowLeft", "Home", "End", "Delete", "a"]) fireEvent.keyDown(slider, { key });
    expect(onMood.mock.calls.flat()).toEqual([8, 6, 1, 10, null]);
  });

  it("ignores everything while disabled", () => {
    const { onMood, slider } = bar(7, true);
    fireEvent.keyDown(slider, { key: "End" });
    fireEvent.pointerDown(slider, { clientX: 150 });
    expect(onMood).not.toHaveBeenCalled();
  });
});
