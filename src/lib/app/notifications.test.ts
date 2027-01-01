import { beforeEach, describe, expect, it } from "vitest";
import type { Task } from "@/contexts/AppContext";
import type { CalendarEvent } from "@/hooks/useGoogleCalendar";
import { DEFAULT_WORK, DEFAULT_BREAK, type PomodoroState } from "../tasks/pomodoro";
import type { PortalState } from "../portal/portalStore";
import type { Habit } from "../orbit/habits";
import {
  TASK_GRACE_MS,
  habitReminderAlerts,
  eventAlerts,
  pomodoroAlert,
  portalAlerts,
  takeUnsent,
  taskDueAlerts,
  taskEndsOnDate,
  taskReminderAlerts,
} from "./notifications";

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "t1",
    name: "File taxes",
    startDate: "2026-10-05",
    startTime: "09:00",
    endDate: "2026-10-05",
    endTime: "17:00",
    priority: "medium",
    categoryId: "work",
    completed: false,
    ...overrides,
  };
}

function event(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  const start = new Date("2026-10-05T15:00:00");
  return {
    id: "e1",
    calendarId: "primary",
    summary: "Dentist",
    description: "",
    location: "",
    allDay: false,
    startDate: "2026-10-05",
    startTime: "15:00",
    endDate: "2026-10-05",
    endTime: "16:00",
    startISO: start.toISOString(),
    endISO: new Date(start.getTime() + 3600000).toISOString(),
    recurrence: null,
    recurringEventId: null,
    htmlLink: "",
    ...overrides,
  };
}

const at = (local: string) => new Date(local);

describe("taskEndsOnDate", () => {
  it("is the end date for a one-off task", () => {
    const t = task({ startDate: "2026-10-03", endDate: "2026-10-05" });
    expect(taskEndsOnDate(t, "2026-10-05")).toBe(true);
    expect(taskEndsOnDate(t, "2026-10-04")).toBe(false);
  });

  it("follows a weekly repeat, ending each occurrence after the same span", () => {
    // Monday to Tuesday, every Monday.
    const t = task({ startDate: "2026-10-05", endDate: "2026-10-06", repeat: { kind: "weekly", weekdays: [1] } });
    expect(taskEndsOnDate(t, "2026-10-13")).toBe(true);
    expect(taskEndsOnDate(t, "2026-10-12")).toBe(false);
  });

  it("only has the pending occurrence for an after-completion repeat", () => {
    const t = task({ repeat: { kind: "after", every: 3 } });
    expect(taskEndsOnDate(t, "2026-10-05")).toBe(true);
    expect(taskEndsOnDate(t, "2026-10-08")).toBe(false);
  });
});

describe("taskDueAlerts", () => {
  it("announces a task once its end time passes, for the grace period", () => {
    const t = task();
    expect(taskDueAlerts([t], at("2026-10-05T16:59:00"))).toEqual([]);
    const [alert] = taskDueAlerts([t], at("2026-10-05T17:00:30"));
    expect(alert).toEqual({ key: "task:t1:2026-10-05", title: "Due now: File taxes", body: "Due at 5:00 PM" });
    const late = new Date(at("2026-10-05T17:00:00").getTime() + TASK_GRACE_MS + 1000);
    expect(taskDueAlerts([t], late)).toEqual([]);
  });

  it("stays quiet for a snoozed task", () => {
    expect(taskDueAlerts([task({ someday: true })], at("2026-10-05T17:01:00"))).toEqual([]);
    expect(taskDueAlerts([task({ snoozedUntil: "2026-10-06" })], at("2026-10-05T17:01:00"))).toEqual([]);
    expect(taskDueAlerts([task({ snoozedUntil: "2026-10-05" })], at("2026-10-05T17:01:00"))).toHaveLength(1);
  });

  it("skips completed tasks and names high priority", () => {
    expect(taskDueAlerts([task({ completed: true })], at("2026-10-05T17:01:00"))).toEqual([]);
    const [alert] = taskDueAlerts([task({ priority: "urgent" })], at("2026-10-05T17:01:00"));
    expect(alert.body).toBe("Due at 5:00 PM · urgent priority");
  });

  it("keeps a due time just before midnight past the date change", () => {
    const t = task({ endTime: "23:55" });
    const [alert] = taskDueAlerts([t], at("2026-10-06T00:02:00"));
    expect(alert.key).toBe("task:t1:2026-10-05");
  });

  it("gives each repeat its own key", () => {
    const t = task({ repeat: { kind: "days", every: 1 } });
    expect(taskDueAlerts([t], at("2026-10-07T17:01:00"))[0].key).toBe("task:t1:2026-10-07");
  });
});

