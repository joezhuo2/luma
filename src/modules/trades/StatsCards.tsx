import { useMemo, type ReactNode } from "react";
import { Gauge, Sigma } from "lucide-react";
import { CardSections } from "@/components/cards/CardFrame";
import { useCard, type CardProps } from "@/components/cards/card";
import { Chart } from "@/components/charts/Chart";
import { useChartStyle } from "@/components/charts/chartStyles";
import type { ChartData } from "@/components/charts/data";
import { StyleButton } from "@/components/charts/StylePicker";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { ThemedSelect } from "@/components/ui/field-controls";
import { ledgerSettings, useLedgerSettings, type ResultUnit } from "@/lib/settings/ledgerSettings";
import { dailyPnl, type TradeStats } from "@/lib/trades/tradeLedger";
import { formatMoney, formatPct, type TradeCurrency } from "@/lib/trades/trades";
import { drawdown, excursions, rStats, riskPerTrade, slippage } from "@/lib/trades/tradeStats";
import { cn } from "@/lib/utils";
import { GOOD } from "@/lib/settings/palette";
import { LedgerFrame } from "./LedgerFrame";
import { useLedger, type LedgerView } from "./ledgerView";
import { Bars, Empty, Note } from "./shared";
import { pnlClass, rLabel } from "./format";

const EXTRA_CHART_PX = 200;

interface Figure {
  label: string;
  value?: ReactNode;
  pair?: [ReactNode, ReactNode];
  tone?: string;
  hint?: string;
}

const FigureRow = ({ label, value, pair, tone }: Figure) => (
  <li className="flex h-6 items-center gap-2 text-sm">
    <span className="min-w-0 flex-1 truncate text-muted-foreground">{label}</span>
    <span data-private className={cn("shrink-0 font-semibold tabular-nums", tone)}>
      {pair ? (
        <>
          {pair[0]} / {pair[1]}
        </>
      ) : (
        value
      )}
    </span>
  </li>
);

const FigureTile = ({ label, value, pair, tone, hint }: Figure) => (
  <div className="min-w-0">
    {pair ? (
      <p data-private className="flex flex-col text-base font-bold leading-5 tabular-nums">
        <span className="truncate">{pair[0]}</span>
        <span className="truncate">{pair[1]}</span>
      </p>
    ) : (
      <p data-private className={cn("truncate text-base font-bold leading-6 tabular-nums", tone)}>
        {value}
      </p>
    )}
    <p className="truncate text-xs text-muted-foreground" title={label}>
      {label}
    </p>
    {hint && (
      <p data-private className="truncate text-[11px] leading-4 text-muted-foreground" title={hint}>
        {hint}
      </p>
    )}
  </div>
);

function FigureRows({ w, h, top, topPx, figures }: { w: number; h: number; top: ReactNode; topPx?: number; figures: Figure[] }) {
  const { onOpen } = useCard();
  const row = (f: Figure) => <FigureRow key={f.label} {...f} />;
  if (onOpen) return <CardSections w={w} h={h} top={top} topPx={topPx} items={figures} row={row} />;
  return (
    <>
      {top}
      <ul className="mt-2">{figures.map(row)}</ul>
    </>
  );
}

function Top({ figure }: { figure: Figure }) {
  return (
    <p className="flex items-baseline gap-2">
      <span data-private className={cn("truncate text-3xl font-bold leading-9 tabular-nums", figure.tone)}>
        {figure.value}
      </span>
      <span className="truncate text-sm text-muted-foreground">{figure.label}</span>
    </p>
  );
}

