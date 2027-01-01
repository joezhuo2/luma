import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import type { Task } from "@/contexts/AppContext";

const tasks: Task[] = [
  {
    id: "t1",
    name: "File taxes",
    startDate: "2026-10-05",
    startTime: "09:00",
    endDate: "2026-10-05",
    endTime: "17:00",
    priority: "medium",
    categoryId: "work",
    completed: false,
  },
];
vi.mock("@/contexts/AppContext", () => ({ useTasks: () => tasks }));
vi.mock("@/hooks/useGoogleCalendar", () => ({
  calendarEventsQuery: () => ({ queryKey: ["events"], queryFn: () => ({ events: [] }) }),
  calendarWasConnected: () => false,
  useCalendarStatus: () => ({ data: undefined }),
}));
const habitsData = {
  habits: [{ id: "h1", name: "Read", color: "", position: 0, createdAt: "2026-10-01T12:00:00Z", archivedAt: null }],
  checks: [] as { habitId: string; day: string }[],
};
vi.mock("@/hooks/useHabits", () => ({ useHabitsData: () => ({ data: habitsData }) }));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: undefined }) }));
vi.mock("@/lib/native/platform", () => ({ isDesktop: () => false, usesSidecar: () => false }));

const shown = vi.fn();
class FakeNotification {
  static permission = "granted";
  constructor(title: string) {
    shown(title);
  }
}

import NotificationScheduler from "./NotificationScheduler";
import { notifySettings } from "@/lib/settings/notifySettings";
import { habitReminders } from "@/lib/orbit/habitReminders";

const flush = () => act(async () => undefined);

beforeEach(() => {
  localStorage.clear();
  notifySettings._reset();
  habitReminders._reset();
  shown.mockReset();
  vi.stubGlobal("Notification", FakeNotification);
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(new Date("2026-10-05T16:40:00"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("NotificationScheduler task reminders", () => {
  it("holds a reminder through Do Not Disturb and shows it once it ends", async () => {
    notifySettings.setFlag("doNotDisturb", true);
    render(<NotificationScheduler />);
    await flush();
    expect(shown).not.toHaveBeenCalled();

    act(() => notifySettings.setFlag("doNotDisturb", false));
    await act(async () => vi.advanceTimersByTime(30 * 1000));
    expect(shown).toHaveBeenCalledWith("Due soon: File taxes");

    await act(async () => vi.advanceTimersByTime(30 * 1000));
    expect(shown).toHaveBeenCalledTimes(1);
  });
});

describe("NotificationScheduler Do Not Disturb schedule", () => {
  it("holds a reminder until the scheduled quiet hours end", async () => {
    notifySettings.setFlag("dndSchedule", true);
    notifySettings.setDndTime("dndFrom", "16:00");
    notifySettings.setDndTime("dndTo", "16:45");
    render(<NotificationScheduler />);
    await flush();
    expect(shown).not.toHaveBeenCalled();

    await act(async () => vi.advanceTimersByTime(6 * 60 * 1000));
    expect(shown).toHaveBeenCalledWith("Due soon: File taxes");
    expect(shown).toHaveBeenCalledTimes(1);
  });
});

describe("NotificationScheduler habit reminders", () => {
  it("reminds about a habit not ticked by its time, once per hour slot", async () => {
    habitReminders.setTime("h1", "16:30");
    render(<NotificationScheduler />);
    await flush();
    expect(shown).toHaveBeenCalledWith("Habit: Read");

    await act(async () => vi.advanceTimersByTime(30 * 1000));
    expect(shown.mock.calls.filter(([t]) => t === "Habit: Read")).toHaveLength(1);
  });
});

describe("NotificationScheduler habit startup reminders", () => {
  it("shows one launch reminder past the daily count, and none with habit reminders off", async () => {
    habitReminders.setTime("h1", "12:00");
    notifySettings.setFlag("habitReminderStartup", true);
    const { unmount } = render(<NotificationScheduler />);
    await flush();
    expect(shown.mock.calls.filter(([t]) => t === "Habit: Read")).toHaveLength(1);
    await act(async () => vi.advanceTimersByTime(30 * 1000));
    expect(shown.mock.calls.filter(([t]) => t === "Habit: Read")).toHaveLength(1);
    unmount();

    shown.mockReset();
    notifySettings.setFlag("habitReminders", false);
    habitReminders.setTime("h1", "16:30");
    render(<NotificationScheduler />);
    await flush();
    expect(shown).not.toHaveBeenCalledWith("Habit: Read");
  });
});
