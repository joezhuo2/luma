import React, { createContext, useContext, useCallback, useMemo, useEffect, useRef, useState } from "react";
import { hashKey, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { db } from "@/lib/data/localDb";
import { pomodoro } from "@/lib/tasks/pomodoro";
import { ORBIT_QUERY_KEY } from "@/lib/orbit/orbitReview";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { cleanRepeat, completionUpdates, normalizeRepeat, toLocalDateStr, type RepeatRule } from "@/lib/utils";
import {
  seedDefaultCategories,
  shouldSeedCategories,
  type CategoryClient,
  type CategoryTable,
} from "@/lib/tasks/seedCategories";
import { ascNullsLast, loadInPages, mergePage } from "@/lib/data/pagedLoad";
import { appUi } from "@/lib/app/appUi";
import { appActivity } from "@/lib/app/appActivity";
import { setRecentsOwner } from "@/lib/items/recents";
import { clampEstimate } from "@/lib/tasks/capacity";
import { cleanChecklist, cleanNotePath, cleanNotes, tickAll, untickAll, type ChecklistItem } from "@/lib/tasks/subtasks";
import { cleanSnoozeDate, clearedSnooze } from "@/lib/tasks/snooze";
import { reconcileFocusTask } from "@/lib/tasks/focusTask";
import { restorePatch, undoToast } from "@/lib/app/undo";
import {
  isRetryable,
  offlineQueue,
  overlayRows,
  pendingInserts,
  type QueuedWrite,
  type QueueTable,
  type WriteResult,
} from "@/lib/data/offlineQueue";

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

/** One task and the fields to change on it. */
export type TaskChange = { id: string; updates: Partial<Task> };

/**
 * Every write the app makes to tasks, transactions and categories. Each one is
 * a stable callback, so the context value never changes after mount and
 * reading it never re-renders a component.
 */
export type AppActions = {
  addTask: (task: Omit<Task, "id">) => Promise<string | null>;
  updateTask: (id: string, updates: Partial<Task>) => Promise<boolean>;
  deleteTask: (id: string | string[]) => void;
  /** Marks a task done today, or moves an "after completion" repeat to its next date. */
  completeTask: (task: Task | Task[]) => void;
  /**
   * Applies date, snooze or column changes to one or more tasks with a single
   * Undo toast that puts every changed field back.
   */
  rescheduleTasks: (changes: TaskChange[], title: string, description?: string) => Promise<boolean>;
  addTransaction: (tx: Omit<Transaction, "id"> & { id?: string }) => Promise<boolean>;
  updateTransaction: (id: string, updates: Partial<Transaction>) => Promise<boolean>;
  deleteTransaction: (id: string) => void;
  addTaskCategory: (cat: Omit<TaskCategory, "id">) => Promise<string | null>;
  deleteTaskCategory: (id: string) => void;
  addFinancialCategory: (cat: Omit<FinancialCategory, "id">) => void;
  updateFinancialCategory: (id: string, updates: Partial<Omit<FinancialCategory, "id">>) => void;
  deleteFinancialCategory: (id: string) => void;
  /** Loads tasks, transactions and categories again, keeping what is already on screen. */
  reloadData: () => void;
};

const defaultTaskCategories: TaskCategory[] = [
  { id: "work", name: "Work", color: "hsl(239 84% 67%)" },
  { id: "personal", name: "Personal", color: "hsl(160 84% 39%)" },
  { id: "health", name: "Health", color: "hsl(340 82% 52%)" },
  { id: "learning", name: "Learning", color: "hsl(45 93% 47%)" },
];

const defaultFinancialCategories: FinancialCategory[] = [
  { id: "salary", name: "Salary", color: "hsl(160 84% 39%)" },
  { id: "food", name: "Food & Dining", color: "hsl(25 95% 53%)" },
  { id: "transport", name: "Transport", color: "hsl(239 84% 67%)" },
  { id: "entertainment", name: "Entertainment", color: "hsl(340 82% 52%)" },
  { id: "utilities", name: "Utilities", color: "hsl(45 93% 47%)" },
  { id: "coffee", name: "Coffee", color: "hsl(30 60% 40%)" },
];

const AppActionsContext = createContext<AppActions | null>(null);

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

const TASKS_HASH = hashKey(APP_DATA_KEYS.tasks);
const LOADING_HASH = hashKey(APP_DATA_KEYS.loading);

/** PostgREST "column not in schema cache", or Postgres "column does not exist". */
function isMissingColumn(error: { code?: string; message?: string }): boolean {
  return error.code === "PGRST204" || error.code === "42703" || /column/i.test(error.message ?? "");
}

const EMPTY_TASKS: Task[] = [];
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

export function useAppActions(): AppActions {
  const ctx = useContext(AppActionsContext);
  if (!ctx) throw new Error("useAppActions must be used within AppProvider");
  return ctx;
}

/**
 * Holds every app key while AppProvider is mounted. The keys have no queryFn,
 * so the cache must never drop them: a moment with no view reading tasks (or
 * performance mode's one-minute gcTime) would otherwise empty the list.
 * Tracks no result fields, so it never re-renders the provider.
 */
function useKeepAppData() {
  const keep = { enabled: false, notifyOnChangeProps: [] };
  useQuery({ queryKey: APP_DATA_KEYS.tasks, initialData: EMPTY_TASKS, ...keep });
  useQuery({ queryKey: APP_DATA_KEYS.transactions, initialData: EMPTY_TRANSACTIONS, ...keep });
  useQuery({ queryKey: APP_DATA_KEYS.taskCategories, initialData: defaultTaskCategories, ...keep });
  useQuery({ queryKey: APP_DATA_KEYS.financialCategories, initialData: defaultFinancialCategories, ...keep });
  useQuery({ queryKey: APP_DATA_KEYS.loading, initialData: true, ...keep });
  useQuery({ queryKey: APP_DATA_KEYS.loadError, initialData: false, ...keep });
}

/** setState-style writers over the cache keys. */
function cacheSetters(client: QueryClient) {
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

// ── helpers to map between stored snake_case rows and app camelCase ──

type TaskRow = ReturnType<typeof mapTaskToDb> & {
  id: string;
  created_at?: string;
  estimate_minutes?: number | null;
  notes?: string | null;
  note_path?: string | null;
  checklist?: ChecklistItem[] | null;
  parent_id?: string | null;
  snoozed_until?: string | null;
  someday?: boolean | null;
};
type TransactionRow = ReturnType<typeof mapTransactionToDb> & { id: string };
type CategoryRow = ReturnType<typeof mapCategoryToDb> & { id: string };

function mapTaskFromDb(row: TaskRow): Task {
  return {
    id: row.id,
    name: row.name,
    startDate: row.start_date,
    startTime: row.start_time,
    endDate: row.end_date,
    endTime: row.end_time,
    priority: row.priority,
    categoryId: row.category_id,
    completed: row.completed,
    repeat: normalizeRepeat(row.repeat_kind, row.repeat_days, row.repeat_weekdays),
    estimateMinutes: clampEstimate(row.estimate_minutes),
    notes: cleanNotes(row.notes),
    notePath: cleanNotePath(row.note_path),
    checklist: cleanChecklist(row.checklist),
    parentId: row.parent_id || undefined,
    snoozedUntil: cleanSnoozeDate(row.snoozed_until),
    someday: row.someday === true || undefined,
    createdAt: row.created_at,
  };
}

function mapTaskToDb(task: Omit<Task, "id">) {
  return {
    name: task.name,
    start_date: task.startDate,
    start_time: task.startTime,
    end_date: task.endDate,
    end_time: task.endTime,
    priority: task.priority,
    category_id: task.categoryId,
    completed: task.completed,
    ...mapRepeatToDb(task.repeat),
    // Only sent when there is one, so a database without migration 0005 still
    // takes every task saved without an estimate.
    ...(clampEstimate(task.estimateMinutes) ? { estimate_minutes: clampEstimate(task.estimateMinutes) } : {}),
    // The same for migration 0006's columns.
    ...(cleanNotes(task.notes) ? { notes: cleanNotes(task.notes) } : {}),
    ...(cleanChecklist(task.checklist) ? { checklist: cleanChecklist(task.checklist) } : {}),
    ...(cleanNotePath(task.notePath) ? { note_path: cleanNotePath(task.notePath) } : {}),
    ...(task.parentId ? { parent_id: task.parentId } : {}),
    // And for migration 0007's.
    ...(cleanSnoozeDate(task.snoozedUntil) ? { snoozed_until: cleanSnoozeDate(task.snoozedUntil) } : {}),
    ...(task.someday ? { someday: true } : {}),
  };
}

/**
 * The three repeat columns for a rule. Every column is always written, nulls
 * included, so switching kinds or turning a repeat off leaves nothing stale
 * behind for the next load to pick up.
 */
function mapRepeatToDb(rule: RepeatRule | undefined) {
  const clean = cleanRepeat(rule);
  return {
    repeat_kind: (clean?.kind ?? null) as RepeatRule["kind"] | null,
    repeat_days: (clean && "every" in clean ? clean.every : null) as number | null,
    repeat_weekdays: (clean?.kind === "weekly" ? clean.weekdays : null) as number[] | null,
  };
}

function mapTransactionFromDb(row: TransactionRow): Transaction {
  return {
    id: row.id,
    name: row.name,
    amount: row.amount,
    type: row.type,
    categoryId: row.category_id ?? "",
    date: row.date,
    accountId: row.account_id ?? null,
    toAccountId: row.to_account_id ?? null,
    sourceId: row.source_id ?? null,
    receiptPath: row.receipt_path ?? null,
    linkedId: row.linked_id ?? null,
    currency: row.currency ?? null,
  };
}

function mapTransactionToDb(tx: Omit<Transaction, "id">) {
  return {
    name: tx.name,
    amount: tx.amount,
    type: tx.type,
    category_id: tx.categoryId || null,
    date: tx.date,
    account_id: tx.accountId ?? null,
    to_account_id: tx.toAccountId ?? null,
    source_id: tx.sourceId ?? null,
    receipt_path: tx.receiptPath ?? null,
    linked_id: tx.linkedId ?? null,
    currency: tx.currency ?? null,
  };
}

function mapCategoryFromDb(row: CategoryRow & { budget?: number | null }): TaskCategory | FinancialCategory {
  return { id: row.id, name: row.name, color: row.color, ...(row.budget != null ? { budget: row.budget } : {}) };
}

function mapCategoryToDb(cat: Omit<TaskCategory, "id">) {
  return { name: cat.name, color: cat.color };
}

// ── paged initial load ──

type DbRow = { id: string } & Record<string, unknown>;

/** One keyset page of a table: rows after `afterId`, in id order. */
function fetchPage(table: "tasks" | "transactions", afterId: string | null, limit: number) {
  const query = db.from(table).select("*");
  return (afterId ? query.gt("id", afterId) : query).order("id").limit(limit);
}

// Pages arrive in id order, so each merge re-sorts into the order the single
// query used to return: tasks earliest first, transactions newest first.
const byStart = (a: Task, b: Task) =>
  ascNullsLast(a.startDate, b.startDate) || ascNullsLast(a.startTime, b.startTime);
const byDateDesc = (a: Transaction, b: Transaction) => b.date.localeCompare(a.date);

/**
 * Reports a failed write instead of discarding it. Every mutation below used to
 * check `if (!error)` and do nothing when the write was rejected, which is how a
 * rejected insert could close a form and leave no trace anywhere.
 */
function reportError(action: string, error: { message: string } | null): boolean {
  if (!error) return false;
  console.error(`[luna] ${action} failed:`, error.message);
  toast.error(`Could not ${action}`, { description: error.message });
  return true;
}

// ── offline queue ──

/** Sends one task, transaction or completion write to the local store. */
async function sendWrite(write: QueuedWrite): Promise<WriteResult> {
  const table = db.from(write.table);
  if (write.op === "insert") return await table.insert({ ...write.row, id: write.id });
  if (write.op === "update") return await table.update(write.row).eq("id", write.id);
  return await table.delete().eq("id", write.id);
}

type WriteSpec =
  | { op: "insert"; table: QueueTable; id: string; row: Record<string, unknown> }
  | { op: "update"; table: QueueTable; id: string; row: Record<string, unknown> }
  | { op: "delete"; table: QueueTable; id: string };

/** How often a non-empty queue is retried, besides the browser's "online" event. */
const RETRY_MS = 30_000;

/**
 * Returns the user's categories, creating the starter set the first time they
 * sign in. Falls back to the in-memory defaults only if the fetch or seeding
 * fails, so the UI still renders — writes referencing them will fail loudly
 * rather than silently, which is the behaviour this replaced.
 */
async function resolveCategories<T extends TaskCategory | FinancialCategory>(
  res: { data: unknown[] | null; error: { message: string } | null },
  table: CategoryTable,
  defaults: T[],
): Promise<T[]> {
  if (!shouldSeedCategories(res)) {
    if (res.data) return res.data.map(mapCategoryFromDb) as T[];
    // A failed fetch is not an empty table: seeding here duplicated every
    // category on each failed load.
    reportError("load your categories", res.error);
    return defaults;
  }

  const seeded = await seedDefaultCategories(
    db as unknown as CategoryClient,
    table,
    defaults.map(({ name, color }) => ({ name, color })),
  );

  if (seeded) return seeded.map(mapCategoryFromDb) as T[];

  toast.error("Could not create your starter categories", {
    description: "Adding items may fail until this is resolved. Check the console.",
  });
  return defaults;
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  useKeepAppData();
  const { setTasks, setTransactions, setTaskCategories, setFinancialCategories, setLoading, setLoadError } =
    useMemo(() => cacheSetters(queryClient), [queryClient]);
  const [reloadToken, setReloadToken] = useState(0);
  const reloadData = useCallback(() => setReloadToken((n) => n + 1), []);
  const loadedFor = useRef<string | null>(null);
  const allTasksIn = useRef(false);

  // Signing out must not hand the next session this one's data while it
  // loads, or reopen the forms and dialogs it left open.
  useEffect(
    () => () => {
      queryClient.removeQueries({ queryKey: ["app"] });
      appUi.reset();
    },
    [queryClient],
  );

  // The palette's recents are per user, so only this session's opens show.
  useEffect(() => {
    setRecentsOwner(user?.id ?? null);
    return () => setRecentsOwner(null);
  }, [user?.id]);

  // ── Offline queue ──
  //
  // Replays queued writes in order. Rejected ones are reported and dropped;
  // the rest wait for the next try.
  const flushQueue = useCallback(async () => {
    const result = await offlineQueue.flush(sendWrite);
    if (!result) return;
    for (const { write, message } of result.failed) {
      console.error(`[luna] offline ${write.op} on ${write.table} failed:`, message);
    }
    if (result.failed.length) {
      const more = result.failed.length - 1;
      const { message } = result.failed[0];
      toast.error(more ? `Could not sync ${more + 1} changes made offline` : "Could not sync a change made offline", {
        description: more ? `${message} +${more} more` : message,
      });
    }
    if (result.sent.some((w) => w.table === "task_completions")) {
      queryClient.invalidateQueries({ queryKey: ORBIT_QUERY_KEY });
    }
    if (result.sent.length && !result.remaining.length && !offlineQueue.size()) {
      const n = result.sent.length;
      toast.success(`Synced ${n} offline change${n === 1 ? "" : "s"}`);
    }
  }, [queryClient]);

  /**
   * Sends a write, or keeps it for later when the local API cannot be reached.
   * Resolves true when the write was saved or queued (the caller then updates
   * the lists), false when the server rejected it (already reported).
   *
   * While anything is queued, new writes queue behind it rather than going
   * straight out, so an edit never reaches the server before the insert of
   * the row it edits.
   */
  const saveWrite = useCallback(
    async (spec: WriteSpec, action: string): Promise<boolean> => {
      const queue = () => {
        const wasEmpty = offlineQueue.size() === 0;
        offlineQueue.push({ ...spec, queuedAt: new Date().toISOString() });
        if (wasEmpty) {
          toast("Saved on this device", {
            description: "The local API can't be reached. Your changes will be saved when it's back.",
          });
        }
        return true;
      };
      if (offlineQueue.size() > 0) {
        queue();
        void flushQueue();
        return true;
      }
      const result = await sendWrite({ ...spec, queuedAt: "" });
      if (!result.error) return true;
      if (isRetryable(result.status)) return queue();
      reportError(action, result.error);
      return false;
    },
    [flushQueue],
  );

  // Retry when the browser comes back online, and every 30 s while anything
  // is waiting (a stopped local API does not fire "online").
  useEffect(() => {
    if (!user) return;
    const retry = () => {
      if (offlineQueue.size()) void flushQueue();
    };
    window.addEventListener("online", retry);
    const timer = window.setInterval(retry, RETRY_MS);
    return () => {
      window.removeEventListener("online", retry);
      window.clearInterval(timer);
    };
  }, [user, flushQueue]);

  // ── Fetch all data when a user is present ──
  //
  useEffect(() => {
    offlineQueue.use(user?.id ?? null);
    if (!user) {
      loadedFor.current = null;
      setLoadError(false);
      // Signing out must not leave the previous session's tasks on screen
      // while the login form animates in.
      setTasks([]);
      setTransactions([]);
      setTaskCategories(defaultTaskCategories);
      setFinancialCategories(defaultFinancialCategories);
      setLoading(false);
      return;
    }

    let active = true;
    const isReload = loadedFor.current === user.id;
    loadedFor.current = user.id;

    async function load() {
      if (!isReload) {
        setLoading(true);
        setTasks([]);
        setTransactions([]);
      }
      // Writes left over from an offline session go first, so the load below
      // already contains them.
      await flushQueue();
      if (!active) return;

      // Tasks and transactions arrive in pages rather than one query each, so
      // the dashboard renders once the first page is in and fills in behind it.
      const isActive = () => active;
      const tasksLoad = loadInPages<DbRow>(
        (afterId, limit) => fetchPage("tasks", afterId, limit),
        (rows) =>
          setTasks((prev) =>
            mergePage(prev, overlayRows(rows, offlineQueue.get(), "tasks").map(mapTaskFromDb), byStart),
          ),
        { isActive },
      );
      const txLoad = loadInPages<DbRow>(
        (afterId, limit) => fetchPage("transactions", afterId, limit),
        (rows) =>
          setTransactions((prev) =>
            mergePage(
              prev,
              overlayRows(rows, offlineQueue.get(), "transactions").map(mapTransactionFromDb),
              byDateDesc,
            ),
          ),
        { isActive },
      );

      const [, , taskCatRes, finCatRes] = await Promise.all([
        tasksLoad.firstPage,
        txLoad.firstPage,
        db.from("task_categories").select("*").order("name"),
        db.from("financial_categories").select("*").order("name"),
      ]);

      if (!active) return;

      // Writes still waiting (the local API answered the load but not the flush,
      // or the load came from elsewhere) stay on screen until they are sent.
      const queued = offlineQueue.get();
      const queuedTasks = pendingInserts(queued, "tasks") as TaskRow[];
      const queuedTx = pendingInserts(queued, "transactions") as unknown as TransactionRow[];
      if (queuedTasks.length) setTasks((prev) => mergePage(prev, queuedTasks.map(mapTaskFromDb), byStart));
      if (queuedTx.length) {
        setTransactions((prev) => mergePage(prev, queuedTx.map(mapTransactionFromDb), byDateDesc));
      }

      // A category has to be a real row before a task can reference it: the
      // starter set below used to live only in memory with ids like "work",
      // which a uuid column rejects. On an empty table, create them and adopt
      // the ids the database assigns.
      setTaskCategories(
        await resolveCategories(taskCatRes, "task_categories", defaultTaskCategories),
      );
      setFinancialCategories(
        await resolveCategories(
          finCatRes,
          "financial_categories",
          defaultFinancialCategories,
        ),
      );

      setLoading(false);

      // A failed page leaves the list short, which must not pass for "that's
      // everything".
      const [tasksError, txError] = await Promise.all([tasksLoad.done, txLoad.done]);
      if (!active) return;
      allTasksIn.current = !tasksError;
      reportError("load all of your tasks", tasksError);
      reportError("load all of your transactions", txError);
      setLoadError(!!(tasksError || taskCatRes.error));
    }

    void load();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, reloadToken]);

  // A load at login can fail before the network is up, with the window hidden in
  // the tray; try again when the network or the window comes back.
  const loadError = useLoadError();
  useEffect(() => {
    if (!loadError) return;
    const retry = () => {
      if (appActivity.getState().visible) reloadData();
    };
    window.addEventListener("online", reloadData);
    const unsubscribe = appActivity.subscribe(retry);
    return () => {
      window.removeEventListener("online", reloadData);
      unsubscribe();
    };
  }, [loadError, reloadData]);

  // ── Focus history for The Orbit ──
  // The Pomodoro store lives outside React; while someone is signed in, each
  // finished focus run is saved as a focus_sessions row, with its linked task.
  useEffect(() => {
    if (!user) return;
    pomodoro.setRecorder(({ startedAt, endedAt, seconds, taskId, taskTitle }) => {
      const row = { started_at: startedAt.toISOString(), ended_at: endedAt.toISOString(), seconds };
      // Observatory topics without a task focus under a "topic:" id, which is not a tasks row.
      const linked = taskId && !taskId.startsWith("topic:") ? { ...row, task_id: taskId, task_title: taskTitle } : row;
      void (async () => {
        let { error } = await db.from("focus_sessions").insert(linked);
        // Before 0008_focus_task_title.sql there is no task_title column; the
        // run still saves, linked by id only.
        if (error && taskId && isMissingColumn(error)) {
          ({ error } = await db.from("focus_sessions").insert({ ...row, task_id: taskId }));
        }
        if (reportError("save your focus time", error)) return;
        queryClient.invalidateQueries({ queryKey: ORBIT_QUERY_KEY });
      })();
    });
    return () => pomodoro.setRecorder(null);
  }, [user, queryClient]);

  // The Pomodoro's linked task follows the task list from every source (this
  // window, the tray, another device): deleted or completed unlinks it,
  // renamed renames it. Skipped while loading, when the list is still empty.
  useEffect(() => {
    if (!user) return;
    const sync = () => {
      if (queryClient.getQueryData<boolean>(APP_DATA_KEYS.loading) !== false) return;
      const tasks = queryClient.getQueryData<Task[]>(APP_DATA_KEYS.tasks) ?? EMPTY_TASKS;
      const linked = pomodoro.getState().task;
      const change = reconcileFocusTask(linked, tasks);
      if (!linked || change.action === "keep") return;
      if (change.action === "unlink") {
        if (allTasksIn.current || tasks.some((t) => t.id === linked.id)) pomodoro.unlinkTask(linked.id);
      } else pomodoro.renameTask(linked.id, change.title);
    };
    sync();
    return queryClient.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && (event.query.queryHash === TASKS_HASH || event.query.queryHash === LOADING_HASH)) sync();
    });
  }, [queryClient, user]);

  // ── Completion history for The Orbit ──
  const recordCompletion = useCallback(
    async (task: Task) => {
      const row = {
        task_id: task.id,
        title: task.name,
        category_id: task.categoryId || null,
        completed_at: new Date().toISOString(),
      };
      const saved = await saveWrite(
        { op: "insert", table: "task_completions", id: crypto.randomUUID(), row },
        "record the completion",
      );
      if (saved && !offlineQueue.size()) queryClient.invalidateQueries({ queryKey: ORBIT_QUERY_KEY });
    },
    [queryClient, saveWrite],
  );

  const forgetCompletion = useCallback(
    async (taskId: string) => {
      // A tick still waiting to be sent is simply never sent.
      const isQueuedTick = (w: QueuedWrite) =>
        w.op === "insert" && w.table === "task_completions" && w.row.task_id === taskId;
      if (offlineQueue.get().some(isQueuedTick)) {
        offlineQueue.remove(isQueuedTick);
        return;
      }
      const { data, error } = await db
        .from("task_completions")
        .select("id")
        .eq("task_id", taskId)
        .order("completed_at", { ascending: false })
        .limit(1);
      if (reportError("update the completion history", error) || !data?.length) return;
      const { error: deleteError } = await db.from("task_completions").delete().eq("id", data[0].id);
      if (reportError("update the completion history", deleteError)) return;
      queryClient.invalidateQueries({ queryKey: ORBIT_QUERY_KEY });
    },
    [queryClient],
  );

  // ── Tasks ──
  // Ids are made here rather than by the database, so a task added offline
  // has its real id from the start.
  const addTask = useCallback(async (task: Omit<Task, "id">) => {
    const id = crypto.randomUUID();
    const row = { ...mapTaskToDb(task), created_at: new Date().toISOString() };
    if (!(await saveWrite({ op: "insert", table: "tasks", id, row }, "add the task"))) return null;
    setTasks((prev) => [...prev, mapTaskFromDb({ ...row, id })]);
    return id;
  }, [saveWrite, setTasks]);

  const updateTask = useCallback(async (id: string, updates: Partial<Task>) => {
    const dbUpdates: Partial<TaskRow> = {};
    if (updates.name !== undefined) dbUpdates.name = updates.name;
    if (updates.startDate !== undefined) dbUpdates.start_date = updates.startDate;
    if (updates.startTime !== undefined) dbUpdates.start_time = updates.startTime;
    if (updates.endDate !== undefined) dbUpdates.end_date = updates.endDate;
    if (updates.endTime !== undefined) dbUpdates.end_time = updates.endTime;
    if (updates.priority !== undefined) dbUpdates.priority = updates.priority;
    if (updates.categoryId !== undefined) dbUpdates.category_id = updates.categoryId;
    if (updates.completed !== undefined) dbUpdates.completed = updates.completed;
    // Like `repeat` below, an explicit undefined clears it; but a cleared
    // estimate on a task that never had one sends nothing, for the same reason
    // mapTaskToDb leaves the column out.
    // Notes, checklist and parent (migration 0006) and the snooze (0007)
    // follow the same rule.
    const current = queryClient.getQueryData<Task[]>(APP_DATA_KEYS.tasks)?.find((t) => t.id === id);
    const estimate = clampEstimate(updates.estimateMinutes);
    const estimateChanged = "estimateMinutes" in updates;
    if (estimateChanged && (estimate !== undefined || current?.estimateMinutes !== undefined)) {
      dbUpdates.estimate_minutes = estimate ?? null;
    }
    const notes = cleanNotes(updates.notes);
    const notesChanged = "notes" in updates;
    if (notesChanged && (notes !== undefined || current?.notes !== undefined)) dbUpdates.notes = notes ?? null;
    const notePath = cleanNotePath(updates.notePath);
    const notePathChanged = "notePath" in updates;
    if (notePathChanged && (notePath !== undefined || current?.notePath !== undefined)) dbUpdates.note_path = notePath ?? null;
    const checklist = cleanChecklist(updates.checklist);
    const checklistChanged = "checklist" in updates;
    if (checklistChanged && (checklist !== undefined || current?.checklist !== undefined)) {
      dbUpdates.checklist = checklist ?? null;
    }
    const parentId = updates.parentId || undefined;
    const parentChanged = "parentId" in updates;
    if (parentChanged && (parentId !== undefined || current?.parentId !== undefined)) {
      dbUpdates.parent_id = parentId ?? null;
    }
    const snoozedUntil = cleanSnoozeDate(updates.snoozedUntil);
    const snoozeChanged = "snoozedUntil" in updates;
    if (snoozeChanged && (snoozedUntil !== undefined || current?.snoozedUntil !== undefined)) {
      dbUpdates.snoozed_until = snoozedUntil ?? null;
    }
    const someday = updates.someday === true || undefined;
    const somedayChanged = "someday" in updates;
    if (somedayChanged && (someday || current?.someday)) dbUpdates.someday = someday ?? false;
    // Unlike the other fields, an explicit `repeat` key is written even when
    // it is undefined: that is how a repeat is turned off, and the columns have
    // to be cleared to null for it to stay off after a reload.
    const repeatChanged = "repeat" in updates;
    const repeat = cleanRepeat(updates.repeat);
    if (repeatChanged) Object.assign(dbUpdates, mapRepeatToDb(repeat));

    if (!(await saveWrite({ op: "update", table: "tasks", id, row: dbUpdates }, "update the task"))) return false;
    setTasks((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...t,
              ...updates,
              ...(repeatChanged ? { repeat } : {}),
              ...(estimateChanged ? { estimateMinutes: estimate } : {}),
              ...(notesChanged ? { notes } : {}),
              ...(notePathChanged ? { notePath } : {}),
              ...(checklistChanged ? { checklist } : {}),
              ...(parentChanged ? { parentId } : {}),
              ...(snoozeChanged ? { snoozedUntil } : {}),
              ...(somedayChanged ? { someday } : {}),
            }
          : t,
      ),
    );
    // Unticking takes back the tick's history row, so a misclick is not
    // counted as done in The Orbit. Only a real untick: saving an open task's
    // edit form also sends completed: false.
    if (updates.completed === false && current?.completed) void forgetCompletion(id);
    return true;
  }, [forgetCompletion, queryClient, saveWrite, setTasks]);

  const completeTask = useCallback(
    (input: Task | Task[]) => {
      const list = Array.isArray(input) ? input : [input];
      // Every task this completion touches (the task and its open children)
      // and the fields it changed, for Undo.
      const done: TaskChange[] = [];
      const before = new Map<string, Task>();
      const complete = (task: Task) => {
        if (before.has(task.id)) return;
        const timing = completionUpdates(task, toLocalDateStr());
        const rolled = "startDate" in timing;
        // Completing a task ticks its checklist; a repeat moving on to its next
        // date starts the checklist over instead. Either way a snooze is over.
        const updates: Partial<Task> = {
          ...timing,
          ...clearedSnooze(task),
          ...(task.checklist ? { checklist: rolled ? untickAll(task.checklist) : tickAll(task.checklist) } : {}),
        };
        // Focus on it so far counts toward it; the timer carries on unlinked.
        // (A repeat rolling on stays open, so the list sync would not unlink it.)
        pomodoro.unlinkTask(task.id);
        updateTask(task.id, updates);
        void recordCompletion(task);
        done.push({ id: task.id, updates });
        before.set(task.id, task);
        // Its open child tasks are done with it. Nesting is one level deep, so
        // this never recurses further.
        const children = queryClient
          .getQueryData<Task[]>(APP_DATA_KEYS.tasks)
          ?.filter((t) => t.parentId === task.id && !t.completed && t.id !== task.id) ?? [];
        for (const child of children) complete(child);
      };
      for (const task of list) complete(task);
      if (!done.length) return;

      const nextDate = list.length === 1 ? done[0].updates.startDate : undefined;
      const next = nextDate
        ? new Date(`${nextDate}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
        : undefined;
      undoToast(
        list.length === 1 ? `${list[0].name} done` : `${list.length} tasks done`,
        () => {
          for (const { id, updates } of done) {
            const patch = restorePatch(before.get(id)!, updates);
            updateTask(id, patch);
            // Reopening drops the Orbit row itself (updateTask); a repeat that
            // rolled on was never closed, so its row is dropped here.
            if (patch.completed !== false) void forgetCompletion(id);
          }
        },
        next && `Next due ${next}`,
      );
    },
    [queryClient, updateTask, recordCompletion, forgetCompletion],
  );

  // Puts a deleted task back with its own id, so anything pointing at it
  // (its children, the focus timer's link) lines up again.
  const restoreTask = useCallback(async (task: Task, childIds: string[]) => {
    const { id, createdAt, ...fields } = task;
    const row = { ...mapTaskToDb(fields), ...(createdAt ? { created_at: createdAt } : {}) };
    if (!(await saveWrite({ op: "insert", table: "tasks", id, row }, "restore the task"))) return;
    setTasks((prev) => [...prev, task]);
    for (const childId of childIds) updateTask(childId, { parentId: id });
  }, [saveWrite, setTasks, updateTask]);

  const deleteTask = useCallback(async (input: string | string[]) => {
    const tasks = queryClient.getQueryData<Task[]>(APP_DATA_KEYS.tasks) ?? [];
    const deleted = new Set<string>();
    for (const id of Array.isArray(input) ? input : [input]) {
      if (await saveWrite({ op: "delete", table: "tasks", id }, "delete the task")) deleted.add(id);
    }
    if (!deleted.size) return;
    // The database moves its child tasks back to the top level (on delete set
    // null); the cache follows.
    setTasks((prev) =>
      prev
        .filter((t) => !deleted.has(t.id))
        .map((t) => (t.parentId && deleted.has(t.parentId) ? { ...t, parentId: undefined } : t)),
    );
    const gone = tasks.filter((t) => deleted.has(t.id)).sort((a, b) => Number(!!a.parentId) - Number(!!b.parentId));
    if (!gone.length) return;
    undoToast(gone.length === 1 ? `${gone[0].name} deleted` : `${gone.length} tasks deleted`, () => {
      void (async () => {
        for (const task of gone) {
          await restoreTask(task, tasks.filter((t) => t.parentId === task.id && !deleted.has(t.id)).map((t) => t.id));
        }
      })();
    });
  }, [queryClient, restoreTask, saveWrite, setTasks]);

  const rescheduleTasks = useCallback(
    async (changes: TaskChange[], title: string, description?: string) => {
      const tasks = queryClient.getQueryData<Task[]>(APP_DATA_KEYS.tasks) ?? [];
      const results = await Promise.all(
        changes.map(async ({ id, updates }) => {
          const before = tasks.find((t) => t.id === id);
          if (!before) return null;
          return (await updateTask(id, updates)) ? { id, updates: restorePatch(before, updates) } : false;
        }),
      );
      const undo = results.flatMap((r) => r || []);
      if (undo.length) {
        undoToast(title, () => {
          for (const { id, updates } of undo) updateTask(id, updates);
        }, description);
      }
      return !results.includes(false);
    },
    [queryClient, updateTask],
  );

  // ── Transactions ──
  const addTransaction = useCallback(async (tx: Omit<Transaction, "id"> & { id?: string }) => {
    const id = tx.id ?? crypto.randomUUID();
    const row = mapTransactionToDb(tx);
    if (!(await saveWrite({ op: "insert", table: "transactions", id, row }, "add the transaction"))) return false;
    setTransactions((prev) => [...prev, mapTransactionFromDb({ ...row, id })]);
    return true;
  }, [saveWrite, setTransactions]);

  const updateTransaction = useCallback(async (id: string, updates: Partial<Transaction>) => {
    const dbUpdates: Partial<TransactionRow> = {};
    if (updates.name !== undefined) dbUpdates.name = updates.name;
    if (updates.amount !== undefined) dbUpdates.amount = updates.amount;
    if (updates.type !== undefined) dbUpdates.type = updates.type;
    if (updates.categoryId !== undefined) dbUpdates.category_id = updates.categoryId || null;
    if (updates.date !== undefined) dbUpdates.date = updates.date;
    if (updates.accountId !== undefined) dbUpdates.account_id = updates.accountId;
    if (updates.toAccountId !== undefined) dbUpdates.to_account_id = updates.toAccountId;
    if (updates.receiptPath !== undefined) dbUpdates.receipt_path = updates.receiptPath;
    if (updates.linkedId !== undefined) dbUpdates.linked_id = updates.linkedId;
    if (updates.currency !== undefined) dbUpdates.currency = updates.currency;

    const saved = await saveWrite(
      { op: "update", table: "transactions", id, row: dbUpdates },
      "update the transaction",
    );
    if (!saved) return false;
    setTransactions((prev) => prev.map((t) => (t.id === id ? { ...t, ...updates } : t)));
    return true;
  }, [saveWrite, setTransactions]);

  const deleteTransaction = useCallback(async (id: string) => {
    const gone = queryClient.getQueryData<Transaction[]>(APP_DATA_KEYS.transactions)?.find((t) => t.id === id);
    if (!(await saveWrite({ op: "delete", table: "transactions", id }, "delete the transaction"))) return;
    setTransactions((prev) => prev.filter((t) => t.id !== id));
    if (gone) undoToast(`${gone.name} deleted`, () => void addTransaction(gone));
  }, [saveWrite, setTransactions, addTransaction, queryClient]);

  // ── Task Categories ──
  const addTaskCategory = useCallback(async (cat: Omit<TaskCategory, "id">) => {
    const { data, error } = await db.from("task_categories").insert(mapCategoryToDb(cat)).select().single();
    if (reportError("add the category", error) || !data) return null;
    const added = mapCategoryFromDb(data) as TaskCategory;
    setTaskCategories((prev) => [...prev, added]);
    return added.id;
  }, [setTaskCategories]);

  const deleteTaskCategory = useCallback(async (id: string) => {
    const { error } = await db.from("task_categories").delete().eq("id", id);
    if (reportError("delete the category", error)) return;
    setTaskCategories((prev) => prev.filter((c) => c.id !== id));
  }, [setTaskCategories]);

  // ── Financial Categories ──
  const addFinancialCategory = useCallback(async (cat: Omit<FinancialCategory, "id">) => {
    const { data, error } = await db.from("financial_categories").insert(mapCategoryToDb(cat)).select().single();
    if (reportError("add the category", error) || !data) return;
    setFinancialCategories((prev) => [...prev, mapCategoryFromDb(data) as FinancialCategory]);
  }, [setFinancialCategories]);

  const updateFinancialCategory = useCallback(async (id: string, updates: Partial<Omit<FinancialCategory, "id">>) => {
    const { error } = await db.from("financial_categories").update(updates).eq("id", id);
    if (reportError("update the category", error)) return;
    setFinancialCategories((prev) => prev.map((c) => (c.id === id ? { ...c, ...updates } : c)));
  }, [setFinancialCategories]);

  const deleteFinancialCategory = useCallback(async (id: string) => {
    const { error } = await db.from("financial_categories").delete().eq("id", id);
    if (reportError("delete the category", error)) return;
    setFinancialCategories((prev) => prev.filter((c) => c.id !== id));
  }, [setFinancialCategories]);

  const actions = useMemo<AppActions>(
    () => ({
      addTask, updateTask, deleteTask, completeTask, rescheduleTasks, addTransaction, updateTransaction, deleteTransaction,
      addTaskCategory, deleteTaskCategory, addFinancialCategory, updateFinancialCategory, deleteFinancialCategory, reloadData,
    }),
    [addTask, updateTask, deleteTask, completeTask, rescheduleTasks, addTransaction, updateTransaction, deleteTransaction,
     addTaskCategory, deleteTaskCategory, addFinancialCategory, updateFinancialCategory, deleteFinancialCategory, reloadData]
  );

  return <AppActionsContext.Provider value={actions}>{children}</AppActionsContext.Provider>;
};
