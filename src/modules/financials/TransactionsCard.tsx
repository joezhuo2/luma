import { lazy, Suspense, useMemo, useState } from "react";
import { FileSpreadsheet, Mail, Paperclip, Pencil, ReceiptText, Repeat, Search, Trash2 } from "lucide-react";
import type { CardProps } from "@/components/cards/card";
import { ItemNoteLink } from "@/components/ItemNoteLink";
import { IconButton } from "@/components/ui/icon-button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { ThemedSelect } from "@/components/ui/field-controls";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { useAppActions, useFinancialCategories, useTransactions, type Transaction } from "@/contexts/AppContext";
import { useFinance, useFinanceActions } from "@/hooks/useFinance";
import { appUi } from "@/lib/app/appUi";
import { UNCATEGORISED, amountLabel, money, since } from "@/lib/finance/finance";
import { convert, txCurrency, useUsdCad, type Currency } from "@/lib/finance/fx";
import { isHandLogged } from "@/lib/mail/mailPurchases";
import { isImported } from "./mailImport";
import { FIELD, useCategoryOptions } from "./shared";
import { VaultFrame } from "./VaultFrame";
import { useKept, useVault } from "./vaultView";

const ReceiptDialog = lazy(() => import("./VaultDialogs").then((m) => ({ default: m.ReceiptDialog })));
const PAGE_SIZE = 100;
const ALL = "__all";

function SourceIcon({ sourceId }: { sourceId?: string | null }) {
  if (!sourceId) return null;
  const cls = "w-3.5 h-3.5 text-muted-foreground shrink-0";
  if (sourceId.startsWith("mail:") || sourceId.startsWith("order:") || isHandLogged(sourceId)) return <span title="From an email"><Mail className={cls} /></span>;
  if (sourceId.startsWith("rec:")) return <span title="Recurring"><Repeat className={cls} /></span>;
  if (sourceId === "csv") return <span title="Imported from CSV"><FileSpreadsheet className={cls} /></span>;
  return null;
}

