import { useMemo } from "react";
import { Wallet } from "lucide-react";
import { bodyPx } from "@/components/cards/cardRows";
import { Chart } from "@/components/charts/Chart";
import type { ChartData, ChartStyle } from "@/components/charts/data";
import { budgetUsed, formatMoney, unitOf } from "@/lib/orbit/orbitReview";
import { ICE, itemsOf, MoreRows, Plot, rowsIn, SLATE } from "@/modules/orbit/bits";
import { OrbitFrame, reviewCard, type ReviewCardProps } from "@/modules/orbit/view";

const TOP_PX = 76;
const LEGEND_PX = 32;

function Money({ w, h, settings, review }: ReviewCardProps) {
  const { stats, previous } = review;
  const unit = unitOf(review.period.kind);
  const net = stats.income - stats.expenses;
  const spendDiff = stats.expenses - previous.expenses;
  const data = useMemo<ChartData>(
    () => ({
      kind: "category",
      keys: ["Income", "Spending"],
      series: [
        { id: "last", name: `Last ${unit}`, color: SLATE, values: [previous.income, previous.expenses] },
        { id: "this", name: `This ${unit}`, color: ICE, values: [stats.income, stats.expenses] },
      ],
    }),
    [unit, stats, previous],
  );
  const budgets = w * h > 1 && settings.budgets !== false ? (review.budgets ?? []) : [];
  const wide = w > 1 && budgets.length > 0;
  const body = bodyPx(h);
  const chartPx = h === 1 ? body - TOP_PX : budgets.length && !wide ? 112 : Math.min(240, body - TOP_PX - LEGEND_PX);
  const chart = { data, style: settings.style as ChartStyle, height: chartPx, title: "Income and spending", format: formatMoney };
  return (
    <OrbitFrame icon={Wallet}>
      <div className={wide ? "grid grid-cols-2 gap-6" : undefined}>
        <div className="min-w-0">
          <div className="flex items-baseline gap-2 mb-1">
            <span data-private className={`orbit-stat ${net < 0 ? "orbit-stat-rust" : ""}`}>
              {net >= 0 ? "+" : "−"}
              {formatMoney(Math.abs(net))}
            </span>
            <span className="orbit-stat-label">net</span>
          </div>
          <p data-private className="text-xs text-muted-foreground mb-2 tabular-nums">
            {formatMoney(stats.income)} in · {formatMoney(stats.expenses)} out ·{" "}
            <span className={spendDiff > 0 ? "orbit-text-rust" : spendDiff < 0 ? "orbit-text-ice" : ""}>
              spending {spendDiff === 0 ? "level" : `${spendDiff > 0 ? "up" : "down"} ${formatMoney(Math.abs(spendDiff))}`} vs last {unit}
            </span>
          </p>
          {h === 1 ? <Plot {...chart} /> : <Chart {...chart} />}
        </div>
        {budgets.length > 0 && (
          <MoreRows
            label="Budgets"
            className={`space-y-1 text-xs tabular-nums ${wide ? "min-w-0" : "mt-3"}`}
            items={budgets}
            cap={rowsIn(budgets.length, wide ? body : body - TOP_PX - chartPx - LEGEND_PX - 12, itemsOf(settings))}
            row={(b) => {
              const pct = budgetUsed(b);
              return (
                <li key={b.name} className={`flex items-baseline justify-between gap-2 ${pct >= 100 ? "orbit-text-rust" : "text-muted-foreground"}`}>
                  <span className="truncate">{b.name}</span>
                  <span data-private>
                    {formatMoney(b.spent)} of {formatMoney(b.budget)} · {pct}%
                  </span>
                </li>
              );
            }}
          />
        )}
      </div>
    </OrbitFrame>
  );
}

export const MoneyCard = reviewCard(Money, { icon: Wallet });
export default MoneyCard;
