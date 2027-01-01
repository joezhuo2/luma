import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { db } from "@/lib/data/localDb";
import { useAppLoading, useFinancialCategories, useTaskCategories, useTasks } from "@/contexts/AppContext";
import { useBaseTransactions } from "@/lib/finance/fx";
import { budgetLines } from "@/lib/finance/finance";
import { useHabitsData } from "@/hooks/useHabits";
import { useVaultNotes } from "@/hooks/useVault";
import { useCalendarEvents, useCalendarStatus } from "@/hooks/useGoogleCalendar";
import {
  ORBIT_QUERY_KEY,
  REVIEW_KINDS,
  buildReview,
  dataStart,
  latestReadyPeriod,
  periodContaining,
  periodStats,
  shiftPeriod,
  type CompletionRecord,
  type FocusRecord,
  type ReviewData,
  type ReviewKind,
  type ReviewPeriod,
} from "@/lib/orbit/orbitReview";
import { useOrbitStore } from "@/lib/orbit/orbitStore";
import { addDays, toLocalDateStr } from "@/lib/utils";

/** Matches CalendarPage's key, so the review reads the calendar picked there. */
const CALENDAR_STORAGE_KEY = "luna-google-calendar";

function calendarId(): string {
  try {
    return localStorage.getItem(CALENDAR_STORAGE_KEY) ?? "all";
  } catch {
    return "all";
  }
}

/** Local midnight at the start of `day`, as an ISO instant. */
const startOfDay = (day: string) => new Date(`${day}T00:00:00`).toISOString();

/** Postgres "relation does not exist", or PostgREST's "table not in schema cache". */
function isMissingTable(error: { code?: string; message?: string }): boolean {
  return error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message ?? "");
}

export class OrbitHistoryError extends Error {
  constructor(
    message: string,
    readonly missingTables: boolean,
  ) {
    super(message);
    this.name = "OrbitHistoryError";
  }
}

interface History {
  completions: CompletionRecord[];
  focus: FocusRecord[];
}

/** Postgres "column does not exist", or PostgREST's version of it. */
function isMissingColumn(error: { code?: string; message?: string }): boolean {
  return error.code === "42703" || error.code === "PGRST204" || /column .* does not exist/i.test(error.message ?? "");
}

/** Focus runs with their linked task; without 0008's task_title, by id only. */
async function fetchFocus(min: string, max: string) {
  const query = (columns: string) =>
    db.from("focus_sessions").select(columns).gte("ended_at", min).lt("ended_at", max).order("ended_at").limit(10_000);
  const result = await query("ended_at, seconds, task_id, task_title");
  if (!result.error || !isMissingColumn(result.error)) return result;
  return await query("ended_at, seconds, task_id");
}

/** Completions and focus runs from `from` through `to` (local days, inclusive). */
async function fetchHistory(from: string, to: string): Promise<History> {
  const min = startOfDay(from);
  const max = startOfDay(addDays(to, 1));
  const [completions, focus] = await Promise.all([
    db
      .from("task_completions")
      .select("title, completed_at, task_id, category_id")
      .gte("completed_at", min)
      .lt("completed_at", max)
      .order("completed_at")
      .limit(10_000),
    fetchFocus(min, max),
  ]);
  const error = completions.error ?? focus.error;
  if (error) throw new OrbitHistoryError(error.message, isMissingTable(error));
  return {
    completions: (completions.data ?? []).map((r) => ({
      title: r.title as string,
      completedAt: r.completed_at as string,
      taskId: (r.task_id as string | null) ?? null,
      categoryId: (r.category_id as string | null) ?? null,
    })),
    focus: ((focus.data ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
      endedAt: r.ended_at as string,
      seconds: Number(r.seconds),
      taskId: (r.task_id as string | null) ?? null,
      taskTitle: (r.task_title as string | null | undefined) ?? null,
    })),
  };
}

/** Completions and focus runs of a range of days, shared by the reviews, the day draft and the habits that tick themselves. */
export const historyQuery = (from: string, to: string) => ({
  queryKey: [...ORBIT_QUERY_KEY, "history", from, to],
  queryFn: () => fetchHistory(from, to),
  staleTime: 60 * 1000,
  retry: (count: number, error: Error) => !(error instanceof OrbitHistoryError && error.missingTables) && count < 2,
});

