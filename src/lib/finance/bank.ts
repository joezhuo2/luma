import type { Transaction } from "@/contexts/AppContext";
import { accountBalances, type Account } from "@/lib/finance/finance";
import { paymentDueDay } from "@/lib/mail/mailPurchases";
import { convert, inBase, txCurrency, type Currency } from "@/lib/finance/fx";
import { daysBetween } from "@/lib/calendar/timeGrid";

export interface BankAccount {
  id: string;
  name: string;
  mask: string | null;
  type: string;
  current: number | null;
  currency: string | null;
}

export interface BankTransaction {
  id: string;
  accountId: string;
  amount: number;
  date: string;
  name: string;
  currency: string | null;
  category: string;
}

const PREFIX = "plaid:";
const MATCH_DAYS = 3;
const OWED = new Set(["credit", "loan"]);
const MOVED = /^(LOAN_PAYMENTS_CREDIT_CARD_PAYMENT|TRANSFER_(IN|OUT)_(SAVINGS|INVESTMENT_AND_RETIREMENT_FUNDS))$/;
const CARD_CREDIT = /^(TRANSFER_IN|LOAN_PAYMENTS)/;

export const isBankId = (id?: string | null) => !!id && id.startsWith(PREFIX);
export const bankSourceId = (id: string) => `${PREFIX}${id}`;
export const bankAccountName = (a: Pick<BankAccount, "name" | "mask">) => (a.mask ? `${a.name} ••${a.mask}` : a.name);
const currencyOf = (code: string | null): Currency => (code === "USD" ? "USD" : "CAD");
const cents = (n: number) => Math.round(Math.abs(n) * 100);

type Money = Pick<Transaction, "amount" | "date" | "currency" | "sourceId">;

const daysApart = (row: Money, target: Money) => Math.min(...[row.date, paymentDueDay(row.sourceId) ?? row.date].map((day) => Math.abs(daysBetween(day, target.date))));

export const sameMoney = (a: Money, b: Money) =>
  cents(a.amount) === cents(b.amount) && txCurrency(a) === txCurrency(b) && daysApart(a, b) <= MATCH_DAYS;

export const findTwin = <T extends Money>(rows: T[], target: Money, fits: (row: T) => boolean): T | undefined =>
  rows
    .filter((r) => sameMoney(r, target) && fits(r))
    .sort((a, b) => daysApart(a, target) - daysApart(b, target))[0];

export function matchAccounts(bankAccounts: BankAccount[], accounts: Account[], liveItems: ReadonlySet<string>) {
  const live = (a: Account) => !!a.plaidItem && liveItems.has(a.plaidItem);
  const taken = new Set<string>();
  const matched = new Map<string, string>();
  const create: BankAccount[] = [];
  for (const bank of bankAccounts) {
    const named = accounts.filter((a) => a.plaidName === bankAccountName(bank));
    const own = accounts.find((a) => a.plaidId === bank.id) ?? named.find((a) => !live(a) && !taken.has(a.id));
    if (own) {
      taken.add(own.id);
      matched.set(bank.id, own.id);
    } else if (!bank.mask || !named.some(live)) create.push(bank);
  }
  return { matched, create };
}

export function releasePatch(row: Transaction, accountIds: ReadonlySet<string>): Partial<Transaction> | null {
  if (![row.accountId, row.toAccountId].some((id) => !!id && accountIds.has(id))) return null;
  const kept = [row.sourceId, row.linkedId].filter((id) => !!id && !isBankId(id));
  if (!isBankId(row.sourceId) && !isBankId(row.linkedId)) return null;
  return { sourceId: kept[0] ?? null, linkedId: null };
}

interface PlanInput {
  transactions: BankTransaction[];
  removed: string[];
  bankAccounts: BankAccount[];
  vaultIds: ReadonlyMap<string, string>;
  liveAccounts: ReadonlySet<string>;
  rows: Transaction[];
  skips: ReadonlySet<string>;
  newId: () => string;
}