function statFigures(stats: TradeStats): Figure[] {
  const c = stats.currency;
  return [
    { label: "Realized P/L", value: <AnimatedNumber value={stats.totalPnl} format={(n) => formatMoney(n, c, true)} />, tone: pnlClass(stats.totalPnl) },
    { label: "Win rate", value: <AnimatedNumber value={stats.winRate} format={(n) => `${Math.round(n)}%`} /> },
    { label: "Profit factor", value: stats.profitFactor === null ? "-" : stats.profitFactor.toFixed(2) },
    {
      label: "Avg win / loss",
      pair: [<span className="text-accent">{formatMoney(stats.avgWin, c, true)}</span>, <span className="text-red-400">{formatMoney(stats.avgLoss, c)}</span>],
    },
    {
      label: "Best / worst",
      pair: [
        <span className="text-accent">{stats.best ? formatMoney(stats.best.realizedPnl, c, true) : "-"}</span>,
        <span className="text-red-400">{stats.worst ? formatMoney(stats.worst.realizedPnl, c, true) : "-"}</span>,
      ],
    },
    { label: "Avg hold", value: `${stats.avgHoldDays.toFixed(1)}d` },
  ];
}

export function monthlyData(closed: LedgerView["counted"], currency: TradeCurrency): ChartData {
  const months = new Map<string, number>();
  for (const [day, totals] of Object.entries(dailyPnl(closed))) months.set(day.slice(0, 7), (months.get(day.slice(0, 7)) ?? 0) + totals[currency]);
  const keys = [...months.keys()].sort();
  return { kind: "time", keys, series: [{ id: currency, name: currency, color: GOOD, values: keys.map((m) => Math.round(months.get(m)! * 100) / 100) }] };
}

function Months({ view }: { view: LedgerView }) {
  const { counted, currency } = view;
  const data = useMemo(() => monthlyData(counted, currency), [counted, currency]);
  const [style, setStyle] = useChartStyle("ledger-monthly", data, "bars");
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">P/L by month</p>
        <StyleButton title="P/L by month" data={data} value={style} onChange={setStyle} />
      </div>
      <Chart data={data} style={style} height={EXTRA_CHART_PX} title="P/L by month" format={(v) => formatMoney(v, currency, true)} />
    </div>
  );
}

export function StatsCard({ w, h, settings }: CardProps) {
  const ledger = useLedger(settings);
  return (
    <LedgerFrame icon={Sigma} ledger={ledger}>
      {(view) => {
        const [stats] = view.stats;
        if (!stats) return <Empty>No completed trades match these filters.</Empty>;
        const title = view.all && view.mixed ? `All in USD (C$1 = US$${view.rate.toFixed(3)})` : stats.currency;
        const record = `${title} · ${stats.count} closed ${stats.count === 1 ? "trade" : "trades"} (${stats.wins}W / ${stats.losses}L)`;
        const figures = statFigures(stats);
        return (
          <section aria-label={`${stats.currency} statistics`}>
            {w === 1 ? (
              <FigureRows
                w={w}
                h={h}
                topPx={56}
                top={
                  <>
                    <Top figure={figures[0]} />
                    <p className="truncate text-xs text-muted-foreground" title={record}>
                      {record}
                    </p>
                  </>
                }
                figures={figures.slice(1)}
              />
            ) : (
              <div className="space-y-3">
                <p className="truncate text-xs text-muted-foreground">{record}</p>
                <div className={cn("grid gap-x-6 gap-y-3", w === 3 ? "grid-cols-6" : "grid-cols-3")}>
                  {figures.map((f) => (
                    <FigureTile key={f.label} {...f} />
                  ))}
                </div>
                {h > 1 && settings.months && <Months view={view} />}
              </div>
            )}
          </section>
        );
      }}
    </LedgerFrame>
  );
}

function UnitSelect({ unit }: { unit: ResultUnit }) {
  return (
      <ThemedSelect
        aria-label="Show results in"
        value={unit}
        onChange={(v) => ledgerSettings.setUnit(v as ResultUnit)}
        options={[
          { value: "dollars", label: "Dollars" },
          { value: "r", label: "R" },
        ]}
        className="h-8 w-28"
      />
  );
}

