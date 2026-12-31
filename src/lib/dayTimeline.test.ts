import { describe, expect, it } from "vitest";
import type { Task } from "@/contexts/AppContext";
import type { CalendarEvent } from "@/hooks/useGoogleCalendar";
import { EMPTY_JOB } from "@/modules/jobs/model";
import { DAY_SECTIONS, dayRows, isPast, msToNextChange, nextRow, NO_DAY, type DayInput } from "./dayTimeline";

const DAY = "2026-12-31";
const event = (id: string, startTime: string, endTime: string, over: Partial<CalendarEvent> = {}) =>
  ({ id, calendarId: "c", summary: id, description: "", location: "", allDay: false, startDate: DAY, startTime, endDate: DAY, endTime, startISO: "", endISO: "", ...over }) as CalendarEvent;
const task = (id: string, endTime: string, over: Partial<Task> = {}) => ({ id, name: id, startDate: DAY, startTime: "08:00", endDate: DAY, endTime, priority: "medium", categoryId: "c", completed: false, ...over }) as Task;
const rows = (input: Partial<DayInput>, sections = DAY_SECTIONS as readonly (typeof DAY_SECTIONS)[number][]) => dayRows(DAY, { ...NO_DAY, ...input }, sections);

describe("day timeline", () => {
  const input: Partial<DayInput> = {
    events: [event("Standup", "10:00", "10:30"), event("Holiday", "", "", { allDay: true })],
    tasks: [task("Report", "17:00"), task("Early", "09:00", { completed: true }), task("Other day", "09:00", { endDate: "2027-01-02" })],
    recurring: [{ id: "r1", name: "Rent", amount: 900, type: "expense", categoryId: null, accountId: null, interval: "monthly", startDate: DAY, nextDate: DAY }] as DayInput["recurring"],
    jobs: [{ ...EMPTY_JOB, company: "Fern", status: "talking", call_at: `${DAY}T14:00`, path: "Jobs/fern.md" }] as DayInput["jobs"],
  };

  it("puts every section in one order, untimed first", () => {
    expect(rows(input).map((r) => r.title)).toEqual(["Holiday", "Rent", "Early", "Standup", "Fern", "Report"]);
    expect(rows(input, ["tasks"]).map((r) => r.title)).toEqual(["Early", "Report"]);
  });

  it("knows what is past and what is next", () => {
    const list = rows(input);
    const at = (title: string) => list.find((r) => r.title === title)!;
    expect(isPast(at("Standup"), "10:29")).toBe(false);
    expect(isPast(at("Standup"), "10:30")).toBe(true);
    expect(isPast(at("Report"), "18:00")).toBe(false);
    expect(isPast(at("Early"), "08:00")).toBe(true);
    expect(nextRow(list, "10:15")?.title).toBe("Standup");
    expect(nextRow(list, "10:30")?.title).toBe("Fern");
    expect(nextRow([], "10:30")).toBeNull();
  });

  it("keeps a bill that was logged today, and shows each bill once", () => {
    const rent = { ...input.recurring![0], nextDate: "2027-01-31" };
    const logged = [{ id: "x", name: "Rent", date: DAY, sourceId: `rec:r1:${DAY}` }] as unknown as DayInput["transactions"];
    expect(rows({ recurring: [rent], transactions: logged }).map((r) => r.title)).toEqual(["Rent"]);
    expect(rows({ recurring: [rent] })).toEqual([]);

    const bill = (id: string, from: string, subject: string) => ({ id, from, subject, category: "bill", dueDate: DAY, receivedAt: `${DAY}T08:00:00Z`, url: "" });
    const mail = [bill("1", "Rogers", "Your Rogers bill is ready"), bill("2", "Hydro", "Your bill is ready"), bill("3", "Water", "Your bill is ready"), bill("4", "Water", "Your bill is ready")] as unknown as DayInput["mail"];
    const rogers = { ...rent, id: "r2", name: "Rogers", nextDate: DAY };
    expect(rows({ recurring: [rogers], mail }).map((r) => [r.title, r.detail].join(" "))).toEqual([expect.stringContaining("Rogers"), "Your bill is ready Hydro", "Your bill is ready Water"]);
  });

  it("compares bills by amount, and by name either way round", () => {
    const planned = (id: string, name: string, amount: number) => ({ ...input.recurring![0], id, name, amount, nextDate: DAY });
    const bill = (from: string, amount?: string) => ({ id: from, from, subject: "Your bill is ready", amount, category: "bill", dueDate: DAY, receivedAt: `${DAY}T08:00:00Z`, url: "" });
    const count = (recurring: unknown, mail: unknown) => rows({ recurring, mail: [mail] } as Partial<DayInput>).length;
    expect(count([planned("a", "Rent", 900)], bill("City Rent-A-Car", "$212.40"))).toBe(2);
    expect(count([planned("a", "Rent", 900)], bill("City Rent-A-Car"))).toBe(2);
    expect(count([planned("a", "Rogers Wireless", 80)], bill("Rogers", "$80.00"))).toBe(1);
    expect(count([planned("a", "Rogers Wireless", 80)], bill("Rogers"))).toBe(1);
    expect(count([planned("a", "Rogers Wireless", 80)], bill("Rogers", "$45.00"))).toBe(2);
    expect(count([planned("a", "Hydro", 80)], bill("Hydro", "$92.10"))).toBe(1);
  });

  it("splits an event at midnight", () => {
    const late = event("Party", "22:00", "01:00", { endDate: "2027-01-01" });
    expect(rows({ events: [late] })[0]).toMatchObject({ time: "22:00", end: "24:00" });
    expect(dayRows("2027-01-01", { ...NO_DAY, events: [late] }, DAY_SECTIONS)[0]).toMatchObject({ time: "00:00", end: "01:00" });
    const untilMidnight = event("Film", "21:00", "00:00", { endDate: "2027-01-01" });
    expect(dayRows("2027-01-01", { ...NO_DAY, events: [untilMidnight] }, DAY_SECTIONS)).toEqual([]);
  });

  it("wakes only when a row changes", () => {
    const list = rows({ events: [event("Standup", "10:00", "10:30")] });
    expect(msToNextChange(list, new Date(2026, 11, 31, 10, 0, 0))).toBe(30 * 60_000 + 50);
    expect(msToNextChange(list, new Date(2026, 11, 31, 11, 0, 0))).toBeNull();
  });

  it("shows a follow-up today, but not a call of another day", () => {
    const job = { ...EMPTY_JOB, company: "Moss", status: "applied" as const, path: "Jobs/moss.md" };
    const needs = [{ job, kind: "follow" as const, at: DAY }, { job: { ...job, path: "Jobs/oak.md", company: "Oak" }, kind: "call" as const, at: "2027-01-03" }];
    expect(rows({ needs })).toMatchObject([{ title: "Moss", detail: "Follow up" }]);
  });

  it("lists habits done and focus of the day only", () => {
    const out = rows({
      habits: [{ id: "h", name: "Read" }] as unknown as DayInput["habits"],
      checks: [{ habitId: "h", day: DAY }, { habitId: "h", day: "2026-12-30" }],
      focus: [{ id: "f", endedAt: new Date(2026, 11, 31, 9, 25).toISOString(), seconds: 1500, taskId: null, taskTitle: null }],
    });
    expect(out).toMatchObject([{ title: "Focus", time: "09:00", end: "09:25", done: true }, { title: "Read", done: true }]);
  });
});
