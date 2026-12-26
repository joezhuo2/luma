import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dayDrafts, daysToOffer, isOutdated, msToNextOffer, offerLabel, runningDay, type DayDraft } from "./draftDays";

const none = { since: "2026-01-01", done: [] as string[] };
const draft = (over: Partial<DayDraft> = {}): DayDraft => ({ text: "x", notes: "", by: "plain", aiFailed: false, missing: [], edited: false, at: new Date("2026-12-26T20:10:00").getTime(), ...over });

beforeEach(() => {
  localStorage.clear();
  dayDrafts._reset();
});
afterEach(() => vi.unstubAllEnvs());

describe("daysToOffer", () => {
  it("offers today only from 8 PM", () => {
    expect(daysToOffer(new Date("2026-12-26T19:59:00"), none)[0]).toBe("2026-12-25");
    expect(daysToOffer(new Date("2026-12-26T20:00:00"), none)[0]).toBe("2026-12-26");
  });

  it("keeps the evening's day until 5 AM, then calls it yesterday", () => {
    const late = new Date("2026-12-27T01:30:00");
    const morning = new Date("2026-12-27T05:00:00");
    expect(runningDay(late)).toBe("2026-12-26");
    expect(daysToOffer(late, none)[0]).toBe("2026-12-26");
    expect(offerLabel("2026-12-26", late)).toBe("Today");
    expect(daysToOffer(morning, none)[0]).toBe("2026-12-26");
    expect(offerLabel("2026-12-26", morning)).toBe("Yesterday");
  });

  it("goes back three missed days, newest first, without the finished ones", () => {
    const now = new Date("2026-12-26T09:00:00");
    expect(daysToOffer(now, none)).toEqual(["2026-12-25", "2026-12-24", "2026-12-23"]);
    expect(daysToOffer(now, { ...none, done: ["2026-12-25"] })).toEqual(["2026-12-24", "2026-12-23"]);
  });

  it("asks a new install about yesterday only", () => {
    expect(daysToOffer(new Date("2026-12-26T09:00:00"), { since: null, done: [] })).toEqual(["2026-12-25"]);
  });
});

describe("msToNextOffer", () => {
  it("waits for the next 5 AM or 8 PM, over a clock change too", () => {
    const hour = 3_600_000;
    expect(msToNextOffer(new Date("2026-12-26T04:00:00"))).toBe(hour);
    expect(msToNextOffer(new Date("2026-12-26T19:00:00"))).toBe(hour);
    expect(msToNextOffer(new Date("2026-12-26T20:00:00"))).toBe(9 * hour);
    vi.stubEnv("TZ", "America/Toronto");
    expect(msToNextOffer(new Date("2026-10-31T20:00:00"))).toBe(10 * hour);
  });
});

describe("drafts", () => {
  it("rewrites an evening's draft once the day is over, unless it was edited", () => {
    const morning = new Date("2026-12-27T08:00:00");
    expect(isOutdated(draft(), "2026-12-26", new Date("2026-12-27T01:00:00"))).toBe(false);
    expect(isOutdated(draft(), "2026-12-26", morning)).toBe(true);
    expect(isOutdated(draft({ edited: true }), "2026-12-26", morning)).toBe(false);
    expect(isOutdated(draft({ at: morning.getTime() }), "2026-12-26", morning)).toBe(false);
  });

  it("stays on the device until finished, and can be reopened", () => {
    dayDrafts.save("2026-12-26", draft());
    dayDrafts.edit("2026-12-26", { text: "mine", edited: true });
    dayDrafts._reset();
    expect(dayDrafts.getState().drafts["2026-12-26"]).toMatchObject({ text: "mine", edited: true });
    dayDrafts.finish("2026-12-26");
    expect(dayDrafts.getState()).toMatchObject({ drafts: {}, done: ["2026-12-26"] });
    dayDrafts.reopen("2026-12-26", draft());
    expect(dayDrafts.getState().done).toEqual([]);
  });
});