export function planBankImport({ transactions, removed, bankAccounts, vaultIds, liveAccounts, rows, skips, newId }: PlanInput) {
  const owed = new Set(bankAccounts.filter((a) => OWED.has(a.type)).map((a) => a.id));
  const book = rows.map((r) => ({ ...r }));
  const inserts = new Set<Transaction>();
  const movable = new Set<Transaction>();
  const changes = new Map<string, Partial<Transaction>>();
  const gone = new Set<string>();

  const change = (row: Transaction, patch: Partial<Transaction>) => {
    Object.assign(row, patch);
    if (!inserts.has(row)) changes.set(row.id, { ...changes.get(row.id), ...patch });
  };
  const byId = (id: string) => book.find((r) => r.sourceId === id || r.linkedId === id);
  const claimed = (r: Transaction) => isBankId(r.sourceId) || !!r.linkedId;

  for (const raw of removed) {
    const id = bankSourceId(raw);
    const row = byId(id);
    if (!row) continue;
    if (row.linkedId === id) change(row, { linkedId: null });
    else if (row.linkedId) change(row, { sourceId: row.linkedId, linkedId: null });
    else {
      gone.add(row.id);
      book.splice(book.indexOf(row), 1);
    }
  }

  const latest = [...new Map(transactions.map((t) => [t.id, t])).values()].sort((a, b) => a.date.localeCompare(b.date));
  for (const t of latest) {
    const sourceId = bankSourceId(t.id);
    const accountId = vaultIds.get(t.accountId);
    if (!accountId || cents(t.amount) === 0 || skips.has(sourceId) || byId(sourceId)) continue;
    const out = t.amount > 0;
    const money = { amount: cents(t.amount) / 100, date: t.date, currency: currencyOf(t.currency) };
    const moved = MOVED.test(t.category) || (!out && owed.has(t.accountId) && CARD_CREDIT.test(t.category));
    const move = { type: "transfer" as const, categoryId: "", accountId: out ? accountId : null, toAccountId: out ? null : accountId };

    if (moved || t.category.startsWith("TRANSFER_")) {
      const leg = findTwin(book, money, (r) => {
        if (r.linkedId || !isBankId(r.sourceId)) return false;
        const oneSided = r.type === "transfer" && !r.accountId !== !r.toAccountId;
        if (!oneSided && !movable.has(r)) return false;
        const legOut = r.type === "transfer" ? !!r.accountId : r.type === "expense";
        return legOut !== out && (r.accountId ?? r.toAccountId) !== accountId;
      });
      if (leg) {
        const other = leg.accountId ?? leg.toAccountId ?? null;
        movable.delete(leg);
        change(leg, { ...move, [out ? "toAccountId" : "accountId"]: other, linkedId: sourceId });
        continue;
      }
    }

    const twin = findTwin(
      book,
      money,
      (r) => !claimed(r) && (r.type === "transfer" || (r.type === "expense") === out) && (!r.accountId || r.accountId === accountId || !liveAccounts.has(r.accountId)),
    );
    if (twin) {
      if (twin.type === "transfer") change(twin, { linkedId: sourceId, [out ? "accountId" : "toAccountId"]: accountId });
      else change(twin, { linkedId: sourceId, ...(moved ? move : { accountId }) });
      continue;
    }

    const row: Transaction = {
      id: newId(),
      name: t.name,
      ...money,
      categoryId: "",
      sourceId,
      linkedId: null,
      ...(moved ? move : { type: out ? "expense" : "income", accountId, toAccountId: null }),
    };
    if (!moved && t.category.startsWith("TRANSFER_")) movable.add(row);
    inserts.add(row);
    book.push(row);
  }

  return { inserts: [...inserts], changes, gone: [...gone], book };
}

export function openingBalance(bank: BankAccount, vaultId: string, rows: Transaction[], cadPerUsd: number): number | null {
  if (bank.current === null) return null;
  const current = convert(OWED.has(bank.type) ? -bank.current : bank.current, currencyOf(bank.currency), "CAD", cadPerUsd);
  const moved = accountBalances([{ id: vaultId, name: "", openingBalance: 0 }], inBase(rows, cadPerUsd)).get(vaultId) ?? 0;
  return Math.round((current - moved) * 100) / 100;
}
