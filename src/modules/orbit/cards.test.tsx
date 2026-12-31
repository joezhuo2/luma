import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { toLocalDateStr } from "@/lib/utils";
import { HabitsCard } from "./HabitsCard";

const { setToday, setAmount, data } = vi.hoisted(() => ({ setToday: vi.fn(), setAmount: vi.fn(), data: { habits: [] as object[], checks: [] as object[] } }));
vi.mock("@/hooks/useHabits", async (original) => ({ ...(await original<object>()), useHabitsData: () => ({ data }), useHabitActions: () => ({ setToday, setAmount }) }));

const habit = (n: number, more = {}) => ({ id: `h${n}`, name: `Habit ${n}`, color: "hsl(200 80% 60%)", createdAt: "2020-01-01", archivedAt: null, days: null, weeklyTarget: null, target: null, unit: null, position: n, ...more });
const view = (items = 20) => render(<TooltipProvider><HabitsCard w={1} h={1} settings={{ period: "weekly", items }} /></TooltipProvider>);

beforeEach(() => {
  setToday.mockClear();
  setAmount.mockClear();
});

const cols = vi.hoisted(() => ({ now: 3 }));
vi.mock("@/components/cards/useColumns", () => ({ useColumns: () => cols.now }));

describe("Habits card at 1x1", () => {
  it("lists open habits first, as many as fit, then how many are left", () => {
    data.habits = [1, 2, 3, 4, 5].map((n) => habit(n));
    data.checks = [{ habitId: "h1", day: toLocalDateStr() }];
    view();
    expect(screen.getByText("of 5 done today")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Habit/ }).map((b) => b.textContent)).toEqual(["Habit 2", "Habit 3", "Habit 4"]);
    expect(screen.getByText("+2 more")).toBeInTheDocument();
  });

  it("keeps every habit and the week in a narrow window", () => {
    data.habits = Array.from({ length: 9 }, (_, i) => habit(i + 1));
    data.checks = [];
    cols.now = 1;
    view();
    cols.now = 3;
    expect(screen.getAllByRole("button", { name: /^Habit \d/ })).toHaveLength(9);
    expect(screen.getByRole("list", { name: "Habits this week" })).toBeInTheDocument();
  });

  it("keeps to Most rows in a narrow window", () => {
    data.habits = Array.from({ length: 9 }, (_, i) => habit(i + 1));
    data.checks = [];
    cols.now = 1;
    view(2);
    cols.now = 3;
    expect(screen.getAllByRole("button", { name: /^Habit \d/ })).toHaveLength(2);
    expect(screen.getByText("+7 more")).toBeInTheDocument();
  });

  it("ticks a habit, and fills one with a target", () => {
    data.habits = [habit(1), habit(2, { target: 8, unit: "cups" })];
    data.checks = [];
    view();
    fireEvent.click(screen.getByRole("button", { name: /Habit 1/ }));
    fireEvent.click(screen.getByRole("button", { name: /Habit 2/ }));
    expect(setToday).toHaveBeenCalledWith("h1", true);
    expect(setAmount).toHaveBeenCalledWith("h2", 8);
  });
});
