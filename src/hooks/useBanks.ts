import { useCallback, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAppActions, useFinancialCategories } from "@/contexts/AppContext";
import { FINANCE_QUERY_KEY } from "@/hooks/useFinance";
import { useUsdCad } from "@/lib/fx";
import { disconnectBank, fetchBankStatus, finishBankLink, pullBanks, startBankLink } from "@/lib/plaid";
import { isDesktop, openExternal } from "@/lib/platform";
import { importBank, releaseBank } from "@/modules/financials/bankImport";

const STATUS_KEY = ["plaid", "status"] as const;
const LINK_POLL_MS = 3_000;
const LINK_WAIT_MS = 30 * 60_000;
const HISTORY_POLL_MS = 10_000;
const HISTORY_TRIES = 18;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export const useBankStatus = () => useQuery({ queryKey: STATUS_KEY, queryFn: fetchBankStatus, staleTime: 5 * 60_000 });

function useImportBanks() {
  const queryClient = useQueryClient();
  const { reloadData } = useAppActions();
  const categories = useFinancialCategories();
  const cadPerUsd = useUsdCad();
  const context = useRef({ categories, cadPerUsd, reloadData });
  context.current = { categories, cadPerUsd, reloadData };

  return useCallback(async () => {
    const { banks } = await pullBanks();
    const liveItems = new Set(banks.map((b) => b.id));
    const errors: string[] = [];
    let added = 0;
    for (const bank of banks) {
      if (bank.error) {
        errors.push(`${bank.institution}: ${bank.error}`);
        continue;
      }
      try {
        added += await importBank(bank, { ...context.current, liveItems });
      } catch (err) {
        errors.push(`${bank.institution}: ${messageOf(err)}`);
      }
    }
    if (banks.length > 0) context.current.reloadData();
    await Promise.all([queryClient.invalidateQueries({ queryKey: STATUS_KEY }), queryClient.invalidateQueries({ queryKey: FINANCE_QUERY_KEY })]);
    return { added, errors, ready: banks.every((b) => b.error || b.ready) };
  }, [queryClient]);
}

const addedText = (n: number) => `${n} transaction${n === 1 ? "" : "s"} added from your bank`;

export function useBankSync() {
  const run = useImportBanks();
  return useMutation({
    mutationFn: run,
    onSuccess: ({ added, errors }) => {
      if (added > 0) toast.success(addedText(added));
      if (errors.length > 0) toast.error("Bank sync had a problem", { description: errors[0] });
      else if (added === 0) toast("Your banks are up to date");
    },
    onError: (err) => toast.error("Bank sync failed", { description: err.message }),
  });
}

const AUTO_SYNC_MS = 6 * 60 * 60_000;

export function useBankAutoSync(enabled: boolean) {
  const run = useImportBanks();
  const status = useBankStatus();
  useQuery({
    queryKey: ["plaid", "auto"],
    queryFn: async () => {
      const { added, errors } = await run();
      if (added > 0) toast.success(addedText(added));
      if (errors.length > 0) console.warn("[luna] Bank sync:", errors.join("; "));
      return Date.now();
    },
    enabled: enabled && (status.data?.banks.length ?? 0) > 0,
    staleTime: AUTO_SYNC_MS,
    refetchInterval: AUTO_SYNC_MS,
    retry: false,
  });
}

let linking = 0;

export function useConnectBank() {
  const run = useImportBanks();
  const queryClient = useQueryClient();

  const finish = async (linkToken: string, itemId?: string) => {
    const turn = ++linking;
    const until = Date.now() + LINK_WAIT_MS;
    let state = "waiting";
    while (state === "waiting" && Date.now() < until) {
      await pause(LINK_POLL_MS);
      if (turn !== linking) return;
      state = (await finishBankLink(linkToken, itemId).catch(() => ({ state: "waiting" }))).state;
    }
    if (state !== "connected") return;
    await queryClient.invalidateQueries({ queryKey: STATUS_KEY });
    toast.success("Bank connected", { description: "Transactions are being fetched. A full year can take a few minutes." });
    let added = 0;
    for (let i = 0; i < HISTORY_TRIES; i++) {
      const result = await run();
      added += result.added;
      if (result.ready || result.errors.length > 0) break;
      await pause(HISTORY_POLL_MS);
    }
    if (added > 0) toast.success(addedText(added));
  };

  return useMutation<void, Error, string | undefined>({
    mutationFn: async (itemId) => {
      const { url, linkToken } = await startBankLink(itemId);
      if (isDesktop()) await openExternal(url);
      else window.open(url, "_blank", "noopener");
      finish(linkToken, itemId).catch((err) => toast.error("Bank sync failed", { description: messageOf(err) }));
    },
    onSuccess: () => toast("Finish signing in to your bank in your browser"),
    onError: (err) => toast.error("Could not start the bank sign-in", { description: err.message }),
  });
}

export function useDisconnectBank() {
  const queryClient = useQueryClient();
  const { reloadData } = useAppActions();
  return useMutation({
    mutationFn: async (itemId: string) => {
      await releaseBank(itemId);
      return disconnectBank(itemId);
    },
    onSuccess: ({ revoked }) =>
      revoked
        ? toast.success("Bank disconnected", { description: "Its transactions stay in The Vault." })
        : toast.warning("Bank removed from this device", { description: "Its access could not be revoked. Remove Luna at my.plaid.com." }),
    onError: (err) => toast.error("Could not disconnect the bank", { description: err.message }),
    onSettled: () => {
      reloadData();
      return queryClient.invalidateQueries({ queryKey: STATUS_KEY });
    },
  });
}