export function FiguresCard({ w, h, settings }: CardProps) {
  const ledger = useLedger(settings);
  const { unit, accountSize } = useLedgerSettings();
  const rows = ledger.view?.rows;
  const s = useMemo(
    () => rows && { r: rStats(rows), dd: drawdown(rows, unit), slip: slippage(rows), ex: excursions(rows), risk: riskPerTrade(rows, accountSize) },
    [rows, unit, accountSize],
  );
  return (
    <LedgerFrame icon={Gauge} ledger={ledger} actions={<UnitSelect unit={unit} />}>
      {({ rows, currency }) => {
        if (!s) return null;
        const money = (v: number) => formatMoney(v, currency, true);
        const fmt = (v: number) => (unit === "r" ? rLabel(v) : money(v));
        const opt = (v: number | null, f: (n: number) => string) => (v === null ? "-" : f(v));
        const figures: Figure[] = [
          { label: "Expectancy (avg R per trade)", value: opt(s.r.expectancyR, rLabel), tone: pnlClass(s.r.expectancyR ?? 0), hint: `${opt(s.r.expectancyDollars, money)} per trade` },
          { label: "Total R", value: rLabel(s.r.totalR), tone: pnlClass(s.r.totalR), hint: `${s.r.withStop} with a stop · ${s.r.noStop} no stop set` },
          { label: "Max drawdown", value: s.dd.maxDrawdown ? fmt(-s.dd.maxDrawdown) : fmt(0), tone: s.dd.maxDrawdown ? "text-red-400" : undefined, hint: `Current: ${fmt(-s.dd.currentDrawdown)} from peak` },
          { label: "Longest losing streak", value: `${s.dd.longestLosingStreak}`, hint: `Current streak: ${s.dd.currentLosingStreak}` },
          { label: "Risk per trade (% of account)", value: s.risk ? formatPct(s.risk.avgPct) : "-", hint: s.risk ? `Max ${formatPct(s.risk.maxPct)} over ${s.risk.count} trades` : accountSize ? "No trades with a stop" : "Set account size in Settings → The Ledger" },
          { label: "Avg entry slippage", value: opt(s.slip.avgDollars, money), tone: s.slip.avgDollars ? (s.slip.avgDollars > 0 ? "text-red-400" : "text-accent") : undefined, hint: `${s.slip.count} with a planned entry${s.slip.avgR !== null ? ` · ${rLabel(s.slip.avgR)}` : ""}` },
          { label: "Avg MAE", value: opt(s.ex.mae.avgDollars, (v) => formatMoney(v, currency)), hint: `${s.ex.mae.count} trades${s.ex.mae.avgR !== null ? ` · ${rLabel(s.ex.mae.avgR, false)}` : ""}` },
          { label: "Avg MFE", value: opt(s.ex.mfe.avgDollars, (v) => formatMoney(v, currency)), hint: `${s.ex.mfe.count} trades${s.ex.mfe.avgR !== null ? ` · ${rLabel(s.ex.mfe.avgR, false)}` : ""}` },
        ];
        if (w === 1) return <FigureRows w={w} h={h} top={<Top figure={{ ...figures[0], label: "per trade" }} />} figures={figures.slice(1)} />;
        return (
          <div className="space-y-2">
            <div className="grid grid-cols-4 gap-x-6 gap-y-2">
              {figures.map((f) => (
                <FigureTile key={f.label} {...f} />
              ))}
            </div>
            <Note>
              {rows.length} closed {rows.length === 1 ? "trade" : "trades"} in view. R = P/L ÷ (|entry − stop| × quantity), from the journal stop.
              {unit === "r" && ` In R: ${s.r.noStop} ${s.r.noStop === 1 ? "trade" : "trades"} with no stop set are left out.`}
            </Note>
            {h > 1 && settings.histogram && s.r.histogram.some((b) => b.count) && (
              <div className="space-y-2 pt-2">
                <p className="text-xs text-muted-foreground">Results in R</p>
                <Bars items={s.r.histogram.map((b) => ({ name: b.label, value: b.count }))} fmt={(v) => `${v}`} label="Histogram of results in R" />
              </div>
            )}
          </div>
        );
      }}
    </LedgerFrame>
  );
}
