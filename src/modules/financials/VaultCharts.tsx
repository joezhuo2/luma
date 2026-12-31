import { useCallback, useMemo, type ReactNode } from "react";
import { Chart } from "@/components/charts/Chart";
import { useChartStyle } from "@/components/charts/chartStyles";
import type { ChartData, ChartStyle } from "@/components/charts/data";
import { StyleButton } from "@/components/charts/StylePicker";
import { useAppLoading, useFinancialCategories, useTransactions, type Transaction } from "@/contexts/AppContext";
import { cashFlow, money, netTrend, netWorthTrend, since, spendingSlices } from "@/lib/finance";
import { inView, useUsdCad, type CurrencyView } from "@/lib/fx";
import { CARD_TITLE } from "./shared";

const ACCENT = "hsl(var(--accent))";
const NO_TRANSACTIONS = "No transactions in this period";

function VaultChart({ id, title, heading, data, fallback, height, empty = NO_TRANSACTIONS }: { id: string; title: string; heading?: ReactNode; data: ChartData; fallback: ChartStyle; height: number; empty?: string }) {
  const [style, setStyle] = useChartStyle(id, data, fallback);
  const loading = useAppLoading();
  return (
    <>
      <div className="mb-4 flex items-start justify-between gap-2">
        {heading ?? <p className={CARD_TITLE}>{title}</p>}
        {!loading && <StyleButton title={title} data={data} value={style} onChange={setStyle} />}
      </div>
      <Chart data={data} style={style} height={height} title={title} format={money} empty={empty} loading={loading} />
    </>
  );
}

export function CashFlowChart({ start, today, view }: { start: string | null; today: string; view: CurrencyView }) {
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
        { id: "net", name: "Net", color: "hsl(var(--primary))", dashed: true, values: rows.map((r) => r.net) },
      ],
    };
  }, [flow]);

  return (
    <div className="glass-card-hover p-5">
      <VaultChart id="vault-cash-flow" title="Cash Flow" data={data} fallback="area" height={200} />
    </div>
  );
}

export function CategoryChart({ start, view }: { start: string | null; view: CurrencyView }) {
  const categories = useFinancialCategories();
  const rate = useUsdCad();
  const select = useCallback((txs: Transaction[]) => spendingSlices(since(inView(txs, view, rate), start), categories), [start, categories, view, rate]);
  const slices = useTransactions(select);
  const data = useMemo<ChartData>(
    () => ({
      kind: "category",
      keys: slices.map((s) => s.name),
      series: [{ id: "spent", name: "Spent", color: ACCENT, values: slices.map((s) => s.value) }],
      colors: slices.map((s) => s.color),
    }),
    [slices],
  );

  return (
    <div className="glass-card-hover p-5">
      <VaultChart id="vault-spending" title="Spending Breakdown" data={data} fallback="radial" height={200} empty="No spending in this period" />
    </div>
  );
}

export function SavingsTrend({ start, view }: { start: string | null; view: CurrencyView }) {
  const rate = useUsdCad();
  const select = useCallback((txs: Transaction[]) => netTrend(since(inView(txs, view, rate), start)), [start, view, rate]);
  const trend = useTransactions(select);
  const data = useMemo<ChartData>(
    () => ({ kind: "time", keys: trend.map((r) => r.date), series: [{ id: "savings", name: "Savings", color: ACCENT, values: trend.map((r) => r.savings) }] }),
    [trend],
  );

  return (
    <div className="glass-card-hover glass-card-emerald p-5">
      <VaultChart id="vault-savings" title="Net Savings Trend" heading={<p className="text-xs text-accent uppercase tracking-widest">Net Savings Trend</p>} data={data} fallback="line" height={160} />
    </div>
  );
}

export function NetWorthChart({ trend, heading }: { trend: ReturnType<typeof netWorthTrend>; heading: ReactNode }) {
  const data = useMemo<ChartData>(
    () => ({ kind: "time", keys: trend.map((r) => r.month), series: [{ id: "worth", name: "Net worth", color: ACCENT, values: trend.map((r) => r.worth) }] }),
    [trend],
  );
  return <VaultChart id="vault-net-worth" title="Net Worth" heading={heading} data={data} fallback="area" height={120} />;
}
