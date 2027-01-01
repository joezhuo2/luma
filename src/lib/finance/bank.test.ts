import { describe, expect, it } from "vitest";
import type { Transaction } from "@/contexts/AppContext";
import { matchAccounts, openingBalance, planBankImport, releasePatch, type BankAccount, type BankTransaction } from "./bank";

const chequing: BankAccount = { id: "pc", name: "Chequing", mask: "785", type: "depository", current: 500, currency: "CAD" };
const visa: BankAccount = { id: "pv", name: "Visa", mask: "111", type: "credit", current: 200, currency: "CAD" };
const bank = (over: Partial<BankTransaction>): BankTransaction => ({ id: "p1", accountId: "pc", amount: 12.5, date: "2026-12-10", name: "Tim Hortons", currency: "CAD", category: "FOOD_AND_DRINK_COFFEE", ...over });
const row = (over: Partial<Transaction>): Transaction => ({ id: "r1", name: "Coffee", amount: 12.5, type: "expense", categoryId: "food", date: "2026-12-09", ...over });

const plan = (transactions: BankTransaction[], rows: Transaction[] = [], over: { removed?: string[]; skips?: string[] } = {}) => {
  let n = 0;
  return planBankImport({
    transactions,
    removed: over.removed ?? [],
    bankAccounts: [chequing, visa],
    vaultIds: new Map([["pc", "c"], ["pv", "v"]]),
    liveAccounts: new Set(["c", "v"]),
    rows,
    skips: new Set(over.skips),
    newId: () => `n${++n}`,
  });
};

describe("planBankImport", () => {
  it("adds money out as an expense and money in as income, once", () => {
    const { inserts } = plan([bank({}), bank({}), bank({ id: "p2", amount: -900, name: "Payroll", category: "INCOME_WAGES", currency: "USD" })]);
    expect(inserts).toMatchObject([
      { name: "Tim Hortons", amount: 12.5, type: "expense", accountId: "c", sourceId: "plaid:p1", currency: "CAD" },
      { name: "Payroll", amount: 900, type: "income", accountId: "c", sourceId: "plaid:p2", currency: "USD" },
    ]);
    expect(plan([bank({})], inserts).inserts).toEqual([]);
  });

  it("never brings back a transaction the user deleted", () => {
    expect(plan([bank({})], [], { skips: ["plaid:p1"] }).inserts).toEqual([]);
  });

  it("links a purchase already logged from mail, one row per purchase", () => {
    const { inserts, changes } = plan([bank({}), bank({ id: "p2", date: "2026-12-11" })], [row({ sourceId: "mail:1" })]);
    expect([...changes]).toEqual([["r1", { linkedId: "plaid:p1", accountId: "c" }]]);
    expect(inserts.map((t) => t.sourceId)).toEqual(["plaid:p2"]);
  });

  it("does not link a different currency, direction or a far date", () => {
    for (const other of [row({ currency: "USD" }), row({ type: "income" }), row({ date: "2026-12-01" })]) {
      expect(plan([bank({})], [other]).inserts).toHaveLength(1);
    }
  });

  it("logs a card payment seen on both sides as one transfer", () => {
    const { inserts } = plan([
      bank({ id: "out", amount: 600, category: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }),
      bank({ id: "in", accountId: "pv", amount: -600, date: "2026-12-11", category: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }),
    ]);
    expect(inserts).toMatchObject([{ type: "transfer", accountId: "c", toAccountId: "v", sourceId: "plaid:out", linkedId: "plaid:in" }]);
  });

  it("completes a card payment whose other side arrives in a later sync", () => {
    const first = plan([bank({ id: "out", amount: 600, category: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" })]).inserts;
    const { inserts, changes } = plan([bank({ id: "in", accountId: "pv", amount: -600, category: "TRANSFER_IN_ACCOUNT_TRANSFER" })], first);
    expect(inserts).toEqual([]);
    expect(changes.get("n1")).toMatchObject({ accountId: "c", toAccountId: "v", linkedId: "plaid:in" });
  });

  it("keeps an e-Transfer to someone else as an expense", () => {
    expect(plan([bank({ amount: 40, category: "TRANSFER_OUT_ACCOUNT_TRANSFER" })]).inserts).toMatchObject([{ type: "expense", accountId: "c" }]);
  });

  it("deletes a row the bank took back, but only unlinks one that also came from mail", () => {
    const { gone, changes } = plan([], [row({ id: "a", sourceId: "plaid:x" }), row({ id: "b", sourceId: "mail:1", linkedId: "plaid:y" })], { removed: ["x", "y", "unknown"] });
    expect(gone).toEqual(["a"]);
    expect([...changes]).toEqual([["b", { linkedId: null }]]);
  });

  it("matches old rows again after a disconnect and reconnect", () => {
    const old = row({ sourceId: "plaid:old", accountId: "c" });
    const released = { ...old, ...releasePatch(old, new Set(["c"])) };
    expect(released).toMatchObject({ sourceId: null, linkedId: null });
    expect(plan([bank({ id: "new" })], [released]).inserts).toEqual([]);
    expect(releasePatch(row({ sourceId: "plaid:z", linkedId: "mail:1", accountId: "c" }), new Set(["c"]))).toEqual({ sourceId: "mail:1", linkedId: null });
    expect(releasePatch(old, new Set(["other"]))).toBeNull();
  });
});

describe("matchAccounts", () => {
  const saved = { id: "c", name: "My chequing", openingBalance: 0, plaidId: "gone", plaidItem: "i1", plaidName: "Chequing ••785" };

  it("reuses the account of a bank that was disconnected", () => {
    expect([...matchAccounts([chequing], [saved], new Set(["i2"])).matched]).toEqual([["pc", "c"]]);
  });

  it("ignores an account that is already synced through another connection", () => {
    const { matched, create } = matchAccounts([chequing, visa], [saved], new Set(["i1", "i2"]));
    expect(matched.size).toBe(0);
    expect(create).toEqual([visa]);
  });
});

describe("openingBalance", () => {
  it("makes the Vault balance equal the bank's, with card debt as negative", () => {
    expect(openingBalance(chequing, "c", [row({ accountId: "c" })], 1.4)).toBe(512.5);
    expect(openingBalance(visa, "v", [row({ accountId: "v", currency: "USD", amount: 10 })], 1.4)).toBe(-186);
    expect(openingBalance({ ...visa, current: null }, "v", [], 1.4)).toBeNull();
  });
});
