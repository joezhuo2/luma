import { useCallback, useMemo, type ReactNode } from "react";
import { ChartColumn, ChartPie, PiggyBank, type LucideIcon } from "lucide-react";
import { useCard, type CardProps } from "@/components/cards/card";
import { Chart } from "@/components/charts/Chart";
import { useChartStyle } from "@/components/charts/chartStyles";
import type { ChartData, ChartStyle } from "@/components/charts/data";
import { StyleButton } from "@/components/charts/StylePicker";
import { useFinancialCategories, useTransactions, type Transaction } from "@/contexts/AppContext";
import { chartHeight } from "@/lib/chartHeight";
import { cashFlow, money, netTrend, netWorthTrend, since, spendingSlices } from "@/lib/finance";
import { inView, useUsdCad } from "@/lib/fx";
import { VaultFrame } from "./VaultFrame";
import { useVault } from "./vaultView";

const ACCENT = "hsl(var(--accent))";
const NO_TRANSACTIONS = "No transactions in this period";

function VaultChart({ id, icon, size, data, fallback, empty = NO_TRANSACTIONS }: { id: string; icon: LucideIcon; size: { w: number; h: number }; data: ChartData; fallback: ChartStyle; empty?: string }) {
  const { title } = useCard();
  const [style, setStyle] = useChartStyle(id, data, fallback);
  return (
    <VaultFrame icon={icon} actions={<StyleButton title={title} data={data} value={style} onChange={setStyle} />}>
      <Chart data={data} style={style} height={chartHeight(size, data, style)} title={title} format={money} empty={empty} />
    </VaultFrame>
  );
}

export function CashFlowChart({ settings, ...size }: CardProps) {
  const { start, today, view } = useVault(settings);
  const rate = useUsdCad();
  const select = useCallback((txs: Transaction[]) => cashFlow(since(inView(txs, view, rate), start), start, today), [start, today, view, rate]);
  const flow = useTransactions(select);
  const data = useMemo<ChartData>(() => {
    const rows = flow.some((r) => r.income || r.expense) ? flow : [];
    return {
      kind: "time",
      keys: rows.map((r) => r.key),
      series: [
        { id: "income", name: "Income", color: ACCENT, stack: 1, values: rows.map((r) => r.income) },
        { id: "expense", name: "Expenses", color: "hsl(var(--destructive))", stack: -1, values: rows.map((r) => r.expense) },
        ...(settings.net ? [{ id: "net", name: "Net", color: "hsl(var(--primary))", dashed: true, values: rows.map((r) => r.net) }] : []),
      ],
    };
  }, [flow, settings.net]);
  return <VaultChart id="vault-cash-flow" icon={ChartColumn} size={size} data={data} fallback="area" />;
}

export function CategoryChart({ settings, ...size }: CardProps) {
  const { start, view } = useVault(settings);
  const categories = useFinancialCategories();
  const rate = useUsdCad();
  const select = useCallback((txs: Transaction[]) => spendingSlices(since(inView(txs, view, rate), start), categories), [start, categories, view, rate]);
  const all = useTransactions(select);
  const max = Number(settings.items);
  const data = useMemo<ChartData>(() => {
    const rest = all.slice(max).reduce((sum, s) => sum + s.value, 0);
    const slices = rest ? [...all.slice(0, max), { name: "Other categories", color: "hsl(var(--muted-foreground))", value: Math.round(rest * 100) / 100 }] : all;
    return {
      kind: "category",
      keys: slices.map((s) => s.name),
      series: [{ id: "spent", name: "Spent", color: ACCENT, values: slices.map((s) => s.value) }],
      colors: slices.map((s) => s.color),
    };
  }, [all, max]);
  return <VaultChart id="vault-spending" icon={ChartPie} size={size} data={data} fallback="radial" empty="No spending in this period" />;
}

export function SavingsTrend({ settings, ...size }: CardProps) {
  const { start, view } = useVault(settings);
  const rate = useUsdCad();
  const select = useCallback((txs: Transaction[]) => netTrend(since(inView(txs, view, rate), start)), [start, view, rate]);
  const trend = useTransactions(select);
  const data = useMemo<ChartData>(
    () => ({ kind: "time", keys: trend.map((r) => r.date), series: [{ id: "savings", name: "Savings", color: ACCENT, values: trend.map((r) => r.savings) }] }),
    [trend],
  );
  return <VaultChart id="vault-savings" icon={PiggyBank} size={size} data={data} fallback="line" />;
}

export function NetWorthChart({ trend, height, heading }: { trend: ReturnType<typeof netWorthTrend>; height: number; heading: ReactNode }) {
  const data = useMemo<ChartData>(
    () => ({ kind: "time", keys: trend.map((r) => r.month), series: [{ id: "worth", name: "Net worth", color: ACCENT, values: trend.map((r) => r.worth) }] }),
    [trend],
  );
  const [style, setStyle] = useChartStyle("vault-net-worth", data, "area");
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        {heading}
        <StyleButton title="Net Worth" data={data} value={style} onChange={setStyle} />
      </div>
      <Chart data={data} style={style} height={height} title="Net Worth" format={money} empty={NO_TRANSACTIONS} />
    </div>
  );
}
