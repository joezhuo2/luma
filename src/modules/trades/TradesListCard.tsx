import { useDeferredValue, useMemo, useState } from "react";
import { ListOrdered } from "lucide-react";
import { useCard, type CardProps } from "@/components/cards/card";
import { PillTabs } from "@/components/ui/pill-tabs";
import { readCutoff, useReadAt } from "@/lib/trades/ledgerRead";
import { useLedgerSettings } from "@/lib/settings/ledgerSettings";
import type { TradesData } from "@/lib/trades/trades";
import { cn } from "@/lib/utils";
import { ContributionRoom } from "./ContributionRoom";
import { LedgerFrame } from "./LedgerFrame";
import { AcbSection, DividendsTable } from "./LedgerSections";
import { SECTIONS, type Section } from "./ledgerTabs";
import { useLedger, type Ledger, type LedgerView } from "./ledgerView";
import { MissedTrades } from "./MissedTrades";
import { NARROW_TABLE, TabPanel } from "./shared";
import { ClosedTable, FxTable, OpenTable, OrdersTable, TagsTable } from "./TradeTables";

export function journalNames(data: TradesData) {
  const journals = [...Object.values(data.journal), ...data.missed.map((m) => m.journal)];
  return {
    accounts: [...new Set(data.events.map((e) => e.account))].sort(),
    tags: [...new Set(journals.flatMap((j) => j.tags))].sort(),
    setups: [...new Set(journals.flatMap((j) => (j.setup ? [j.setup] : [])))].sort(),
  };
}

function Panel({ section, view, data, ledger }: { section: Section; view: LedgerView; data: TradesData; ledger: Ledger }) {
  const { onOpen } = useCard();
  const { unit } = useLedgerSettings();
  const cutoff = readCutoff(useReadAt());
  const { actions, today, searching } = ledger;
  const names = useMemo(() => journalNames(data), [data]);
  const openPosition = actions?.openPosition ?? (() => onOpen?.());
  switch (section) {
    case "closed":
      return <ClosedTable rows={view.closedRows} cutoff={cutoff} journal={data.journal} unit={unit} onOpen={openPosition} onAddMissing={actions?.addMissing ?? openPosition} />;
    case "open":
      return <OpenTable rows={view.openRows} cutoff={cutoff} journal={data.journal} today={today} onOpen={openPosition} searching={searching} />;
    case "missed":
      return <MissedTrades rows={view.missedRows} accounts={names.accounts} suggestions={names.tags} setups={names.setups} unit={unit} searching={searching} />;
    case "orders":
      return <OrdersTable rows={view.orders} cutoff={cutoff} onEdit={actions?.editEvent} onDelete={actions?.deleteEvent} />;
    case "tags":
      return <TagsTable closed={view.counted} journal={data.journal} />;
    case "fx":
      return <FxTable fx={data.fx} />;
    case "dividends":
      return <DividendsTable dividends={view.dividends} year={today.slice(0, 4)} />;
    case "acb":
      return <AcbSection events={data.events} fx={data.fx} today={today} />;
    case "room":
      return <ContributionRoom today={today} />;
  }
}

export default function TradesListCard({ w, settings }: CardProps) {
  const ledger = useLedger(settings);
  const [section, setSection] = useState<Section>("closed");
  const shown = useDeferredValue(section);
  const { data, view } = ledger;
  const panel = useMemo(() => data && view && <Panel section={shown} view={view} data={data} ledger={ledger} />, [shown, data, view, ledger.actions, ledger.today, ledger.searching]);

  return (
    <LedgerFrame icon={ListOrdered} ledger={ledger}>
      {(view, data) => {
        const counts: Partial<Record<Section, number>> = {
          closed: view.closedRows.length,
          open: view.openRows.length,
          missed: view.missedRows.length,
          orders: view.orders.length,
          fx: data.fx.length,
          dividends: view.dividends.length,
        };
        return (
          <div className={cn("flex h-full flex-col gap-3", w < 3 && NARROW_TABLE)}>
            <PillTabs<Section> label="Ledger sections" value={section} onChange={setSection} items={SECTIONS.map((s) => ({ ...s, count: counts[s.id] ?? 0 }))} />
            <TabPanel tab={section} shown={shown} label={SECTIONS.find((s) => s.id === section)?.label ?? ""}>
              {panel}
            </TabPanel>
          </div>
        );
      }}
    </LedgerFrame>
  );
}
