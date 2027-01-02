import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Scale } from "lucide-react";
import { toast } from "@/lib/app/toast";
import { useCard, type CardProps } from "@/components/cards/card";
import { isBeside } from "@/components/cards/cardRows";
import { Chart } from "@/components/charts/Chart";
import { useChartStyle } from "@/components/charts/chartStyles";
import type { ChartData } from "@/components/charts/data";
import { StyleButton } from "@/components/charts/StylePicker";
import { Input } from "@/components/ui/input";
import { chartHeight } from "@/lib/charts/chartHeight";
import { ledgerSettings, useLedgerSettings } from "@/lib/settings/ledgerSettings";
import { isDesktop } from "@/lib/native/platform";
import { formatMoney } from "@/lib/trades/trades";
import { benchmarkCapital, benchmarkLine, benchmarkWindow, type StatRow } from "@/lib/trades/tradeStats";
import { taskbarApi } from "@/modules/taskbar/api";
import { cn } from "@/lib/utils";
import { chartColor, GOOD } from "@/lib/settings/palette";
import { LedgerFrame } from "./LedgerFrame";
import { useLedger } from "./ledgerView";
import { Note } from "./shared";
import { shortDate } from "./format";

const BENCH = chartColor(0);
const NONE: StatRow[] = [];
const FORM_PX = 88;

export default function BenchmarkCard({ settings, ...size }: CardProps) {
  const ledger = useLedger(settings);
  const { today } = ledger;
  const rows = ledger.view?.rows ?? NONE;
  const currency = ledger.view?.currency ?? "USD";
  const { title } = useCard();
  const { benchmark, accountSize } = useLedgerSettings();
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
  const data = useMemo<ChartData>(
    () => ({
      kind: "time",
      keys: line.map((p) => p.date),
      series: [
        { id: "pnl", name: "Your P/L", color: GOOD, fill: 0.25, values: line.map((p) => p.pnl) },
        { id: "bench", name: benchmark, color: BENCH, dashed: true, fill: 0, values: line.map((p) => p.bench) },
      ],
    }),
    [line, benchmark],
  );
  const [style, setStyle] = useChartStyle("ledger-benchmark", data, "area");
  const beside = isBeside(size.w, size.h);
  const why = !desktop
    ? "Benchmark unavailable outside the desktop app."
    : quote.isError
      ? `Benchmark unavailable: ${quote.error instanceof Error ? quote.error.message : String(quote.error)}`
      : quote.isLoading
        ? `Loading ${benchmark}…`
        : !capital
          ? "Close a trade or set your account size in Settings to compare."
          : line.length < 2
            ? `Benchmark unavailable: not enough prices for ${benchmark}.`
            : null;

  return (
    <LedgerFrame icon={Scale} ledger={ledger} actions={!why && <StyleButton title={title} data={data} value={style} onChange={setStyle} />}>
      {() => (
        <div className={beside ? "grid grid-cols-[1fr_2fr] gap-6" : "flex flex-col gap-3"}>
          <div className={cn("min-w-0 space-y-2", !beside && size.h === 1 && "order-last")}>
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
            {beside && !why && <Note>Prices are spread evenly over the period, so dates are approximate. The benchmark is in its own currency.</Note>}
          </div>
          {why ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{why}</p>
          ) : (
            <div className="min-w-0">
              <Chart data={data} style={style} height={chartHeight(size, data, style, size.h === 1 ? 0 : FORM_PX)} title={title} format={(v) => formatMoney(v, currency, true)} />
            </div>
          )}
          {!beside && !why && <Note>Prices are spread evenly over the period, so dates are approximate. The benchmark is in its own currency.</Note>}
        </div>
      )}
    </LedgerFrame>
  );
}
