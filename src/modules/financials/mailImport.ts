import type { FinancialCategory, Transaction } from "@/contexts/AppContext";
import { askAi, parseJsonReply } from "@/lib/ai/ai";
import { findTwin, isBankId } from "@/lib/finance/bank";
import { camelRow } from "@/hooks/useFinance";
import { categorise } from "@/lib/finance/finance";
import type { CategoryRule } from "@/lib/finance/finance";
import { db } from "@/lib/data/localDb";
import type { MailItem, MailTransfer } from "@/lib/mail/mail";
import { isHandLogged, mailPurchases, mailTransfers } from "@/lib/mail/mailPurchases";
import { vaultAi } from "@/lib/settings/vaultSettings";

let turn: Promise<unknown> = Promise.resolve();

export function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const mine = turn.then(run);
  turn = mine.catch(() => undefined);
  return mine;
}

export async function inDatabase(sourceId: string) {
  const { data, error } = await db.from("transactions").select("id").eq("source_id", sourceId);
  return !!error || (data?.length ?? 0) > 0;
}

const AI_BATCH = 60;
const AI_MAX = 300;

export async function aiCategories(names: string[], categories: Pick<FinancialCategory, "id" | "name">[]): Promise<Map<string, string>> {
  const ai = vaultAi();
  const all = [...new Set(names)].slice(0, AI_MAX);
  const picked = new Map<string, string>();
  if (!ai || categories.length === 0) return picked;
  for (let i = 0; i < all.length; i += AI_BATCH) {
    const batch = await askCategories(ai, all.slice(i, i + AI_BATCH), categories);
    if (!batch) break;
    for (const [name, id] of batch) picked.set(name, id);
  }
  return picked;
}

async function askCategories(ai: NonNullable<ReturnType<typeof vaultAi>>, unique: string[], categories: Pick<FinancialCategory, "id" | "name">[]): Promise<Map<string, string> | null> {
  try {
    const reply = await askAi({
      provider: ai.provider,
      model: ai.model || undefined,
      maxTokens: 2000,
      system: "You sort bank transactions into budget categories. Reply with JSON only: an object mapping each transaction name to one category id from the list, or null when none fits.",
      messages: [{ role: "user", content: JSON.stringify({ categories: categories.map((c) => ({ id: c.id, name: c.name })), transactions: unique }) }],
    });
    const picked = parseJsonReply<Record<string, unknown>>(reply);
    const ids = new Set(categories.map((c) => c.id));
    return new Map(unique.flatMap((n) => (typeof picked?.[n] === "string" && ids.has(picked[n] as string) ? [[n, picked[n] as string]] : [])));
  } catch (err) {
    console.warn("[luna] AI categories failed:", err);
    return null;
  }
}

interface ImportContext {
  items: MailItem[];
  transfers: MailTransfer[];
  known: ReadonlySet<string>;
  rules: CategoryRule[];
  history: Transaction[];
  categories: Pick<FinancialCategory, "id" | "name">[];
  addTransaction: (tx: Omit<Transaction, "id">) => Promise<unknown>;
  updateTransaction: (id: string, updates: Partial<Transaction>) => Promise<unknown>;
}

async function loggedTransactions(): Promise<Transaction[]> {
  const { data, error } = await db.from("transactions").select("*");
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => camelRow(r) as Transaction);
}

export const importMailTransactions = (context: ImportContext): Promise<string[]> => inTurn(() => importMail(context));

async function importMail({ items, transfers, known, rules, history, categories, addTransaction, updateTransaction }: ImportContext): Promise<string[]> {
  const entries = [];
  const logged = await loggedTransactions();
  const taken = new Set(logged.flatMap((t) => [t.sourceId, t.linkedId]));
  const handled = new Set([...known, ...taken].filter((id) => !!id) as string[]);
  for (const e of [...mailPurchases(items, handled).map((p) => ({ ...p, type: "expense" as const })), ...mailTransfers(transfers, known)]) {
    if (taken.has(e.sourceId)) continue;
    const twin = findTwin(logged, e, (t) => isBankId(t.sourceId) && !t.linkedId && (t.type === "transfer" || t.type === e.type));
    if (twin) {
      twin.linkedId = e.sourceId;
      await updateTransaction(twin.id, { linkedId: e.sourceId });
      continue;
    }
    entries.push({ ...e, categoryId: categorise(e.name, rules, history) });
  }
  const guessed = await aiCategories(entries.filter((e) => !e.categoryId).map((e) => e.name), categories);
  const added: string[] = [];
  for (const e of entries) {
    const saved = await addTransaction({ name: e.name, amount: e.amount, type: e.type, categoryId: e.categoryId || guessed.get(e.name) || "", date: e.date, sourceId: e.sourceId, ...(e.currency ? { currency: e.currency } : {}) });
    if (saved !== false) added.push(e.name);
  }
  return added;
}

export const isImported = (sourceId?: string | null) => !!sourceId && (sourceId.startsWith("mail:") || sourceId.startsWith("order:") || isBankId(sourceId));

export function learnedRule(tx: Pick<Transaction, "name" | "categoryId" | "sourceId">, categoryId: string, rules: CategoryRule[]): Omit<CategoryRule, "id"> & { id?: string } | null {
  const keyword = tx.name.trim();
  if (!(isImported(tx.sourceId) || isHandLogged(tx.sourceId)) || !categoryId || categoryId === tx.categoryId || !keyword) return null;
  const same = rules.find((r) => r.keyword.trim().toLowerCase() === keyword.toLowerCase());
  if (same?.categoryId === categoryId) return null;
  return same ? { id: same.id, keyword: same.keyword, categoryId } : { keyword, categoryId };
}
