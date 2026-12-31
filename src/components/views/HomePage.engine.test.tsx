import { beforeEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { CardDef } from "@/components/cards/card";
import { TooltipProvider } from "@/components/ui/tooltip";
import { toLocalDateStr } from "@/lib/utils";

const today = toLocalDateStr();
const tasks = Array.from({ length: 5 }, (_, i) => ({ id: `t${i}`, name: `Task ${i}`, completed: false, priority: "medium", startDate: today, endDate: today, startTime: "", endTime: "", estimateMinutes: null, recurrence: null }));

vi.mock("@/components/cards/CardControls", () => ({ CardControls: () => null }));
vi.mock("@/components/cards/PresetMenu", () => ({ PresetMenu: () => null }));
vi.mock("@/components/cards/CardGrid", () => ({
  CardGrid: ({ cards }: { cards: CardDef[] }) => <>{cards.find((c) => c.id === "engine")!.render({ w: 1, h: 1, settings: {} })}</>,
}));
vi.mock("@/contexts/AppContext", async (original) => ({
  ...(await original<object>()),
  useTasks: (select?: (all: unknown[]) => unknown) => (select ? select(tasks) : tasks),
  useAppActions: () => ({ completeTask: vi.fn() }),
  useAppLoading: () => false,
}));
vi.mock("@/hooks/useTodayCapacity", async (original) => ({
  ...(await original<object>()),
  useTodayCapacity: () => ({ freeMinutes: 120, plannedMinutes: 60, remainingWindowMinutes: 240, slackMinutes: 60, unestimated: 5, fits: true, windowOver: false, hourKey: 1, events: [] }),
}));

const { default: HomePage } = await import("./HomePage");

beforeEach(() => localStorage.clear());

it("lists three tasks, the free and planned time and the next task at 1x1", () => {
  render(<HomePage />, { wrapper: TooltipProvider });
  expect(screen.getAllByRole("button", { name: /^Complete Task/ })).toHaveLength(3);
  expect(document.querySelector("p.italic")?.textContent).toMatch(/Task \d/);
  expect(screen.getByText(/unestimated/)).toHaveTextContent(/2h free · .*1h planned · 5 unestimated · Fits/);
});
