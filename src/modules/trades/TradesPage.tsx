import { useDeferredValue, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCheck, FileUp, Mail, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { CardControls } from "@/components/cards/CardControls";
import { CardGrid } from "@/components/cards/CardGrid";
import { HeaderActions } from "@/components/layout/HeaderActions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { LedgerSkeleton } from "@/components/ui/dashboard-skeletons";
import { ThemedSelect } from "@/components/ui/field-controls";
import { PillTabs } from "@/components/ui/pill-tabs";
import { useDeleteTradeEvent, useImportTradesCsv, useTrades, useTradesSync } from "@/hooks/useTrades";
import { useOpenRequest } from "@/lib/openItem";
import { isUnreadFill, ledgerRead, readCutoff, useReadAt } from "@/lib/ledgerRead";
import { relativeDate } from "@/lib/mail";
import { instrumentLabel, type TradeEvent, type TradesData } from "@/lib/trades";
import { toLocalDateStr } from "@/lib/utils";
import type { TabId } from "@/modules/registry";
import BenchmarkCard from "./BenchmarkCard";
import { qtyLabel } from "./format";
import { InsightCard, InsightsCard } from "./LedgerInsights";
import { LedgerSearch } from "./LedgerSearch";
import { LedgerContext, ledgerView, NO_FILTER, type CurrencyView, type LedgerActions, type LedgerFilter } from "./ledgerView";
import { PositionDialog } from "./PositionDialog";
import RulesCard from "./RulesCard";
import { Empty } from "./shared";
import { ledgerCards } from "./specs";
import { FiguresCard, StatsCard } from "./StatsCards";
import { TradeDialog, type TradeDraft } from "./TradeDialog";
import { CalendarCard, CumulativeCard, TickerCard } from "./TradesCharts";
import TradesListCard, { journalNames } from "./TradesListCard";

const CARDS = ledgerCards({
  rules: RulesCard,
  stats: StatsCard,
  figures: FiguresCard,
  cumulative: CumulativeCard,
  tickers: TickerCard,
  daily: CalendarCard,
  benchmark: BenchmarkCard,
  insights: InsightsCard,
  trades: TradesListCard,
  insight: InsightCard,
});

const PERIODS = [
  { value: "all", label: "All time" },
  { value: "ytd", label: "Year to date" },
  { value: "90", label: "Last 90 days" },
  { value: "30", label: "Last 30 days" },
];

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

function Ledger({ data, sync, onNavigate }: { data: TradesData; sync: ReturnType<typeof useTradesSync>; onNavigate?: (tab: TabId) => void }) {
  const importCsv = useImportTradesCsv();
  const remove = useDeleteTradeEvent();
  const fileRef = useRef<HTMLInputElement>(null);
  const today = toLocalDateStr();
  const now = new Date();

  const [filter, setFilter] = useState<LedgerFilter>(NO_FILTER);
  const [query, setQuery] = useState("");
  const search = useDeferredValue(query.trim());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ event?: TradeEvent; draft?: TradeDraft } | null>(null);
  const [deleting, setDeleting] = useState<TradeEvent | null>(null);
  useOpenRequest("trade", ({ id }) => {
    const event = data.events.find((e) => e.id === id);
    if (event) setDialog({ event });
    else toast("That trade no longer exists");
  });

  const knownIds = useMemo(() => new Set(data.events.map((e) => e.id)), [data.events]);
  const { accounts, tags: allTags, setups } = useMemo(() => journalNames(data), [data]);
  const cutoff = readCutoff(useReadAt());
  const hasUnread = useMemo(() => data.events.some((e) => isUnreadFill(e, cutoff)), [data.events, cutoff]);
  const actions = useMemo<LedgerActions>(
    () => ({
      openPosition: (p) => setSelectedId(p.id),
      editEvent: (event) => setDialog({ event }),
      deleteEvent: setDeleting,
      addMissing: (p) => {
        const short = p.direction === "short";
        const firstClose = p.events.find((e) => e.side === (short ? "buy" : "sell"))?.time ?? p.openedAt;
        const before = new Date(new Date(firstClose).getTime() - 86_400_000);
        setSelectedId(null);
        setDialog({
          draft: {
            symbol: p.symbol,
            account: p.account,
            currency: p.currency,
            quantity: p.unmatchedQty,
            side: short ? "sell" : "buy",
            effect: p.option ? "open" : undefined,
            option: p.option,
            orderType: "Limit",
            status: "filled",
            time: before.toISOString(),
          },
        });
      },
    }),
    [],
  );
  const page = useMemo(() => {
    const full = { ...filter, search };
    return { data, filter: full, view: ledgerView(data, full, today), actions };
  }, [data, filter, search, today, actions]);
  const selected = selectedId ? page.view.positions.find((p) => p.id === selectedId) : undefined;

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const csv = await file.text();
      importCsv.mutate(csv, {
        onSuccess: (r) =>
          toast.success(`Imported ${r.imported} ${r.imported === 1 ? "trade" : "trades"}`, {
            description:
              [r.dividends_imported ? `${r.dividends_imported} ${r.dividends_imported === 1 ? "dividend" : "dividends"}` : "", r.skipped ? `${r.skipped} rows skipped` : ""]
                .filter(Boolean)
                .join(" · ") || undefined,
          }),
        onError: (err) => toast.error("Could not import the file", { description: err.message }),
      });
    } catch (err) {
      toast.error("Could not read the file", { description: errorText(err) });
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  const confirmDelete = () => {
    if (!deleting) return;
    const event = deleting;
    setDeleting(null);
    remove.mutate(event.id, {
      onSuccess: () => toast.success("Trade deleted"),
      onError: (err) => toast.error("Could not delete the trade", { description: err.message }),
    });
  };

  const syncing = sync.isPending || !!data.syncing;
  const hasData = data.events.length > 0 || data.dividends.length > 0 || data.missed.length > 0;

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-lg font-semibold">The Ledger</h1>
          <p className="text-xs text-muted-foreground">{data.lastSync ? `Synced ${relativeDate(data.lastSync, now)}` : "Not synced yet"}</p>
        </div>
        <HeaderActions
          section="ledger"
          primaryFirst
          actions={[
            { id: "add", icon: Plus, label: "Add trade", onSelect: () => setDialog({}), primary: true },
            { id: "mark-read", icon: CheckCheck, label: "Mark all as read", onSelect: () => ledgerRead.markAll(), disabled: !hasUnread },
            { id: "sync", icon: RefreshCw, label: "Sync", onSelect: () => sync.sync(), busy: syncing },
            { id: "import", icon: FileUp, label: "Import CSV", onSelect: () => fileRef.current?.click(), disabled: importCsv.isPending },
          ]}
        />
        <input ref={fileRef} type="file" accept=".csv,text/csv" aria-label="Import trades from a CSV file" className="sr-only" tabIndex={-1} onChange={(e) => void onFile(e.target.files?.[0])} />
        {hasData && <CardControls page="trades" cards={CARDS} />}
      </div>

      {!data.connected && (
        <div className="glass-card p-6 flex items-center gap-4 flex-wrap">
          <Mail className="w-6 h-6 text-primary shrink-0" aria-hidden />
          <div className="flex-1 min-w-48 space-y-1">
            <p className="text-sm font-semibold">Connect Gmail to collect your trades</p>
            <p className="text-xs text-muted-foreground">The Ledger reads your Wealthsimple order and dividend emails. Connect a Google account in The Courier, or add trades by hand or from a CSV.</p>
          </div>
          {onNavigate && (
            <Button size="sm" onClick={() => onNavigate("mail")}>
              Open The Courier
            </Button>
          )}
        </div>
      )}

      {(sync.error || data.errors.length > 0) && (
        <ul role="alert" className="glass-card p-4 space-y-1 text-xs text-amber-400">
          {sync.error && (
            <li className="flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Could not sync: {sync.error.message}
            </li>
          )}
          {data.errors.map((e, i) => (
            <li key={i} className="flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Could not read {e.account}: {e.message}
            </li>
          ))}
        </ul>
      )}

      {!hasData ? (
        <Empty>{syncing ? "Reading your order emails..." : "No trades yet. Sync your emails, import a CSV or add a trade by hand."}</Empty>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 [&>.ledger-filter]:min-w-[6.5rem] [&>.ledger-filter]:max-w-[10rem] [&>.ledger-filter]:flex-1 [&>.ledger-filter]:basis-0">
            {page.view.mixed && (
              <PillTabs<CurrencyView>
                radio
                className="flex-nowrap shrink-0"
                label="Currency"
                value={filter.currency}
                onChange={(currency) => setFilter((f) => ({ ...f, currency }))}
                items={[
                  { id: "ALL", label: "All" },
                  { id: "USD", label: "USD" },
                  { id: "CAD", label: "CAD" },
                ]}
              />
            )}
            <div className="ledger-filter">
              <ThemedSelect aria-label="Account filter" value={filter.account} onChange={(v) => setFilter((f) => ({ ...f, account: v }))} options={[{ value: "", label: "All accounts" }, ...accounts.map((a) => ({ value: a, label: a }))]} />
            </div>
            <div className="ledger-filter">
              <ThemedSelect
                aria-label="Instrument filter"
                value={filter.kind}
                onChange={(v) => setFilter((f) => ({ ...f, kind: v }))}
                options={[
                  { value: "", label: "All types" },
                  { value: "stock", label: "Stocks" },
                  { value: "option", label: "Options" },
                ]}
              />
            </div>
            <div className="ledger-filter">
              <ThemedSelect aria-label="Period filter" value={filter.period} onChange={(v) => setFilter((f) => ({ ...f, period: v }))} options={PERIODS} />
            </div>
            <div className="ledger-filter">
              <ThemedSelect aria-label="Tag filter" value={filter.tag} onChange={(v) => setFilter((f) => ({ ...f, tag: v }))} options={[{ value: "", label: "All tags" }, ...allTags.map((t) => ({ value: t, label: t }))]} />
            </div>
            <LedgerSearch value={query} onChange={setQuery} />
          </div>
          <LedgerContext.Provider value={page}>
            <CardGrid page="trades" cards={CARDS} />
          </LedgerContext.Provider>
        </>
      )}

      {selected && (
        <PositionDialog
          position={selected}
          journal={data.journal[selected.id]}
          suggestions={allTags}
          setups={setups}
          sector={data.sectors[selected.symbol]}
          onClose={() => setSelectedId(null)}
          onEdit={actions.editEvent}
          onDelete={setDeleting}
          onAddMissing={actions.addMissing}
        />
      )}
      {dialog && <TradeDialog key={dialog.event?.id ?? "new"} event={dialog.event} draft={dialog.draft} accounts={accounts} knownIds={knownIds} suggestions={allTags} onClose={() => setDialog((now) => (now === dialog ? null : now))} />}
      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this trade?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting && `${deleting.side} ${qtyLabel(deleting.quantity)} ${instrumentLabel(deleting)}`}. Imported trades are hidden, not removed from your email.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className={buttonVariants({ variant: "destructive" })}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export default function TradesPage({ onNavigate }: { onNavigate?: (tab: TabId) => void }) {
  const trades = useTrades();
  const sync = useTradesSync();

  return (
    <div className="space-y-4">
      {trades.isLoading ? (
        <LedgerSkeleton />
      ) : trades.isError || !trades.data ? (
        <div role="alert" className="glass-card p-6 flex items-center gap-3 text-sm">
          <AlertTriangle className="w-5 h-5 text-destructive shrink-0" />
          Could not load your trades: {errorText(trades.error)}
        </div>
      ) : (
        <Ledger data={trades.data} sync={sync} onNavigate={onNavigate} />
      )}
    </div>
  );
}
