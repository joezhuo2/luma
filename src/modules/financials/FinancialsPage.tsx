import { lazy, Suspense, useCallback, useMemo, useRef, useState } from "react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { toast } from "sonner";
import {
  useAppActions,
  useFinancialCategories,
  useTransactions,
  type Transaction,
} from "@/contexts/AppContext";
import { appUi } from "@/lib/appUi";
import { toLocalDateStr } from "@/lib/utils";
import { FileSpreadsheet, Mail, Paperclip, Pencil, Plus, RefreshCw, Repeat, Search, Trash2, Wand2, X } from "lucide-react";
import { ItemNoteLink } from "@/components/ItemNoteLink";
import { CategoryManagerButton } from "@/components/views/CategoryManager";
import { GLASS_ICON_BUTTON, IconButton } from "@/components/ui/icon-button";
import { DialogTitle } from "@/components/ui/dialog";
import { DateField, ThemedSelect } from "@/components/ui/field-controls";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { NumberInput } from "@/components/ui/number-input";
import { useChanged } from "@/hooks/useChanged";
import { useFinance, useFinanceActions } from "@/hooks/useFinance";
import { PERIODS, UNCATEGORISED, amountLabel, cashFlow, categorise, money, netTrend, periodStart, since, spendingSlices, totals, type Period } from "@/lib/finance";
import { attachmentPath } from "@/lib/attachments";
import { convert, inView, txCurrency, useUsdCad, type Currency, type CurrencyView } from "@/lib/fx";
import { PillTabs } from "@/components/ui/pill-tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { isDesktop } from "@/lib/platform";
import { writeVaultBinary } from "@/lib/vaultNative";
import { ChartFrame, DonutChart, LineAreaChart, type Series } from "./FinanceCharts";
import { AccountsCard, BudgetsCard, GoalsCard, UpcomingCard } from "./VaultPanels";
import { CsvImportDialog, ReceiptDialog, RecurringDialog, RulesDialog } from "./VaultDialogs";
import { CARD_TITLE, FIELD, ICON_BUTTON, useAccountOptions, useCategoryOptions } from "./shared";
import { useMailSync } from "./useMailSync";
import { useBankStatus, useBankSync } from "@/hooks/useBanks";
import { isImported, learnedRule } from "./mailImport";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";

const CASH_FLOW_SERIES: Series<"income" | "expense" | "net">[] = [
  { key: "income", name: "Income", color: "hsl(160 84% 39%)", fillOpacity: 0.4 },
  { key: "expense", name: "Expense", color: "hsl(0 72% 51%)", fillOpacity: 0.4 },
  { key: "net", name: "Net", color: "hsl(239 84% 67%)", fillOpacity: 0.3, dashed: true },
];

const SAVINGS_SERIES: Series<"savings">[] = [{ key: "savings", name: "Savings", color: "hsl(160 84% 39%)" }];

const GLASS_BUTTON = "glass-card-hover px-3 py-1.5 rounded-lg text-xs font-medium text-primary hover:text-primary-foreground hover:bg-primary hover:bg-none transition-colors flex items-center gap-1";
const PAGE_SIZE = 100;
const anyUsd = (txs: Transaction[]) => txs.some((t) => txCurrency(t) === "USD");
const ALL = "__all";
const TAB_KEY = "luna-vault-tab";
const WishlistView = lazy(() => import("./wishlist/WishlistView"));

type VaultTab = "money" | "wishlist";
const savedTab = (): VaultTab => {
  try {
    return localStorage.getItem(TAB_KEY) === "wishlist" ? "wishlist" : "money";
  } catch {
    return "money";
  }
};

