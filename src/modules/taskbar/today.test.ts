import { describe, expect, it } from "vitest";
import type { FinancialCategory, Task, Transaction } from "@/contexts/AppContext";
import type { CalendarEvent } from "@/hooks/useGoogleCalendar";
import type { MailItem } from "@/lib/mail/mail";
import type { TradeEvent } from "@/lib/trades/trades";
import { LIMITS, eventsPart, gapPart, githubPart, hexColor, ledgerPart, mailPart, moneyPart, orbitPart, pagesPart, parseQuizId, quizId, tasksPart, weatherIcon } from "./today";

const now = new Date(2026, 11, 10, 10, 0).getTime();
const task = (over: Partial<Task>): Task => ({ id: "t", name: "Task", startDate: "2026-12-10", startTime: "09:00", endDate: "2026-12-10", endTime: "17:00", priority: "medium", categoryId: "", completed: false, ...over });
const event = (start: string, end: string): CalendarEvent => ({
  id: "e", calendarId: "c", summary: "Meet", description: "", location: "", allDay: false, startDate: "2026-12-10", startTime: start, endDate: "2026-12-10", endTime: end,
  startISO: `2026-12-10T${start}:00`, endISO: `2026-12-10T${end}:00`, recurrence: null, recurringEventId: null, htmlLink: "",
});

const own = { rules: { on: true, maxTrades: 2, maxLosses: 1, riskPct: 1, stopPct: 20, lastEntry: null }, accountSize: null };

