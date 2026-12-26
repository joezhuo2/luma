import { describe, expect, it } from "vitest";
import { addCounts, addDaily, costOf, formatCost, usageByDay, claudeContextUsed, claudeUsageDelta, contextWindowFor, estimateDshTurn, formatTokens, mergeLedgers, totalOf } from "./tokenLedger";

describe("usage summary", () => {
  const counts = (input: number, output: number) => ({ input, output, cacheRead: 0, cacheWrite: 0, estimated: false });

  it("prices Claude models at list rates and leaves other models unpriced", () => {
    expect(costOf({ "claude-opus-5-5": counts(1_000_000, 100_000) })).toBeCloseTo(6);
    expect(costOf({ "claude-opus-5-6": { ...counts(0, 0), cacheRead: 1_000_000 }, "claude-sonnet-5-6": { ...counts(0, 0), cacheRead: 1_000_000 } })).toBeCloseTo(0.3);
    expect(costOf({ "claude-sonnet-5-5[1m]": { input: 0, output: 0, cacheRead: 1_000_000, cacheWrite: 1_000_000, estimated: false } })).toBeCloseTo(2.6);
    expect(costOf({ "Kimi K3": counts(1_000_000, 1_000_000) })).toBeNull();
    expect(formatCost(null)).toBe("n/a");
    expect(formatCost(0.004)).toBe("<$0.01");
    expect(formatCost(6)).toBe("$6.00");
  });

  it("totals each day across projects, newest day first", () => {
    let daily = addDaily({}, "2026-11-15", "a", { m: counts(1, 1) });
    daily = addDaily(daily, "2026-11-16", "a", { m: counts(2, 0) });
    daily = addDaily(daily, "2026-11-16", "b", { m: counts(3, 0) });
    expect(usageByDay(daily).map((d) => [d.day, d.ledger.m.input])).toEqual([["2026-11-16", 5], ["2026-11-15", 1]]);
  });
});

describe("token ledger", () => {
  it("adds counts per model and keeps the estimate flag sticky", () => {
    let ledger = addCounts({}, "Kimi K3", { input: 100, output: 10, estimated: true });
    ledger = addCounts(ledger, "Kimi K3", { input: 50, output: 5 });
    ledger = addCounts(ledger, "claude-opus-5", { input: 7, output: 3 });
    expect(ledger["Kimi K3"]).toEqual({ input: 150, output: 15, cacheRead: 0, cacheWrite: 0, estimated: true });
    const total = totalOf(ledger);
    expect(total.input).toBe(157);
    expect(total.estimated).toBe(true);
  });

  it("ignores negative deltas", () => {
    expect(addCounts({}, "m", { input: -5 }).m.input).toBe(0);
  });

  it("computes exact deltas between cumulative claude modelUsage snapshots", () => {
    // Snapshots from the ADR 0003 spike: turn 1 then turn 2 on one process.
    const first = { "claude-haiku-4-5-20251001": { inputTokens: 26, outputTokens: 680, cacheReadInputTokens: 101476, cacheCreationInputTokens: 25703 } };
    const second = {
      "claude-haiku-4-5-20251001": { inputTokens: 44, outputTokens: 1018, cacheReadInputTokens: 187633, cacheCreationInputTokens: 26234 },
      "claude-sonnet-5": { inputTokens: 5, outputTokens: 1 },
    };
    expect(claudeUsageDelta({}, first)["claude-haiku-4-5-20251001"]).toMatchObject({ input: 26, output: 680, estimated: false });
    const delta = claudeUsageDelta(first, second);
    expect(delta["claude-haiku-4-5-20251001"]).toEqual({ input: 18, output: 338, cacheRead: 86157, cacheWrite: 531, estimated: false });
    expect(delta["claude-sonnet-5"].input).toBe(5);
  });

  it("estimates dsh turns from context size per step, not deltas", () => {
    expect(estimateDshTurn([12_000, 15_000, 9_000], 400)).toEqual({ input: 36_000, output: 100, estimated: true });
  });

  it("merges ledgers", () => {
    const merged = mergeLedgers({ a: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, estimated: false } }, { a: { input: 2, output: 0, cacheRead: 0, cacheWrite: 0, estimated: true } });
    expect(merged.a).toEqual({ input: 3, output: 1, cacheRead: 0, cacheWrite: 0, estimated: true });
  });

  it("formats large numbers compactly", () => {
    expect(formatTokens(950)).toBe("950");
    expect(formatTokens(1_500)).toBe("1.5k");
    expect(formatTokens(250_000)).toBe("250k");
    expect(formatTokens(3_210_000)).toBe("3.21M");
  });
});

describe("context window", () => {
  it("sums everything the step read and wrote", () => {
    expect(claudeContextUsed({ input_tokens: 5, cache_read_input_tokens: 40_000, cache_creation_input_tokens: 1_200, output_tokens: 300 })).toBe(41_505);
    expect(claudeContextUsed({})).toBe(0);
  });

  it("prefers the reported window, then known Claude sizes", () => {
    expect(contextWindowFor("anything", 128_000)).toBe(128_000);
    expect(contextWindowFor("claude-opus-5[1m]")).toBe(1_000_000);
    expect(contextWindowFor("claude-sonnet-5")).toBe(200_000);
    expect(contextWindowFor("DeepSeek V4 Flash")).toBeNull();
    expect(contextWindowFor("DeepSeek V4 Flash", 0)).toBeNull();
  });
});