function CashFlowChart({ start, today, view }: { start: string | null; today: string; view: CurrencyView }) {
  const rate = useUsdCad();
  const select = useCallback((txs: Transaction[]) => cashFlow(since(inView(txs, view, rate), start), start, today), [start, today, view, rate]);
  const data = useTransactions(select);

  return (
    <div className="glass-card-hover p-5">
      <p className={`${CARD_TITLE} mb-4`}>Cash Flow</p>
      <ChartFrame height={200}>
        {(width, animate) => (
          <LineAreaChart
            width={width}
            height={200}
            data={data}
            labelKey="label"
            series={CASH_FLOW_SERIES}
            animate={animate}
            label={`Cash flow: ${data.map((row) => `${row.label} income ${money(row.income)}, expenses ${money(row.expense)}`).join("; ")}`}
          />
        )}
      </ChartFrame>
      <div className="flex flex-wrap gap-4 mt-3">
        <span className="flex items-center gap-1.5 text-xs font-medium text-foreground/70">
          <span className="w-3 h-0.5 rounded-full" style={{ background: "hsl(160 84% 39%)" }} /> Income
        </span>
        <span className="flex items-center gap-1.5 text-xs font-medium text-foreground/70">
          <span className="w-3 h-0.5 rounded-full" style={{ background: "hsl(0 72% 51%)" }} /> Expenses
        </span>
        <span className="flex items-center gap-1.5 text-xs font-medium text-foreground/70">
          <span className="w-3 h-0.5 rounded-full border-t border-dashed" style={{ borderColor: "hsl(239 84% 67%)" }} /> Net Difference
        </span>
      </div>
    </div>
  );
}

