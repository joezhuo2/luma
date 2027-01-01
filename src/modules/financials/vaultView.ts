import { createContext, useContext, useEffect, useState } from "react";
import { useCard } from "@/components/cards/card";
import { useTransactions, type Transaction } from "@/contexts/AppContext";
import type { CardValues } from "@/lib/cards/cardLayout";
import { periodStart, type Period } from "@/lib/finance/finance";
import { txCurrency, type CurrencyView } from "@/lib/finance/fx";
import { toLocalDateStr } from "@/lib/utils";
import { vaultTab, type VaultTab } from "./vaultTab";

interface VaultPage {
  period: Period;
  currency: CurrencyView;
  kept: Map<string, unknown>;
  manageRecurring: () => void;
}

export const VaultContext = createContext<VaultPage | null>(null);

export const anyUsd = (txs: Transaction[]) => txs.some((t) => txCurrency(t) === "USD");

const own = <T extends string>(value: unknown, page: T | undefined, fallback: T): T => (typeof value === "string" && value !== "page" ? (value as T) : (page ?? fallback));

export function useVault(settings: CardValues) {
  const page = useContext(VaultContext);
  const today = toLocalDateStr();
  const period = own<Period>(settings.period, page?.period, "3m");
  const currency = own<CurrencyView>(settings.currency, page?.currency, "ALL");
  const view = useTransactions(anyUsd) ? currency : "ALL";
  return { today, period, start: periodStart(period, today), view };
}

export function useKept<T>(key: string, initial: T) {
  const kept = useContext(VaultContext)?.kept;
  const [value, setValue] = useState<T>(() => (kept?.has(key) ? (kept.get(key) as T) : initial));
  useEffect(() => void kept?.set(key, value), [kept, key, value]);
  return [value, setValue] as const;
}

export function useOpenVault(tab: VaultTab) {
  const { onOpen } = useCard();
  return (
    onOpen &&
    (() => {
      vaultTab.set(tab);
      onOpen();
    })
  );
}
