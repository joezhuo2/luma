import { useMemo } from "react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { CandlestickChart } from "lucide-react";
import { CardFrame, CardLine, CardSections } from "@/components/cards/CardFrame";
import { isBeside } from "@/components/cards/cardRows";
import { homeSize, type HomeCardProps } from "@/components/views/HomeCard";
import { useTrades } from "@/hooks/useTrades";
import { mailWasConnected } from "@/lib/mail";
import { usesSidecar } from "@/lib/platform";
import { toLocalDateStr } from "@/lib/utils";
import { formatMoney, formatPct, instrumentLabel } from "@/lib/trades";
import { buildLedger, filterPositions, tradeStats } from "@/lib/tradeLedger";
import { runningTotal, sparklinePath } from "@/lib/homeExtras";

const record = ({ count, winRate }: { count: number; winRate: number }) => `${count} ${count === 1 ? "trade" : "trades"} · ${formatPct(winRate)} win rate`;
const pnlTone = (v: number) => (v >= 0 ? "text-accent" : "text-red-400");

function TrendLine({ trend, monthName, className }: { trend: { currency: string; totalPnl: number; points: number[] }; monthName: string; className: string }) {
  return (
    <svg viewBox="0 0 200 80" preserveAspectRatio="none" className={`graph-glide block w-full ${className} ${pnlTone(trend.totalPnl)}`} role="img" aria-label={`${trend.currency} profit and loss so far in ${monthName}`}>
      <path d={sparklinePath([0, ...trend.points], 200, 80)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function TradesWidget({ onClick, ...card }: HomeCardProps) {
  const { w, h, max, big } = homeSize(card);
  const trades = useTrades(!usesSidecar() || mailWasConnected());
  const today = toLocalDateStr();
  const monthStart = `${today.slice(0, 7)}-01`;

  const summary = useMemo(() => {
    if (!trades.data) return null;
    const { positions } = buildLedger(trades.data.events, today);
    const month = filterPositions(positions, { from: monthStart }, trades.data.journal);
    const recent = positions
      .filter((p) => p.status !== "open" && !p.incomplete)
      .sort((a, b) => (b.closedAt ?? "").localeCompare(a.closedAt ?? ""));
    const closed = month
      .filter((p) => p.status !== "open" && !p.incomplete)
      .sort((a, b) => (a.closedAt ?? "").localeCompare(b.closedAt ?? ""));
    return {
      trend: (currency: string) => runningTotal(closed.filter((p) => p.currency === currency).map((p) => p.realizedPnl)),
      stats: tradeStats(month),
      open: positions.filter((p) => p.status === "open").length,
      recent,
    };
  }, [trades.data, today, monthStart]);

  const monthName = new Date().toLocaleDateString("en-US", { month: "long" });

  const [main, ...rest] = summary?.stats ?? [];
  const trends = (summary?.stats ?? []).map((s) => ({ ...s, points: summary!.trend(s.currency) })).filter((s) => s.points.length > 1);
  const beside = isBeside(w, h);
  const line = big || (w * h === 1 && rest.length > 0) ? undefined : trends[0];
  const open = summary?.open ? `${summary.open} open ${summary.open === 1 ? "position" : "positions"}` : "";

  return (
    <CardFrame icon={CandlestickChart} onOpen={onClick} loading={trades.isLoading}>
      {trades.isError ? (
        <p className="text-sm text-muted-foreground">Could not load your trades: {(trades.error as Error).message}</p>
      ) : !trades.data?.connected ? (
        <p className="text-sm text-muted-foreground">Connect Gmail in The Courier to track your Wealthsimple trades.</p>
      ) : !summary || (!main && summary.open === 0 && summary.recent.length === 0) ? (
        <p className="text-sm text-muted-foreground">No trades yet. Open The Ledger to collect them.</p>
      ) : (
        <CardSections
          w={w}
          h={h}
          max={max}
          top={
            <>
              {main ? (
                <>
                  <p className="flex items-baseline gap-2">
                    <span data-private className={`text-3xl font-bold tabular-nums ${pnlTone(main.totalPnl)}`}>
                      <AnimatedNumber value={main.totalPnl} format={(n) => formatMoney(n, main.currency, true)} />
                    </span>
                    <span className="truncate text-sm text-muted-foreground">in {monthName}</span>
                  </p>
                  <p className="mt-1 truncate text-xs tabular-nums text-muted-foreground">
                    {record(main)}
                    {open && ` · ${open}`}
                  </p>
                  {rest.map((s) => (
                    <p key={s.currency} className="flex h-5 items-baseline gap-2 text-xs tabular-nums text-muted-foreground">
                      <span data-private className={`text-sm font-semibold ${pnlTone(s.totalPnl)}`}>
                        {formatMoney(s.totalPnl, s.currency, true)}
                      </span>
                      <span className="truncate">{record(s)}</span>
                    </p>
                  ))}
                </>
              ) : (
                <>
                  <p className="truncate text-sm text-muted-foreground">No closed trades in {monthName} yet.</p>
                  {open && <p className="truncate text-xs leading-5 text-muted-foreground">{open}</p>}
                </>
              )}
              {line && <TrendLine trend={line} monthName={monthName} className="mt-2 h-6" />}
            </>
          }
          topPx={(main ? 56 + rest.length * 20 : open ? 40 : 20) + (line ? 32 : 0)}
          label="Last closed trades"
          items={summary.recent}
          row={(p) => (
            <CardLine
              key={p.id}
              end={
                <span data-private className={pnlTone(p.realizedPnl)}>
                  {formatMoney(p.realizedPnl, p.currency, true)}
                </span>
              }
            >
              {instrumentLabel(p)}
            </CardLine>
          )}
          extraPx={trends.length * 120 - 16}
          extra={
            big &&
            trends.length > 0 &&
            trends.map((s) => (
              <figure key={s.currency} className="space-y-2">
                <figcaption className="truncate text-xs text-muted-foreground">
                  {s.currency} profit and loss in {monthName}
                </figcaption>
                <TrendLine trend={s} monthName={monthName} className={beside && trends.length > 1 ? "h-8" : "h-20"} />
              </figure>
            ))
          }
        />
      )}
    </CardFrame>
  );
}
