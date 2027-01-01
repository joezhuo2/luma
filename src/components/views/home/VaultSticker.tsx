import { useCallback } from "react";
import { Wallet } from "lucide-react";
import { CardBars } from "@/components/cards/CardBars";
import { CardFrame, CardLine, CardSections } from "@/components/cards/CardFrame";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { type Transaction, useAppLoading, useFinancialCategories, useTransactions } from "@/contexts/AppContext";
import { useToday } from "@/hooks/useToday";
import { inBase, useUsdCad } from "@/lib/finance/fx";
import { addDays } from "@/lib/utils";
import { type HomeCardProps, homeSize } from "../HomeCard";
import { shortDay } from "./dates";

const money = (n: number) => `$${Math.abs(n).toFixed(2)}`;

export function VaultSticker({ onClick, ...card }: HomeCardProps) {
  const { w, h, max, big } = homeSize(card);
  const categories = useFinancialCategories();
  const loading = useAppLoading();
  const today = useToday();
  const rate = useUsdCad();

  const selectMonth = useCallback(
    (transactions: Transaction[]) => {
      const month = today.slice(0, 7);
      const from = addDays(today, -6);
      const base = inBase(transactions.filter((t) => t.date.startsWith(month) || (t.date >= from && t.date <= today)), rate);
      const monthTx = base.filter((t) => t.date.startsWith(month));
      const income = monthTx.filter((t) => t.type === "income").reduce((s, t) => s + t.amount, 0);
      const spent = monthTx.filter((t) => t.type === "expense").reduce((s, t) => s + t.amount, 0);
      const byCategory = new Map<string, number>();
      for (const t of monthTx) if (t.type === "expense") byCategory.set(t.categoryId, (byCategory.get(t.categoryId) ?? 0) + t.amount);
      const week = Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((day) => ({
        label: shortDay(day),
        value: base.filter((t) => t.type === "expense" && t.date === day).reduce((s, t) => s + t.amount, 0),
      }));
      return { count: monthTx.length, income, spent, net: income - spent, spending: [...byCategory].sort((a, b) => b[1] - a[1]), week };
    },
    [today, rate],
  );
  const totals = useTransactions(selectMonth);
  const monthName = new Date(`${today}T12:00:00`).toLocaleDateString("en-US", { month: "long" });

  return (
    <CardFrame icon={Wallet} onOpen={onClick} loading={loading}>
      {totals.count === 0 ? (
        <p className="text-sm text-muted-foreground">No transactions in {monthName} yet.</p>
      ) : (
        <CardSections
          w={w}
          h={h}
          max={max}
          top={
            <>
              <p className="flex items-baseline gap-2">
                <span data-private className={`text-3xl font-bold tabular-nums ${totals.net >= 0 ? "text-accent" : "text-red-400"}`}>
                  <AnimatedNumber value={totals.net} format={(n) => `${n >= 0 ? "+" : "−"}${money(n)}`} />
                </span>
                <span className="truncate text-sm text-muted-foreground">net in {monthName}</span>
              </p>
              <p data-private className="mt-1 truncate text-xs tabular-nums text-muted-foreground">
                <AnimatedNumber value={totals.income} format={money} /> in · <AnimatedNumber value={totals.spent} format={money} /> out
              </p>
            </>
          }
          topPx={56}
          label="Top spending"
          items={totals.spending}
          row={([id, amount]) => (
            <CardLine key={id} end={<span data-private>{money(amount)}</span>}>
              {categories.find((c) => c.id === id)?.name ?? "Other"}
            </CardLine>
          )}
          extra={
            big && (
              <div data-private>
                <CardBars label="Spending, last 7 days" bars={totals.week} format={money} />
              </div>
            )
          }
        />
      )}
    </CardFrame>
  );
}
