import { describe, expect, it } from "vitest";
import { buildRecurrence, parseRecurrence } from "./useGoogleCalendar";

describe("repeat until", () => {
  it("ends a timed series at the end of the chosen local day", () => {
    const rule = buildRecurrence("DAILY", "2026-11-10");
    const until = /UNTIL=(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/.exec(rule![0])!;
    const [y, mo, d, h, mi, s] = until.slice(1).map(Number);
    expect(new Date(Date.UTC(y, mo - 1, d, h, mi, s))).toEqual(new Date(2026, 10, 10, 23, 59, 59));
    expect(parseRecurrence(rule).until).toBe("2026-11-10");
  });

  it("uses the plain date for an all-day series", () => {
    const rule = buildRecurrence("WEEKLY", "2026-11-10", 1, true);
    expect(rule![0]).toMatch(/UNTIL=20261110(;|$)/);
    expect(parseRecurrence(rule).until).toBe("2026-11-10");
  });
});
