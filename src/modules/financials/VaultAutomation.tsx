import { useEffect, useRef } from "react";
import { toast } from "@/lib/app/toast";
import { useAppActions, useAppLoading, useFinancialCategories, useTransactions } from "@/contexts/AppContext";
import { useNow } from "@/hooks/useOrbitReview";
import { useBankAutoSync } from "@/hooks/useBanks";
import { useFinanceActions, useFinanceQuery } from "@/hooks/useFinance";
import { budgetAlerts, budgetLines, cardAlerts, dueOccurrences, recurringSourceId } from "@/lib/finance/finance";
import { billAlerts, mailPurchases, mailTransfers, upcomingBills } from "@/lib/mail/mailPurchases";
import { inBase, useUsdCad } from "@/lib/finance/fx";
import { deliver } from "@/lib/app/notifications";
import { isQuiet, useNotifySettings } from "@/lib/settings/notifySettings";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { plural } from "@/lib/values";
import { importMailTransactions, inDatabase } from "./mailImport";
import { useKnownSources, useMailItems, useMailTransfers } from "./shared";

export default function VaultAutomation() {
  const now = useNow();
  const loading = useAppLoading();
  const transactions = useTransactions();
  const categories = useFinancialCategories();
  const rate = useUsdCad();
  const { addTransaction, updateTransaction } = useAppActions();
  const finance = useFinanceQuery().data;
  const { save } = useFinanceActions();
  const items = useMailItems();
  const transfers = useMailTransfers();
  const known = useKnownSources();
  const settings = useNotifySettings();
  const logging = useRef(false);
  const importing = useRef(false);
  useBankAutoSync(!loading);

  useEffect(() => {
    if (loading || !finance || logging.current) return;
    const today = toLocalDateStr();
    const due = finance.recurring.filter((r) => r.nextDate <= today);
    if (due.length === 0) return;
    logging.current = true;
    (async () => {
      let added = 0;
      for (const r of due) {
        const { dates, nextDate } = dueOccurrences(r, today);
        for (const date of dates) {
          const sourceId = recurringSourceId(r.id, date);
          if (known.has(sourceId) || (await inDatabase(sourceId))) continue;
          if (!(await addTransaction({ name: r.name, amount: r.amount, type: r.type, categoryId: r.categoryId ?? "", date, accountId: r.accountId, sourceId }))) return;
          added++;
        }
        await save("recurring", { id: r.id, nextDate });
      }
      if (added > 0) toast.success(`${plural(added, "recurring transaction")} logged`);
    })()
      .catch((err) => console.warn("[luna] Recurring transactions failed:", err))
      .finally(() => {
        logging.current = false;
      });
  }, [loading, finance, known, addTransaction, save]);

  useEffect(() => {
    if (loading || !finance || !items || importing.current) return;
    const incoming = transfers ?? [];
    if (mailPurchases(items, known).length + mailTransfers(incoming, known).length === 0) return;
    importing.current = true;
    importMailTransactions({ items, transfers: incoming, known, rules: finance.rules, history: transactions, categories, addTransaction, updateTransaction })
      .then((names) => {
        if (names.length === 0) return;
        const shown = names.slice(0, 3).join(", ");
        toast.success(`${plural(names.length, "transaction")} added from mail`, { description: names.length > 3 ? `${shown} and ${names.length - 3} more` : shown });
      })
      .catch((err) => console.warn("[luna] Mail transactions failed:", err))
      .finally(() => {
        importing.current = false;
      });
  }, [loading, finance, items, transfers, known, transactions, categories, addTransaction, updateTransaction]);

  useEffect(() => {
    if (isQuiet(settings, now)) return;
    const today = toLocalDateStr(now);
    if (settings.budgetAlerts && !loading) {
      const month = today.slice(0, 7);
      deliver(budgetAlerts(budgetLines(inBase(transactions, rate), categories, month), month));
    }
    if (settings.billReminders && items && finance && !loading) deliver(billAlerts(upcomingBills(items, known), today, addDays(today, 1)));
    const cards = settings.billReminders && finance && !loading ? cardAlerts(finance.accounts, today) : [];
    if (cards.length > 0) deliver(cards);
  }, [now, settings, loading, finance, transactions, categories, items, known, rate]);

  return null;
}
