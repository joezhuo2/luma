import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { act, fireEvent, render as rtlRender, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { buildReview, inProgressPeriod, latestReadyPeriod, type ReviewKind, type ReviewPeriod } from "@/lib/orbit/orbitReview";
import type { OrbitReviewResult } from "@/hooks/useOrbitReview";
import { arrange, overlaps, readingOrder } from "@/lib/cards/cardLayout";
import { orbitStore } from "@/lib/orbit/orbitStore";

const now = new Date("2026-10-14T12:00:00");
let still = false;
let budgets: { name: string; budget: number; spent: number }[] | undefined;
const status: Record<ReviewKind, "loading" | "ready"> = { weekly: "ready", monthly: "ready", yearly: "ready" };

const result = (period: ReviewPeriod): OrbitReviewResult => {
  const loading = status[period.kind] === "loading";
  return {
    review: loading
      ? null
      : buildReview(period, { completions: [], focus: [], tasks: [], transactions: [], notes: [], events: [], today: "2026-10-14", budgets }),
    loading,
    historyError: null,
    vaultUnavailable: false,
    calendarConnected: false,
  };
};

vi.mock("@/hooks/useOrbitReview", () => ({
  useNow: () => now,
  useOrbitReview: (period: ReviewPeriod) => result(period),
  OrbitHistoryError: class extends Error {},
}));
vi.mock("@/lib/app/appActivity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/app/appActivity")>()),
  useAppActivity: () => ({ visible: true, still }),
}));
vi.mock("@/modules/orbit/TodayCard", () => ({ TodayCard: () => null }));
vi.mock("@/modules/orbit/HabitsCard", () => ({ HabitsCard: () => null }));
vi.mock("@/modules/orbit/MoodCard", () => ({ MoodCard: () => null }));
vi.mock("@/modules/orbit/MoodYear", () => ({ MoodYearCard: () => null }));
vi.mock("@/modules/orbit/SleepCard", () => ({ SleepCard: () => null }));
vi.mock("@/modules/orbit/FinishedCard", () => ({ FinishedCard: () => null }));
vi.mock("@/modules/orbit/DayDraftCard", () => ({ DayDraftCard: () => null }));
vi.mock("@/modules/orbit/StudyCard", () => ({ StudyCard: () => null }));
vi.mock("@/modules/orbit/useDayDraft", () => ({ useOfferedDays: () => ({ days: [] }) }));
vi.mock("@/modules/orbit/useFinished", () => ({ useFinishedMarkdown: () => ({ markdown: null, loading: false }) }));
vi.mock("@/modules/orbit/useOrbitStudy", () => ({ useHasTopics: () => false, useStudyMarkdown: () => ({ markdown: null, loading: false }), withSection: (m: string) => m }));
vi.mock("@/hooks/useVault", () => ({ useCreateNote: () => ({ mutate: vi.fn(), isPending: false }), vaultErrorCode: () => null }));
vi.mock("@/hooks/useShortcut", () => ({ useShortcut: () => {} }));

const { default: OrbitPage, cardsFor } = await import("./OrbitPage");

const wrap = (ui: ReactElement) => <TooltipProvider>{ui}</TooltipProvider>;
const render = (ui: ReactElement) => {
  const view = rtlRender(wrap(ui));
  return { ...view, rerender: (next: ReactElement) => view.rerender(wrap(next)) };
};

const skeleton = () => screen.queryByText("Loading the review");
const tasksCard = () => screen.queryByText("completed");

describe("The Orbit money card budgets", () => {
  beforeEach(() => {
    localStorage.clear();
    orbitStore._reload();
    still = false;
    status.weekly = status.monthly = status.yearly = "ready";
    budgets = [{ name: "Dining", budget: 100, spent: 120 }];
  });
  afterEach(() => {
    budgets = undefined;
  });

  it("lists each budget with its spending and percentage", () => {
    render(<OrbitPage />);
    expect(screen.getByRole("list", { name: "Budgets" })).toHaveTextContent("Dining$120.00 of $100.00 · 120%");
  });
});

