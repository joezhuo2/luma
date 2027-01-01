import type { FxConversion, MissedKind, MissedTrade, TradeCurrency, TradeEvent, TradeEventDay, TradeJournal } from "./trades";
import { ledgerFills, type Position } from "./tradeLedger";
import type { ResultUnit } from "../settings/ledgerSettings";
import { toLocalDateStr } from "../utils";

export interface StatRow {
  id: string;
  position: Position;
  journal?: TradeJournal;
  currency: TradeCurrency;
  rate: number;
  pnl: number;
  risk: number | null;
  r: number | null;
  openedAt: string;
  closedAt: string;
}

export interface Summary {
  count: number;
  wins: number;
  winRate: number;
  total: number;
  avg: number;
}

const DAY_MS = 86_400_000;
const round2 = (n: number) => Math.round(n * 100) / 100;
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const mean = (values: number[]) => (values.length ? sum(values) / values.length : null);
const ms = (iso: string) => Date.parse(iso);
const multiplier = (p: Position) => (p.option ? 100 : 1);
const localDay = (iso: string) => toLocalDateStr(new Date(iso));

export function initialRisk(p: Position, j?: TradeJournal): number | null {
  if (j?.stop === undefined || !(p.maxQuantity > 0)) return null;
  const risk = Math.abs(p.avgEntry - j.stop) * p.maxQuantity * multiplier(p);
  return risk > 0 ? risk : null;
}

export function rMultiple(p: Position, j?: TradeJournal): number | null {
  const risk = initialRisk(p, j);
  return risk === null ? null : p.realizedPnl / risk;
}

export function statRows(positions: Position[], journal: Record<string, TradeJournal>, usdPerCad: number | null = null): StatRow[] {
  return positions
    .filter((p) => p.status !== "open" && !p.incomplete && !p.notTaken)
    .map((p) => {
      const j = journal[p.id];
      const rate = usdPerCad !== null && p.currency === "CAD" ? usdPerCad : 1;
      const risk = initialRisk(p, j);
      return {
        id: p.id,
        position: p,
        journal: j,
        currency: usdPerCad !== null ? "USD" : p.currency,
        rate,
        pnl: round2(p.realizedPnl * rate),
        risk: risk === null ? null : risk * rate,
        r: risk === null ? null : p.realizedPnl / risk,
        openedAt: p.openedAt,
        closedAt: p.closedAt ?? p.openedAt,
      };
    });
}

export const rowValue = (row: StatRow, unit: ResultUnit): number | null => (unit === "r" ? row.r : row.pnl);

const values = (rows: StatRow[], unit: ResultUnit) => rows.map((r) => rowValue(r, unit)).filter((v): v is number => v !== null);

export function summarize(list: number[]): Summary {
  const wins = list.filter((v) => v > 0).length;
  const total = sum(list);
  return { count: list.length, wins, winRate: list.length ? (wins / list.length) * 100 : 0, total, avg: list.length ? total / list.length : 0 };
}

export function rulesSplit(rows: StatRow[], unit: ResultUnit): { followed: Summary; broken: Summary; unrated: Summary } {
  return {
    followed: summarize(values(rows.filter((r) => r.journal?.followedRules === true), unit)),
    broken: summarize(values(rows.filter((r) => r.journal?.followedRules === false), unit)),
    unrated: summarize(values(rows.filter((r) => r.journal?.followedRules === undefined), unit)),
  };
}

export function weekStart(day: string): string {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return toLocalDateStr(d);
}

export interface AdherencePeriod {
  period: string;
  trades: number;
  rated: number;
  followed: number;
  pct: number | null;
  total: number;
  valued: number;
}

