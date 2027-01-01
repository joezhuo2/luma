import { beforeEach, describe, expect, it, vi } from "vitest";
import { perfSettings } from "@/lib/settings/perfSettings";

const range = { calendarId: "primary", timeMin: "2026-11-01T00:00:00Z", timeMax: "2026-12-01T00:00:00Z" };
const event = { id: "e1", summary: "Standup" };

vi.mock("@/lib/data/apiRequest", () => ({
  apiRequest: vi.fn(async () => ({ events: [event] })),
  shouldRetry: () => false,
}));

async function load() {
  vi.resetModules();
  return import("@/hooks/useGoogleCalendar");
}

beforeEach(() => {
  localStorage.clear();
  perfSettings._reset();
});

describe("calendar events cache", () => {
  it("serves the last fetched events after a reload, until cleared", async () => {
    let gcal = await load();
    expect(gcal.calendarEventsQuery(range).initialData()).toBeUndefined();
    await gcal.calendarEventsQuery(range).queryFn();

    gcal = await load();
    expect(gcal.calendarEventsQuery(range).initialData()?.events).toEqual([event]);
    expect(gcal.calendarEventsQuery(range).initialDataUpdatedAt()).toBeTypeOf("number");

    gcal.clearCalendarCache();
    expect(gcal.calendarEventsQuery(range).initialData()).toBeUndefined();
  });

  it("saves and serves nothing while the switch is off", async () => {
    perfSettings.setSwitch("cacheCalendar", false);
    const gcal = await load();
    await gcal.calendarEventsQuery(range).queryFn();
    expect(localStorage.getItem("luna:calendar-events-cache")).toBeNull();
    expect(gcal.calendarEventsQuery(range).initialData()).toBeUndefined();
  });
});
