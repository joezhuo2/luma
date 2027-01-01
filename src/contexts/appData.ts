import { useQuery, type QueryClient } from "@tanstack/react-query";
import type { RepeatRule } from "@/lib/utils";
import type { ChecklistItem } from "@/lib/tasks/subtasks";

export type Priority = "low" | "medium" | "high" | "urgent";
export type TaskCategory = {
  id: string;
  name: string;
  color: string;
};

export type Task = {
  id: string;
  name: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  priority: Priority;
  categoryId: string;
  completed: boolean;
  repeat?: RepeatRule;
  /** Expected effort in minutes (1–1440), or undefined for no estimate. */
  estimateMinutes?: number;
  /** Free-text notes, or undefined for none. */
  notes?: string;
  /** The task's checklist, or undefined for none. */
  checklist?: ChecklistItem[];
  /** Vault-relative path of the Obsidian note linked to this task, or undefined for none. */
  notePath?: string;
  /** The task this one is nested under (one level deep), or undefined at the top level. */
  parentId?: string;
  /** Hidden until the start of this day ("YYYY-MM-DD"), or undefined. See src/lib/tasks/snooze.ts. */
  snoozedUntil?: string;
  /** Hidden with no date, until unsnoozed by hand. */
  someday?: boolean;
  /** When the task was added (ISO). Read-only: set by the database. */
  createdAt?: string;
};

export type Transaction = {
  id: string;
  name: string;
  amount: number;
  type: "income" | "expense" | "transfer";
  categoryId: string;
  date: string;
  accountId?: string | null;
  toAccountId?: string | null;
  sourceId?: string | null;
  receiptPath?: string | null;
  linkedId?: string | null;
  currency?: "USD" | "CAD" | null;
};

export type FinancialCategory = {
  id: string;
  name: string;
  color: string;
  budget?: number | null;
};

export const defaultTaskCategories: TaskCategory[] = [
  { id: "work", name: "Work", color: "hsl(239 84% 67%)" },
  { id: "personal", name: "Personal", color: "hsl(160 84% 39%)" },
  { id: "health", name: "Health", color: "hsl(340 82% 52%)" },
  { id: "learning", name: "Learning", color: "hsl(45 93% 47%)" },
];

export const defaultFinancialCategories: FinancialCategory[] = [
  { id: "salary", name: "Salary", color: "hsl(160 84% 39%)" },
  { id: "food", name: "Food & Dining", color: "hsl(25 95% 53%)" },
  { id: "transport", name: "Transport", color: "hsl(239 84% 67%)" },
  { id: "entertainment", name: "Entertainment", color: "hsl(340 82% 52%)" },
  { id: "utilities", name: "Utilities", color: "hsl(45 93% 47%)" },
  { id: "coffee", name: "Coffee", color: "hsl(30 60% 40%)" },
];

// ── data lives in the React Query cache ──
//
// Nothing fetches these keys through React Query: AppProvider loads them and
// every write updates them with setQueryData. Views read them with useQuery
// and `select`, so a view re-renders only when the slice it selects changes
// (structural sharing keeps an unchanged slice's reference), not on every
// edit anywhere in the list.

export const APP_DATA_KEYS = {
  tasks: ["app", "tasks"],
  transactions: ["app", "transactions"],
  taskCategories: ["app", "taskCategories"],
  financialCategories: ["app", "financialCategories"],
  loading: ["app", "loading"],
  loadError: ["app", "loadError"],
} as const;

export const EMPTY_TASKS: Task[] = [];
const EMPTY_TRANSACTIONS: Transaction[] = [];

function useAppData<T, S = T>(key: readonly string[], initial: T, select?: (data: T) => S): S {
  const { data } = useQuery<T, Error, S>({
    queryKey: key,
    enabled: false,
    initialData: initial,
    select,
  });
  return data as S;
}

/** All tasks, or the slice `select` returns. Keep `select` cheap or memoise it. */
export function useTasks(): Task[];
export function useTasks<S>(select: (tasks: Task[]) => S): S;
export function useTasks<S>(select?: (tasks: Task[]) => S) {
  return useAppData(APP_DATA_KEYS.tasks, EMPTY_TASKS, select);
}

/** All transactions (newest first), or the slice `select` returns. */
export function useTransactions(): Transaction[];
export function useTransactions<S>(select: (transactions: Transaction[]) => S): S;
export function useTransactions<S>(select?: (transactions: Transaction[]) => S) {
  return useAppData(APP_DATA_KEYS.transactions, EMPTY_TRANSACTIONS, select);
}

export function useTaskCategories(): TaskCategory[] {
  return useAppData(APP_DATA_KEYS.taskCategories, defaultTaskCategories);
}

export function useFinancialCategories(): FinancialCategory[] {
  return useAppData(APP_DATA_KEYS.financialCategories, defaultFinancialCategories);
}

/** True until the first page of tasks and transactions and the categories are in. */
export function useAppLoading(): boolean {
  return useAppData(APP_DATA_KEYS.loading, true);
}

/** True when the last load of tasks or categories failed; cleared by a successful reload. */
export function useLoadError(): boolean {
  return useAppData(APP_DATA_KEYS.loadError, false);
}

/**
 * Holds every app key while AppProvider is mounted. The keys have no queryFn,
 * so the cache must never drop them: a moment with no view reading tasks (or
 * performance mode's one-minute gcTime) would otherwise empty the list.
 * Tracks no result fields, so it never re-renders the provider.
 */
export function useKeepAppData() {
  const keep = { enabled: false, notifyOnChangeProps: [] };
  useQuery({ queryKey: APP_DATA_KEYS.tasks, initialData: EMPTY_TASKS, ...keep });
  useQuery({ queryKey: APP_DATA_KEYS.transactions, initialData: EMPTY_TRANSACTIONS, ...keep });
  useQuery({ queryKey: APP_DATA_KEYS.taskCategories, initialData: defaultTaskCategories, ...keep });
  useQuery({ queryKey: APP_DATA_KEYS.financialCategories, initialData: defaultFinancialCategories, ...keep });
  useQuery({ queryKey: APP_DATA_KEYS.loading, initialData: true, ...keep });
  useQuery({ queryKey: APP_DATA_KEYS.loadError, initialData: false, ...keep });
}

/** setState-style writers over the cache keys. */
export function cacheSetters(client: QueryClient) {
  const setter =
    <T,>(key: readonly string[], empty: T) =>
    (next: T | ((prev: T) => T)) =>
      client.setQueryData<T>(key, (prev) =>
        typeof next === "function" ? (next as (prev: T) => T)(prev ?? empty) : next,
      );
  return {
    setTasks: setter<Task[]>(APP_DATA_KEYS.tasks, EMPTY_TASKS),
    setTransactions: setter<Transaction[]>(APP_DATA_KEYS.transactions, EMPTY_TRANSACTIONS),
    setTaskCategories: setter<TaskCategory[]>(APP_DATA_KEYS.taskCategories, defaultTaskCategories),
    setFinancialCategories: setter<FinancialCategory[]>(
      APP_DATA_KEYS.financialCategories,
      defaultFinancialCategories,
    ),
    setLoading: setter<boolean>(APP_DATA_KEYS.loading, true),
    setLoadError: setter<boolean>(APP_DATA_KEYS.loadError, false),
  };
}