export function adherence(rows: StatRow[], by: "day" | "week", unit: ResultUnit): AdherencePeriod[] {
  const groups = new Map<string, StatRow[]>();
  for (const row of rows) {
    const day = localDay(row.closedAt);
    const key = by === "day" ? day : weekStart(day);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()]
    .map(([period, list]) => {
      const rated = list.filter((r) => r.journal?.followedRules !== undefined);
      const followed = rated.filter((r) => r.journal?.followedRules === true).length;
      const v = values(list, unit);
      return { period, trades: list.length, rated: rated.length, followed, pct: rated.length ? (followed / rated.length) * 100 : null, total: sum(v), valued: v.length };
    })
    .sort((a, b) => b.period.localeCompare(a.period));
}

export const R_BUCKETS: { label: string; from: number; to: number }[] = [
  { label: "< -2R", from: -Infinity, to: -2 },
  { label: "-2R to -1R", from: -2, to: -1 },
  { label: "-1R to 0R", from: -1, to: 0 },
  { label: "0R to 1R", from: 0, to: 1 },
  { label: "1R to 2R", from: 1, to: 2 },
  { label: "2R to 3R", from: 2, to: 3 },
  { label: "3R or more", from: 3, to: Infinity },
];

export interface RStats {
  withStop: number;
  noStop: number;
  totalR: number;
  expectancyR: number | null;
  expectancyDollars: number | null;
  histogram: { label: string; count: number }[];
}

export function rStats(rows: StatRow[]): RStats {
  const rs = rows.map((r) => r.r).filter((r): r is number => r !== null);
  return {
    withStop: rs.length,
    noStop: rows.length - rs.length,
    totalR: sum(rs),
    expectancyR: mean(rs),
    expectancyDollars: mean(rows.map((r) => r.pnl)),
    histogram: R_BUCKETS.map((b) => ({ label: b.label, count: rs.filter((r) => r >= b.from && r < b.to).length })),
  };
}

export function riskPerTrade(rows: StatRow[], accountSize: number | null): { count: number; avgPct: number; maxPct: number } | null {
  if (!accountSize || accountSize <= 0) return null;
  const pcts = rows.map((r) => r.risk).filter((r): r is number => r !== null).map((r) => (r / accountSize) * 100);
  if (!pcts.length) return null;
  return { count: pcts.length, avgPct: sum(pcts) / pcts.length, maxPct: Math.max(...pcts) };
}

const byClose = (rows: StatRow[]) => [...rows].sort((a, b) => ms(a.closedAt) - ms(b.closedAt));

export interface Drawdown {
  equity: number;
  peak: number;
  maxDrawdown: number;
  currentDrawdown: number;
  longestLosingStreak: number;
  currentLosingStreak: number;
}

export function drawdownOf(series: number[]): Drawdown {
  let equity = 0;
  let peak = 0;
  let maxDrawdown = 0;
  let streak = 0;
  let longest = 0;
  for (const v of series) {
    equity += v;
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, peak - equity);
    streak = v < 0 ? streak + 1 : 0;
    longest = Math.max(longest, streak);
  }
  return { equity, peak, maxDrawdown, currentDrawdown: peak - equity, longestLosingStreak: longest, currentLosingStreak: streak };
}

export function drawdown(rows: StatRow[], unit: ResultUnit): Drawdown {
  return drawdownOf(values(byClose(rows), unit));
}

export function afterLoss(rows: StatRow[], unit: ResultUnit): { afterLoss: Summary; others: Summary } {
  const closed = byClose(rows);
  const after: number[] = [];
  const others: number[] = [];
  for (const row of rows) {
    const v = rowValue(row, unit);
    if (v === null) continue;
    const opened = ms(row.openedAt);
    let prev: StatRow | undefined;
    for (const c of closed) {
      if (ms(c.closedAt) >= opened) break;
      if (c.id !== row.id) prev = c;
    }
    (prev && prev.pnl < 0 ? after : others).push(v);
  }
  return { afterLoss: summarize(after), others: summarize(others) };
}

export interface Slippage {
  count: number;
  totalDollars: number;
  avgDollars: number | null;
  avgPerShare: number | null;
  avgR: number | null;
}

