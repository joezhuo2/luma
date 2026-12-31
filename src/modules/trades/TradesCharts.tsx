import { useMemo } from "react";
import { CalendarDays, ChartLine, ChartNoAxesColumn } from "lucide-react";
import type { CardProps } from "@/components/cards/card";
import type { ChartData } from "@/components/charts/data";
import { cumulativePnl, dailyPnl, pnlByTicker, type Position } from "@/lib/tradeLedger";
import { formatMoney, type TradeCurrency } from "@/lib/trades";
import { addDays } from "@/lib/utils";
import { LedgerChart } from "./LedgerFrame";
import { useLedger } from "./ledgerView";

export const GREEN = "hsl(160 84% 39%)";
export const RED = "hsl(0 72% 51%)";
const NONE: Position[] = [];
const NO_TRADES = "No closed trades yet.";

export function cumulativeData(closed: Position[], currency: TradeCurrency): ChartData {
  const rows = cumulativePnl(closed);
  return { kind: "time", keys: rows.map((r) => r.date), series: [{ id: currency, name: currency, color: GREEN, fill: 0.3, values: rows.map((r) => Number(r[currency] ?? 0)) }] };
}

export function tickerData(closed: Position[], max: number): ChartData {
  const rows = pnlByTicker(closed)
    .sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl))
    .slice(0, max);
  return { kind: "category", keys: rows.map((r) => r.symbol), series: [{ id: "pnl", name: "P/L", color: GREEN, values: rows.map((r) => r.pnl) }], colors: rows.map((r) => (r.pnl >= 0 ? GREEN : RED)) };
}

export function dailyData(closed: Position[], currency: TradeCurrency, weeks: number, today: string): ChartData {
  const daily = dailyPnl(closed);
  const start = addDays(today, -new Date(`${today}T12:00:00`).getDay() - (weeks - 1) * 7);
  const keys: string[] = [];
  for (let day = start; day <= today; day = addDays(day, 1)) keys.push(day);
  return { kind: "time", keys, series: [{ id: currency, name: currency, color: GREEN, values: keys.map((day) => daily[day]?.[currency] ?? null) }] };
}

export function CumulativeCard({ settings, ...size }: CardProps) {
  const ledger = useLedger(settings);
  const closed = ledger.view?.counted ?? NONE;
  const currency = ledger.view?.currency ?? "USD";
  const data = useMemo(() => cumulativeData(closed, currency), [closed, currency]);
  return <LedgerChart id="ledger-cumulative" icon={ChartLine} ledger={ledger} size={size} data={data} fallback="area" format={(v) => formatMoney(v, currency, true)} empty={NO_TRADES} />;
}

const TICKER_ROW_PX = 18;
const TICKER_ROOM_PX = [0, 144, 396];

export function TickerCard({ settings, ...size }: CardProps) {
  const ledger = useLedger(settings);
  const closed = ledger.view?.counted ?? NONE;
  const currency = ledger.view?.currency ?? "USD";
  const max = Math.min(Number(settings.items), Math.floor((TICKER_ROOM_PX[size.h] ?? Infinity) / TICKER_ROW_PX));
  const data = useMemo(() => tickerData(closed, max), [closed, max]);
  return <LedgerChart id="ledger-tickers" icon={ChartNoAxesColumn} ledger={ledger} size={size} data={data} fallback="bars" format={(v) => formatMoney(v, currency, true)} empty={NO_TRADES} />;
}

export function CalendarCard({ settings, ...size }: CardProps) {
  const ledger = useLedger(settings);
  const closed = ledger.view?.counted ?? NONE;
  const currency = ledger.view?.currency ?? "USD";
  const weeks = Number(settings.weeks);
  const { today } = ledger;
  const data = useMemo(() => dailyData(closed, currency, weeks, today), [closed, currency, weeks, today]);
  return <LedgerChart id="ledger-daily" icon={CalendarDays} ledger={ledger} size={size} data={data} fallback="dots" format={(v) => formatMoney(v, currency, true)} empty={`No closed trades in the last ${weeks} weeks.`} />;
}
