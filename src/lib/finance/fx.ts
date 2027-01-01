import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTransactions, type Transaction } from "@/contexts/AppContext";
import { taskbarApi } from "@/modules/taskbar/api";
import { isDesktop } from "@/lib/native/platform";
import { usdPerCad } from "@/lib/trades/tradeLedger";

export type Currency = "USD" | "CAD";
export type CurrencyView = "ALL" | Currency;

export const FALLBACK_CAD_PER_USD = 1 / usdPerCad([]);

export const txCurrency = (t: Pick<Transaction, "currency">): Currency => t.currency ?? "CAD";

export function useUsdCad(): number {
  const { data } = useQuery({
    queryKey: ["fx", "USDCAD=X"],
    queryFn: async () => (await taskbarApi.quote("USDCAD=X", "1d")).price,
    enabled: isDesktop(),
    retry: false,
    staleTime: 6 * 60 * 60_000,
  });
  return data && data > 0 ? data : FALLBACK_CAD_PER_USD;
}

export const convert = (amount: number, from: Currency, to: Currency, cadPerUsd: number) =>
  from === to ? amount : from === "USD" ? amount * cadPerUsd : amount / cadPerUsd;

export function inView(transactions: Transaction[], view: CurrencyView, cadPerUsd: number): Transaction[] {
  const target: Currency = view === "USD" ? "USD" : "CAD";
  return transactions
    .filter((t) => view === "ALL" || txCurrency(t) === view)
    .map((t) => (txCurrency(t) === target ? t : { ...t, amount: convert(t.amount, txCurrency(t), target, cadPerUsd) }));
}

export const inBase = (transactions: Transaction[], cadPerUsd: number) => inView(transactions, "ALL", cadPerUsd);

export function useBaseTransactions(): Transaction[] {
  const rate = useUsdCad();
  return useTransactions(useCallback((txs: Transaction[]) => inBase(txs, rate), [rate]));
}