function useHistory(from: string, to: string, enabled = true) {
  return useQuery<History, Error>({ ...historyQuery(from, to), enabled });
}

/** Every note in the vault, for counting new ones. Fails quietly when no vault is set up. */
function useAllNotes() {
  return useVaultNotes({ limit: 1_000_000 });
}

/** The current time, refreshed every minute, so ready times pass on their own. */
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

const firstLoad = (query: { isLoading: boolean; errorUpdateCount: number }) => query.isLoading && query.errorUpdateCount === 0;

export interface OrbitReviewResult {
  review: ReturnType<typeof buildReview> | null;
  loading: boolean;
  /** The history query failed; `missingTables` means 0003_orbit_review.sql is not applied. */
  historyError: OrbitHistoryError | Error | null;
  vaultUnavailable: boolean;
  calendarConnected: boolean;
}

/**
 * Everything a review of `period` needs, assembled. While `enabled` is false
 * its history and calendar are not fetched, and the review stays null.
 */
export function useOrbitReview(period: ReviewPeriod, enabled = true): OrbitReviewResult {
  const tasks = useTasks();
  const transactions = useBaseTransactions();
  const categories = useTaskCategories();
  const financialCategories = useFinancialCategories();
  const appLoading = useAppLoading();
  const history = useHistory(dataStart(period), period.end, enabled);
  const notes = useAllNotes();
  // Without the habit tables the review leaves habits out.
  const habits = useHabitsData();
  const status = useCalendarStatus();
  const connected = status.data?.connected === true;

  const next = shiftPeriod(period, 1);
  const range = useMemo(
    () => ({ calendarId: calendarId(), timeMin: startOfDay(next.start), timeMax: startOfDay(addDays(next.end, 1)) }),
    [next.start, next.end],
  );
  const events = useCalendarEvents(range, connected && enabled);

  const review = useMemo(() => {
    // Without the history tables the rest of the review still works.
    if (!history.data && !history.error) return null;
    const data: ReviewData = {
      completions: history.data?.completions ?? [],
      focus: history.data?.focus ?? [],
      tasks,
      transactions,
      notes: (notes.data?.notes ?? []).map((n) => ({ title: n.title, path: n.path, created: n.created ?? null })),
      events: events.data?.events ?? [],
      habits: habits.data?.habits ?? [],
      habitChecks: habits.data?.checks ?? [],
      today: toLocalDateStr(),
      categories,
      budgets: period.kind === "monthly" ? budgetLines(transactions, financialCategories, period.start.slice(0, 7)) : undefined,
    };
    return buildReview(period, data);
    // A period is a value: its key names it, so a fresh object with the same
    // key must not rebuild the review.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history.data, history.error, tasks, transactions, categories, financialCategories, notes.data, events.data, habits.data, period.kind, period.key]);

  return {
    review,
    loading:
      enabled &&
      (appLoading ||
        firstLoad(history) ||
        firstLoad(notes) ||
        firstLoad(habits) ||
        firstLoad(status) ||
        (connected && firstLoad(events))),
    historyError: history.error ?? null,
    vaultUnavailable: notes.isError,
    calendarConnected: connected,
  };
}

/** Which reviews are ready and not yet opened, for the nav dot and Home chip. */
export function useOrbitReady(now: Date = new Date()): { unseen: ReviewKind[] } {
  const { seen } = useOrbitStore();
  return { unseen: REVIEW_KINDS.filter((kind) => seen[kind] !== latestReadyPeriod(kind, now).key) };
}

/** This week so far, for the Home card's one-line teaser. */
export function useOrbitTeaser(now: Date) {
  const tasks = useTasks();
  const transactions = useBaseTransactions();
  const week = periodContaining("weekly", toLocalDateStr(now));
  const history = useHistory(week.start, week.end);
  if (!history.data && !history.error) return null;
  const { completions = [], focus = [] } = history.data ?? {};
  return periodStats(week, { completions, focus, tasks, transactions, notes: [], events: [] });
}
