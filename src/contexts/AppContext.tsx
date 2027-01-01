import React, { createContext, useContext, useCallback, useMemo, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { db } from "@/lib/data/localDb";
import { pomodoro } from "@/lib/tasks/pomodoro";
import { ORBIT_QUERY_KEY } from "@/lib/orbit/orbitReview";
import { useAuth } from "@/contexts/AuthContext";
import {
  APP_DATA_KEYS,
  cacheSetters,
  defaultFinancialCategories,
  defaultTaskCategories,
  useKeepAppData,
  useLoadError,
  type FinancialCategory,
  type Task,
  type TaskCategory,
  type Transaction,
} from "@/contexts/appData";
import {
  byDateDesc,
  byStart,
  fetchPage,
  mapCategoryFromDb,
  mapCategoryToDb,
  mapRepeatToDb,
  mapTaskFromDb,
  mapTaskToDb,
  mapTransactionFromDb,
  mapTransactionToDb,
  resolveCategories,
  type DbRow,
  type TaskRow,
  type TransactionRow,
} from "@/contexts/appRows";
import { reportError, useOfflineWrites } from "@/contexts/offlineWrites";
import { useFocusSync } from "@/contexts/useFocusSync";
import { cleanRepeat, completionUpdates, toLocalDateStr } from "@/lib/utils";
import { loadInPages, mergePage } from "@/lib/data/pagedLoad";
import { appUi } from "@/lib/app/appUi";
import { appActivity } from "@/lib/app/appActivity";
import { setRecentsOwner } from "@/lib/items/recents";
import { clampEstimate } from "@/lib/tasks/capacity";
import { cleanChecklist, cleanNotePath, cleanNotes, tickAll, untickAll } from "@/lib/tasks/subtasks";
import { cleanSnoozeDate, clearedSnooze } from "@/lib/tasks/snooze";
import { restorePatch, undoToast } from "@/lib/app/undo";
import { offlineQueue, overlayRows, pendingInserts, type QueuedWrite } from "@/lib/data/offlineQueue";

export {
  APP_DATA_KEYS,
  useAppLoading,
  useFinancialCategories,
  useLoadError,
  useTaskCategories,
  useTasks,
  useTransactions,
} from "@/contexts/appData";
export type { FinancialCategory, Priority, Task, TaskCategory, Transaction } from "@/contexts/appData";

/** One task and the fields to change on it. */
type TaskChange = { id: string; updates: Partial<Task> };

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

const AppActionsContext = createContext<AppActions | null>(null);

export function useAppActions(): AppActions {
  const ctx = useContext(AppActionsContext);
  if (!ctx) throw new Error("useAppActions must be used within AppProvider");
  return ctx;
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

  const { flushQueue, saveWrite } = useOfflineWrites(user, queryClient);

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

  useFocusSync(user, queryClient, allTasksIn);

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
