import { useMemo } from "react";
import { AlertTriangle } from "lucide-react";
import { useLedgerSettings } from "@/lib/ledgerSettings";
import { checkRules, tradingDay } from "@/lib/tradeRules";
import { formatMoney, type TradeEvent } from "@/lib/trades";

export function RulesCard({ events, usdPerCad }: { events: TradeEvent[]; usdPerCad: number }) {
  const { rules, accountSize } = useLedgerSettings();
  const today = tradingDay(Date.now());
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const check = useMemo(() => checkRules(events, rules, accountSize, Date.now(), usdPerCad), [events, rules, accountSize, usdPerCad, today]);
  const tone = (value: number, limit: number) => (value > limit ? "text-red-400" : value === limit ? "text-amber-400" : "");

  return (
    <section aria-label="Rules today" className="glass-card p-4 space-y-3">
      <h3 className="text-xs text-muted-foreground uppercase tracking-widest">Rules today</h3>
      {!check ? (
        <p className="text-xs text-muted-foreground">The rules check is off. Turn it on in Settings → The Ledger.</p>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="min-w-0">
              <p className={`text-base font-bold tabular-nums ${tone(check.trades, check.maxTrades)}`}>
                {check.trades} of {check.maxTrades}
              </p>
              <p className="text-xs text-muted-foreground">Option trades</p>
            </div>
            <div className="min-w-0">
              <p className={`text-base font-bold tabular-nums ${check.losses >= rules.maxLosses ? "text-red-400" : ""}`}>
                {check.losses} of {rules.maxLosses}
              </p>
              <p className="text-xs text-muted-foreground">Losses</p>
            </div>
            <div className="min-w-0">
              <p data-private className={`text-base font-bold tabular-nums ${check.risk !== null && check.riskLimit !== null && check.risk > check.riskLimit + 0.005 ? "text-red-400" : ""}`}>
                {check.risk === null ? "-" : formatMoney(check.risk, "USD")}
                {check.riskLimit !== null && ` of ${formatMoney(check.riskLimit, "USD")}`}
              </p>
              <p className="text-xs text-muted-foreground">Largest risk{check.riskLimit === null && " · set account size in Settings → The Ledger for a limit"}</p>
            </div>
          </div>
          {check.alerts.length > 0 ? (
            <ul aria-label="Rule alerts" className="space-y-1 text-xs text-amber-400">
              {check.alerts.map((a) => (
                <li key={a.id} className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 w-3.5 h-3.5 shrink-0" aria-hidden />
                  <span data-private={a.id.startsWith("size:") || undefined}>{a.text}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">{check.trades || check.losses || check.risk !== null ? "No rules broken today." : "No option trades today."}</p>
          )}
        </>
      )}
    </section>
  );
}
