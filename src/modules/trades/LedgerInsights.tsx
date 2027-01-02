import { useDeferredValue, useEffect, useState, type ReactNode } from "react";
import { Lightbulb } from "lucide-react";
import { toast } from "@/lib/app/toast";
import type { CardProps } from "@/components/cards/card";
import { ThemedSelect } from "@/components/ui/field-controls";
import { Input } from "@/components/ui/input";
import { PillTabs } from "@/components/ui/pill-tabs";
import { useSaveSector } from "@/hooks/useTrades";
import { JOURNAL_TRADES, journalAnalysisInput } from "@/lib/trades/ledgerAi";
import { useLedgerSettings } from "@/lib/settings/ledgerSettings";
import { fxSummary } from "@/lib/trades/tradeLedger";
import { formatMoney, formatPct, type TradesData } from "@/lib/trades/trades";
import { adherence, afterLoss, breakdown, eventVsNormal, fxCosts, impliedFees, missedSummary, openExposure, rStats, rulesSplit, type BreakdownKind, type Summary } from "@/lib/trades/tradeStats";
import { MISSED_KIND_LABEL } from "./journalDraft";
import { JournalAnalysis, useJournalAnalysis } from "./LedgerAi";
import { LedgerFrame } from "./LedgerFrame";
import { INSIGHT_TABS, type InsightTab } from "./ledgerTabs";
import { useLedger, type LedgerView } from "./ledgerView";
import { Bars, DataTable, Empty, Note, TabPanel, Td, Th } from "./shared";
import { pnlClass, rLabel, shortDate } from "./format";

function SummaryTable({ rows, fmt, label }: { rows: { name: ReactNode; s: Summary }[]; fmt: (v: number) => string; label: string }) {
  return (
    <DataTable
      head={
        <>
          <Th>{label}</Th>
          <Th right>Trades</Th>
          <Th right>Win rate</Th>
          <Th right>Total</Th>
          <Th right>Avg</Th>
        </>
      }
    >
      {rows.map((r, i) => (
        <tr key={i} className="border-t border-border/40">
          <Td className="font-medium">{r.name}</Td>
          <Td right>{r.s.count}</Td>
          <Td right>{r.s.count ? `${Math.round(r.s.winRate)}%` : "-"}</Td>
          <Td right className={pnlClass(r.s.total)}>
            <span data-private>{r.s.count ? fmt(r.s.total) : "-"}</span>
          </Td>
          <Td right className={pnlClass(r.s.avg)}>
            <span data-private>{r.s.count ? fmt(r.s.avg) : "-"}</span>
          </Td>
        </tr>
      ))}
    </DataTable>
  );
}

function SectorInput({ symbol, sector }: { symbol: string; sector?: string }) {
  const save = useSaveSector();
  const [draft, setDraft] = useState(sector ?? "");
  useEffect(() => setDraft(sector ?? ""), [sector]);
  const commit = () => {
    const next = draft.trim();
    if (next === (sector ?? "")) return;
    save.mutate({ symbol, sector: next }, { onError: (err) => toast.error("Could not save the sector", { description: err.message }) });
  };
  return (
    <Input
      aria-label={`Sector for ${symbol}`}
      value={draft}
      maxLength={60}
      placeholder="Unassigned"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      className="h-7 text-xs"
    />
  );
}

const BREAKDOWN_OPTIONS: { value: BreakdownKind; label: string }[] = [
  { value: "setup", label: "Setup" },
  { value: "style", label: "Holding style" },
  { value: "event", label: "Event day" },
  { value: "hour", label: "Entry hour" },
  { value: "weekday", label: "Day of week" },
];

const TAB_KEY = "luna-ledger-insight-tab";

function storedTab(): InsightTab {
  try {
    const raw = localStorage.getItem(TAB_KEY);
    return INSIGHT_TABS.find((t) => t.id === raw)?.id ?? "analysis";
  } catch {
    return "analysis";
  }
}

