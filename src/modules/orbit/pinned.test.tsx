import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CardContext, cardSettings } from "@/components/cards/card";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { CardValues } from "@/lib/cards/cardLayout";
import { buildReview, type ReviewPeriod } from "@/lib/orbit/orbitReview";
import { orbitStore } from "@/lib/orbit/orbitStore";
import cards from "./cards";

const asked = vi.hoisted(() => [] as string[]);
vi.mock("./OrbitPage", () => {
  throw new Error("a pinned card loaded the page");
});
vi.mock("@/hooks/useSeenNow", () => ({ useSeenNow: () => new Date("2026-10-14T12:00:00") }));
vi.mock("@/hooks/useOrbitReview", () => ({
  OrbitHistoryError: class extends Error {},
  useOrbitReview: (period: ReviewPeriod) => {
    asked.push(period.kind);
    const review = buildReview(period, { completions: [], focus: [], tasks: [], transactions: [], notes: [], events: [], today: "2026-10-14" });
    return {
      review: { ...review, stats: { ...review.stats, done: 12 }, completedTitles: Array.from({ length: 12 }, (_, i) => `Done ${i + 1}`) },
      loading: false,
      historyError: null,
      vaultUnavailable: false,
      calendarConnected: false,
    };
  },
}));

const tasks = cards.find((c) => c.id === "tasks")!;
const onOpen = vi.fn();
const show = (w: number, h: number, saved: CardValues = {}) =>
  render(
    <TooltipProvider>
      <CardContext.Provider value={{ label: "Tasks", title: "Tasks", onOpen }}>{tasks.render({ w, h, settings: cardSettings(tasks.settings, saved) })}</CardContext.Provider>
    </TooltipProvider>,
  );

beforeAll(async () => {
  await import("./TasksCard");
}, 60_000);

beforeEach(() => {
  asked.length = 0;
  localStorage.clear();
  orbitStore._reload();
  onOpen.mockClear();
});

describe("an Orbit card pinned without its page", () => {
  it("shows the counts alone when small", async () => {
    show(1, 1);
    expect(await screen.findByText("completed")).toBeInTheDocument();
    expect(screen.queryByText("Done 1")).toBeNull();
  });

  it("lists more names the larger it is", async () => {
    const small = show(2, 1);
    await screen.findByText("Done 1");
    const few = screen.getAllByText(/^Done \d/).length;
    small.unmount();
    show(2, 3);
    await screen.findByText("Done 1");
    expect(screen.getAllByText(/^Done \d/).length).toBeGreaterThan(few);
  });

  it("follows its own period and opens the page on it", async () => {
    show(1, 1, { period: "monthly" });
    await screen.findByText("completed");
    expect(new Set(asked)).toEqual(new Set(["monthly"]));
    fireEvent.click(screen.getByRole("button", { name: /Tasks/ }));
    expect(onOpen).toHaveBeenCalled();
    expect(orbitStore.getState().view).toBe("monthly");
  });
});