describe("today parts", () => {
  it("picks an icon from the weather code", () => {
    expect([0, 30, 2, 12, 16, 19, 24, 43].map(weatherIcon)).toEqual(["sun", "moon", "partly", "rain", "snow", "storm", "fog", "wind"]);
  });

  it("marks review requests and issues", () => {
    const item = { number: 1, title: "x", url: "https://github.com/a/b/pull/1", repo: "a/b", updatedAt: "" };
    const part = githubPart({ reviews: [item], issues: [item] });
    expect([part.unread, part.items.map((i) => i.kind)]).toEqual([2, ["pr", "issue"]]);
  });

  it("merges events and open tasks as millisecond times and caps them", () => {
    const list = eventsPart([event("11:00", "12:00")], [task({}), task({ id: "done", completed: true })], now);
    expect(list.map((e) => [e.kind, e.at])).toEqual([["event", new Date(2026, 11, 10, 11).getTime()], ["task", new Date(2026, 11, 10, 17).getTime()]]);
    expect(eventsPart([], [task({ repeat: { kind: "every", days: 1 } as unknown as Task["repeat"] }), ...Array.from({ length: 400 }, (_, i) => task({ id: `${i}` }))], now)).toHaveLength(LIMITS.events);
  });

  it("finds the gap before the next event with a task that fits", () => {
    const window = { start: 540, end: 1020 };
    const gap = gapPart([event("11:00", "12:00")], [task({ id: "long", priority: "urgent", estimateMinutes: 120 }), task({ id: "short", estimateMinutes: 30 })], window, now);
    expect(gap).toEqual({ until: new Date(2026, 11, 10, 11).getTime(), task: { id: "short", title: "Task", minutes: 30 } });
    expect(gapPart([event("09:30", "10:30")], [], window, now)).toBeNull();
  });

  it("reports habits due today with their streak", () => {
    const habit = { id: "h", name: "Read", color: "", position: 0, createdAt: "2026-12-01T00:00:00Z", archivedAt: null };
    const part = orbitPart([habit], [{ habitId: "h", day: "2026-12-09" }, { habitId: "h", day: "2026-12-10" }], 4, "2026-12-10");
    expect(part).toEqual({ habits: [{ id: "h", name: "Read", done: true, streak: 2 }], mood: 4 });
  });

  it("totals only what closed today", () => {
    const fill = (id: string, side: "buy" | "sell", price: number, time: string): TradeEvent => ({ id, source: "csv", account: "TFSA", status: "filled", side, orderType: "market", symbol: "NVDA", quantity: 2, price, currency: "USD", time } as TradeEvent);
    const part = ledgerPart([fill("1", "buy", 10, "2026-12-09T15:00:00Z"), fill("2", "sell", 15, "2026-12-10T15:00:00Z")], [], now, own, Date.parse("2026-12-10T14:00:00Z"));
    expect([part?.unread, part?.rules]).toEqual([1, { trades: 0, maxTrades: 2, losses: 0, alerts: [] }]);
    expect([part?.pl, part?.symbols, part?.fills.map((f) => f.id)]).toEqual([10, [{ symbol: "NVDA", pl: 10 }], ["2", "1"]]);
    expect(ledgerPart([], [], now, own, 0)).toBeNull();
    expect(ledgerPart([fill("1", "buy", 10, "2026-12-09T15:00:00Z")], [], now, { ...own, rules: { ...own.rules, on: false } }, 0)).toMatchObject({ unread: 0, rules: null });
  });

  it("lists at most eight open tasks of today, the most pressing first, with overdue ones marked", () => {
    const tasks = [
      task({ id: "done", completed: true }),
      task({ id: "later", startDate: "2026-12-12", endDate: "2026-12-12" }),
      task({ id: "noon", startTime: "12:00" }),
      task({ id: "late", startDate: "2026-12-08", endDate: "2026-12-08" }),
      task({ id: "urgent", priority: "urgent", startTime: "" }),
      ...Array.from({ length: 9 }, (_, i) => task({ id: `low${i}`, priority: "low" })),
    ];
    const part = tasksPart(tasks, now);
    expect([part.today, part.all, part.items.length]).toEqual([11, 13, LIMITS.items]);
    expect(part.items.slice(0, 3)).toEqual([
      { id: "urgent", title: "Task", detail: "", overdue: false },
      { id: "late", title: "Task", detail: "Was due Dec 8", overdue: true },
      { id: "noon", title: "Task", detail: "12:00 PM", overdue: false },
    ]);
    expect(part.upcoming).toBe(0);
  });

  it("lists upcoming tasks with their day once nothing is left for today", () => {
    const on = (id: string, day: string, over: Partial<Task> = {}) => task({ id, startDate: day, endDate: day, ...over });
    const later = [
      task({ id: "done", completed: true }),
      on("far", "2027-02-01"),
      on("asleep", "2026-12-12", { snoozedUntil: "2026-12-12" }),
      on("sat", "2026-12-12", { startTime: "" }),
      on("tomorrow", "2026-12-11"),
    ];
    expect(tasksPart(later, now)).toEqual({
      today: 0,
      all: 3,
      upcoming: 2,
      items: [
        { id: "tomorrow", title: "Task", detail: "Tomorrow, 9:00 AM", overdue: false },
        { id: "sat", title: "Task", detail: "Sat, Dec 12", overdue: false },
      ],
    });
    expect(tasksPart([...later, on("late", "2026-12-08")], now)).toMatchObject({ upcoming: 0, items: [{ id: "late" }] });
    expect(tasksPart(Array.from({ length: 12 }, (_, i) => on(`${i}`, "2026-12-11")), now)).toMatchObject({ upcoming: 12, items: { length: LIMITS.items } });
  });

  it("keeps interviews, follow-ups and coming deliveries", () => {
    const mail = (id: string, over: Partial<MailItem>) => ({ id, subject: id, from: id, fromAddress: id, receivedAt: "2026-12-09T12:00:00Z", category: "job", company: id, ...over }) as MailItem;
    const list = mailPart([mail("a", { jobStatus: "interview" }), mail("b", { jobStatus: "applied", receivedAt: "2026-11-01T12:00:00Z" }), mail("c", { category: "order", deliveryDate: "2026-12-11" })], now, Date.parse("2026-12-01T00:00:00Z"));
    expect(list.map((m) => [m.id, m.kind, m.unread])).toEqual([["c", "delivery", true], ["a", "interview", true], ["b", "followup", false]]);
  });

  it("is null with nothing in The Vault", () => {
    expect(moneyPart([], [], [], now, { period: "7d", cadPerUsd: 1.4 })).toBeNull();
  });

  it("sums cash flow and spending over the period picked", () => {
    const tx = (date: string, amount: number, type: Transaction["type"] = "expense", categoryId = "food") => ({ id: date, name: "x", date, amount, type, categoryId }) as Transaction;
    const list = [tx("2026-12-10", 5), tx("2026-12-04", 7, "expense", "gone"), tx("2026-12-05", 50, "income"), tx("2026-12-03", 100), tx("2026-12-11", 100)];
    const cats = [{ id: "food", name: "Food", color: "hsl(25 95% 53%)" }] as FinancialCategory[];
    const week = moneyPart([], list, cats, now, { period: "7d", cadPerUsd: 1.4 })!;
    expect(week.period).toBe("Past 7 days");
    expect(week.flow).toHaveLength(7);
    expect(week.flow[0]).toEqual({ day: "Fri, Dec 4", income: 0, spent: 7 });
    expect(week.spending).toEqual([{ name: "Uncategorised", value: 7, color: hexColor("hsl(217 33% 40%)") }, { name: "Food", value: 5, color: "#f97415" }]);
    expect(moneyPart([], list, cats, now, { period: "3m", cadPerUsd: 1.4 })!.flow.map((f) => [f.day, f.spent])).toEqual([["Oct", 0], ["Nov", 0], ["Dec", 112]]);
    expect([hexColor("#abc"), hexColor("#A1b2c3"), hexColor("red")]).toEqual(["#aabbcc", "#A1b2c3", "#808080"]);
  });

  it("caps pages and round-trips quiz ids", () => {
    const notes = Array.from({ length: 400 }, (_, i) => ({ path: `${i}.md`, title: `${i}` }));
    expect(pagesPart([{ id: "home", label: "Home" }], [task({})], notes)).toHaveLength(LIMITS.pages);
    expect(parseQuizId(quizId("ECE150", "trees", "q1", null))).toEqual({ course: "ECE150", topic: "trees", question: "q1", deadline: null });
    expect(parseQuizId("nope")).toBeNull();
  });
});