function useInsightState() {
  const [period, setPeriod] = useState<"day" | "week">("week");
  const [kind, setKind] = useState<BreakdownKind>("setup");
  const analysis = useJournalAnalysis();
  return { period, setPeriod, kind, setKind, analysis };
}

function insight(shown: InsightTab, view: LedgerView, data: TradesData, state: ReturnType<typeof useInsightState>, { unit, accountSize }: Pick<ReturnType<typeof useLedgerSettings>, "unit" | "accountSize">): ReactNode {
  const { rows, missedRows: missed, openRows: open, orders: orderEvents, currency, usdPerCad } = view;
  const { fx, sectors } = data;
  const { period, setPeriod, kind, setKind, analysis } = state;
  const money = (v: number) => formatMoney(v, currency, true);
  const fmt = (v: number) => (unit === "r" ? rLabel(v) : money(v));
  const noTrades = <Empty>No closed trades yet.</Empty>;

  if (shown === "analysis")
    return <JournalAnalysis state={analysis} build={(ai) => journalAnalysisInput(ai, { rows, missed, currency, usdPerCad, accountSize })} count={Math.min(rows.length, JOURNAL_TRADES)} />;
  if (shown === "results") {
    const r = rStats(rows);
    if (!r.histogram.some((b) => b.count)) return <Empty>No R results yet. Set a stop on a trade in its journal.</Empty>;
    return (
      <section aria-label="R results" className="space-y-2">
        <Bars items={r.histogram.map((b) => ({ name: b.label, value: b.count }))} fmt={(v) => `${v}`} label="Histogram of R results" />
        <Note>{r.noStop} {r.noStop === 1 ? "trade has" : "trades have"} no stop set and {r.noStop === 1 ? "is" : "are"} not counted.</Note>
      </section>
    );
  }
  if (shown === "rules") {
    if (!rows.length) return noTrades;
    const s = { rules: rulesSplit(rows, unit) };
    return (
      <section aria-label="Rules followed" className="space-y-2">
        <SummaryTable
          label="Rules"
          fmt={fmt}
          rows={[
            { name: "rules:yes", s: s.rules.followed },
            { name: "rules:no", s: s.rules.broken },
            { name: "Not rated", s: s.rules.unrated },
          ]}
        />
      </section>
    );
  }
  if (shown === "missed") {
    if (!missed.length) return <Empty>No trades not taken yet.</Empty>;
    const s = { missed: missedSummary(missed, usdPerCad) };
    return (
      <section aria-label="Missed trades" className="space-y-2">
        <DataTable
          head={
            <>
              <Th>Kind</Th>
              <Th right>Logged</Th>
              <Th right>Would-be P/L</Th>
              <Th right>Total R</Th>
              <Th right>Avg R</Th>
            </>
          }
        >
          {(["skipped", "gut"] as const).map((k) => {
            const g = s.missed[k];
            return (
              <tr key={k} className="border-t border-border/40">
                <Td className="font-medium">{MISSED_KIND_LABEL[k]}</Td>
                <Td right>
                  {g.count}
                  {g.count > g.resolved && <span className="text-muted-foreground"> ({g.count - g.resolved} open)</span>}
                </Td>
                <Td right className={pnlClass(g.pnl)}>
                  <span data-private>{g.resolved ? money(g.pnl) : "-"}</span>
                </Td>
                <Td right className={pnlClass(g.totalR)}>{g.rCount ? rLabel(g.totalR) : "-"}</Td>
                <Td right>{g.avgR === null ? "-" : rLabel(g.avgR)}</Td>
              </tr>
            );
          })}
        </DataTable>
        <Note>From the Not taken tab. R needs a stop on the entry; none of this counts toward real P/L.</Note>
      </section>
    );
  }
  if (shown === "after") {
    if (!rows.length) return noTrades;
    const s = { after: afterLoss(rows, unit) };
    return (
      <section aria-label="After a loss" className="space-y-2">
        <SummaryTable
          label="Opened"
          fmt={fmt}
          rows={[
            { name: "After a losing trade", s: s.after.afterLoss },
            { name: "Other trades", s: s.after.others },
          ]}
        />
        <Note>A trade counts as after a loss when the last trade closed before it opened was a loss.</Note>
      </section>
    );
  }
  if (shown === "adherence") {
    const s = { adherence: adherence(rows, period, unit).slice(0, 14) };
    if (!s.adherence.length) return noTrades;
    return (
      <section aria-label="Rule adherence" className="space-y-2">
        <div className="flex items-center gap-2">
          <ThemedSelect
            aria-label="Adherence period"
            value={period}
            onChange={(v) => setPeriod(v as "day" | "week")}
            options={[
              { value: "week", label: "Per week" },
              { value: "day", label: "Per day" },
            ]}
            className="w-32"
          />
        </div>
          <DataTable
            head={
              <>
                <Th>{period === "week" ? "Week of" : "Day"}</Th>
                <Th right>Trades</Th>
                <Th right>Followed rules</Th>
                <Th right>P/L</Th>
              </>
            }
          >
            {s.adherence.map((a) => (
              <tr key={a.period} className="border-t border-border/40">
                <Td>{shortDate(`${a.period}T12:00:00`)}</Td>
                <Td right>{a.trades}</Td>
                <Td right>{a.pct === null ? "Not rated" : `${Math.round(a.pct)}% (${a.followed}/${a.rated})`}</Td>
                <Td right className={pnlClass(a.total)}>
                  <span data-private>{a.valued ? fmt(a.total) : "-"}</span>
                </Td>
              </tr>
            ))}
          </DataTable>
      </section>
    );
  }
  if (shown === "breakdown") {
    const groups = breakdown(rows, kind, unit);
    const events = eventVsNormal(rows, unit);
    return (
      <section aria-label="Breakdown" className="space-y-2">
        <ThemedSelect aria-label="Break down by" value={kind} onChange={(v) => setKind(v as BreakdownKind)} options={BREAKDOWN_OPTIONS} className="w-40" />
        {groups.length ? <SummaryTable label={BREAKDOWN_OPTIONS.find((o) => o.value === kind)?.label ?? ""} fmt={fmt} rows={groups.map((g) => ({ name: g.key, s: g }))} /> : <Empty>No trades to break down.</Empty>}
        {kind === "event" && (
          <Note>
            Event days <span data-private>{events.event.count ? fmt(events.event.total) : "-"}</span> over {events.event.count} · normal days <span data-private>{events.normal.count ? fmt(events.normal.total) : "-"}</span> over {events.normal.count}.
          </Note>
        )}
        <Note>Entry hour and day of week use your local time. Setup, style and event day come from each trade's journal.</Note>
      </section>
    );
  }
  if (shown === "fees") {
    const s = { fees: impliedFees(orderEvents), fx: fxCosts(fx), fxEst: fxSummary(fx).totalEstFee };
    if (!s.fees.length && !fx.length) return <Empty>No fees or currency conversions found.</Empty>;
    return (
      <section aria-label="Fees and FX" className="space-y-2">
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-xs">
          <dt className="text-muted-foreground">Trading fees</dt>
          <dd data-private className="text-right tabular-nums">
            {s.fees.length ? s.fees.map((f) => `${formatMoney(f.total, f.currency)} (${f.count})`).join(" + ") : "None found"}
          </dd>
          <dt className="text-muted-foreground">CAD → USD converted</dt>
          <dd data-private className="text-right tabular-nums">
            {s.fx.cadToUsd.count ? `${formatMoney(s.fx.cadToUsd.sent, "CAD")} → ${formatMoney(s.fx.cadToUsd.received, "USD")} (${s.fx.cadToUsd.count})` : "-"}
          </dd>
          <dt className="text-muted-foreground">USD → CAD converted</dt>
          <dd data-private className="text-right tabular-nums">
            {s.fx.usdToCad.count ? `${formatMoney(s.fx.usdToCad.sent, "USD")} → ${formatMoney(s.fx.usdToCad.received, "CAD")} (${s.fx.usdToCad.count})` : "-"}
          </dd>
          <dt className="text-muted-foreground">Round-trip spread</dt>
          <dd className="text-right tabular-nums">{s.fx.roundTripSpreadPct === null ? "-" : formatPct(s.fx.roundTripSpreadPct)}</dd>
          <dt className="text-muted-foreground">FX fee at 1.5% (estimate)</dt>
          <dd data-private className="text-right tabular-nums">
            {(["CAD", "USD"] as const).filter((c) => s.fxEst[c] > 0).map((c) => formatMoney(s.fxEst[c], c)).join(" + ") || "-"}
          </dd>
        </dl>
        <Note>
          Fees are only found where an order's total differs from price × quantity by more than price rounding; the emails carry no fee line. The true FX cost needs the mid-market rate at each
          conversion, which is not in the data. The round-trip spread compares your average CAD → USD and USD → CAD rates, so it also includes market moves between conversions.
        </Note>
      </section>
    );
  }
  const s = { exposure: openExposure(open, sectors, usdPerCad) };
  if (!s.exposure.byTicker.length) return <Empty>No open positions.</Empty>;
  return (
      <section aria-label="Open exposure" className="space-y-2">
            <Bars items={s.exposure.bySector.map((x) => ({ name: x.sector, value: x.value }))} fmt={(v) => formatMoney(v, currency)} label="Open exposure by sector" />
            <DataTable
              head={
                <>
                  <Th>Ticker</Th>
                  <Th right>Cost basis</Th>
                  <Th>Sector</Th>
                </>
              }
            >
              {s.exposure.byTicker.map((t) => (
                <tr key={`${t.currency}|${t.symbol}`} className="border-t border-border/40">
                  <Td className="font-medium">{t.symbol}</Td>
                  <Td right>
                    <span data-private>{formatMoney(t.value, t.currency)}</span>
                  </Td>
                  <Td>
                    <SectorInput symbol={t.symbol} sector={sectors[t.symbol]} />
                  </Td>
                </tr>
              ))}
            </DataTable>
            <Note>At cost, since live prices are not tracked. Shorts count as negative. Sectors are yours to set per symbol.</Note>
      </section>
  );
}

