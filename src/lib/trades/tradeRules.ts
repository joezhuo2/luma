import { buildLedger, usdPerCad, type Position } from "./tradeLedger";
import { formatMoney, instrumentLabel, type TradeEvent } from "./trades";
import { ordinal } from "../utils";

export interface TradeRules {
  on: boolean;
  maxTrades: number;
  maxLosses: number;
  riskPct: number;
  stopPct: number;
  lastEntry: string | null;
}

export interface RulesToday {
  trades: number;
  maxTrades: number;
  losses: number;
  alerts: { id: string; text: string }[];
}

export interface RulesDetail extends RulesToday {
  risk: number | null;
  riskLimit: number | null;
}

const NEW_YORK = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York", dateStyle: "short", timeStyle: "short" });

function newYork(at: number): { day: string; time: string } {
  const [day, time] = NEW_YORK.format(at).split(" ");
  return { day, time };
}

export const tradingDay = (at: number): string => newYork(at).day;

const DATE_ONLY = "T00:00:00.000Z";

const stamp = (e: TradeEvent): { day: string; time: string | null } =>
  e.source === "csv" && e.time.endsWith(DATE_ONLY) ? { day: e.time.slice(0, 10), time: null } : newYork(Date.parse(e.time));

const isEntry = (p: Position) => (e: TradeEvent) => (e.side === "buy") === (p.direction === "long");

const clock = (time: string) => `${Number(time.slice(0, 2)) % 12 || 12}:${time.slice(3)} ${time < "12:00" ? "AM" : "PM"}`;

function costToday(p: Position, today: string): number | null {
  const entry = isEntry(p);
  const costs = p.events.flatMap((e, i) =>
    entry(e) && stamp(e).day === today
      ? [buildLedger(p.events.slice(0, i + 1).map((f) => ({ ...f, status: "filled" as const })), today).positions[0].costBasis]
      : [],
  );
  return costs.length ? Math.max(...costs) : null;
}

export function checkRules(events: TradeEvent[], rules: TradeRules, accountSize: number | null, now: number, usdRate = usdPerCad([])): RulesDetail | null {
  if (!rules.on) return null;
  const today = tradingDay(now);
  const options = buildLedger(events, today).positions.filter((p) => p.kind === "option" && p.maxQuantity > 0);
  const lost = options.flatMap((p, i) => {
    if (p.status !== "closed" || p.incomplete || p.realizedPnl >= 0) return [];
    const close = stamp(p.events[p.events.length - 1]);
    return close.day === today ? [{ i, time: close.time }] : [];
  });
  const riskLimit = accountSize === null ? null : (accountSize * rules.riskPct) / 100;
  const alerts: RulesToday["alerts"] = [];
  const seen = new Map<string, number>();
  let trades = 0;
  let risk: number | null = null;

  options.forEach((p, i) => {
    const cost = costToday(p, today);
    if (cost === null) return;
    const name = instrumentLabel(p);
    const opened = stamp(p.events.find(isEntry(p)) as TradeEvent);

    if (opened.day === today) {
      trades += 1;
      if (trades > rules.maxTrades) alerts.push({ id: `trades:${today}:${trades}`, text: `${ordinal(trades)} option trade today, your limit is ${rules.maxTrades}` });
      const time = opened.time;
      if (time !== null) {
        const before = lost.filter((l) => l.i < i && l.time !== null && l.time <= time).length;
        if (before >= rules.maxLosses) alerts.push({ id: `loss:${today}:${trades}`, text: `${name} opened after ${before} ${before === 1 ? "loss" : "losses"} today, your limit is ${rules.maxLosses}` });
        if (rules.lastEntry !== null && time > rules.lastEntry)
          alerts.push({ id: `late:${today}:${trades}`, text: `${name} opened at ${clock(time)} New York time, your last entry is ${clock(rules.lastEntry)}` });
      }
    }

    const key = `${p.account}|${p.currency}|${p.instrument}`;
    const nth = (seen.get(key) ?? 0) + 1;
    seen.set(key, nth);
    const toUsd = p.currency === "CAD" ? usdRate : 1;
    const own = (cost * rules.stopPct) / 100;
    risk = Math.max(risk ?? 0, own * toUsd);
    if (riskLimit !== null && own * toUsd > riskLimit + 0.005)
      alerts.push({
        id: `size:${today}:${key}:${nth}`,
        text: `${name} risks ${formatMoney(own, p.currency)}, your limit is ${formatMoney(riskLimit / toUsd, p.currency)}`,
      });
  });

  return { trades, maxTrades: rules.maxTrades, losses: lost.length, alerts, risk, riskLimit };
}
