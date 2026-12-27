import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ThemedSelect } from "@/components/ui/field-controls";
import { Input } from "@/components/ui/input";
import { useSaveSector } from "@/hooks/useTrades";
import { JOURNAL_TRADES, journalAnalysisInput } from "@/lib/ledgerAi";
import { ledgerSettings, useLedgerSettings, type ResultUnit } from "@/lib/ledgerSettings";
import { isDesktop } from "@/lib/platform";
import { formatMoney, formatPct, type FxConversion, type MissedTrade, type TradeCurrency, type TradeEvent } from "@/lib/trades";
import { fxSummary, type Position } from "@/lib/tradeLedger";
import {
  adherence,
  afterLoss,
  benchmarkCapital,
  benchmarkLine,
  benchmarkWindow,
  breakdown,
  drawdown,
  eventVsNormal,
  excursions,
  fxCosts,
  impliedFees,
  missedSummary,
  openExposure,
  rStats,
  riskPerTrade,
  rulesSplit,
  slippage,
  type BreakdownKind,
  type StatRow,
  type Summary,
} from "@/lib/tradeStats";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { WhenNear } from "@/components/ui/when-near";
import { taskbarApi } from "@/modules/taskbar/api";
import { ChartFrame, LineAreaChart } from "../financials/FinanceCharts";
import { MISSED_KIND_LABEL } from "./journalDraft";
import { JournalAnalysis } from "./LedgerAi";
import { DataTable, Td, Th } from "./shared";
import { pnlClass, rLabel, shortDate } from "./format";

const GREEN = "hsl(160 84% 39%)";
const BENCH = "hsl(239 84% 67%)";

function Card({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={`glass-card h-60 overflow-y-auto overscroll-auto overflow-x-hidden scrollbar-thin p-3 space-y-2 min-w-0 ${className}`}>
      <h3 className="text-xs text-muted-foreground uppercase tracking-widest">{title}</h3>
      <WhenNear fallback={<SkeletonLines count={6} />}>{children}</WhenNear>
    </section>
  );
}

