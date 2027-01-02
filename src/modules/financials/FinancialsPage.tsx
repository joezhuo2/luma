import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/lib/app/toast";
import { AnimatePresence } from "framer-motion";
import { FileSpreadsheet, Plus, RefreshCw, Repeat, Settings, Wand2 } from "lucide-react";
import { CardControls } from "@/components/cards/CardControls";
import { CardGrid } from "@/components/cards/CardGrid";
import { HeaderActions } from "@/components/layout/HeaderActions";
import { ThemedSelect } from "@/components/ui/field-controls";
import { PillTabs } from "@/components/ui/pill-tabs";
import { Skeleton } from "@/components/ui/skeleton";
import CategoryManager from "@/components/views/CategoryManager";
import { useTransactions } from "@/contexts/AppContext";
import { useBankStatus, useBankSync } from "@/hooks/useBanks";
import { PageHints } from "@/components/links/Hints";
import { useFinanceQuery } from "@/hooks/useFinance";
import { appUi, useAppUi } from "@/lib/app/appUi";
import { useOpenRequest } from "@/lib/items/openItem";
import { spotItem } from "@/lib/items/spotItem";
import { PERIODS, type Period } from "@/lib/finance/finance";
import type { CurrencyView } from "@/lib/finance/fx";
import { vaultCards } from "./specs";
import SummaryCard from "./SummaryCard";
import TransactionsCard from "./TransactionsCard";
import { useMailSync } from "./useMailSync";
import { CashFlowChart, CategoryChart, SavingsTrend } from "./VaultCharts";
import { CsvImportDialog, RecurringDialog, RulesDialog } from "./VaultDialogs";
import { AccountsCard, BudgetsCard, GoalsCard, UpcomingCard } from "./VaultPanels";
import { useVaultTab, vaultTab } from "./vaultTab";
import { anyUsd, VaultContext } from "./vaultView";

const WishlistView = lazy(() => import("./wishlist/WishlistView"));

const CARDS = vaultCards({
  summary: SummaryCard,
  "cash-flow": CashFlowChart,
  spending: CategoryChart,
  savings: SavingsTrend,
  budgets: BudgetsCard,
  upcoming: UpcomingCard,
  accounts: AccountsCard,
  goals: GoalsCard,
  transactions: TransactionsCard,
});

export default function FinancialsPage() {
  const tab = useVaultTab();
  const [period, setPeriod] = useState<Period>("3m");
  const [currency, setCurrency] = useState<CurrencyView>("ALL");
  const kept = useRef(new Map<string, unknown>()).current;
  const asked = useAppUi(({ openItem, draft }) => (openItem?.kind === "wish" || draft?.target === "wish" ? "wishlist" : openItem?.kind === "subscription" && openItem.id.startsWith("rec:") ? "money" : null));
  useEffect(() => {
    if (asked) vaultTab.set(asked);
  }, [asked]);
  return (
    <div className="space-y-4">
      <PillTabs
        label="Vault sections"
        value={tab}
        onChange={vaultTab.set}
        items={[
          { id: "money", label: "Money" },
          { id: "wishlist", label: "Wishlist" },
        ]}
      />
      {tab === "money" ? (
        <MoneyView period={period} setPeriod={setPeriod} currency={currency} setCurrency={setCurrency} kept={kept} />
      ) : (
        <Suspense fallback={<Skeleton aria-label="Loading the wishlist" className="h-40 w-full rounded-xl" />}>
          <WishlistView />
        </Suspense>
      )}
    </div>
  );
}

interface MoneyProps {
  period: Period;
  setPeriod: (p: Period) => void;
  currency: CurrencyView;
  setCurrency: (c: CurrencyView) => void;
  kept: Map<string, unknown>;
}

function MoneyView({ period, setPeriod, currency, setCurrency, kept }: MoneyProps) {
  const [dialog, setDialog] = useState<"rules" | "recurring" | "csv" | "categories" | null>(null);
  const close = () => setDialog(null);
  const scan = useMailSync();
  const banks = useBankStatus().data?.banks.length ?? 0;
  const bankSync = useBankSync();
  const sync = () => {
    scan.mutate();
    if (banks > 0) bankSync.mutate();
  };
  const hasUsd = useTransactions(anyUsd);
  const finance = useFinanceQuery();
  useOpenRequest(
    "subscription",
    (item) => {
      if (!finance.data?.recurring.some((r) => `rec:${r.id}` === item.id)) return void toast("That subscription no longer exists");
      setDialog("recurring");
      return spotItem(item);
    },
    !!finance.data,
    "rec:",
  );
  const page = useMemo(() => ({ period, currency, kept, manageRecurring: () => setDialog("recurring") }), [period, currency, kept]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <ThemedSelect aria-label="Period" value={period} onChange={(v) => setPeriod(v as Period)} options={PERIODS.map((p) => ({ value: p.value, label: p.label }))} className="w-44" />
        {hasUsd && (
          <PillTabs<CurrencyView>
            radio
            className="flex-nowrap shrink-0"
            label="Currency"
            value={currency}
            onChange={setCurrency}
            items={[
              { id: "ALL", label: "All" },
              { id: "USD", label: "USD" },
              { id: "CAD", label: "CAD" },
            ]}
          />
        )}
        <HeaderActions
          section="vault"
          primaryFirst
          actions={[
            { id: "add", icon: Plus, label: "Quick Add", primary: true, onSelect: () => appUi.setShowTransactionForm(true) },
            { id: "categories", icon: Settings, label: "Categories", onSelect: () => setDialog("categories") },
            { id: "rules", icon: Wand2, label: "Rules", onSelect: () => setDialog("rules") },
            { id: "recurring", icon: Repeat, label: "Recurring", onSelect: () => setDialog("recurring") },
            { id: "import", icon: FileSpreadsheet, label: "Import CSV", onSelect: () => setDialog("csv") },
            {
              id: "sync",
              icon: RefreshCw,
              label: "Sync",
              hint: "Scan the past year of Gmail for card purchases, e-Transfers, withdrawals and PayPal payouts, and fetch your connected banks",
              busy: scan.isPending || bankSync.isPending,
              onSelect: sync,
            },
          ]}
        />
        <CardControls page="financials" cards={CARDS} />
      </div>
      <PageHints page="financials" />
      <VaultContext.Provider value={page}>
        <CardGrid page="financials" cards={CARDS} />
      </VaultContext.Provider>
      <RulesDialog open={dialog === "rules"} onClose={close} />
      <RecurringDialog open={dialog === "recurring"} onClose={close} />
      <CsvImportDialog open={dialog === "csv"} onClose={close} />
      <AnimatePresence>{dialog === "categories" && <CategoryManager mode="financial" onClose={close} />}</AnimatePresence>
    </div>
  );
}
