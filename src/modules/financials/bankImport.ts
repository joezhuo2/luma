import type { FinancialCategory, Transaction } from "@/contexts/AppContext";
import { camelRow, snakeRow } from "@/hooks/useFinance";
import { bankAccountName, matchAccounts, openingBalance, planBankImport, releasePatch } from "@/lib/finance/bank";
import { categorise, type Account, type CategoryRule } from "@/lib/finance/finance";
import { db, type DbResult } from "@/lib/data/localDb";
import { commitBank, type BankBatch } from "@/lib/finance/plaid";
import { aiCategories, inTurn } from "./mailImport";

const BATCH = 200;

async function must<T>(write: PromiseLike<DbResult<T>>): Promise<T | null> {
  const { data, error } = await write;
  if (error) throw new Error(error.message);
  return data;
}

async function table<T>(name: string): Promise<T[]> {
  return ((await must(db.from(name).select("*"))) ?? []).map((r) => camelRow(r) as T);
}

async function releaseRows(rows: Transaction[], accountIds: ReadonlySet<string>) {
  for (const row of rows) {
    const patch = releasePatch(row, accountIds);
    if (!patch) continue;
    await must(db.from("transactions").update(snakeRow(patch)).eq("id", row.id));
    Object.assign(row, patch);
  }
}

export const releaseBank = (itemId: string) =>
  inTurn(async () => {
    const [rows, accounts] = await Promise.all([table<Transaction>("transactions"), table<Account>("accounts")]);
    await releaseRows(rows, new Set(accounts.filter((a) => a.plaidItem === itemId).map((a) => a.id)));
  });

interface Context {
  liveItems: ReadonlySet<string>;
  categories: Pick<FinancialCategory, "id" | "name">[];
  cadPerUsd: number;
}

export function importBank(batch: BankBatch, { liveItems, categories, cadPerUsd }: Context): Promise<number> {
  return inTurn(async () => {
    const bankAccounts = batch.accounts ?? [];
    const [rows, accounts, rules, skips] = await Promise.all([
      table<Transaction>("transactions"),
      table<Account>("accounts"),
      table<CategoryRule>("category_rules"),
      table<{ sourceId: string }>("import_skips"),
    ]);

    const { matched, create } = matchAccounts(bankAccounts, accounts, liveItems);
    for (const bank of create) {
      const id = crypto.randomUUID();
      await must(db.from("accounts").insert({ id, name: bankAccountName(bank), opening_balance: 0 }));
      matched.set(bank.id, id);
    }
    for (const bank of bankAccounts) {
      const id = matched.get(bank.id);
      const known = accounts.find((a) => a.id === id);
      if (!id || (known?.plaidId === bank.id && known.plaidItem === batch.id)) continue;
      if (known) await releaseRows(rows, new Set([id]));
      await must(db.from("accounts").update({ plaid_id: bank.id, plaid_item: batch.id, plaid_name: bankAccountName(bank) }).eq("id", id));
    }

    const liveAccounts = new Set([...matched.values(), ...accounts.filter((a) => a.plaidItem && liveItems.has(a.plaidItem)).map((a) => a.id)]);
    const plan = planBankImport({
      transactions: batch.transactions ?? [],
      removed: batch.removed ?? [],
      bankAccounts,
      vaultIds: matched,
      liveAccounts,
      rows,
      skips: new Set(skips.map((s) => s.sourceId)),
      newId: () => crypto.randomUUID(),
    });

    const sortable = plan.inserts.filter((t) => t.type !== "transfer");
    for (const t of sortable) t.categoryId = categorise(t.name, rules, rows);
    const guessed = await aiCategories(sortable.filter((t) => !t.categoryId).map((t) => t.name), categories);
    for (const t of sortable) t.categoryId ||= guessed.get(t.name) ?? "";

    const toRow = (t: Partial<Transaction>) => snakeRow("categoryId" in t ? { ...t, categoryId: t.categoryId || null } : t);
    for (let i = 0; i < plan.inserts.length; i += BATCH) await must(db.from("transactions").insert(plan.inserts.slice(i, i + BATCH).map(toRow)));
    for (const [id, patch] of plan.changes) await must(db.from("transactions").update(toRow(patch)).eq("id", id));
    for (const id of plan.gone) await must(db.from("transactions").delete().eq("id", id));

    for (const bank of bankAccounts) {
      const id = matched.get(bank.id);
      const opening = id && openingBalance(bank, id, plan.book, cadPerUsd);
      if (typeof opening === "number" && accounts.find((a) => a.id === id)?.openingBalance !== opening) {
        await must(db.from("accounts").update({ opening_balance: opening }).eq("id", id!));
      }
    }
    if (batch.cursor) await commitBank(batch.id, batch.cursor);
    return plan.inserts.length;
  });
}
