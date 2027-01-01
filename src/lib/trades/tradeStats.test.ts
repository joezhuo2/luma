import { describe, expect, it } from "vitest";
import type { Position } from "./tradeLedger";
import type { FxConversion, MissedTrade, TradeEvent, TradeJournal } from "./trades";
import {
  adherence,
  afterLoss,
  benchmarkCapital,
  benchmarkLine,
  benchmarkWindow,
  breakdown,
  drawdown,
  drawdownOf,
  eventVsNormal,
  excursions,
  fxCosts,
  impliedFees,
  initialRisk,
  missedPnl,
  missedPosition,
  missedR,
  missedSummary,
  openExposure,
  rMultiple,
  rStats,
  riskPerTrade,
  rulesSplit,
  slippage,
  statRows,
  weekStart,
} from "./tradeStats";
import { tradeMatcher } from "./tradeSearch";

const local = (day: string, hour = 12) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00`).toISOString();

const pos = (id: string, over: Partial<Position>): Position => ({
  id,
  account: "TFSA",
  symbol: "AAPL",
  instrument: "AAPL",
  kind: "stock",
  direction: "long",
  currency: "USD",
  status: "closed",
  openedAt: local("2026-03-02", 10),
  closedAt: local("2026-03-03", 15),
  holdDays: 1,
  quantity: 0,
  maxQuantity: 10,
  boughtQty: 10,
  soldQty: 10,
  avgEntry: 100,
  avgExit: 110,
  costBasis: 1000,
  acb: 100,
  realizedPnl: 100,
  pnlPct: 10,
  superficialLoss: false,
  incomplete: false,
  unmatchedQty: 0,
  events: [],
  ...over,
});

const j = (over: Partial<TradeJournal>): TradeJournal => ({ tags: [], updatedAt: "2026-03-03T00:00:00.000Z", ...over });

const missed = (over: Partial<MissedTrade>): MissedTrade => ({
  id: "m1",
  taken: false,
  kind: "skipped",
  symbol: "SPY",
  side: "buy",
  quantity: 10,
  entryPrice: 500,
  exitPrice: 520,
  currency: "USD",
  enteredAt: "2026-03-02",
  exitedAt: "2026-03-04",
  journal: { tags: [], stop: 490 },
  updatedAt: "2026-03-04T00:00:00.000Z",
  ...over,
});

describe("R multiples", () => {
  it("uses |entry - stop| x quantity as the initial risk", () => {
    const p = pos("a", {});
    expect(initialRisk(p, j({ stop: 95 }))).toBe(50);
    expect(rMultiple(p, j({ stop: 95 }))).toBe(2);
    expect(rMultiple(pos("s", { direction: "short", avgEntry: 100, realizedPnl: -25 }), j({ stop: 105 }))).toBe(-0.5);
  });

  it("applies the option multiplier and skips trades without a stop or a zero risk", () => {
    const opt = pos("o", { kind: "option", option: { strike: 10, right: "call", expiry: "2026-04-17" }, avgEntry: 2, maxQuantity: 3, realizedPnl: 150 });
    expect(initialRisk(opt, j({ stop: 1.5 }))).toBe(150);
    expect(rMultiple(opt, j({ stop: 1.5 }))).toBe(1);
    expect(rMultiple(pos("a", {}), j({}))).toBeNull();
    expect(rMultiple(pos("a", {}))).toBeNull();
    expect(initialRisk(pos("a", {}), j({ stop: 100 }))).toBeNull();
  });
});

describe("statRows", () => {
  it("keeps only settled real trades and converts CAD with the rate", () => {
    const rows = statRows(
      [
        pos("a", {}),
        pos("open", { status: "open" }),
        pos("inc", { incomplete: true }),
        pos("miss", { notTaken: "gut" }),
        pos("cad", { currency: "CAD", realizedPnl: -100 }),
      ],
      { cad: j({ stop: 90 }) },
      0.7,
    );
    expect(rows.map((r) => r.id)).toEqual(["a", "cad"]);
    expect(rows[1]).toMatchObject({ currency: "USD", pnl: -70, risk: 70, r: -1 });
    expect(rows[0]).toMatchObject({ currency: "USD", pnl: 100, risk: null, r: null });
    expect(statRows([pos("cad", { currency: "CAD" })], {})[0]).toMatchObject({ currency: "CAD", pnl: 100, rate: 1 });
  });
});

describe("expectancy and histogram", () => {
  it("averages R over trades with a stop and counts the rest as no stop", () => {
    const rows = statRows(
      [pos("a", { realizedPnl: 100 }), pos("b", { realizedPnl: -50 }), pos("c", { realizedPnl: 400 }), pos("d", { realizedPnl: -300 })],
      { a: j({ stop: 95 }), b: j({ stop: 95 }), c: j({ stop: 95 }) },
    );
    const s = rStats(rows);
    expect(s).toMatchObject({ withStop: 3, noStop: 1, totalR: 9, expectancyR: 3, expectancyDollars: 37.5 });
    const counts = Object.fromEntries(s.histogram.map((b) => [b.label, b.count]));
    expect(counts).toMatchObject({ "-1R to 0R": 1, "-2R to -1R": 0, "2R to 3R": 1, "3R or more": 1, "0R to 1R": 0 });
    expect(rStats([])).toMatchObject({ withStop: 0, noStop: 0, expectancyR: null, expectancyDollars: null });
  });

  it("puts a result on a bucket edge into the upper bucket", () => {
    const rows = statRows([pos("a", { realizedPnl: 0 }), pos("b", { realizedPnl: 50 })], { a: j({ stop: 95 }), b: j({ stop: 95 }) });
    const counts = Object.fromEntries(rStats(rows).histogram.map((b) => [b.label, b.count]));
    expect(counts["0R to 1R"]).toBe(1);
    expect(counts["1R to 2R"]).toBe(1);
  });
});

describe("rules split and adherence", () => {
  const rows = statRows(
    [
      pos("a", { realizedPnl: 100, closedAt: local("2026-03-02") }),
      pos("b", { realizedPnl: -40, closedAt: local("2026-03-02") }),
      pos("c", { realizedPnl: -60, closedAt: local("2026-03-04") }),
      pos("d", { realizedPnl: 10, closedAt: local("2026-03-09") }),
    ],
    { a: j({ followedRules: true, stop: 95 }), b: j({ followedRules: false }), c: j({ followedRules: true, stop: 90 }) },
  );

  it("splits P/L by followed rules in dollars or R", () => {
    const d = rulesSplit(rows, "dollars");
    expect(d.followed).toMatchObject({ count: 2, wins: 1, winRate: 50, total: 40, avg: 20 });
    expect(d.broken).toMatchObject({ count: 1, total: -40 });
    expect(d.unrated).toMatchObject({ count: 1, total: 10 });
    const r = rulesSplit(rows, "r");
    expect(r.followed.count).toBe(2);
    expect(r.followed.total).toBeCloseTo(1.4);
    expect(r.broken.count).toBe(0);
  });

  it("gives adherence per day and per Monday-start week, next to the period P/L", () => {
    expect(adherence(rows, "day", "dollars")).toEqual([
      { period: "2026-03-09", trades: 1, rated: 0, followed: 0, pct: null, total: 10, valued: 1 },
      { period: "2026-03-04", trades: 1, rated: 1, followed: 1, pct: 100, total: -60, valued: 1 },
      { period: "2026-03-02", trades: 2, rated: 2, followed: 1, pct: 50, total: 60, valued: 2 },
    ]);
    const weeks = adherence(rows, "week", "dollars");
    expect(weeks.map((w) => [w.period, w.trades, w.pct, w.total])).toEqual([
      ["2026-03-09", 1, null, 10],
      ["2026-03-02", 3, (2 / 3) * 100, 0],
    ]);
    expect(adherence(rows, "week", "r")[1]).toMatchObject({ trades: 3, valued: 2 });
  });

  it("finds the Monday of a week", () => {
    expect(weekStart("2026-03-08")).toBe("2026-03-02");
    expect(weekStart("2026-03-02")).toBe("2026-03-02");
    expect(weekStart("2026-03-04")).toBe("2026-03-02");
  });
});

describe("drawdown and streaks", () => {
  it("tracks max and current drawdown from the peak and losing streaks", () => {
    expect(drawdownOf([100, -30, -50, 40, -10, -10, -10, 200])).toEqual({
      equity: 230,
      peak: 230,
      maxDrawdown: 80,
      currentDrawdown: 0,
      longestLosingStreak: 3,
      currentLosingStreak: 0,
    });
    expect(drawdownOf([-20, -30, 10])).toMatchObject({ peak: 0, maxDrawdown: 50, currentDrawdown: 40, longestLosingStreak: 2 });
    expect(drawdownOf([])).toMatchObject({ maxDrawdown: 0, longestLosingStreak: 0 });
  });

  it("orders trades by close time, not input order", () => {
    const rows = statRows(
      [pos("late", { realizedPnl: 50, closedAt: local("2026-03-10") }), pos("early", { realizedPnl: -50, closedAt: local("2026-03-01") })],
      {},
    );
    expect(drawdown(rows, "dollars")).toMatchObject({ maxDrawdown: 50, currentDrawdown: 0, equity: 0 });
  });
});

describe("after a loss", () => {
  it("compares trades opened after a losing close with the others", () => {
    const rows = statRows(
      [
        pos("loss", { realizedPnl: -100, openedAt: local("2026-03-01", 10), closedAt: local("2026-03-02", 10) }),
        pos("revenge", { realizedPnl: -50, openedAt: local("2026-03-02", 11), closedAt: local("2026-03-03", 10) }),
        pos("again", { realizedPnl: 30, openedAt: local("2026-03-03", 11), closedAt: local("2026-03-04", 10) }),
        pos("calm", { realizedPnl: 80, openedAt: local("2026-03-04", 11), closedAt: local("2026-03-05", 10) }),
        pos("overlap", { realizedPnl: 20, openedAt: local("2026-03-01", 9), closedAt: local("2026-03-06", 10) }),
      ],
      {},
    );
    const s = afterLoss(rows, "dollars");
    expect(s.afterLoss).toMatchObject({ count: 2, wins: 1, winRate: 50, total: -20, avg: -10 });
    expect(s.others).toMatchObject({ count: 3, wins: 2, total: 0 });
  });
});

describe("slippage and excursions", () => {
  it("measures entry slippage against the planned price, worse is positive", () => {
    const rows = statRows(
      [pos("long", { avgEntry: 101 }), pos("short", { direction: "short", avgEntry: 99 }), pos("none", {})],
      { long: j({ plannedEntry: 100, stop: 96 }), short: j({ plannedEntry: 100 }) },
    );
    const s = slippage(rows);
    expect(s).toMatchObject({ count: 2, totalDollars: 20, avgDollars: 10, avgPerShare: 1 });
    expect(s.avgR).toBeCloseTo(10 / 50);
    expect(slippage(statRows([pos("better", { avgEntry: 99 })], { better: j({ plannedEntry: 100 }) })).totalDollars).toBe(-10);
  });

  it("gives MAE and MFE in dollars and R", () => {
    const rows = statRows([pos("a", {}), pos("b", {})], { a: j({ stop: 95, mae: 97, mfe: 112 }), b: j({ mfe: 106 }) });
    const e = excursions(rows);
    expect(e.mae).toEqual({ count: 1, avgDollars: 30, avgR: 30 / 50 });
    expect(e.mfe.count).toBe(2);
    expect(e.mfe.avgDollars).toBe(90);
    expect(e.mfe.avgR).toBeCloseTo(120 / 50);
    expect(excursions([]).mae).toEqual({ count: 0, avgDollars: null, avgR: null });
  });
});

describe("risk per trade", () => {
  it("is risk as a percent of the account size", () => {
    const rows = statRows([pos("a", {}), pos("b", {}), pos("c", {})], { a: j({ stop: 95 }), b: j({ stop: 90 }) });
    expect(riskPerTrade(rows, 10_000)).toEqual({ count: 2, avgPct: 0.75, maxPct: 1 });
    expect(riskPerTrade(rows, null)).toBeNull();
    expect(riskPerTrade(statRows([pos("c", {})], {}), 10_000)).toBeNull();
  });
});

describe("breakdowns", () => {
  const rows = statRows(
    [
      pos("a", { realizedPnl: 100, openedAt: local("2026-03-02", 9) }),
      pos("b", { realizedPnl: -40, openedAt: local("2026-03-03", 14) }),
      pos("c", { realizedPnl: 20, openedAt: local("2026-03-02", 9) }),
      pos("d", { realizedPnl: -10, openedAt: local("2026-03-08", 15) }),
    ],
    {
      a: j({ eventDay: "cpi", setup: "Breakout", style: "trade" }),
      b: j({ eventDay: "fomc", setup: "Pullback", style: "investment" }),
      c: j({ setup: "Breakout" }),
    },
  );

  it("groups by entry hour and weekday in calendar order", () => {
    expect(breakdown(rows, "hour", "dollars").map((g) => [g.key, g.count, g.total])).toEqual([
      ["09:00", 2, 120],
      ["14:00", 1, -40],
      ["15:00", 1, -10],
    ]);
    expect(breakdown(rows, "weekday", "dollars").map((g) => g.key)).toEqual(["Mon", "Tue", "Sun"]);
  });

  it("groups by event day, setup and holding style by total", () => {
    expect(breakdown(rows, "event", "dollars").map((g) => [g.key, g.total])).toEqual([
      ["CPI", 100],
      ["Normal day", 10],
      ["FOMC", -40],
    ]);
    expect(breakdown(rows, "setup", "dollars").map((g) => [g.key, g.count, g.winRate])).toEqual([
      ["Breakout", 2, 100],
      ["No setup", 1, 0],
      ["Pullback", 1, 0],
    ]);
    expect(breakdown(rows, "style", "dollars").map((g) => g.key)).toEqual(["Short-term trade", "Unassigned", "Long-term investment"]);
    const ev = eventVsNormal(rows, "dollars");
    expect([ev.event.count, ev.event.total, ev.normal.count, ev.normal.total]).toEqual([2, 60, 2, 10]);
  });

  it("drops groups with no values in R", () => {
    expect(breakdown(rows, "setup", "r")).toEqual([]);
  });
});

describe("missed trades", () => {
  it("computes theoretical P/L and R for long and short", () => {
    expect(missedPnl(missed({}))).toBe(200);
    expect(missedR(missed({}))).toBe(2);
    expect(missedPnl(missed({ side: "sell", exitPrice: 480 }))).toBe(200);
    expect(missedPnl(missed({ exitPrice: undefined }))).toBeNull();
    expect(missedR(missed({ journal: { tags: [] } }))).toBeNull();
  });

  it("sums valid signals skipped and gut calls separately", () => {
    const s = missedSummary([
      missed({ id: "1" }),
      missed({ id: "2", exitPrice: 495 }),
      missed({ id: "3", kind: "gut", currency: "CAD", journal: { tags: [] } }),
      missed({ id: "4", kind: "gut", exitPrice: undefined }),
    ], 0.7);
    expect(s.skipped).toEqual({ count: 2, resolved: 2, pnl: 150, totalR: 1.5, rCount: 2, avgR: 0.75 });
    expect(s.gut).toEqual({ count: 2, resolved: 1, pnl: 140, totalR: 0, rCount: 0, avgR: null });
  });

  it("becomes a searchable position marked not taken that never enters real stats", () => {
    const p = missedPosition(missed({ account: "TFSA" }), "2026-03-10");
    expect(p).toMatchObject({ notTaken: "skipped", status: "closed", realizedPnl: 200, holdDays: 2, direction: "long", avgEntry: 500, avgExit: 520 });
    const open = missedPosition(missed({ exitPrice: undefined, exitedAt: undefined }), "2026-03-10");
    expect(open).toMatchObject({ status: "open", holdDays: 8, realizedPnl: 0 });
    expect(tradeMatcher("taken:no spy")(p, undefined)).toBe(true);
    expect(tradeMatcher("missed:gut")(p, undefined)).toBe(false);
    expect(statRows([p], {})).toEqual([]);
    expect(openExposure([open], {}).byTicker).toEqual([]);
  });
});

describe("fees and FX", () => {
  const base = { source: "manual", status: "filled", account: "TFSA", orderType: "Limit", currency: "USD", time: "2026-03-02T15:00:00.000Z" } as const;

  it("finds fees only where the total differs from price x quantity beyond rounding", () => {
    const events: TradeEvent[] = [
      { ...base, id: "a", side: "buy", symbol: "A", quantity: 10, price: 10, total: 100.02 },
      { ...base, id: "b", side: "buy", symbol: "B", option: { strike: 1, right: "call", expiry: "2026-04-17" }, quantity: 2, price: 1, total: 201.5 },
      { ...base, id: "c", side: "sell", symbol: "C", quantity: 1, price: 50, total: 49 },
      { ...base, id: "d", side: "buy", symbol: "D", quantity: 1, price: 50 },
      { ...base, id: "e", side: "buy", symbol: "E", quantity: 1, price: 50, total: 60, currency: "CAD", status: "cancelled" },
    ];
    expect(impliedFees(events)).toEqual([{ currency: "USD", total: 2.5, count: 2 }]);
  });

  it("totals each conversion direction and the round-trip spread", () => {
    const fx: FxConversion[] = [
      { id: "1", account: "TFSA", fromAmount: 1000, fromCurrency: "CAD", toAmount: 700, toCurrency: "USD", time: "2026-01-01T00:00:00Z" },
      { id: "2", account: "TFSA", fromAmount: 100, fromCurrency: "USD", toAmount: 140, toCurrency: "CAD", time: "2026-01-02T00:00:00Z" },
    ];
    const c = fxCosts(fx);
    expect(c.cadToUsd).toEqual({ count: 1, sent: 1000, received: 700, rate: 0.7 });
    expect(c.usdToCad).toEqual({ count: 1, sent: 100, received: 140, rate: 1.4 });
    expect(c.roundTripSpreadPct).toBeCloseTo(2);
    expect(fxCosts(fx.slice(0, 1)).roundTripSpreadPct).toBeNull();
  });
});

describe("open exposure", () => {
  it("groups cost basis by ticker and sector with Unassigned for unknown", () => {
    const open = [
      pos("a", { status: "open", symbol: "NVDA", costBasis: 500 }),
      pos("b", { status: "open", symbol: "NVDA", costBasis: 300, account: "RRSP" }),
      pos("c", { status: "open", symbol: "XOM", costBasis: 1000, currency: "CAD" }),
      pos("d", { status: "open", symbol: "TSLA", costBasis: 200, direction: "short" }),
      pos("e", { status: "closed", symbol: "AMD", costBasis: 999 }),
    ];
    const e = openExposure(open, { NVDA: "Semis" }, 0.7);
    expect(e.byTicker).toEqual([
      { symbol: "NVDA", currency: "USD", value: 800 },
      { symbol: "XOM", currency: "USD", value: 700 },
      { symbol: "TSLA", currency: "USD", value: -200 },
    ]);
    expect(e.bySector).toEqual([
      { sector: "Semis", value: 800 },
      { sector: "Unassigned", value: 500 },
    ]);
    expect(e.total).toBe(1300);
  });
});

describe("benchmark", () => {
  it("picks the smallest quote range that covers the trades", () => {
    expect(benchmarkWindow("2026-03-01", "2026-03-20")).toEqual({ range: "1m", start: "2026-02-20" });
    expect(benchmarkWindow("2026-01-15", "2026-03-20")).toEqual({ range: "ytd", start: "2026-01-01" });
    expect(benchmarkWindow("2024-01-15", "2026-03-20")).toEqual({ range: "1y", start: "2025-03-20" });
    expect(benchmarkWindow(undefined, "2026-03-20").range).toBe("1y");
  });

  it("spreads prices over the window and lines them up with cumulative P/L", () => {
    const rows = statRows(
      [pos("old", { realizedPnl: 999, closedAt: local("2026-02-01") }), pos("a", { realizedPnl: 100, closedAt: local("2026-03-02") }), pos("b", { realizedPnl: -30, closedAt: local("2026-03-03") })],
      {},
    );
    expect(benchmarkLine(rows, [100, 102, 0, 110], "2026-03-01", "2026-03-03", 1000)).toEqual([
      { date: "2026-03-01", pnl: 0, bench: 0 },
      { date: "2026-03-02", pnl: 100, bench: 20 },
      { date: "2026-03-03", pnl: 70, bench: 100 },
    ]);
    expect(benchmarkLine(rows, [100], "2026-03-01", "2026-03-03", 1000)).toEqual([]);
  });

  it("uses the account size as capital, else the average trade size", () => {
    const rows = statRows([pos("a", { costBasis: 1000 }), pos("b", { costBasis: 3000 })], {});
    expect(benchmarkCapital(5000, rows)).toBe(5000);
    expect(benchmarkCapital(null, rows)).toBe(2000);
    expect(benchmarkCapital(null, [])).toBeNull();
  });
});
