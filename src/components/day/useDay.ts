import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAppLoading, useTasks, useTransactions } from "@/contexts/AppContext";
import { useFinanceQuery } from "@/hooks/useFinance";
import { useHabitsData } from "@/hooks/useHabits";
import { mergeEvents, useCachedCalendar, useCachedDigest, useVaultItems } from "@/hooks/useItems";
import { useToday } from "@/hooks/useToday";
import { useTrades } from "@/hooks/useTrades";
import { clockOf, dayRows, DAY_SECTIONS, msToNextChange, NO_DAY, SECTION_PAGE, type DayInput, type DayRow, type DaySection, type FocusRun } from "@/lib/calendar/dayTimeline";
import { useInstalledModules } from "@/lib/settings/installedModules";
import { db } from "@/lib/data/localDb";
import { mailWasConnected } from "@/lib/mail/mail";
import { ORBIT_QUERY_KEY } from "@/lib/orbit/orbitReview";
import { usesSidecar } from "@/lib/native/platform";
import { subscriptions } from "@/lib/mail/subscriptions";
import { needs } from "@/modules/jobs/model";

async function focusOn(day: string): Promise<FocusRun[]> {
  const since = new Date(`${day}T00:00:00`).toISOString();
  const { data, error } = await db.from("focus_sessions").select("id, ended_at, seconds, task_id, task_title").gte("ended_at", since).limit(1000);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({ id: String(r.id ?? r.ended_at), endedAt: String(r.ended_at), seconds: Number(r.seconds), taskId: r.task_id ?? null, taskTitle: r.task_title ?? null }));
}

export function useClock(rows: readonly DayRow[]): string {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let timer: number | undefined;
    const update = () => setTurn((n) => n + 1);
    const wait = () => {
      window.clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      const ms = msToNextChange(rows, new Date());
      if (ms !== null) timer = window.setTimeout(update, ms);
    };
    const onVisible = () => document.visibilityState === "visible" ? update() : window.clearTimeout(timer);
    wait();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [rows, turn]);
  return clockOf(new Date());
}

export function useDay(shown: readonly DaySection[]) {
  const { uninstalled } = useInstalledModules();
  const key = shown.join();
  const sections = useMemo(() => DAY_SECTIONS.filter((s) => key.split(",").includes(s) && !uninstalled.includes(SECTION_PAGE[s])), [key, uninstalled]);
  const has = (s: DaySection) => sections.includes(s);
  const today = useToday();

  const tasks = useTasks();
  const transactions = useTransactions();
  const appLoading = useAppLoading();
  const ranges = useCachedCalendar();
  const finance = useFinanceQuery(has("bills"));
  const digest = useCachedDigest();
  const trades = useTrades(has("trades") && (!usesSidecar() || mailWasConnected()));
  const { found: vault, failed: vaultFailed } = useVaultItems(has("posts") || has("jobs"));
  const habits = useHabitsData(has("habits"));
  const focus = useQuery({ queryKey: [...ORBIT_QUERY_KEY, "focus-day", today], queryFn: () => focusOn(today), staleTime: 5 * 60_000, enabled: has("focus") });

  const input = useMemo<DayInput>(
    () => ({
      ...NO_DAY,
      events: mergeEvents(ranges),
      tasks,
      transactions,
      recurring: finance.data?.recurring ?? [],
      accounts: finance.data?.accounts ?? [],
      mail: digest?.items ?? [],
      subscriptions: digest ? subscriptions(digest.subscriptions, digest.items, today) : [],
      trades: trades.data?.events ?? [],
      posts: vault?.queued ?? [],
      jobs: vault?.jobList ?? [],
      needs: vault ? needs(vault.jobList, new Date()) : [],
      habits: habits.data?.habits ?? [],
      checks: habits.data?.checks ?? [],
      focus: focus.data ?? [],
    }),
    [ranges, tasks, transactions, finance.data, digest, trades.data, vault, habits.data, focus.data, today],
  );
  const rows = useMemo(() => dayRows(today, input, sections), [today, input, sections]);
  const failed = sections.filter(
    (s) => (s === "bills" && finance.isError) || (s === "trades" && trades.isError) || ((s === "posts" || s === "jobs") && vaultFailed) || (s === "habits" && habits.isError) || (s === "focus" && focus.isError),
  );
  return { rows, loading: appLoading, failed };
}
