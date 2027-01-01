import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LEDGER_SETTINGS } from "../settings/ledgerSettings";
import { checkRules, type TradeRules } from "./tradeRules";
import type { TradeEvent } from "./trades";

const rules: TradeRules = DEFAULT_LEDGER_SETTINGS.rules;
const NOW = Date.parse("2026-12-10T20:00:00Z");
const EXPIRY = "2026-12-18";

let nextId = 0;
const fill = (time: string, strike: number, patch: Partial<TradeEvent> = {}): TradeEvent => ({
  id: `f${nextId++}`,
  source: "email",
  status: "filled",
  account: "TFSA",
  side: "buy",
  orderType: "Limit",
  symbol: "QQQ",
  option: { strike, right: "call", expiry: EXPIRY },
  quantity: 1,
  price: 2,
  currency: "USD",
  time: time.length === 5 ? `2026-12-10T${time}:00-05:00` : time,
  ...patch,
});
const sell = (time: string, strike: number, price: number, patch: Partial<TradeEvent> = {}) => fill(time, strike, { side: "sell", price, ...patch });
const check = (events: TradeEvent[], patch: Partial<TradeRules> = {}, size: number | null = 14_000) => checkRules(events, { ...rules, ...patch }, size, NOW);
const kinds = (events: TradeEvent[], patch?: Partial<TradeRules>, size?: number | null) => check(events, patch, size)?.alerts.map((a) => a.id.split(":")[0]);

afterEach(() => vi.unstubAllEnvs());

describe("trading rules", () => {
  it("is null when off and empty with no trades", () => {
    expect(check([], { on: false })).toBeNull();
    expect(check([])).toEqual({ trades: 0, maxTrades: 2, losses: 0, alerts: [], risk: null, riskLimit: 140 });
  });

  it("warns from the third option trade of the day", () => {
    const events = [fill("09:40", 500), fill("09:50", 501), fill("10:00", 502)];
    expect(kinds(events.slice(0, 2))).toEqual([]);
    expect(check(events)?.alerts).toEqual([{ id: "trades:2026-12-10:3", text: "3rd option trade today, your limit is 2" }]);
  });

  it.each(["Asia/Tokyo", "America/Los_Angeles", "UTC"])("reads New York time while the PC is in %s", (zone) => {
    vi.stubEnv("TZ", zone);
    expect(kinds([fill("2026-12-10T16:00:00Z", 500)])).toEqual([]);
    const late = check([fill("2026-12-10T16:01:00Z", 500)]);
    expect(late?.alerts[0].id).toBe("late:2026-12-10:1");
    expect(late?.alerts[0].text).toContain("opened at 11:01 AM New York time, your last entry is 11:00 AM");
    expect(checkRules([fill("2026-07-10T15:01:00Z", 500)], rules, null, Date.parse("2026-07-10T20:00:00Z"))?.alerts).toHaveLength(1);
    expect(checkRules([fill("2026-12-11T01:00:00Z", 500)], rules, null, Date.parse("2026-12-11T03:00:00Z"))?.trades).toBe(1);
    expect(kinds([fill("15:00", 500)], { lastEntry: null })).toEqual([]);
  });

  it("counts partial fills and scaling in as one trade", () => {
    const partial = fill("09:40", 500, { status: "partial", quantity: 1, orderedQuantity: 3 });
    const done = fill("09:41", 500, { quantity: 3, orderedQuantity: 3 });
    expect(check([partial, done])).toMatchObject({ trades: 1, risk: 120, alerts: [] });
    expect(check([partial, done, fill("09:50", 500), fill("10:00", 500)])).toMatchObject({ trades: 1, risk: 200 });
  });

  it("checks the size again when a position grows, once per position", () => {
    const grown = check([fill("09:40", 500, { quantity: 3 }), fill("09:50", 500), fill("09:55", 500)]);
    expect(grown?.alerts).toEqual([{ id: "size:2026-12-10:TFSA|USD|QQQ 500.00C 2026-12-18:1", text: "QQQ $500 Call · Dec 18 risks US$200.00, your limit is US$140.00" }]);
    const older = fill("2026-12-08T10:00:00-05:00", 500, { quantity: 5 });
    const trimmed = sell("2026-12-09T10:00:00-05:00", 500, 2.5, { quantity: 4 });
    expect(check([older])).toMatchObject({ trades: 0, risk: null, alerts: [] });
    expect(check([older, trimmed, fill("09:50", 500)])).toMatchObject({ trades: 0, risk: 80, alerts: [] });
    expect(check([older, fill("09:50", 500)])).toMatchObject({ trades: 0, risk: 240 });
  });

  it("allows a risk of exactly the limit and converts Canadian amounts", () => {
    expect(kinds([fill("09:40", 500, { price: 7 })])).toEqual([]);
    const cad = fill("09:40", 500, { price: 9, currency: "CAD" });
    expect(checkRules([cad], rules, 14_000, NOW, 0.8)).toMatchObject({ risk: 144, alerts: [{ text: expect.stringContaining("risks C$180.00, your limit is C$175.00") }] });
  });

  it("skips the size rule without an account size", () => {
    expect(check([fill("09:40", 500, { price: 50 })], {}, null)).toMatchObject({ risk: 1000, riskLimit: null, alerts: [] });
  });

  it("never counts shares", () => {
    const shares = [1, 2, 3, 4].map((n) => fill("14:00", n, { option: undefined, symbol: `S${n}`, price: 900 }));
    expect(check([...shares, sell("14:10", 1, 800, { option: undefined, symbol: "S1" })])).toMatchObject({ trades: 0, losses: 0, alerts: [], risk: null });
  });

  it("warns about an entry after the losing limit, not about the losing trade or a win", () => {
    const loser = [fill("09:40", 500), sell("09:50", 500, 1.5)];
    expect(check(loser)).toMatchObject({ trades: 1, losses: 1, alerts: [] });
    const after = check([...loser, fill("09:50", 501)]);
    expect(after?.alerts).toEqual([{ id: "loss:2026-12-10:2", text: "QQQ $501 Call · Dec 18 opened after 1 loss today, your limit is 1" }]);
    expect(kinds([...loser, fill("10:00", 501)], { maxLosses: 2 })).toEqual([]);
    expect(kinds([fill("09:40", 500), sell("09:50", 500, 2.5), fill("10:00", 501)])).toEqual([]);
    expect(kinds([fill("09:40", 500), fill("09:45", 501), sell("09:50", 500, 1.5)])).toEqual([]);
  });

  it("counts a loss on a position from an earlier day, on the day it closes", () => {
    const events = [fill("2026-12-08T10:00:00-05:00", 500), sell("09:40", 500, 1), fill("10:00", 501)];
    expect(check(events)).toMatchObject({ trades: 1, losses: 1 });
    expect(kinds(events)).toEqual(["loss"]);
  });

  it("uses the date of a CSV trade and skips its unknown time", () => {
    const csv = fill("2026-12-10T00:00:00.000Z", 500, { source: "csv" });
    expect(check([csv])).toMatchObject({ trades: 1, alerts: [] });
  });
});
