import { describe, expect, it } from "vitest";
import type { Position } from "./tradeLedger";
import type { TradeJournal } from "./trades";
import { tradeMatcher } from "./tradeSearch";

const pos = (over: Partial<Position>): Position => ({
  id: "x",
  account: "TFSA",
  symbol: "AAPL",
  instrument: "AAPL",
  kind: "stock",
  direction: "long",
  currency: "USD",
  status: "closed",
  openedAt: "2026-11-01T15:00:00.000Z",
  closedAt: "2026-11-05T15:00:00.000Z",
  holdDays: 4,
  quantity: 0,
  maxQuantity: 1,
  boughtQty: 1,
  soldQty: 1,
  avgEntry: 100,
  avgExit: 125,
  costBasis: 100,
  acb: 100,
  realizedPnl: 25,
  pnlPct: 25,
  superficialLoss: false,
  incomplete: false,
  unmatchedQty: 0,
  events: [],
  ...over,
});

const journal = (over: Partial<TradeJournal>): TradeJournal => ({ tags: [], updatedAt: "2026-11-05T00:00:00.000Z", ...over });

const hit = (query: string, p: Position, j?: TradeJournal) => tradeMatcher(query)(p, j);

describe("tradeMatcher", () => {
  const p = pos({});

  it("matches everything for an empty query", () => {
    expect(hit("", p)).toBe(true);
    expect(hit("   ", p)).toBe(true);
  });

  it("matches every plain word case-insensitively across name, account, notes, tags, grade and dates", () => {
    const j = journal({ thesis: "Breakout on Earnings", review: "Sold too early", tags: ["momentum"], grade: "B" });
    expect(hit("aapl tfsa", p, j)).toBe(true);
    expect(hit("earnings", p, j)).toBe(true);
    expect(hit("TOO early", p, j)).toBe(true);
    expect(hit("momentum", p, j)).toBe(true);
    expect(hit("nov", p, j)).toBe(true);
    expect(hit("11/05/2026", p, j)).toBe(true);
    expect(hit("aapl msft", p, j)).toBe(false);
  });

  it("orders grades with A as the best and never matches ungraded trades", () => {
    const a = journal({ grade: "A" });
    const b = journal({ grade: "B" });
    const c = journal({ grade: "C" });
    expect(hit("grade>B", p, a)).toBe(true);
    expect(hit("grade>B", p, b)).toBe(false);
    expect(hit("grade>=B", p, b)).toBe(true);
    expect(hit("grade>=B", p, c)).toBe(false);
    expect(hit("grade<C", p, c)).toBe(false);
    expect(hit("grade<C", p, journal({ grade: "D" }))).toBe(true);
    expect(hit("grade<=C", p, c)).toBe(true);
    expect(hit("grade=A", p, a)).toBe(true);
    expect(hit("grade:a", p, a)).toBe(true);
    expect(hit("grade:A", p, b)).toBe(false);
    expect(hit("grade<F", p, journal({ grade: "F" }))).toBe(false);
    expect(hit("grade>F", p)).toBe(false);
    expect(hit("grade>F", p, journal({}))).toBe(false);
  });

  it("matches ungraded trades with grade:none", () => {
    expect(hit("grade:none", p)).toBe(true);
    expect(hit("grade:none", p, journal({}))).toBe(true);
    expect(hit("grade:none", p, journal({ grade: "A" }))).toBe(false);
  });

  it("filters on followed rules", () => {
    expect(hit("rules:yes", p, journal({ followedRules: true }))).toBe(true);
    expect(hit("rules:yes", p, journal({ followedRules: false }))).toBe(false);
    expect(hit("rules:yes", p)).toBe(false);
    expect(hit("rules:no", p, journal({ followedRules: false }))).toBe(true);
    expect(hit("rules:no", p, journal({}))).toBe(false);
  });

  it("filters an inclusive local date range on the close date", () => {
    const at = (d: string) => pos({ closedAt: new Date(`${d}T12:00:00`).toISOString() });
    const q = "date:11/05/2026-12/09/2026";
    expect(hit(q, at("2026-11-05"))).toBe(true);
    expect(hit(q, at("2026-12-09"))).toBe(true);
    expect(hit(q, at("2026-11-04"))).toBe(false);
    expect(hit(q, at("2026-12-10"))).toBe(false);
    expect(hit("date:12/09/2026", at("2026-12-09"))).toBe(true);
    expect(hit("date:12/9/2026", at("2026-12-08"))).toBe(false);
    expect(hit("date:2026-11-05", at("2026-11-05"))).toBe(true);
    expect(hit("date:2026-11-05..2026-11-30", at("2026-11-20"))).toBe(true);
    expect(hit("date:2026-11-05-2026-11-30", at("2026-12-01"))).toBe(false);
    expect(hit("date>=2026-11-05", at("2026-11-06"))).toBe(true);
    expect(hit("date<2026-11-05", at("2026-11-06"))).toBe(false);
  });

  it("uses the open date for open positions", () => {
    const open = pos({ status: "open", closedAt: undefined, openedAt: new Date("2026-11-01T12:00:00").toISOString() });
    expect(hit("date:11/01/2026", open)).toBe(true);
  });

  it("tells a P/L percent from a P/L amount", () => {
    const big = pos({ realizedPnl: 150, pnlPct: 15 });
    expect(hit("pl:>20%", big)).toBe(false);
    expect(hit("pl:>100", big)).toBe(true);
    expect(hit("pl:>=15%", big)).toBe(true);
    expect(hit("pl:<-50", pos({ realizedPnl: -60, pnlPct: -6 }))).toBe(true);
    expect(hit("pl:<-50", big)).toBe(false);
    expect(hit("pl:<=150", big)).toBe(true);
    expect(hit("pl:=150", big)).toBe(true);
    expect(hit("pl>100", big)).toBe(true);
    expect(hit("pl:>0", pos({ status: "open" }))).toBe(false);
    expect(hit("pl:>0", pos({ incomplete: true }))).toBe(false);
  });

  it("supports the extra filters", () => {
    const opt = pos({ kind: "option", symbol: "APLD", option: { strike: 17, right: "put", expiry: "2026-12-18" }, direction: "short", account: "RRSP", holdDays: 40 });
    const j = journal({ tags: ["Earnings"] });
    expect(hit("tag:earn", p, j)).toBe(true);
    expect(hit("tag:swing", p, j)).toBe(false);
    expect(hit("account:tfsa", p)).toBe(true);
    expect(hit("account:tfsa", opt)).toBe(false);
    expect(hit("ticker:aapl", p)).toBe(true);
    expect(hit("ticker:aap", p)).toBe(false);
    expect(hit("type:option", opt)).toBe(true);
    expect(hit("type:stock", opt)).toBe(false);
    expect(hit("type:put", opt)).toBe(true);
    expect(hit("type:call", opt)).toBe(false);
    expect(hit("side:short", opt)).toBe(true);
    expect(hit("status:win", p)).toBe(true);
    expect(hit("status:loss", p)).toBe(false);
    expect(hit("status:loss", pos({ realizedPnl: -1 }))).toBe(true);
    expect(hit("status:open", p)).toBe(false);
    expect(hit("held:>30", opt)).toBe(true);
    expect(hit("held:>30", p)).toBe(false);
    expect(hit("held:<=4d", p)).toBe(true);
  });

  it("tells trades not taken apart and filters on setup", () => {
    const skipped = pos({ notTaken: "skipped" });
    const gut = pos({ notTaken: "gut" });
    expect(hit("taken:no", skipped)).toBe(true);
    expect(hit("taken:no", p)).toBe(false);
    expect(hit("taken:yes", p)).toBe(true);
    expect(hit("taken:yes", gut)).toBe(false);
    expect(hit("missed:gut", gut)).toBe(true);
    expect(hit("missed:gut", skipped)).toBe(false);
    expect(hit("missed:skipped", skipped)).toBe(true);
    expect(hit("missed:any", gut)).toBe(true);
    expect(hit("missed", skipped)).toBe(true);
    expect(hit("missed", p)).toBe(false);
    expect(hit("setup:break", p, journal({ setup: "Breakout" }))).toBe(true);
    expect(hit("setup:break", p, journal({ setup: "Pullback" }))).toBe(false);
    expect(hit("breakout", p, journal({ setup: "Breakout" }))).toBe(true);
  });

  it("mixes tokens with plain words", () => {
    const j = journal({ grade: "A", followedRules: true, thesis: "earnings gap" });
    expect(hit("aapl grade>B rules:yes gap", p, j)).toBe(true);
    expect(hit("aapl grade>B rules:no", p, j)).toBe(false);
  });

  it("treats unknown or malformed tokens as plain text", () => {
    const j = journal({ thesis: "watch foo:bar level", grade: "A" });
    expect(hit("foo:bar", p, j)).toBe(true);
    expect(hit("grade>Z", p, j)).toBe(false);
    expect(hit("grade>Z", p, journal({ review: "grade>z here" }))).toBe(true);
    expect(hit("rules:maybe", p, j)).toBe(false);
    expect(hit("date:13/40/2026", p, j)).toBe(false);
    expect(hit("pl:>abc", p, j)).toBe(false);
    expect(hit("held:", p, j)).toBe(false);
    expect(() => tradeMatcher("date:2026-11-05-x pl:% grade:")).not.toThrow();
  });
});
