import { describe, expect, it } from "vitest";
import { axisLabels, fitText, fullKey, nearestPoint, pointXs, textWidth, tickLabels } from "./axis";

const days = (from: string, count: number, step = 1) =>
  Array.from({ length: count }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * step * 86_400_000).toISOString().slice(0, 10));

const SETS: Record<string, string[]> = {
  "the reported dates": ["2025-12-26", "2026-01-08", "2026-01-28", "2026-02-03", "2026-02-04", "2026-03-19", "2026-05-30"],
  "a year of days": days("2026-01-01", 365),
  "a month across new year": days("2026-12-15", 31),
  "months over three years": Array.from({ length: 30 }, (_, i) => `${2025 + Math.floor((i + 6) / 12)}-${String(((i + 6) % 12) + 1).padStart(2, "0")}`),
  "long names": ["Groceries and household", "WWWWWWWWWW", "Rent", "Transport", "Gifts"],
};

describe("axisLabels", () => {
  for (const [name, keys] of Object.entries(SETS)) {
    for (const width of [40, 90, 160, 240, 320, 480, 800, 1600]) {
      it(`keeps ${name} apart and inside ${width}px`, () => {
        const labels = axisLabels(keys, pointXs(keys, 50, 50 + width), 50, 50 + width);
        for (const l of labels) {
          expect(l.x - textWidth(l.text) / 2).toBeGreaterThanOrEqual(50 - 1e-6);
          expect(l.x + textWidth(l.text) / 2).toBeLessThanOrEqual(50 + width + 1e-6);
        }
        for (let i = 1; i < labels.length; i++) expect(labels[i].from - labels[i - 1].to).toBeGreaterThanOrEqual(10);
        if (labels.length) expect(labels[labels.length - 1].i).toBe(keys.length - 1);
        if (labels.length > 1) expect(labels[0].i).toBe(0);
      });
    }
  }

  it("keeps the first label at every left edge", () => {
    const keys = days("2026-07-20", 60);
    for (let left = 8; left < 80; left += 0.37) {
      for (const right of [312, 511.5, 892]) {
        const labels = axisLabels(keys, pointXs(keys, left, right), left, right);
        expect(labels[0].i).toBe(0);
        expect(labels.length).toBeGreaterThan(2);
        expect(axisLabels(["2026-07-20"], [left], left, right)).toHaveLength(1);
      }
    }
  });

  it("shows more labels as the width grows and never the raw date", () => {
    const keys = SETS["a year of days"];
    const at = (width: number) => axisLabels(keys, pointXs(keys, 0, width), 0, width);
    expect(at(240).length).toBeGreaterThan(2);
    expect(at(800).length).toBeGreaterThan(at(240).length);
    expect(at(800).map((l) => l.text).join()).not.toMatch(/\d{4}/);
  });

  it("writes the year only where it changes", () => {
    const keys = ["2025-12-26", "2026-01-28", "2026-03-01"];
    expect(axisLabels(keys, pointXs(keys, 0, 900), 0, 900).map((l) => l.text)).toEqual(["Dec 26", "Jan 28, 2026", "Mar 1"]);
    const months = ["2026-11", "2026-12", "2027-01", "2027-02"];
    expect(axisLabels(months, pointXs(months, 0, 900), 0, 900).map((l) => l.text)).toEqual(["Nov", "Dec", "Jan 2027", "Feb"]);
  });

  it("copes with none, one, and no room", () => {
    expect(axisLabels([], [], 0, 100)).toEqual([]);
    expect(axisLabels(["2026-01-28"], [50], 0, 100).map((l) => [l.text, l.x])).toEqual([["Jan 28", 50]]);
    expect(axisLabels(["2026-01-28"], [5], 0, 10)).toEqual([]);
  });
});

describe("axis helpers", () => {
  it("spaces dated points by time and other keys evenly", () => {
    expect(pointXs(["2026-01-01", "2026-01-02", "2026-01-11"], 0, 100)).toEqual([0, 10, 100]);
    expect(pointXs(["a", "b", "c"], 0, 100)).toEqual([0, 50, 100]);
    expect(pointXs(["2026-01-01"], 0, 100)).toEqual([50]);
  });

  it("finds the closest point and shows the whole date", () => {
    expect(nearestPoint([0, 10, 100], 40)).toBe(1);
    expect(nearestPoint([], 40)).toBe(-1);
    expect(fullKey("2026-01-28")).toBe("Wed, Jan 28, 2026");
    expect(fullKey("2026-01")).toBe("January 2026");
    expect(fullKey("2026-13-45")).toBe("2026-13-45");
  });

  it("shortens long names and large ticks", () => {
    expect(fitText("Groceries and household", 60)).toMatch(/^Groc.*…$/);
    expect(textWidth(fitText("Groceries and household", 60))).toBeLessThanOrEqual(60);
    expect(tickLabels([0, 500, 1000])).toEqual(["0", "500", "1,000"]);
    expect(tickLabels([-1, -0.5, -0])).toEqual(["-1", "-0.5", "0"]);
    expect(tickLabels([-10000, 0, 10000])).toEqual(["-10K", "0", "10K"]);
  });
});