describe("The Orbit loading skeleton", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    orbitStore._reload();
    still = false;
    status.weekly = status.monthly = status.yearly = "ready";
  });
  afterEach(() => vi.useRealTimers());

  it("shows on opening the page until the review is in", () => {
    status.weekly = "loading";
    const { rerender } = render(<OrbitPage />);
    expect(skeleton()).toBeTruthy();
    expect(tasksCard()).toBeNull();

    status.weekly = "ready";
    rerender(<OrbitPage />);
    expect(skeleton()).toBeNull();
    expect(tasksCard()).toBeTruthy();
  });

  it("replaces the old review after it fades out when switching to one still loading", () => {
    status.yearly = "loading";
    const { rerender } = render(<OrbitPage />);
    expect(tasksCard()).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Yearly" }));
    // The old review is still fading out.
    expect(skeleton()).toBeNull();
    act(() => vi.advanceTimersByTime(200));
    expect(skeleton()).toBeTruthy();
    expect(tasksCard()).toBeNull();
    expect(screen.getByText(/Yearly review/)).toBeTruthy();

    status.yearly = "ready";
    rerender(<OrbitPage />);
    expect(skeleton()).toBeNull();
    expect(tasksCard()).toBeTruthy();
  });

  it("shows at once in performance mode", () => {
    still = true;
    status.monthly = "loading";
    render(<OrbitPage />);
    fireEvent.click(screen.getByRole("tab", { name: "Monthly" }));
    expect(skeleton()).toBeTruthy();
  });

  it("does not show when switching to a review already loaded", () => {
    render(<OrbitPage />);
    fireEvent.click(screen.getByRole("tab", { name: "Monthly" }));
    act(() => vi.advanceTimersByTime(200));
    expect(skeleton()).toBeNull();
    expect(tasksCard()).toBeTruthy();
  });
});

describe("The Orbit reflection", () => {
  it("keeps the text when the page closes and opens again", () => {
    localStorage.clear();
    orbitStore._reload();
    still = true;
    status.weekly = "ready";
    const note = () => document.getElementById("orbit-note") as HTMLTextAreaElement;
    const back = () => note() ?? fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
    const first = render(<OrbitPage />);
    back();
    fireEvent.change(note(), { target: { value: "Good week" } });
    first.unmount();
    render(<OrbitPage />);
    back();
    expect(note().value).toBe("Good week");
  });
});

describe("The Orbit opened from a pinned card", () => {
  it("lands on the last finished period for Reflect & export", () => {
    localStorage.clear();
    orbitStore._reload();
    status.weekly = "ready";
    orbitStore.land("finished");
    render(<OrbitPage />);
    expect(document.getElementById("orbit-note")).not.toBeNull();
    expect(orbitStore.getState().landing).toBeNull();
  });
});

describe("The Orbit default layout", () => {
  const filled = (period: ReviewPeriod): OrbitReviewResult => {
    const full = result(period);
    return { ...full, review: { ...full.review!, insights: ["a"], estimates: [{}], habits: [{}] } as unknown as OrbitReviewResult["review"] };
  };
  const always = ["day-draft", "today", "habits", "tasks", "focus", "finished", "money", "trends", "insights", "study", "notes", "estimates", "habit-review", "agenda"];

  it.each([
    ["weekly", false, ["mood", "sleep", "reflect"]],
    ["weekly", true, ["mood", "sleep"]],
    ["monthly", false, ["mood", "sleep", "reflect"]],
    ["yearly", false, ["mood-year", "reflect"]],
  ] as [ReviewKind, boolean, string[]][])("%s, in progress %s: every card, no overlap", (kind, inProgress, more) => {
    status[kind] = "ready";
    const period = (inProgress && inProgressPeriod(kind, now)) || latestReadyPeriod(kind, now);
    const cards = cardsFor({ result: filled(period), period, inProgress, habitGrid: kind === "weekly" ? "weekly" : "monthly" }, { draft: true, topics: true });
    const placed = arrange({ cards: {}, hidden: [], settings: {} }, cards);
    expect(Object.keys(placed).sort()).toEqual([...always, ...more].sort());
    const rects = Object.values(placed);
    expect(rects.some((a, i) => rects.some((b, j) => j > i && overlaps(a, b)))).toBe(false);
    expect(readingOrder(placed).slice(0, 3)).toEqual(["day-draft", "today", "habits"]);
  });

  it("leaves out cards with nothing to show", () => {
    const period = latestReadyPeriod("weekly", now);
    const ids = cardsFor({ result: { ...result(period), vaultUnavailable: true }, period, inProgress: true, habitGrid: "weekly" }, { draft: false, topics: false }).map((c) => c.id);
    expect(ids).toEqual(["today", "habits", "tasks", "focus", "finished", "money", "trends", "sleep", "notes", "agenda"]);
  });
});