export function slippage(rows: StatRow[]): Slippage {
  const items = rows.flatMap((row) => {
    const planned = row.journal?.plannedEntry;
    if (planned === undefined) return [];
    const p = row.position;
    const perShare = (p.direction === "long" ? p.avgEntry - planned : planned - p.avgEntry) * row.rate;
    const dollars = perShare * p.maxQuantity * multiplier(p);
    return [{ perShare, dollars, r: row.risk ? dollars / row.risk : null }];
  });
  const rs = items.map((i) => i.r).filter((r): r is number => r !== null);
  return {
    count: items.length,
    totalDollars: sum(items.map((i) => i.dollars)),
    avgDollars: mean(items.map((i) => i.dollars)),
    avgPerShare: mean(items.map((i) => i.perShare)),
    avgR: mean(rs),
  };
}

export interface Excursion {
  count: number;
  avgDollars: number | null;
  avgR: number | null;
}

export function excursions(rows: StatRow[]): { mae: Excursion; mfe: Excursion } {
  const of = (key: "mae" | "mfe"): Excursion => {
    const items = rows.flatMap((row) => {
      const price = row.journal?.[key];
      if (price === undefined) return [];
      const p = row.position;
      const dollars = Math.abs(price - p.avgEntry) * p.maxQuantity * multiplier(p) * row.rate;
      return [{ dollars, r: row.risk ? dollars / row.risk : null }];
    });
    return { count: items.length, avgDollars: mean(items.map((i) => i.dollars)), avgR: mean(items.map((i) => i.r).filter((r): r is number => r !== null)) };
  };
  return { mae: of("mae"), mfe: of("mfe") };
}

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const EVENT_DAY_LABELS: Record<TradeEventDay, string> = { cpi: "CPI", fomc: "FOMC", earnings: "Earnings", other: "Other event" };

export type BreakdownKind = "hour" | "weekday" | "event" | "setup" | "style";

const BREAKDOWN_KEYS: Record<BreakdownKind, (row: StatRow) => string> = {
  hour: (row) => `${String(new Date(row.openedAt).getHours()).padStart(2, "0")}:00`,
  weekday: (row) => WEEKDAYS[(new Date(row.openedAt).getDay() + 6) % 7],
  event: (row) => (row.journal?.eventDay ? EVENT_DAY_LABELS[row.journal.eventDay] : "Normal day"),
  setup: (row) => row.journal?.setup?.trim() || "No setup",
  style: (row) => (row.journal?.style === "investment" ? "Long-term investment" : row.journal?.style === "trade" ? "Short-term trade" : "Unassigned"),
};

const BREAKDOWN_ORDER: Partial<Record<BreakdownKind, (a: string, b: string) => number>> = {
  hour: (a, b) => a.localeCompare(b),
  weekday: (a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b),
};

