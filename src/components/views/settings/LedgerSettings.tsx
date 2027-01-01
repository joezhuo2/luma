import { X } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { AiModelInput, AiProviderSelect } from "@/components/AiAreaFields";
import { Switch } from "@/components/ui/switch";
import { Row } from "@/components/views/settings/rows";
import { ThemedSelect, TimeField } from "@/components/ui/field-controls";
import { ledgerSettings, type ResultUnit, useLedgerSettings } from "@/lib/settings/ledgerSettings";
import { AccountSizeInput } from "@/modules/trades/AccountSizeInput";
import { RuleNumberInput } from "@/modules/trades/RuleNumberInput";

export function LedgerSettings() {
  const ledger = useLedgerSettings();
  return (
    <>
      <Row title="Show results in" description="Dollars, or R: profit and loss divided by the risk you planned, |entry - stop| x quantity from the journal stop. Trades without a stop are left out of R figures.">
        <ThemedSelect
          aria-label="Show results in"
          className="w-32"
          value={ledger.unit}
          onChange={(v) => ledgerSettings.setUnit(v as ResultUnit)}
          options={[
            { value: "dollars", label: "Dollars" },
            { value: "r", label: "R" },
          ]}
        />
      </Row>
      <Row title="Account size" description="Used for risk per trade as a percent of your account and for the benchmark comparison in the Ledger stats, in the currency the Ledger shows. Leave blank to unset.">
        <AccountSizeInput value={ledger.accountSize} onChange={ledgerSettings.setAccountSize} />
      </Row>
      <Row title="Trading rules check" description="Warns when an option trade breaks the limits below. Shares are not checked. It reads your fill emails, so it can only warn after a trade is filled.">
        <Switch aria-label="Trading rules check" checked={ledger.rules.on} onCheckedChange={(on) => ledgerSettings.setRules({ on })} />
      </Row>
      <Row title="Option trades a day" description="How many option positions you may open in a New York trading day. Adding to an open position is the same trade. Default 2.">
        <RuleNumberInput label="Option trades a day" unit="a day" max={99} disabled={!ledger.rules.on} value={ledger.rules.maxTrades} onCommit={(maxTrades) => ledgerSettings.setRules({ maxTrades })} />
      </Row>
      <Row title="Stop after losses" description="Warns about a new option trade once this many were closed at a loss that day. Default 1.">
        <RuleNumberInput label="Stop after losses" unit="a day" max={99} disabled={!ledger.rules.on} value={ledger.rules.maxLosses} onCommit={(maxLosses) => ledgerSettings.setRules({ maxLosses })} />
      </Row>
      <Row title="Risk per option trade" description="The most of your account size, counted in US dollars, that one option position may put at risk. Not checked until the account size above is set. Default 1%.">
        <RuleNumberInput label="Risk per option trade" unit="%" max={100} disabled={!ledger.rules.on} value={ledger.rules.riskPct} onCommit={(riskPct) => ledgerSettings.setRules({ riskPct })} />
      </Row>
      <Row title="Stop distance" description="How far an option may fall from your entry price before you sell. Risk is what the contracts cost times this. Default 20%.">
        <RuleNumberInput label="Stop distance" unit="%" max={100} disabled={!ledger.rules.on} value={ledger.rules.stopPct} onCommit={(stopPct) => ledgerSettings.setRules({ stopPct })} />
      </Row>
      <Row title="Last entry time" description="Warns about option trades opened after this New York time. Clear it for no limit. Default 11:00 AM.">
        <TimeField value={ledger.rules.lastEntry ?? ""} aria-label="Last entry time" placeholder="No limit" disabled={!ledger.rules.on} onChange={(lastEntry) => ledgerSettings.setRules({ lastEntry })} className="w-32 px-2" />
        <IconButton
          icon={X}
          label="Clear last entry time"
          variant="ghost"
          disabled={!ledger.rules.on || ledger.rules.lastEntry === null}
          onClick={() => ledgerSettings.setRules({ lastEntry: null })}
        />
      </Row>
      <Row title="AI provider" description="Used for AI feedback on a trade and the journal analysis in the Ledger stats. Trade details and journal notes are sent to this provider only when you click one of those buttons. None turns them off. Default None.">
        <AiProviderSelect value={ledger.aiProvider} onChange={ledgerSettings.setAiProvider} label="Ledger AI provider" />
      </Row>
      <Row title="AI model" description="Blank uses the provider's default model from the AI section.">
        <AiModelInput provider={ledger.aiProvider} value={ledger.aiModel} onCommit={ledgerSettings.setAiModel} label="Ledger AI model" />
      </Row>
    </>
  );
}