export function InsightsCard({ settings }: CardProps) {
  const ledger = useLedger(settings);
  const state = useInsightState();
  const prefs = useLedgerSettings();
  const [tab, setTab] = useState(storedTab);
  const shown = useDeferredValue(tab);

  const select = (id: InsightTab) => {
    setTab(id);
    try {
      localStorage.setItem(TAB_KEY, id);
    } catch {
      // Storage blocked: the tab is kept for this session only.
    }
  };

  return (
    <LedgerFrame icon={Lightbulb} ledger={ledger}>
      {(view, data) => (
        <div className="flex h-full flex-col gap-3">
          <PillTabs<InsightTab> label="Journal insights" value={tab} onChange={select} items={[...INSIGHT_TABS]} />
          <TabPanel tab={tab} shown={shown} label={INSIGHT_TABS.find((t) => t.id === tab)?.label ?? ""}>
            {insight(shown, view, data, state, prefs)}
          </TabPanel>
        </div>
      )}
    </LedgerFrame>
  );
}

export function InsightCard({ tab, settings }: CardProps & { tab: InsightTab }) {
  const ledger = useLedger(settings);
  const state = useInsightState();
  const prefs = useLedgerSettings();
  return (
    <LedgerFrame icon={Lightbulb} ledger={ledger}>
      {(view, data) => insight(tab, view, data, state, prefs)}
    </LedgerFrame>
  );
}
