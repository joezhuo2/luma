import { createContext, useContext, useMemo } from "react";
import type { CardValues } from "@/lib/cardLayout";
import { useTrades } from "@/hooks/useTrades";
import { mailWasConnected } from "@/lib/mail";
import { usesSidecar } from "@/lib/platform";
import { buildLedger, filterPositions, inUsd, tradeStats, usdPerCad, type LedgerResult, type Position, type TradeFilter } from "@/lib/tradeLedger";
import { tradeMatcher } from "@/lib/tradeSearch";
import { missedPosition, statRows } from "@/lib/tradeStats";
import type { MissedTrade, TradeCurrency, TradeEvent, TradesData } from "@/lib/trades";
import { toLocalDateStr } from "@/lib/utils";

export type CurrencyView = "ALL" | TradeCurrency;

export interface LedgerFilter {
  account: string;
  kind: string;
  period: string;
  tag: string;
  currency: CurrencyView;
  search: string;
}

export const NO_FILTER: LedgerFilter = { account: "", kind: "", period: "all", tag: "", currency: "ALL", search: "" };

const periodFrom = (period: string, today: string) => {
  if (period === "ytd") return `${today.slice(0, 4)}-01-01`;
  if (period === "all") return undefined;
  const d = new Date(`${today}T12:00:00`);
  d.setDate(d.getDate() - Number(period));
  return toLocalDateStr(d);
};

const built = new WeakMap<TradeEvent[], { today: string; ledger: LedgerResult }>();

function ledgerOf(events: TradeEvent[], today: string): LedgerResult {
  const known = built.get(events);
  if (known?.today === today) return known.ledger;
  const ledger = buildLedger(events, today);
  built.set(events, { today, ledger });
  return ledger;
}

export function ledgerView(data: TradesData, filter: LedgerFilter, today: string) {
  const ledger = ledgerOf(data.events, today);
  const all = filter.currency === "ALL";
  const inView = (c: TradeCurrency) => all || c === filter.currency;
  const matches = tradeMatcher(filter.search);
  const tradeFilter: TradeFilter = {
    account: filter.account || undefined,
    kind: (filter.kind || undefined) as TradeFilter["kind"],
    from: periodFrom(filter.period, today),
    tag: filter.tag || undefined,
  };
  const rate = usdPerCad(data.fx);
  const filtered = filterPositions(ledger.positions, tradeFilter, data.journal).filter((p) => inView(p.currency) && matches(p, data.journal[p.id]));
  const closedRows = filtered.filter((p) => p.status !== "open");
  const done = closedRows.filter((p) => !p.incomplete);
  const counted = all ? inUsd(done, rate) : done;

  const missedById = new Map(data.missed.map((m) => [m.id, m]));
  const missedJournals = Object.fromEntries(data.missed.map((m) => [m.id, { ...m.journal, updatedAt: m.updatedAt }]));
  const missedRows = filterPositions(
    data.missed.map((m) => missedPosition(m, today)),
    tradeFilter,
    missedJournals,
  )
    .filter((p) => inView(p.currency) && matches(p, missedJournals[p.id]))
    .map((p) => missedById.get(p.id) as MissedTrade);

  return {
    positions: ledger.positions,
    rate,
    all,
    currency: (filter.currency === "ALL" ? "USD" : filter.currency) as TradeCurrency,
    usdPerCad: all ? rate : null,
    mixed: new Set(data.events.map((e) => e.currency)).size > 1,
    closedRows,
    openRows: filtered.filter((p) => p.status === "open"),
    counted,
    stats: tradeStats(counted),
    rows: statRows(closedRows, data.journal, all ? rate : null),
    missedRows,
    orders: ledger.orders.filter((e) => (!filter.account || e.account === filter.account) && (!filter.kind || (filter.kind === "option") === !!e.option) && inView(e.currency)),
    dividends: data.dividends.filter((d) => (!filter.account || d.account === filter.account) && inView(d.currency)),
  };
}

export type LedgerView = ReturnType<typeof ledgerView>;

export interface LedgerActions {
  openPosition: (p: Position) => void;
  editEvent: (e: TradeEvent) => void;
  deleteEvent: (e: TradeEvent) => void;
  addMissing: (p: Position) => void;
}

export interface LedgerPageView {
  data: TradesData;
  filter: LedgerFilter;
  view: LedgerView;
  actions: LedgerActions;
}

export const LedgerContext = createContext<LedgerPageView | null>(null);

export function useLedger(settings: CardValues = {}) {
  const page = useContext(LedgerContext);
  const trades = useTrades(!page && (!usesSidecar() || mailWasConnected()));
  const today = toLocalDateStr();
  const data = page?.data ?? trades.data;
  const base = page?.filter ?? NO_FILTER;
  const own = (key: "period" | "currency") => (typeof settings[key] === "string" && settings[key] !== "page" ? (settings[key] as string) : base[key]);
  const period = own("period");
  const currency = own("currency") as CurrencyView;
  const follows = !!page && period === base.period && currency === base.currency;
  const { account, kind, tag, search } = base;
  const mine = useMemo(() => (data && !follows ? ledgerView(data, { account, kind, tag, search, period, currency }, today) : undefined), [data, follows, account, kind, tag, search, period, currency, today]);
  return {
    data,
    view: follows ? page.view : mine,
    today,
    searching: !!search,
    actions: page?.actions ?? null,
    loading: !page && trades.isLoading,
    error: page ? null : (trades.error as Error | null),
  };
}

export type Ledger = ReturnType<typeof useLedger>;