export function breakdown(rows: StatRow[], kind: BreakdownKind, unit: ResultUnit): ({ key: string } & Summary)[] {
  const groups = new Map<string, StatRow[]>();
  for (const row of rows) {
    const key = BREAKDOWN_KEYS[kind](row);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const order = BREAKDOWN_ORDER[kind];
  return [...groups.entries()]
    .map(([key, list]) => ({ key, ...summarize(values(list, unit)) }))
    .filter((g) => g.count > 0)
    .sort((a, b) => (order ? order(a.key, b.key) : b.total - a.total));
}

export function eventVsNormal(rows: StatRow[], unit: ResultUnit): { event: Summary; normal: Summary } {
  return {
    event: summarize(values(rows.filter((r) => r.journal?.eventDay), unit)),
    normal: summarize(values(rows.filter((r) => !r.journal?.eventDay), unit)),
  };
}

export function missedPnl(m: MissedTrade): number | null {
  if (m.exitPrice === undefined) return null;
  return round2((m.side === "buy" ? m.exitPrice - m.entryPrice : m.entryPrice - m.exitPrice) * m.quantity);
}

export function missedRisk(m: MissedTrade): number | null {
  if (m.journal.stop === undefined) return null;
  const risk = Math.abs(m.entryPrice - m.journal.stop) * m.quantity;
  return risk > 0 ? risk : null;
}

export function missedR(m: MissedTrade): number | null {
  const pnl = missedPnl(m);
  const risk = missedRisk(m);
  return pnl === null || risk === null ? null : pnl / risk;
}

export interface MissedGroup {
  count: number;
  resolved: number;
  pnl: number;
  totalR: number;
  rCount: number;
  avgR: number | null;
}

export function missedSummary(missed: MissedTrade[], usdPerCad: number | null = null): Record<MissedKind, MissedGroup> {
  const group = (kind: MissedKind): MissedGroup => {
    const list = missed.filter((m) => m.kind === kind);
    const pnls = list.flatMap((m) => {
      const pnl = missedPnl(m);
      return pnl === null ? [] : [pnl * (usdPerCad !== null && m.currency === "CAD" ? usdPerCad : 1)];
    });
    const rs = list.map(missedR).filter((r): r is number => r !== null);
    return { count: list.length, resolved: pnls.length, pnl: round2(sum(pnls)), totalR: sum(rs), rCount: rs.length, avgR: mean(rs) };
  };
  return { skipped: group("skipped"), gut: group("gut") };
}

export function missedPosition(m: MissedTrade, today: string): Position {
  const openedAt = new Date(`${m.enteredAt}T12:00:00`).toISOString();
  const closed = m.exitPrice !== undefined;
  const closedAt = closed ? new Date(`${m.exitedAt ?? m.enteredAt}T12:00:00`).toISOString() : undefined;
  const pnl = missedPnl(m) ?? 0;
  const cost = m.entryPrice * m.quantity;
  const end = m.exitedAt ?? (closed ? m.enteredAt : today);
  return {
    id: m.id,
    notTaken: m.kind,
    account: m.account ?? "",
    symbol: m.symbol,
    instrument: m.symbol,
    kind: "stock",
    direction: m.side === "buy" ? "long" : "short",
    currency: m.currency,
    status: closed ? "closed" : "open",
    openedAt,
    closedAt,
    holdDays: Math.max(0, Math.round((Date.parse(`${end}T12:00:00`) - Date.parse(`${m.enteredAt}T12:00:00`)) / DAY_MS)),
    quantity: closed ? 0 : m.quantity,
    maxQuantity: m.quantity,
    boughtQty: m.side === "buy" || closed ? m.quantity : 0,
    soldQty: m.side === "sell" || closed ? m.quantity : 0,
    avgEntry: m.entryPrice,
    avgExit: m.exitPrice,
    costBasis: cost,
    acb: m.entryPrice,
    realizedPnl: pnl,
    pnlPct: cost ? (pnl / cost) * 100 : 0,
    superficialLoss: false,
    incomplete: false,
    unmatchedQty: 0,
    events: [],
  };
}

export function impliedFees(events: TradeEvent[]): { currency: TradeCurrency; total: number; count: number }[] {
  const totals = new Map<TradeCurrency, { total: number; count: number }>();
  for (const e of ledgerFills(events)) {
    if (e.price === undefined || e.total === undefined) continue;
    const units = e.quantity * (e.option ? 100 : 1);
    const gross = e.price * units;
    const fee = e.side === "buy" ? e.total - gross : gross - e.total;
    if (fee <= units * 0.005 + 0.01) continue;
    const t = totals.get(e.currency) ?? { total: 0, count: 0 };
    t.total = round2(t.total + fee);
    t.count += 1;
    totals.set(e.currency, t);
  }
  return [...totals.entries()].map(([currency, t]) => ({ currency, ...t }));
}

export interface FxLeg {
  count: number;
  sent: number;
  received: number;
  rate: number | null;
}

export function fxCosts(fx: FxConversion[]): { cadToUsd: FxLeg; usdToCad: FxLeg; roundTripSpreadPct: number | null } {
  const leg = (from: TradeCurrency, to: TradeCurrency): FxLeg => {
    const list = fx.filter((c) => c.fromCurrency === from && c.toCurrency === to);
    const sent = round2(sum(list.map((c) => c.fromAmount)));
    const received = round2(sum(list.map((c) => c.toAmount)));
    return { count: list.length, sent, received, rate: sent > 0 ? received / sent : null };
  };
  const cadToUsd = leg("CAD", "USD");
  const usdToCad = leg("USD", "CAD");
  return {
    cadToUsd,
    usdToCad,
    roundTripSpreadPct: cadToUsd.rate !== null && usdToCad.rate !== null ? (1 - cadToUsd.rate * usdToCad.rate) * 100 : null,
  };
}

export function openExposure(
  open: Position[],
  sectors: Record<string, string>,
  usdPerCad: number | null = null,
): { byTicker: { symbol: string; currency: TradeCurrency; value: number }[]; bySector: { sector: string; value: number }[]; total: number } {
  const tickers = new Map<string, { symbol: string; currency: TradeCurrency; value: number }>();
  const bySector = new Map<string, number>();
  let total = 0;
  for (const p of open) {
    if (p.status !== "open" || p.notTaken) continue;
    const rate = usdPerCad !== null && p.currency === "CAD" ? usdPerCad : 1;
    const value = p.costBasis * rate * (p.direction === "short" ? -1 : 1);
    const currency = usdPerCad !== null ? "USD" : p.currency;
    const key = `${currency}|${p.symbol}`;
    const t = tickers.get(key) ?? { symbol: p.symbol, currency, value: 0 };
    t.value = round2(t.value + value);
    tickers.set(key, t);
    const sector = sectors[p.symbol]?.trim() || "Unassigned";
    bySector.set(sector, round2((bySector.get(sector) ?? 0) + value));
    total += value;
  }
  const byAbs = <T extends { value: number }>(a: T, b: T) => Math.abs(b.value) - Math.abs(a.value);
  return {
    byTicker: [...tickers.values()].sort(byAbs),
    bySector: [...bySector.entries()].map(([sector, value]) => ({ sector, value })).sort(byAbs),
    total: round2(total),
  };
}

export type BenchmarkRange = "1m" | "ytd" | "1y";

export function benchmarkWindow(firstDay: string | undefined, today: string): { range: BenchmarkRange; start: string } {
  const back = (months: number) => {
    const d = new Date(`${today}T12:00:00`);
    d.setMonth(d.getMonth() - months);
    return toLocalDateStr(d);
  };
  const month = back(1);
  if (firstDay && firstDay >= month) return { range: "1m", start: month };
  const jan = `${today.slice(0, 4)}-01-01`;
  if (firstDay && firstDay >= jan) return { range: "ytd", start: jan };
  return { range: "1y", start: back(12) };
}

export function benchmarkCapital(accountSize: number | null, rows: StatRow[]): number | null {
  if (accountSize && accountSize > 0) return accountSize;
  const avg = mean(rows.map((r) => r.position.costBasis * r.rate));
  return avg && avg > 0 ? avg : null;
}

export function benchmarkLine(rows: StatRow[], points: number[], start: string, today: string, capital: number): { date: string; pnl: number; bench: number }[] {
  const prices = points.filter((p) => Number.isFinite(p) && p > 0);
  if (prices.length < 2 || capital <= 0) return [];
  const from = Date.parse(`${start}T12:00:00`);
  const span = Date.parse(`${today}T12:00:00`) - from;
  const closes = rows.map((r) => ({ day: localDay(r.closedAt), pnl: r.pnl })).filter((c) => c.day >= start);
  return prices.map((price, i) => {
    const date = toLocalDateStr(new Date(from + (span * i) / (prices.length - 1)));
    return {
      date,
      pnl: round2(sum(closes.filter((c) => c.day <= date).map((c) => c.pnl))),
      bench: round2((price / prices[0] - 1) * capital),
    };
  });
}
