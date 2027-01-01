import { afterEach, describe, expect, it, vi } from "vitest";
import type { PcTimes } from "@/lib/orbit/activity";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { estimateSlept, sleepStats, sleptBetween, wokeBy } from "./sleep";

const at = (local: string) => new Date(local).getTime() / 1000;
function pc(...spans: [string, string][]): PcTimes {
  const active: PcTimes["active"] = {};
  for (const [from, to] of spans) (active[toLocalDateStr(new Date(from))] ??= []).push([at(from), at(to)]);
  return { apps: {}, active };
}

afterEach(() => vi.unstubAllEnvs());

describe("sleptBetween", () => {
  it("counts a start later than the end from the evening before", () => {
    expect(sleptBetween("2026-12-26", "23:40", "07:10").hours).toBe(7.5);
    expect(sleptBetween("2026-12-26", "02:00", "09:30").hours).toBe(7.5);
  });

  it("counts real hours over a clock change", () => {
    vi.stubEnv("TZ", "America/Toronto");
    expect(sleptBetween("2026-11-01", "23:00", "07:00").hours).toBe(9);
    expect(sleptBetween("2026-03-08", "23:00", "07:00").hours).toBe(7);
  });
});

describe("estimateSlept", () => {
  it("reads the night, not the day out after it", () => {
    const times = pc(["2026-12-25T20:00:00", "2026-12-25T23:40:00"], ["2026-12-26T07:10:00", "2026-12-26T08:00:00"], ["2026-12-26T17:30:00", "2026-12-26T19:00:00"]);
    expect(estimateSlept(times, "2026-12-26")).toEqual({ from: "23:40", to: "07:10", hours: 7.5, estimate: true });
  });

  it("does not take an evening away as sleep when the PC is used past midnight", () => {
    const evening: [string, string][] = [["2026-12-25T18:30:00", "2026-12-25T19:00:00"], ["2026-12-26T00:30:00", "2026-12-26T03:00:00"]];
    expect(estimateSlept(pc(...evening), "2026-12-26")).toBeNull();
    expect(estimateSlept(pc(...evening, ["2026-12-26T11:00:00", "2026-12-26T12:00:00"]), "2026-12-26")).toMatchObject({ from: "03:00", to: "11:00", hours: 8 });
  });

  it("knows nothing without PC times", () => {
    expect(estimateSlept(undefined, "2026-12-26")).toBeNull();
    expect(estimateSlept(pc(), "2026-12-26")).toBeNull();
  });
});

describe("wokeBy", () => {
  const night = (up: string) => pc(["2026-12-25T21:00:00", "2026-12-25T23:00:00"], [up, "2026-12-26T09:00:00"], ["2026-12-26T17:00:00", "2026-12-26T18:00:00"]);

  it("allows the grace and no more", () => {
    expect(wokeBy(night("2026-12-26T05:50:00"), "2026-12-26", "06:00", 30)).toBe("05:50");
    expect(wokeBy(night("2026-12-26T06:30:00"), "2026-12-26", "06:00", 30)).toBe("06:30");
    expect(wokeBy(night("2026-12-26T06:31:00"), "2026-12-26", "06:00", 30)).toBeNull();
  });

  it("does not count still being up after midnight", () => {
    expect(wokeBy(pc(["2026-12-25T19:00:00", "2026-12-25T20:00:00"], ["2026-12-26T00:30:00", "2026-12-26T02:00:00"]), "2026-12-26", "06:00", 30)).toBeNull();
  });

  it("follows the local clock on the day it changes", () => {
    vi.stubEnv("TZ", "America/Toronto");
    expect(wokeBy(pc(["2026-10-31T21:00:00", "2026-10-31T23:00:00"], ["2026-11-01T06:20:00", "2026-11-01T07:00:00"]), "2026-11-01", "06:00", 30)).toBe("06:20");
  });
});

describe("sleepStats", () => {
  it("averages bedtimes across midnight and measures the drift", () => {
    const nights = ["23:40", "23:50", "00:20", "00:30"].map((from, i) => {
      const day = addDays("2026-12-20", i);
      return { day, slept: sleptBetween(day, from, "08:00") };
    });
    expect(sleepStats(nights)).toMatchObject({ nights: 4, bedtime: "00:05", drift: 40 });
    expect(sleepStats(nights.slice(0, 3))?.drift).toBeNull();
    expect(sleepStats([])).toBeNull();
  });
});
