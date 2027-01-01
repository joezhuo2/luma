import { useMemo, type ReactNode } from "react";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import type { CardProps } from "@/components/cards/card";
import { useLedgerSettings } from "@/lib/settings/ledgerSettings";
import { checkRules, tradingDay } from "@/lib/trades/tradeRules";
import { formatMoney, type TradeEvent } from "@/lib/trades/trades";
import { cn } from "@/lib/utils";
import { LedgerFrame } from "./LedgerFrame";
import { useLedger } from "./ledgerView";

function RuleFigure({ wide, label, tone, children, hidden }: { wide: boolean; label: string; tone?: string; children: ReactNode; hidden?: boolean }) {
  return (
    <div className={cn("min-w-0", !wide && "flex h-6 flex-row-reverse items-center justify-between gap-2")}>
      <p data-private={hidden || undefined} className={cn("shrink-0 font-bold tabular-nums", wide ? "text-base" : "text-sm", tone)}>
        {children}
      </p>
      <p className="truncate text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

function Rules({ events, usdPerCad, wide }: { events: TradeEvent[]; usdPerCad: number; wide: boolean }) {
  const { rules, accountSize } = useLedgerSettings();
  const today = tradingDay(Date.now());
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const check = useMemo(() => checkRules(events, rules, accountSize, Date.now(), usdPerCad), [events, rules, accountSize, usdPerCad, today]);
  const tone = (value: number, limit: number) => (value > limit ? "text-red-400" : value === limit ? "text-amber-400" : "");
  if (!check) return <p className="text-xs text-muted-foreground">The rules check is off. Turn it on in Settings → The Ledger.</p>;
  return (
    <div className="space-y-2">
      <div className={wide ? "grid grid-cols-3 gap-6" : undefined}>
        <RuleFigure wide={wide} label="Option trades" tone={tone(check.trades, check.maxTrades)}>
          {check.trades} of {check.maxTrades}
        </RuleFigure>
        <RuleFigure wide={wide} label="Losses" tone={check.losses >= rules.maxLosses ? "text-red-400" : ""}>
          {check.losses} of {rules.maxLosses}
        </RuleFigure>
        <RuleFigure wide={wide} hidden label="Largest risk" tone={check.risk !== null && check.riskLimit !== null && check.risk > check.riskLimit + 0.005 ? "text-red-400" : ""}>
          {check.risk === null ? "-" : formatMoney(check.risk, "USD")}
          {check.riskLimit !== null && ` of ${formatMoney(check.riskLimit, "USD")}`}
        </RuleFigure>
      </div>
      {check.alerts.length > 0 ? (
        <ul aria-label="Rule alerts" className="space-y-1 text-xs text-amber-400">
          {check.alerts.map((a) => (
            <li key={a.id} className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span data-private={a.id.startsWith("size:") || undefined}>{a.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">{check.trades || check.losses || check.risk !== null ? "No rules broken today." : "No option trades today."}</p>
      )}
      {check.riskLimit === null && <p className="text-xs text-muted-foreground">For a risk limit, set account size in Settings → The Ledger.</p>}
    </div>
  );
}

export default function RulesCard({ w }: CardProps) {
  const ledger = useLedger();
  return (
    <LedgerFrame icon={ShieldCheck} ledger={ledger}>
      {(view, data) => <Rules events={data.events} usdPerCad={view.rate} wide={w > 1} />}
    </LedgerFrame>
  );
}
