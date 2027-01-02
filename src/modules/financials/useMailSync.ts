import { useMutation } from "@tanstack/react-query";
import { toast } from "@/lib/app/toast";
import { useAppActions, useFinancialCategories, useTransactions } from "@/contexts/AppContext";
import { useFinance } from "@/hooks/useFinance";
import { scanMailTransactions } from "@/lib/mail/mail";
import { plural } from "@/lib/values";
import { importMailTransactions } from "./mailImport";
import { useKnownSources } from "./shared";

export function useMailSync() {
  const { addTransaction, updateTransaction } = useAppActions();
  const history = useTransactions();
  const categories = useFinancialCategories();
  const known = useKnownSources();
  const { rules } = useFinance();
  return useMutation({
    mutationFn: async () => {
      const scan = await scanMailTransactions();
      const names = await importMailTransactions({ items: scan.items, transfers: scan.transfers, known, rules, history, categories, addTransaction, updateTransaction });
      return { names, errors: scan.errors };
    },
    onSuccess: ({ names, errors }) => {
      if (names.length > 0) toast.success(`${plural(names.length, "transaction")} added from mail`);
      else if (errors.length > 0) toast.error(errors[0].message);
      else toast("No new transactions found");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Mail sync failed"),
  });
}