function Tile({ label, value, tone, hint }: { label: string; value: ReactNode; tone?: string; hint?: string }) {
  return (
    <div className="glass-card p-3 min-w-0 flex flex-col justify-between gap-1">
      <p data-private className={`text-base font-bold tabular-nums truncate ${tone ?? ""}`}>
        {value}
      </p>
      <p className="text-xs text-muted-foreground">{label}</p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

const Note = ({ children }: { children: ReactNode }) => <p className="text-[11px] text-muted-foreground">{children}</p>;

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

function Bars({ items, fmt, label }: { items: { name: string; value: number }[]; fmt: (v: number) => string; label: string }) {
  const max = Math.max(1, ...items.map((i) => Math.abs(i.value)));
  return (
    <ul className="space-y-1.5" aria-label={label}>
      {items.map((i) => (
        <li key={i.name} className="grid grid-cols-[7rem_1fr_6rem] items-center gap-2 text-xs">
          <span className="truncate font-medium">{i.name}</span>
          <div className="h-2 rounded-full bg-secondary/40 overflow-hidden" aria-hidden>
            <div className="graph-glide h-full rounded-full" style={{ width: `${(Math.abs(i.value) / max) * 100}%`, background: i.value >= 0 ? GREEN : "hsl(0 72% 51%)" }} />
          </div>
          <span data-private className="text-right tabular-nums">
            {fmt(i.value)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Benchmark({ rows, today, currency, accountSize }: { rows: StatRow[]; today: string; currency: TradeCurrency; accountSize: number | null }) {
  const { benchmark } = useLedgerSettings();
  const [draft, setDraft] = useState(benchmark);
  useEffect(() => setDraft(benchmark), [benchmark]);
  const firstDay = useMemo(() => rows.map((r) => r.closedAt.slice(0, 10)).sort()[0], [rows]);
  const { range, start } = benchmarkWindow(firstDay, today);
  const desktop = isDesktop();
  const quote = useQuery({
    queryKey: ["ledger-benchmark", benchmark, range],
    queryFn: () => taskbarApi.quote(benchmark, range),
    enabled: desktop,
    retry: false,
    staleTime: 5 * 60_000,
  });
  const capital = benchmarkCapital(accountSize, rows);
  const line = useMemo(
    () => (quote.data && capital ? benchmarkLine(rows, quote.data.points, start, today, capital) : []),
    [quote.data, capital, rows, start, today],
  );
  const data = line.map((p) => ({ ...p, label: new Date(`${p.date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }) }));
  const unavailable = !desktop || quote.isError;

  return (
    <Card title="Benchmark" className="lg:col-span-2">
      <form
        className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ledgerSettings.setBenchmark(draft)) toast.error("Enter a ticker such as SPY or ^GSPC");
        }}
      >
        <label className="flex items-center gap-2">
          Buy and hold
          <Input aria-label="Benchmark ticker" value={draft} maxLength={12} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== benchmark && !ledgerSettings.setBenchmark(draft) && setDraft(benchmark)} className="h-7 w-24 text-xs uppercase" />
        </label>
        <span>
          since {shortDate(`${start}T12:00:00`)}, against your cumulative P/L
          {capital ? (
            <>
              {" "}
              (<span data-private>{formatMoney(capital, currency)}</span> {accountSize ? "account size" : "average trade size"} invested)
            </>
          ) : null}
        </span>
      </form>
      {unavailable ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Benchmark unavailable{desktop && quote.error ? `: ${quote.error instanceof Error ? quote.error.message : String(quote.error)}` : " outside the desktop app."}</p>
      ) : quote.isLoading ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Loading {benchmark}…</p>
      ) : !capital ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Close a trade or set your account size in Settings to compare.</p>
      ) : data.length < 2 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Benchmark unavailable: not enough prices for {benchmark}.</p>
      ) : (
        <>
          <ChartFrame height={180}>
            {(width, animate) => (
              <LineAreaChart
                width={width}
                height={180}
                data={data}
                labelKey="label"
                animate={animate}
                labelGap={64}
                series={[
                  { key: "pnl", name: "Your P/L", color: GREEN, fillOpacity: 0.25 },
                  { key: "bench", name: benchmark, color: BENCH, dashed: true },
                ]}
                label={`Cumulative P/L ${data[data.length - 1].pnl.toFixed(2)} against ${benchmark} buy and hold ${data[data.length - 1].bench.toFixed(2)}`}
              />
            )}
          </ChartFrame>
          <div className="flex flex-wrap gap-4 text-xs font-medium text-foreground/70">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 rounded-full" style={{ background: GREEN }} /> Your P/L
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 rounded-full" style={{ background: BENCH }} /> {benchmark}
            </span>
          </div>
          <Note>Prices are spread evenly over the period, so dates are approximate. The benchmark is in its own currency.</Note>
        </>
      )}
    </Card>
  );
}

const BREAKDOWN_OPTIONS: { value: BreakdownKind; label: string }[] = [
  { value: "setup", label: "Setup" },
  { value: "style", label: "Holding style" },
  { value: "event", label: "Event day" },
  { value: "hour", label: "Entry hour" },
  { value: "weekday", label: "Day of week" },
];

export function LedgerStats({
  rows,
  missed,
  open,
  sectors,
  events,
  fx,
  currency,
  usdPerCad,
  today,
  children,
}: {
  children?: ReactNode;
  rows: StatRow[];
  missed: MissedTrade[];
  open: Position[];
  sectors: Record<string, string>;
  events: TradeEvent[];
  fx: FxConversion[];
  currency: TradeCurrency;
  usdPerCad: number | null;
  today: string;
}) {
  const { unit, accountSize } = useLedgerSettings();
  const [period, setPeriod] = useState<"day" | "week">("week");
  const [kind, setKind] = useState<BreakdownKind>("setup");
  const money = (v: number) => formatMoney(v, currency, true);
  const fmt = (v: number) => (unit === "r" ? rLabel(v) : money(v));

  const s = useMemo(() => {
    return {
      r: rStats(rows),
      dd: drawdown(rows, unit),
      rules: rulesSplit(rows, unit),
      adherence: adherence(rows, period, unit).slice(0, 14),
      after: afterLoss(rows, unit),
      slip: slippage(rows),
      ex: excursions(rows),
      risk: riskPerTrade(rows, accountSize),
      breakdown: breakdown(rows, kind, unit),
      event: eventVsNormal(rows, unit),
      missed: missedSummary(missed, usdPerCad),
      fees: impliedFees(events),
      fx: fxCosts(fx),
      fxEst: fxSummary(fx).totalEstFee,
      exposure: openExposure(open, sectors, usdPerCad),
    };
  }, [rows, unit, period, accountSize, kind, missed, usdPerCad, events, fx, open, sectors]);

  const opt = (v: number | null, f: (n: number) => string) => (v === null ? "-" : f(v));
  const unitNote = unit === "r" ? `In R: ${s.r.noStop} ${s.r.noStop === 1 ? "trade" : "trades"} with no stop set are left out.` : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>Show results in</span>
        <ThemedSelect
          aria-label="Show results in"
          value={unit}
          onChange={(v) => ledgerSettings.setUnit(v as ResultUnit)}
          options={[
            { value: "dollars", label: "Dollars" },
            { value: "r", label: "R" },
          ]}
          className="w-28"
        />
        <span>{rows.length} closed {rows.length === 1 ? "trade" : "trades"} in view. R = P/L ÷ (|entry − stop| × quantity), from the journal stop.</span>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Tile label="Expectancy (avg R per trade)" value={opt(s.r.expectancyR, rLabel)} tone={pnlClass(s.r.expectancyR ?? 0)} hint={`${opt(s.r.expectancyDollars, money)} per trade`} />
        <Tile label="Total R" value={rLabel(s.r.totalR)} tone={pnlClass(s.r.totalR)} hint={`${s.r.withStop} with a stop · ${s.r.noStop} no stop set`} />
        <Tile label="Max drawdown" value={s.dd.maxDrawdown ? fmt(-s.dd.maxDrawdown) : fmt(0)} tone={s.dd.maxDrawdown ? "text-red-400" : undefined} hint={`Current: ${fmt(-s.dd.currentDrawdown)} from peak`} />
        <Tile label="Longest losing streak" value={`${s.dd.longestLosingStreak}`} hint={`Current streak: ${s.dd.currentLosingStreak}`} />
        <Tile
          label="Risk per trade (% of account)"
          value={s.risk ? formatPct(s.risk.avgPct) : "-"}
          hint={s.risk ? `Max ${formatPct(s.risk.maxPct)} over ${s.risk.count} trades` : accountSize ? "No trades with a stop" : "Set account size in Settings → The Ledger"}
        />
        <Tile label="Avg entry slippage" value={opt(s.slip.avgDollars, money)} tone={s.slip.avgDollars ? (s.slip.avgDollars > 0 ? "text-red-400" : "text-accent") : undefined} hint={`${s.slip.count} with a planned entry${s.slip.avgR !== null ? ` · ${rLabel(s.slip.avgR)}` : ""}`} />
        <Tile label="Avg MAE" value={opt(s.ex.mae.avgDollars, (v) => formatMoney(v, currency))} hint={`${s.ex.mae.count} trades${s.ex.mae.avgR !== null ? ` · ${rLabel(s.ex.mae.avgR, false)}` : ""}`} />
        <Tile label="Avg MFE" value={opt(s.ex.mfe.avgDollars, (v) => formatMoney(v, currency))} hint={`${s.ex.mfe.count} trades${s.ex.mfe.avgR !== null ? ` · ${rLabel(s.ex.mfe.avgR, false)}` : ""}`} />
      </div>
      {unitNote && <Note>{unitNote}</Note>}

      {children}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="glass-card h-60 overflow-y-auto overscroll-auto overflow-x-hidden scrollbar-thin min-w-0 [&>section]:border-0">
          <WhenNear fallback={<SkeletonLines className="p-3" count={6} />}>
            <JournalAnalysis build={(ai) => journalAnalysisInput(ai, { rows, missed, currency, usdPerCad, accountSize })} count={Math.min(rows.length, JOURNAL_TRADES)} />
          </WhenNear>
        </div>

        <Card title="R results">
          <Bars items={s.r.histogram.map((b) => ({ name: b.label, value: b.count }))} fmt={(v) => `${v}`} label="Histogram of R results" />
          <Note>{s.r.noStop} {s.r.noStop === 1 ? "trade has" : "trades have"} no stop set and {s.r.noStop === 1 ? "is" : "are"} not counted.</Note>
        </Card>

        <Card title="Rules followed">
          <SummaryTable
            label="Rules"
            fmt={fmt}
            rows={[
              { name: "rules:yes", s: s.rules.followed },
              { name: "rules:no", s: s.rules.broken },
              { name: "Not rated", s: s.rules.unrated },
            ]}
          />
        </Card>

        <Card title="Missed trades">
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
        </Card>

        <Card title="After a loss">
          <SummaryTable
            label="Opened"
            fmt={fmt}
            rows={[
              { name: "After a losing trade", s: s.after.afterLoss },
              { name: "Other trades", s: s.after.others },
            ]}
          />
          <Note>A trade counts as after a loss when the last trade closed before it opened was a loss.</Note>
        </Card>

        <Card title="Rule adherence">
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
          {s.adherence.length === 0 ? (
            <Note>No closed trades yet.</Note>
          ) : (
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
          )}
        </Card>

        <Card title="Breakdown">
          <ThemedSelect aria-label="Break down by" value={kind} onChange={(v) => setKind(v as BreakdownKind)} options={BREAKDOWN_OPTIONS} className="w-40" />
          {s.breakdown.length === 0 ? <Note>No trades to break down.</Note> : <SummaryTable label={BREAKDOWN_OPTIONS.find((o) => o.value === kind)?.label ?? ""} fmt={fmt} rows={s.breakdown.map((g) => ({ name: g.key, s: g }))} />}
          {kind === "event" && (
            <Note>
              Event days {s.event.event.count ? fmt(s.event.event.total) : "-"} over {s.event.event.count} · normal days {s.event.normal.count ? fmt(s.event.normal.total) : "-"} over {s.event.normal.count}.
            </Note>
          )}
          <Note>Entry hour and day of week use your local time. Setup, style and event day come from each trade's journal.</Note>
        </Card>

        <Card title="Fees and FX">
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
        </Card>

        <Card title="Open exposure">
          {s.exposure.byTicker.length === 0 ? (
            <Note>No open positions.</Note>
          ) : (
            <>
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
            </>
          )}
        </Card>

        <Benchmark rows={rows} today={today} currency={currency} accountSize={accountSize} />
      </div>
    </div>
  );
}
