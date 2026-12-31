import { useRef, useState } from "react";
import { Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { DialogTitle } from "@/components/ui/dialog";
import { DateField, ThemedSelect } from "@/components/ui/field-controls";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { NumberInput } from "@/components/ui/number-input";
import { useAppActions, useFinancialCategories, useTransactions, type Transaction } from "@/contexts/AppContext";
import { RelatedList } from "@/components/links/Related";
import { useChanged } from "@/hooks/useChanged";
import { useDraft } from "@/hooks/useDraft";
import { transactionItem } from "@/lib/itemSources";
import { useFinance, useFinanceActions } from "@/hooks/useFinance";
import { attachmentPath } from "@/lib/attachments";
import { categorise } from "@/lib/finance";
import { txCurrency, type Currency } from "@/lib/fx";
import { leaveWhen, useFormLeave, useOpened } from "@/lib/openItem";
import { isDesktop } from "@/lib/platform";
import { toLocalDateStr } from "@/lib/utils";
import { writeVaultBinary } from "@/lib/vaultNative";
import { learnedRule } from "./mailImport";
import { GLASS_BUTTON, ICON_BUTTON, useAccountOptions, useCategoryOptions } from "./shared";

type TxType = Transaction["type"];

export default function TransactionDrawer({ onClose, editingTransaction }: { onClose: () => void; editingTransaction?: Transaction | null }) {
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
  const { draft, saved: linkSent } = useDraft("transaction");
  const [form, setForm] = useState(() => ({
    name: editingTransaction?.name || draft?.name || "",
    amount: editingTransaction ? String(editingTransaction.amount) : draft?.amount || "",
    type: (editingTransaction?.type || "expense") as TxType,
    categoryId: editingTransaction ? editingTransaction.categoryId : (draft && categorise(draft.name, rules, transactions)) || financialCategories[0]?.id || "",
    date: editingTransaction?.date || draft?.date || today,
    accountId: editingTransaction ? editingTransaction.accountId || "" : accounts[0]?.id || "",
    toAccountId: editingTransaction?.toAccountId || "",
    receiptPath: editingTransaction?.receiptPath || "",
    currency: editingTransaction ? txCurrency(editingTransaction) : ((draft?.currency ?? "CAD") as Currency),
  }));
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
  const leave = leaveWhen(dirty, onClose);
  const item = editingTransaction ? transactionItem(editingTransaction) : null;
  useOpened(item, leave);
  useFormLeave("transaction", leave);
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
    const id = editingTransaction?.id ?? crypto.randomUUID();
    const saved = await (editingTransaction ? updateTransaction(id, payload) : addTransaction({ id, ...payload }));
    saving.current = saved;
    if (!saved) return;
    if (!editingTransaction) linkSent({ id, title: payload.name });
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
        {item && <RelatedList item={item} leave={leave} />}
        <button onClick={submit} disabled={!valid} className="w-full bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg py-2.5 text-sm font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none">
          {editingTransaction ? "Save Changes" : "Add Transaction"}
        </button>
    </ModalDialog>
  );
}
