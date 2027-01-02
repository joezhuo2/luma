import type { FinancialCategory, Task, TaskCategory, Transaction } from "@/contexts/appData";
import { reportError } from "@/contexts/offlineWrites";
import { db } from "@/lib/data/localDb";
import { ascNullsLast } from "@/lib/data/pagedLoad";
import { clampEstimate } from "@/lib/tasks/capacity";
import { seedDefaultCategories, shouldSeedCategories, type CategoryClient, type CategoryTable } from "@/lib/tasks/seedCategories";
import { cleanSnoozeDate } from "@/lib/tasks/snooze";
import { cleanChecklist, cleanNotePath, cleanNotes, type ChecklistItem } from "@/lib/tasks/subtasks";
import { cleanRepeat, normalizeRepeat, type RepeatRule } from "@/lib/utils";
import { toast } from "@/lib/app/toast";

// ── helpers to map between stored snake_case rows and app camelCase ──

export type TaskRow = ReturnType<typeof mapTaskToDb> & {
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
export type TransactionRow = ReturnType<typeof mapTransactionToDb> & { id: string };
type CategoryRow = ReturnType<typeof mapCategoryToDb> & { id: string };

export function mapTaskFromDb(row: TaskRow): Task {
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

export function mapTaskToDb(task: Omit<Task, "id">) {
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
export function mapRepeatToDb(rule: RepeatRule | undefined) {
  const clean = cleanRepeat(rule);
  return {
    repeat_kind: (clean?.kind ?? null) as RepeatRule["kind"] | null,
    repeat_days: (clean && "every" in clean ? clean.every : null) as number | null,
    repeat_weekdays: (clean?.kind === "weekly" ? clean.weekdays : null) as number[] | null,
  };
}

export function mapTransactionFromDb(row: TransactionRow): Transaction {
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

export function mapTransactionToDb(tx: Omit<Transaction, "id">) {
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

export function mapCategoryFromDb(row: CategoryRow & { budget?: number | null }): TaskCategory | FinancialCategory {
  return { id: row.id, name: row.name, color: row.color, ...(row.budget != null ? { budget: row.budget } : {}) };
}

export function mapCategoryToDb(cat: Omit<TaskCategory, "id">) {
  return { name: cat.name, color: cat.color };
}

// ── paged initial load ──

export type DbRow = { id: string } & Record<string, unknown>;

/** One keyset page of a table: rows after `afterId`, in id order. */
export function fetchPage(table: "tasks" | "transactions", afterId: string | null, limit: number) {
  const query = db.from(table).select("*");
  return (afterId ? query.gt("id", afterId) : query).order("id").limit(limit);
}

// Pages arrive in id order, so each merge re-sorts into the order the single
// query used to return: tasks earliest first, transactions newest first.
export const byStart = (a: Task, b: Task) =>
  ascNullsLast(a.startDate, b.startDate) || ascNullsLast(a.startTime, b.startTime);
export const byDateDesc = (a: Transaction, b: Transaction) => b.date.localeCompare(a.date);

/**
 * Returns the user's categories, creating the starter set the first time they
 * sign in. Falls back to the in-memory defaults only if the fetch or seeding
 * fails, so the UI still renders — writes referencing them will fail loudly
 * rather than silently, which is the behaviour this replaced.
 */
export async function resolveCategories<T extends TaskCategory | FinancialCategory>(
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
