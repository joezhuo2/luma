import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Transaction } from "@/contexts/AppContext";
import type { MailItem, MailSubscription } from "@/lib/mail/mail";

const h = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }));
vi.mock("@/lib/data/localDb", () => ({ db: { from: () => ({ select: async () => ({ data: h.rows, error: null }) }) } }));

import { planBankImport } from "@/lib/finance/bank";
import { mailPurchases, subscriptionCharge, upcomingBills } from "@/lib/mail/mailPurchases";
import { subscriptions } from "@/lib/mail/subscriptions";
import { importMailTransactions } from "./mailImport";

const TODAY = "2026-12-10";
const DUE = "2026-12-12";
let rows: Transaction[] = [];
let n = 0;

const mail = (day: string, over: Partial<MailItem>): MailItem => ({
  id: `m${++n}`,
  accountId: "a1",
  provider: "google",
  account: "me@example.com",
  category: "order",
  confident: true,
  classifiedBy: "rules",
  from: "PayPal",
  fromAddress: "service@paypal.example",
  subject: "Subject",
  snippet: "",
  receivedAt: new Date(`${day}T12:00:00`).toISOString(),
  url: "https://mail.example.com",
  ...over,
});
const service = (over: Partial<MailSubscription> = {}): MailSubscription => ({ kind: "renewal", service: "Acme Music", price: "$10.99", ...over });
const bill = (amount = "$10.99") => mail("2026-12-08", { category: "bill", amount, dueDate: DUE, subscription: service({ price: amount }) });
const receipt = (day: string, amount = "$10.99", over: Partial<MailItem> = {}) => mail(day, { amount, subscription: service({ kind: "receipt", price: amount }), ...over });
const unnamed = { subscription: undefined };
const refunded = { details: [{ label: "Status", value: "Refunded" }] };

const known = () => new Set(rows.flatMap((r) => [r.sourceId, r.linkedId]).filter((id) => !!id) as string[]);
const add = async (row: Omit<Transaction, "id">) => {
  const saved = { id: `t${++n}`, ...row } as Transaction;
  rows.push(saved);
  h.rows.push({ id: saved.id, name: saved.name, amount: saved.amount, type: saved.type, date: saved.date, currency: saved.currency, source_id: saved.sourceId, linked_id: null });
  return true;
};
const importItems = (items: MailItem[]) =>
  importMailTransactions({ items, transfers: [], known: known(), rules: [], history: rows, categories: [], addTransaction: add as never, updateTransaction: async () => true });

const chargeOf = (item: MailItem, items: MailItem[]) => subscriptionCharge(subscriptions([item], items, TODAY)[0], items, known(), TODAY)!;

const LOG = {
  "The Vault's Upcoming": (b: MailItem) => upcomingBills([b], known())[0].payment(TODAY)!,
  "The Courier's Log": (b: MailItem) => {
    const { logged: _logged, ...entry } = chargeOf(b, [b]);
    return entry;
  },
};
const IMPORT = {
  "background fetch": (b: MailItem, receipts: MailItem[]) => importItems([b, ...receipts]),
  "The Vault's Sync": (_b: MailItem, receipts: MailItem[]) => importItems(receipts.filter((r) => r.category === "order")),
  "Sync, then background fetch": async (b: MailItem, receipts: MailItem[]) => {
    await importItems(receipts);
    await importItems([b, ...receipts]);
  },
};

interface Case {
  name: string;
  bill?: string;
  receipts: () => MailItem[];
  extra: number;
  settles: boolean;
  bank: { date: string; amount: number; currency?: string }[];
  bankAdds: number;
}
const CASES: Case[] = [
  { name: "one receipt", receipts: () => [receipt(DUE)], extra: 0, settles: true, bank: [{ date: DUE, amount: 10.99 }], bankAdds: 0 },
  { name: "a store receipt naming no service", receipts: () => [receipt(DUE, "$10.99", unnamed)], extra: 0, settles: true, bank: [{ date: "2026-12-15", amount: 10.99 }], bankAdds: 0 },
  { name: "two equal charges days apart", receipts: () => [receipt(DUE), receipt("2026-12-19")], extra: 1, settles: true, bank: [{ date: DUE, amount: 10.99 }, { date: "2026-12-19", amount: 10.99 }], bankAdds: 1 },
  { name: "another currency", bill: "CA$10.99", receipts: () => [receipt(DUE, "US$10.99")], extra: 1, settles: false, bank: [{ date: DUE, amount: 10.99, currency: "USD" }], bankAdds: 1 },
  { name: "a payment in US dollars", bill: "US$10.99", receipts: () => [receipt(DUE, "$10.99 USD")], extra: 0, settles: true, bank: [{ date: DUE, amount: 10.99, currency: "USD" }], bankAdds: 0 },
  { name: "a refund", receipts: () => [receipt(DUE, "$10.99", refunded)], extra: 0, settles: false, bank: [{ date: DUE, amount: -10.99 }], bankAdds: 1 },
];

const bankAdds = (charges: Case["bank"]) =>
  planBankImport({
    transactions: charges.map((c, i) => ({ id: `p${i}`, accountId: "pc", name: "PAYPAL", category: "ENTERTAINMENT", currency: "CAD", ...c })),
    removed: [],
    bankAccounts: [{ id: "pc", name: "Chequing", mask: null, type: "depository", current: null, currency: "CAD" }],
    vaultIds: new Map([["pc", "c"]]),
    liveAccounts: new Set(["c"]),
    rows,
    skips: new Set(),
    newId: () => `b${++n}`,
  }).inserts.length;

beforeEach(() => {
  rows = [];
  h.rows = [];
});

describe.each(CASES)("every caller agrees on $name", ({ bill: amount, receipts, extra, settles, bank, bankAdds: added }) => {
  describe.each(Object.entries(LOG))("logged with %s", (_log, log) => {
    it.each(Object.entries(IMPORT))("then imported by %s", async (_import, run) => {
      const b = bill(amount);
      const mails = receipts();
      await add({ ...log(b), type: "expense", categoryId: "" });
      await run(b, mails);
      expect(rows).toHaveLength(1 + extra);
      await run(b, mails);
      expect(rows).toHaveLength(1 + extra);
      expect(mailPurchases([b, ...mails], known())).toHaveLength(0);
      expect(upcomingBills([b, ...mails], known())).toHaveLength(0);
      expect(chargeOf(b, [b, ...mails]).logged).toBe(true);
    });

    it("then met by the bank import", async () => {
      await add({ ...log(bill(amount)), type: "expense", categoryId: "" });
      expect(bankAdds(bank)).toBe(added);
    });
  });

  it.each(Object.entries(IMPORT))("receipt first, imported by %s, then offered for logging", async (_import, run) => {
    const b = bill(amount);
    const mails = receipts();
    await run(b, mails);
    expect(rows).toHaveLength(mails.filter((m) => !m.details).length);
    expect(upcomingBills([b, ...mails], known())).toHaveLength(settles ? 0 : 1);
    expect(chargeOf(b, [b, ...mails]).logged).toBe(settles);
  });
});

it("keeps the currency the mail names", async () => {
  await importItems([receipt(DUE, "US$10.99"), receipt("2026-12-19", "$5.00")]);
  expect(rows.map((r) => r.currency)).toEqual(["USD", undefined]);
  expect(upcomingBills([bill("US$10.99")], new Set())[0].payment(TODAY)).toMatchObject({ currency: "USD", amount: 10.99 });
});