describe("taskReminderAlerts", () => {
  const before = { when: "before", lead: 30 } as const;
  const dayStart = { when: "dayStart", lead: 30 } as const;

  it("reminds within the lead before a timed task is due", () => {
    expect(taskReminderAlerts([task()], at("2026-10-05T16:29:00"), before)).toEqual([]);
    expect(taskReminderAlerts([task()], at("2026-10-05T16:40:00"), before)).toEqual([
      { key: "remind:t1:2026-10-05", title: "Due soon: File taxes", body: "Due at 5:00 PM, in 20 min" },
    ]);
    expect(taskReminderAlerts([task()], at("2026-10-05T17:00:00"), before)).toEqual([]);
  });

  it("reaches across midnight in before mode", () => {
    const t = task({ startDate: "2026-10-06", endDate: "2026-10-06", endTime: "00:15" });
    const [alert] = taskReminderAlerts([t], at("2026-10-05T23:50:00"), before);
    expect(alert.key).toBe("remind:t1:2026-10-06");
  });

  it("reminds from the start of the due day, untimed tasks included", () => {
    expect(taskReminderAlerts([task()], at("2026-10-05T00:05:00"), dayStart)).toHaveLength(1);
    expect(taskReminderAlerts([task()], at("2026-10-04T23:59:00"), dayStart)).toEqual([]);
    expect(taskReminderAlerts([task()], at("2026-10-05T17:00:00"), dayStart)).toEqual([]);
    const [alert] = taskReminderAlerts([task({ endTime: "", priority: "high" })], at("2026-10-05T20:00:00"), dayStart);
    expect(alert).toEqual({ key: "remind:t1:2026-10-05", title: "Due today: File taxes", body: "Due today · high priority" });
  });

  it("skips completed and snoozed tasks", () => {
    expect(taskReminderAlerts([task({ completed: true })], at("2026-10-05T09:00:00"), dayStart)).toEqual([]);
    expect(taskReminderAlerts([task({ someday: true })], at("2026-10-05T09:00:00"), dayStart)).toEqual([]);
  });
});

describe("eventAlerts", () => {
  it("reminds within the lead time and not before or after the start", () => {
    const e = event({ location: "Main St" });
    expect(eventAlerts([e], at("2026-10-05T14:29:00"), 30)).toEqual([]);
    const [alert] = eventAlerts([e], at("2026-10-05T14:30:00"), 30);
    expect(alert).toEqual({
      key: `event:primary:e1:${e.startISO}`,
      title: "Dentist",
      body: "In 30 min, at 3:00 PM · Main St",
    });
    expect(eventAlerts([e], at("2026-10-05T15:00:00"), 30)).toEqual([]);
  });

  it("says the time actually left when opened late", () => {
    const [alert] = eventAlerts([event()], at("2026-10-05T14:52:00"), 30);
    expect(alert.body).toBe("In 8 min, at 3:00 PM");
  });

  it("formats long leads in hours", () => {
    const [alert] = eventAlerts([event()], at("2026-10-05T13:30:00"), 120);
    expect(alert.body).toBe("In 1 h 30 min, at 3:00 PM");
  });

  it("reminds at the start with a zero lead", () => {
    expect(eventAlerts([event()], at("2026-10-05T14:59:00"), 0)).toEqual([]);
    expect(eventAlerts([event()], at("2026-10-05T15:00:10"), 0)[0].body).toBe("Now, at 3:00 PM");
  });

  it("skips all-day events", () => {
    expect(eventAlerts([event({ allDay: true })], at("2026-10-05T14:45:00"), 30)).toEqual([]);
  });

  it("reminds ten minutes before leave-by time when travel is known", () => {
    const e = event({ location: "Main St" });
    const travel = { "Main St": 45 };
    expect(eventAlerts([e], at("2026-10-05T14:04:00"), 30, travel)).toEqual([]);
    const [alert] = eventAlerts([e], at("2026-10-05T14:05:00"), 30, travel);
    expect(alert.body).toBe("In 55 min, at 3:00 PM · Leave by 2:15 PM (45 min drive) · Main St");
    expect(eventAlerts([e], at("2026-10-05T14:20:00"), 30, travel)[0].body).toContain("Leave now");
  });

  it("falls back to the default lead when travel is unknown", () => {
    const e = event({ location: "Somewhere" });
    expect(eventAlerts([e], at("2026-10-05T14:05:00"), 30, { "Main St": 45 })).toEqual([]);
    expect(eventAlerts([e], at("2026-10-05T14:30:00"), 30, { "Main St": 45 })).toHaveLength(1);
  });
});