export default function TransactionsCard({ settings }: CardProps) {
  const { period, start, view } = useVault(settings);
  const transactions = useTransactions();
  const rate = useUsdCad();
  const { updateTransaction, deleteTransaction } = useAppActions();
  const categories = useFinancialCategories();
  const categoryOptions = useCategoryOptions();
  const { accounts } = useFinance();
  const { skip } = useFinanceActions();
  const { setEditingTransaction, setShowTransactionForm } = appUi;
  const [search, setSearch] = useKept("search", "");
  const [filter, setFilter] = useKept("filter", ALL);
  const [shown, setShown] = useKept("shown", { key: "", count: PAGE_SIZE });
  const [receipt, setReceipt] = useState<string | null>();
  const [deleting, setDeleting] = useState<Transaction | null>(null);
  const type = settings.type;
  const key = `${period}|${search}|${filter}|${view}|${type}`;
  const limit = shown.key === key ? shown.count : PAGE_SIZE;

  const matches = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const known = new Set(categories.map((c) => c.id));
    return since(transactions, start)
      .filter((t) => {
        if (type !== "all" && t.type !== type) return false;
        if (needle && !t.name.toLowerCase().includes(needle)) return false;
        if (view !== "ALL" && txCurrency(t) !== view) return false;
        if (filter === ALL) return true;
        return t.type !== "transfer" && (known.has(t.categoryId) ? t.categoryId : "") === filter;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, categories, start, search, filter, view, type]);

  const accountName = (id?: string | null) => accounts.find((a) => a.id === id)?.name;

  const remove = async (tx: Transaction) => {
    for (const id of [tx.sourceId, tx.linkedId]) {
      if (isImported(id) && !(await skip(id!))) return;
    }
    deleteTransaction(tx.id);
  };

  return (
    <VaultFrame icon={ReceiptText}>
      <div className="flex min-h-full flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-32 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input aria-label="Search transactions" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} className={`${FIELD} pl-8`} />
          </div>
          <ThemedSelect aria-label="Filter by category" value={filter} onChange={setFilter} options={[{ value: ALL, label: "All categories" }, ...categoryOptions]} className="w-44" />
          <p className="ml-auto text-xs tabular-nums text-muted-foreground">
            {matches.length} {matches.length === 1 ? "transaction" : "transactions"}
          </p>
        </div>
        {matches.length === 0 && <p className="text-sm text-muted-foreground">{search.trim() || filter !== ALL ? "No transactions match." : "No transactions in this period."}</p>}
        <ul className="divide-y divide-border/40">
          {matches.slice(0, limit).map((tx) => {
            const cat = categories.find((c) => c.id === tx.categoryId);
            const isTransfer = tx.type === "transfer";
            const account = accountName(tx.accountId);
            const currency = txCurrency(tx);
            const other: Currency = currency === "USD" ? "CAD" : "USD";
            return (
              <li key={tx.id} className="group flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                <div className="w-2 h-2 rounded-full shrink-0" style={{ background: (cat ?? UNCATEGORISED).color }} />
                <div className="min-w-0 flex-1 basis-40">
                  <p data-private className="text-sm font-medium truncate">{tx.name}</p>
                  <p data-private className="truncate text-[11px] text-muted-foreground">
                    {isTransfer ? `Transfer · ${accountName(tx.accountId) ?? "?"} → ${accountName(tx.toAccountId) ?? "?"}` : (cat?.name ?? UNCATEGORISED.name)} · {tx.date}
                    {!isTransfer && account && ` · ${account}`}
                  </p>
                </div>
                <SourceIcon sourceId={tx.sourceId} />
                <span data-private className={`text-sm font-semibold tabular-nums ${tx.type === "income" ? "text-accent" : "text-foreground"}`}>
                  {amountLabel(tx)}
                </span>
                <GlassTip label={`Switch to ${other}`} hint={`This transaction is in ${currency}`}>
                  <button
                    aria-label={`Switch ${tx.name} to ${other}`}
                    onClick={() => updateTransaction(tx.id, { currency: other })}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wide transition-opacity ${currency === "USD" ? "bg-primary/15 text-primary" : "text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}
                  >
                    {currency}
                  </button>
                </GlassTip>
                {currency === "USD" && (
                  <span data-private className="text-xs text-muted-foreground tabular-nums">
                    ≈ {money(convert(tx.amount, "USD", "CAD", rate))} CAD
                  </span>
                )}
                {tx.receiptPath && (
                  <IconButton icon={Paperclip} label="View receipt" aria-label={`View receipt for ${tx.name}`} variant="ghost" small onClick={() => setReceipt(tx.receiptPath ?? null)} />
                )}
                <ItemNoteLink kind="transaction" itemId={tx.id} title={tx.name} />
                <IconButton
                  icon={Pencil}
                  label="Edit"
                  aria-label={`Edit ${tx.name}`}
                  variant="ghost"
                  small
                  className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                  onClick={() => { setEditingTransaction(tx); setShowTransactionForm(true); }}
                />
                <IconButton
                  icon={Trash2}
                  label="Delete"
                  aria-label={`Delete ${tx.name}`}
                  variant="ghost"
                  small
                  danger
                  className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                  onClick={() => setDeleting(tx)}
                />
              </li>
            );
          })}
        </ul>
        {matches.length > limit && (
          <Button size="sm" variant="outline" className="mx-auto" onClick={() => setShown({ key, count: limit + PAGE_SIZE })}>
            Show more
          </Button>
        )}
      </div>
      {receipt !== undefined && (
        <Suspense fallback={null}>
          <ReceiptDialog path={receipt} onClose={() => setReceipt(null)} />
        </Suspense>
      )}
      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {isImported(deleting?.sourceId) || isImported(deleting?.linkedId) ? "Sync will not add it again." : "This removes the transaction from The Vault."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: "destructive" })} onClick={() => deleting && void remove(deleting)}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </VaultFrame>
  );
}