function CategoryDonut({ start, view }: { start: string | null; view: CurrencyView }) {
  const categories = useFinancialCategories();
  const rate = useUsdCad();
  const select = useCallback((txs: Transaction[]) => spendingSlices(since(inView(txs, view, rate), start), categories), [start, categories, view, rate]);
  const data = useTransactions(select);

  return (
    <div className="glass-card-hover p-5">
      <p className={`${CARD_TITLE} mb-4`}>Spending Breakdown</p>
      <ChartFrame height={200}>
        {(width, animate) => (
          <DonutChart
            width={width}
            height={200}
            data={data}
            inner={55}
            outer={80}
            animate={animate}
            label={`Spending by category: ${data.map((d) => `${d.name} ${money(d.value)}`).join(", ")}`}
          />
        )}
      </ChartFrame>
      <div className="flex flex-wrap gap-3 mt-3">
        {data.map((d) => (
          <span key={d.id} className="flex items-center gap-1.5 text-xs font-medium text-foreground/80">
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: d.color }} /> {d.name}: <span data-private>{money(d.value)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function SavingsTrend({ start, view }: { start: string | null; view: CurrencyView }) {
  const rate = useUsdCad();
  const select = useCallback((txs: Transaction[]) => netTrend(since(inView(txs, view, rate), start)), [start, view, rate]);
  const data = useTransactions(select);

  return (
    <div className="glass-card-hover glass-card-emerald p-5">
      <p className="text-xs text-accent uppercase tracking-widest mb-4">Net Savings Trend</p>
      <ChartFrame height={160}>
        {(width, animate) => (
          <LineAreaChart
            width={width}
            height={160}
            data={data}
            labelKey="date"
            series={SAVINGS_SERIES}
            animate={animate}
            label={data.length ? `Net savings, ${data[0].date} to ${data[data.length - 1].date}: ${money(data[data.length - 1].savings)}` : "Net savings: no transactions yet"}
          />
        )}
      </ChartFrame>
    </div>
  );
}

function SummaryTiles({ start, view }: { start: string | null; view: CurrencyView }) {
  const rate = useUsdCad();
  const select = useCallback((txs: Transaction[]) => totals(since(inView(txs, view, rate), start)), [start, view, rate]);
  const t = useTransactions(select);
  const tiles = [
    { label: "Income", value: t.income, format: money, tone: "text-accent" },
    { label: "Spent", value: t.spent, format: money, tone: "" },
    { label: "Net", value: t.net, format: money, tone: t.net < 0 ? "text-destructive" : "text-accent" },
    { label: "Savings rate", value: t.savingsRate, format: (n: number) => `${Math.round(n)}%`, tone: "" },
  ];
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      {tiles.map((tile) => (
        <div key={tile.label} className="glass-card-hover p-4">
          <p className={CARD_TITLE}>{tile.label}</p>
          <p data-private className={`text-xl font-semibold tabular-nums mt-1 ${tile.tone}`}>
            {tile.value === null ? "-" : <AnimatedNumber value={tile.value} format={tile.format} />}
          </p>
        </div>
      ))}
    </div>
  );
}

type TxType = Transaction["type"];

export function TransactionDrawer({ onClose, editingTransaction }: { onClose: () => void; editingTransaction?: Transaction | null }) {
  const { addTransaction, updateTransaction } = useAppActions();
  const financialCategories = useFinancialCategories();
  const categoryOptions = useCategoryOptions();
  const { accounts, rules } = useFinance();
  const { save } = useFinanceActions();
  const accountOptions = useAccountOptions();
  const transactions = useTransactions();
  const today = toLocalDateStr();
  const fileInput = useRef<HTMLInputElement>(null);
  const [categoryPicked, setCategoryPicked] = useState(false);
  const [form, setForm] = useState({
    name: editingTransaction?.name || "",
    amount: editingTransaction ? String(editingTransaction.amount) : "",
    type: (editingTransaction?.type || "expense") as TxType,
    categoryId: editingTransaction ? editingTransaction.categoryId : financialCategories[0]?.id || "",
    date: editingTransaction?.date || today,
    accountId: editingTransaction ? editingTransaction.accountId || "" : accounts[0]?.id || "",
    toAccountId: editingTransaction?.toAccountId || "",
    receiptPath: editingTransaction?.receiptPath || "",
    currency: editingTransaction ? txCurrency(editingTransaction) : ("CAD" as Currency),
  });
  const transfer = form.type === "transfer";
  const amount = Number(form.amount);
  const valid =
    form.name.trim() !== "" &&
    form.amount.trim() !== "" &&
    amount > 0 &&
    (!transfer || (form.accountId !== "" && form.toAccountId !== "" && form.accountId !== form.toAccountId));
  const typeOptions = [
    { value: "expense", label: "Expense" },
    { value: "income", label: "Income" },
    ...(accounts.length >= 2 || editingTransaction?.type === "transfer" ? [{ value: "transfer", label: "Transfer" }] : []),
  ];

  const saving = useRef(false);
  const dirty = useChanged(form);
  const submit = async () => {
    if (!valid || saving.current) return;
    saving.current = true;
    const payload = {
      name: form.name.trim(),
      amount,
      type: form.type,
      categoryId: transfer ? "" : form.categoryId,
      date: form.date,
      accountId: form.accountId || null,
      toAccountId: transfer ? form.toAccountId || null : null,
      receiptPath: form.receiptPath || null,
      currency: form.currency,
    };
    const saved = await (editingTransaction ? updateTransaction(editingTransaction.id, payload) : addTransaction(payload));
    saving.current = saved;
    if (!saved) return;
    const rule = editingTransaction && learnedRule(editingTransaction, payload.categoryId, rules);
    if (rule) void save("rules", rule);
    onClose();
  };

  const guessCategory = () => {
    if (editingTransaction || categoryPicked) return;
    const id = categorise(form.name, rules, transactions);
    if (id) setForm((f) => ({ ...f, categoryId: id }));
  };

  const attach = async (file: File) => {
    const path = attachmentPath("Receipts/receipt.md", file, new Date());
    if (!path) return void toast.error("Attach a PNG, JPEG or PDF");
    try {
      await writeVaultBinary(path, new Uint8Array(await file.arrayBuffer()), false);
      setForm((f) => ({ ...f, receiptPath: path }));
    } catch (e) {
      toast.error("Could not attach the receipt", { description: e instanceof Error ? e.message : undefined });
    }
  };

  return (
    <ModalDialog onClose={onClose} dirty={dirty} className="p-6 space-y-4 max-w-md">
        <div className="flex items-center justify-between">
          <DialogTitle className="text-lg tracking-normal">{editingTransaction ? "Edit Transaction" : "Add Transaction"}</DialogTitle>
          <button onClick={onClose} aria-label="Close" className="text-muted-foreground hover:text-foreground"><X className="w-5 h-5" /></button>
        </div>
        <input data-autofocus value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Description..."
          aria-label="Description"
          className="w-full bg-secondary/50 rounded-lg px-3 py-2.5 text-sm outline-none focus:ring-1 focus:ring-primary/50"
          onBlur={guessCategory}
          onKeyDown={(e) => e.key === "Enter" && submit()} />
        <div className="grid grid-cols-3 gap-2">
          <NumberInput unstyled step="0.01" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} placeholder="Amount"
            aria-label="Amount"
            className="w-full bg-secondary/50 rounded-lg px-3 py-2.5 text-sm outline-none" />
          <ThemedSelect value={form.currency} aria-label="Currency"
            onChange={(v) => setForm((f) => ({ ...f, currency: v as Currency }))}
            options={[{ value: "CAD", label: "CAD" }, { value: "USD", label: "USD" }]} />
          <ThemedSelect value={form.type} aria-label="Transaction type"
            onChange={(v) => setForm((f) => ({ ...f, type: v as TxType }))}
            options={typeOptions} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          {!transfer && (
            <ThemedSelect value={form.categoryId} aria-label="Category"
              onChange={(v) => { setCategoryPicked(true); setForm((f) => ({ ...f, categoryId: v })); }}
              options={categoryOptions} />
          )}
          <DateField value={form.date} aria-label="Date"
            onChange={(v) => setForm((f) => ({ ...f, date: v }))} />
        </div>
        {accounts.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            <ThemedSelect value={form.accountId} aria-label={transfer ? "From" : "Account"}
              onChange={(v) => setForm((f) => ({ ...f, accountId: v }))}
              options={transfer ? accountOptions.slice(1) : accountOptions} />
            {transfer && (
              <ThemedSelect value={form.toAccountId} aria-label="To"
                onChange={(v) => setForm((f) => ({ ...f, toAccountId: v }))}
                options={[{ value: "", label: "To..." }, ...accountOptions.slice(1)]} />
            )}
          </div>
        )}
        {isDesktop() && (
          <div className="flex items-center gap-2 text-xs">
            <input ref={fileInput} type="file" hidden accept="image/png,image/jpeg,application/pdf" aria-label="Receipt file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void attach(file);
              }} />
            {form.receiptPath ? (
              <>
                <Paperclip className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="flex-1 truncate">{form.receiptPath.split("/").pop()}</span>
                <button type="button" aria-label="Remove receipt" className={ICON_BUTTON} onClick={() => setForm((f) => ({ ...f, receiptPath: "" }))}>
                  <X className="w-3.5 h-3.5" />
                </button>
              </>
            ) : (
              <button type="button" className={GLASS_BUTTON} onClick={() => fileInput.current?.click()}>
                <Paperclip className="w-3.5 h-3.5" /> Attach receipt
              </button>
            )}
          </div>
        )}
        <button onClick={submit} disabled={!valid} className="w-full bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg py-2.5 text-sm font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none">
          {editingTransaction ? "Save Changes" : "Add Transaction"}
        </button>
    </ModalDialog>
  );
}

