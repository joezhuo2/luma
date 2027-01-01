import { useCallback } from "react";
import { Wallet } from "lucide-react";
import { CardLine, CardSections } from "@/components/cards/CardFrame";
import type { CardProps } from "@/components/cards/card";
import { bodyPx, fitRows, LINE_PX } from "@/components/cards/cardRows";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { useTransactions, type Transaction } from "@/contexts/AppContext";
import { cashFlow, money, periodBefore, since, totals } from "@/lib/finance/finance";
import { inView, useUsdCad } from "@/lib/finance/fx";
import { cn } from "@/lib/utils";
import { Figure, VaultFrame } from "./VaultFrame";
import { useVault } from "./vaultView";

const TILES_PX = 96;
const TWO_ROWS_PX = 136;
const TABLE_GAP_PX = 16;
const percent = (n: number) => `${Math.round(n)}%`;
const monthName = (key: string) => new Date(`${key}-01T12:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" });
const netTone = (net: number) => (net < 0 ? "text-destructive" : "text-accent");

export default function SummaryCard({ w, h, settings }: CardProps) {
  const { today, period, start, view } = useVault(settings);
  const rate = useUsdCad();
  const select = useCallback(
    (txs: Transaction[]) => {
      const seen = inView(txs, view, rate);
      const range = periodBefore(period, today);
      return {
        now: totals(since(seen, start)),
        before: range && totals(seen.filter((t) => t.date >= range.from && t.date <= range.to)),
        months: cashFlow(seen, `${Number(today.slice(0, 4)) - 1}${today.slice(4, 8)}01`, today)
          .filter((m) => m.income || m.expense)
          .reverse(),
      };
    },
    [start, period, today, view, rate],
  );
  const { now, before, months } = useTransactions(select);
  const compared = settings.compare ? before : null;
  const tiles = [
    { label: "Income", value: now.income, was: compared?.income, format: money, tone: "text-accent" },
    { label: "Spent", value: now.spent, was: compared?.spent, format: money, tone: "" },
    { label: "Net", value: now.net, was: compared?.net, format: money, tone: netTone(now.net) },
    { label: "Savings rate", value: now.savingsRate, was: compared?.savingsRate, format: percent, tone: "" },
  ];

  if (w === 1) {
    const rows = [
      ...tiles.filter((t) => t.label !== "Net").map((t) => ({ name: t.label, value: t.value === null ? "-" : t.format(t.value) })),
      ...(h > 1 ? months.map((m) => ({ name: monthName(m.key), value: money(m.net) })) : []),
    ];
    return (
      <VaultFrame icon={Wallet}>
        <CardSections
          w={w}
          h={h}
          top={
            <Figure label="net" tone={netTone(now.net)}>
              <AnimatedNumber value={now.net} format={money} />
            </Figure>
          }
          items={rows}
          row={(r) => (
            <CardLine key={r.name} end={<span data-private>{r.value}</span>}>
              {r.name}
            </CardLine>
          )}
        />
      </VaultFrame>
    );
  }

  const fit = fitRows(months.length, bodyPx(h) - (w > 2 ? TILES_PX : TWO_ROWS_PX) - TABLE_GAP_PX - LINE_PX, { more: false });
  return (
    <VaultFrame icon={Wallet}>
      <div className={cn("grid gap-6", w > 2 ? "grid-cols-4" : "grid-cols-2 gap-y-2")}>
        {tiles.map((t) => (
          <div key={t.label} className="min-w-0">
            <p className="truncate text-xs text-muted-foreground">{t.label}</p>
            <p data-private className={cn("truncate font-semibold tabular-nums", w > 2 ? "mt-1 text-2xl" : "text-xl", t.tone)}>
              {t.value === null ? "-" : <AnimatedNumber value={t.value} format={t.format} />}
            </p>
            {t.was !== undefined && t.was !== null && (
              <p className="truncate text-xs text-muted-foreground">
                Period before: <span data-private>{t.format(t.was)}</span>
              </p>
            )}
          </div>
        ))}
      </div>
      {h > 1 && fit.shown > 0 && (
        <table className="mt-4 w-full table-fixed text-sm tabular-nums">
          <thead>
            <tr className="h-6 text-right text-xs text-muted-foreground">
              <th className="text-left font-normal">Month</th>
              <th className="font-normal">Income</th>
              <th className="font-normal">Spent</th>
              <th className="font-normal">Net</th>
            </tr>
          </thead>
          <tbody>
            {months.slice(0, fit.shown).map((m) => (
              <tr key={m.key} className="h-6 text-right">
                <td className="truncate text-left">{monthName(m.key)}</td>
                <td data-private>{money(m.income)}</td>
                <td data-private>{money(m.expense)}</td>
                <td data-private className={netTone(m.net)}>
                  {money(m.net)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </VaultFrame>
  );
}
