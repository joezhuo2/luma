import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { CardFrame } from "@/components/cards/CardFrame";
import { Chart } from "@/components/charts/Chart";
import { useChartStyle } from "@/components/charts/chartStyles";
import type { ChartData, ChartStyle } from "@/components/charts/data";
import { StyleButton } from "@/components/charts/StylePicker";
import { useCard } from "@/components/cards/card";
import { chartHeight } from "@/lib/charts/chartHeight";
import type { TradesData } from "@/lib/trades/trades";
import type { Ledger, LedgerView } from "./ledgerView";

interface FrameProps {
  icon: LucideIcon;
  ledger: Ledger;
  actions?: ReactNode;
  children: (view: LedgerView, data: TradesData) => ReactNode;
}

export function LedgerFrame({ icon, ledger, actions, children }: FrameProps) {
  const { data, view, loading, error } = ledger;
  const ready = !!data && !!view && (data.events.length > 0 || data.dividends.length > 0 || data.missed.length > 0);
  return (
    <CardFrame icon={icon} loading={loading} actions={ready ? actions : undefined}>
      {ready ? children(view, data) : <p className="text-sm text-muted-foreground">{error ? `Could not load your trades: ${error.message}` : "No trades yet. Open The Ledger to collect them."}</p>}
    </CardFrame>
  );
}

export function LedgerChart({ id, icon, ledger, size, data, fallback, format, empty }: { id: string; icon: LucideIcon; ledger: Ledger; size: { w: number; h: number }; data: ChartData; fallback: ChartStyle; format: (value: number) => string; empty: string }) {
  const { title } = useCard();
  const [style, setStyle] = useChartStyle(id, data, fallback);
  return (
    <LedgerFrame icon={icon} ledger={ledger} actions={<StyleButton title={title} data={data} value={style} onChange={setStyle} />}>
      {() => <Chart data={data} style={style} height={chartHeight(size, data, style)} title={title} format={format} empty={empty} />}
    </LedgerFrame>
  );
}