function SourceIcon({ sourceId }: { sourceId?: string | null }) {
  if (!sourceId) return null;
  const cls = "w-3.5 h-3.5 text-muted-foreground shrink-0";
  if (sourceId.startsWith("mail:") || sourceId.startsWith("order:")) return <span title="From an email"><Mail className={cls} /></span>;
  if (sourceId.startsWith("rec:")) return <span title="Recurring"><Repeat className={cls} /></span>;
  if (sourceId === "csv") return <span title="Imported from CSV"><FileSpreadsheet className={cls} /></span>;
  return null;
}

function TransactionList({ start, period, view }: { start: string | null; period: Period; view: CurrencyView }) {
  const transactions = useTransactions();
  const rate = useUsdCad();
  const { updateTransaction } = useAppActions();
  const categories = useFinancialCategories();
  const categoryOptions = useCategoryOptions();
  const { accounts } = useFinance();
  const { deleteTransaction } = useAppActions();
  const { skip } = useFinanceActions();
  const { setEditingTransaction, setShowTransactionForm } = appUi;
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState(ALL);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Transaction | null>(null);
  const [shown, setShown] = useState({ key: "", count: PAGE_SIZE });
  const key = `${period}|${search}|${filter}|${view}`;
  const limit = shown.key === key ? shown.count : PAGE_SIZE;

  const matches = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const known = new Set(categories.map((c) => c.id));
    return since(transactions, start)
      .filter((t) => {
        if (needle && !t.name.toLowerCase().includes(needle)) return false;
        if (view !== "ALL" && txCurrency(t) !== view) return false;
        if (filter === ALL) return true;
        return t.type !== "transfer" && (known.has(t.categoryId) ? t.categoryId : "") === filter;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, categories, start, search, filter, view]);

  const accountName = (id?: string | null) => accounts.find((a) => a.id === id)?.name;

  const remove = async (tx: Transaction) => {
    for (const id of [tx.sourceId, tx.linkedId]) {
      if (isImported(id) && !(await skip(id!))) return;
    }
    deleteTransaction(tx.id);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-sm font-semibold">
          Transactions <span className="text-xs font-normal text-muted-foreground">({matches.length})</span>
        </p>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              aria-label="Search transactions"
              placeholder="Search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={`${FIELD} pl-8 w-44`}
            />
          </div>
          <ThemedSelect
            aria-label="Filter by category"
            value={filter}
            onChange={setFilter}
            options={[{ value: ALL, label: "All categories" }, ...categoryOptions]}
            className="w-44"
          />
        </div>
      </div>
      <div className="space-y-1.5">
        {matches.slice(0, limit).map((tx) => {
          const cat = categories.find((c) => c.id === tx.categoryId);
          const isTransfer = tx.type === "transfer";
          const account = accountName(tx.accountId);
          const currency = txCurrency(tx);
          const other: Currency = currency === "USD" ? "CAD" : "USD";
          return (
            <div key={tx.id} className="glass-card p-3 flex items-center gap-3 group">
              <div className="w-2 h-2 rounded-full shrink-0" style={{ background: (cat ?? UNCATEGORISED).color }} />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{tx.name}</p>
                <p className="text-[11px] text-muted-foreground">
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
                <button aria-label={`View receipt for ${tx.name}`} onClick={() => setReceipt(tx.receiptPath ?? null)} className={ICON_BUTTON}>
                  <Paperclip className="w-3.5 h-3.5" />
                </button>
              )}
              <ItemNoteLink kind="transaction" itemId={tx.id} title={tx.name} />
              <button aria-label={`Edit ${tx.name}`} onClick={() => { setEditingTransaction(tx); setShowTransactionForm(true); }} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity text-muted-foreground hover:text-primary">
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button aria-label={`Delete ${tx.name}`} onClick={() => setDeleting(tx)} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity text-muted-foreground hover:text-destructive">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
      {matches.length > limit && (
        <button onClick={() => setShown({ key, count: limit + PAGE_SIZE })} className={`${GLASS_BUTTON} mx-auto`}>
          Show more
        </button>
      )}
      <ReceiptDialog path={receipt} onClose={() => setReceipt(null)} />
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
    </div>
  );
}

export default function FinancialsPage() {
  const [tab, setTab] = useState(savedTab);
  const [period, setPeriod] = useState<Period>("3m");
  const [view, setView] = useState<CurrencyView>("ALL");
  const pick = (next: VaultTab) => {
    setTab(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      return;
    }
  };
  return (
    <div className="space-y-4">
      <PillTabs
        label="Vault sections"
        value={tab}
        onChange={pick}
        items={[
          { id: "money", label: "Money" },
          { id: "wishlist", label: "Wishlist" },
        ]}
      />
      {tab === "money" ? (
        <MoneyView period={period} setPeriod={setPeriod} picked={view} setView={setView} />
      ) : (
        <Suspense fallback={<Skeleton aria-label="Loading the wishlist" className="h-40 w-full rounded-xl" />}>
          <WishlistView />
        </Suspense>
      )}
    </div>
  );
}

function MoneyView({ period, setPeriod, picked, setView }: { period: Period; setPeriod: (p: Period) => void; picked: CurrencyView; setView: (v: CurrencyView) => void }) {
  const { setShowTransactionForm } = appUi;
  const [dialog, setDialog] = useState<"rules" | "recurring" | "csv" | null>(null);
  const today = toLocalDateStr();
  const start = periodStart(period, today);
  const close = () => setDialog(null);
  const scan = useMailSync();
  const banks = useBankStatus().data?.banks.length ?? 0;
  const bankSync = useBankSync();
  const syncing = scan.isPending || bankSync.isPending;
  const sync = () => {
    scan.mutate();
    if (banks > 0) bankSync.mutate();
  };
  const hasUsd = useTransactions(anyUsd);
  const view = hasUsd ? picked : "ALL";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <ThemedSelect
            aria-label="Period"
            value={period}
            onChange={(v) => setPeriod(v as Period)}
            options={PERIODS.map((p) => ({ value: p.value, label: p.label }))}
            className="w-44"
          />
          {hasUsd && (
            <PillTabs<CurrencyView>
              radio
              className="flex-nowrap shrink-0"
              label="Currency"
              value={view}
              onChange={setView}
              items={[
                { id: "ALL", label: "All" },
                { id: "USD", label: "USD" },
                { id: "CAD", label: "CAD" },
              ]}
            />
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <CategoryManagerButton mode="financial" iconOnly />
          <IconButton icon={Wand2} label="Rules" onClick={() => setDialog("rules")} className={GLASS_ICON_BUTTON} />
          <IconButton icon={Repeat} label="Recurring" onClick={() => setDialog("recurring")} className={GLASS_ICON_BUTTON} />
          <IconButton icon={FileSpreadsheet} label="Import CSV" onClick={() => setDialog("csv")} className={GLASS_ICON_BUTTON} />
          <IconButton icon={RefreshCw} label="Sync" hint="Scan the past year of Gmail for card purchases, e-Transfers, withdrawals and PayPal payouts, and fetch your connected banks" spinning={syncing} disabled={syncing} onClick={sync} className={GLASS_ICON_BUTTON} />
          <GlassTip label="Quick Add" hint="Log a transaction by hand">
            <button onClick={() => setShowTransactionForm(true)} className={`${GLASS_BUTTON} [&>svg]:transition-transform [&>svg]:duration-150 motion-safe:active:scale-95 motion-safe:active:[&>svg]:scale-75 motion-safe:active:[&>svg]:-rotate-12`}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Quick Add
            </button>
          </GlassTip>
        </div>
      </div>
      <SummaryTiles start={start} view={view} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <CashFlowChart start={start} today={today} view={view} />
        <CategoryDonut start={start} view={view} />
      </div>
      <SavingsTrend start={start} view={view} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <BudgetsCard />
        <UpcomingCard onManage={() => setDialog("recurring")} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <AccountsCard />
        <GoalsCard />
      </div>
      <TransactionList start={start} period={period} view={view} />
      <RulesDialog open={dialog === "rules"} onClose={close} />
      <RecurringDialog open={dialog === "recurring"} onClose={close} />
      <CsvImportDialog open={dialog === "csv"} onClose={close} />
    </div>
  );
}