describe("pomodoroAlert", () => {
  const base: PomodoroState = {
    phase: "focus",
    running: true,
    remaining: 1,
    workDuration: DEFAULT_WORK,
    breakDuration: DEFAULT_BREAK,
    task: null,
  };

  it("announces the end of focus and of a break", () => {
    const afterFocus = { ...base, running: false, phase: "break" as const, remaining: DEFAULT_BREAK };
    expect(pomodoroAlert(base, afterFocus)?.body).toBe("Time for a 5 min break.");
    const breakRunning = { ...afterFocus, running: true };
    const afterBreak = { ...base, running: false, remaining: DEFAULT_WORK };
    expect(pomodoroAlert(breakRunning, afterBreak)?.body).toBe("Ready for 25 min of focus?");
  });

  it("stays quiet for pause, reset and ticks", () => {
    expect(pomodoroAlert(base, { ...base, running: false })).toBeNull();
    expect(pomodoroAlert(base, { ...base, running: false, remaining: DEFAULT_WORK })).toBeNull();
    expect(pomodoroAlert(base, { ...base, remaining: 0 })).toBeNull();
  });
});

describe("portalAlerts", () => {
  const discord = { id: "discord", name: "Discord", url: "https://discord.com/app" };
  const state = (over: Partial<PortalState>): PortalState => ({
    apps: [discord],
    activeId: "discord",
    badges: {},
    reported: { discord: true },
    occluders: 0,
    onScreen: false,
    ...over,
  });

  it("counts only the rise", () => {
    const [alert] = portalAlerts(state({ badges: { discord: 2 } }), state({ badges: { discord: 5 } }));
    expect(alert).toEqual({ key: "portal:discord", title: "Discord", body: "3 new · 5 unread" });
    expect(portalAlerts(state({ badges: { discord: 5 } }), state({ badges: { discord: 4 } }))).toEqual([]);
  });

  it("treats the first title after loading as the baseline", () => {
    expect(portalAlerts(state({ reported: {} }), state({ badges: { discord: 7 } }))).toEqual([]);
  });

  it("announces a new dot but not a dot that stays", () => {
    expect(portalAlerts(state({}), state({ badges: { discord: "dot" } }))[0].body).toBe("New activity");
    expect(portalAlerts(state({ badges: { discord: 1 } }), state({ badges: { discord: "dot" } }))).toEqual([]);
  });

  it("skips apps with notifications off", () => {
    const off = { ...discord, notify: false as const };
    expect(portalAlerts(state({ apps: [off] }), state({ apps: [off], badges: { discord: 1 } }))).toEqual([]);
  });
});

describe("takeUnsent", () => {
  beforeEach(() => localStorage.clear());

  it("returns each key once, across reloads, and forgets old keys", () => {
    const a = { key: "task:t1:2026-10-05", title: "a", body: "" };
    expect(takeUnsent([a], 1000)).toEqual([a]);
    expect(takeUnsent([a], 2000)).toEqual([]);
    const threeDays = 3 * 24 * 60 * 60 * 1000;
    expect(takeUnsent([a], 1000 + threeDays)).toEqual([a]);
  });
});

describe("habitReminderAlerts", () => {
  const habit: Habit = {
    id: "h1",
    name: "Read",
    color: "hsl(190 95% 82%)",
    position: 0,
    createdAt: new Date("2026-10-01T12:00:00").toISOString(),
    archivedAt: null,
  };
  const at = (time: string) => new Date(`2026-10-05T${time}:00`);
  const reminders = { h1: { time: "20:00", perDay: 2 } };

  it("stays quiet before the reminder time and once the habit is ticked", () => {
    expect(habitReminderAlerts([habit], [], reminders, at("19:59"))).toEqual([]);
    expect(habitReminderAlerts([habit], [{ habitId: "h1", day: "2026-10-05" }], reminders, at("20:30"))).toEqual([]);
    expect(habitReminderAlerts([habit], [], {}, at("20:30"))).toEqual([]);
  });

  it("reminds once an hour up to the daily limit", () => {
    expect(habitReminderAlerts([habit], [], reminders, at("20:00")).map((a) => a.key)).toEqual(["habit:h1:2026-10-05:0"]);
    expect(habitReminderAlerts([habit], [], reminders, at("21:15")).map((a) => a.key)).toEqual(["habit:h1:2026-10-05:1"]);
    expect(habitReminderAlerts([habit], [], reminders, at("22:00"))).toEqual([]);
    expect(habitReminderAlerts([habit], [], { h1: { time: "20:00", perDay: 0 } }, at("23:30"))).toHaveLength(1);
  });

  it("tags a launch reminder with the launch, past the limit too", () => {
    const [alert] = habitReminderAlerts([habit], [], reminders, at("23:00"), "abc");
    expect(alert.key).toBe("habit:h1:2026-10-05:launch:abc");
    expect(alert.title).toBe("Habit: Read");
  });

  it("skips archived habits", () => {
    const archived = { ...habit, archivedAt: new Date("2026-10-04T12:00:00").toISOString() };
    expect(habitReminderAlerts([archived], [], reminders, at("20:30"))).toEqual([]);
  });
});

it("a task without dates never ends on a day, and does not throw", () => {
  expect(taskEndsOnDate({ startDate: "", endDate: "" }, "2026-10-05")).toBe(false);
});
