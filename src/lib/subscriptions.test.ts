import { describe, expect, it } from "vitest";
import type { MailItem, MailSubscription } from "./mail";
import { mailPurchases, subscriptionCharge, upcomingBills } from "./mailPurchases";
import { subscriptions } from "./subscriptions";

let n = 0;
const mail = (day: string, subscription: MailSubscription | undefined, over: Partial<MailItem> = {}): MailItem => ({
  id: `m${++n}`,
  accountId: "a1",
  provider: "google",
  account: "me@example.com",
  category: "subscription",
  confident: true,
  classifiedBy: "rules",
  from: subscription?.service ?? "Shop",
  fromAddress: "billing@example.com",
  subject: "Subject",
  snippet: "",
  receivedAt: new Date(`${day}T12:00:00`).toISOString(),
  url: "https://mail.example.com",
  subscription,
  ...over,
});
const TODAY = "2026-12-10";
const none = new Set<string>();
const oldId = (payee: string, cents: number, due: string, mailId: string) => `paid:${payee}:${cents}:${TODAY}:${due}:${mailId}`;

describe("subscriptions", () => {
  it("lists each service once, what comes next first, and leaves out one-off and ended ones", () => {
    const items = [
      mail("2026-12-01", { kind: "renewal", service: "Acme Music", price: "$9.99", period: "month", date: "2027-01-05" }),
      mail("2026-11-05", { kind: "receipt", service: "ACME Music", price: "$8.99" }, { category: "order" }),
      mail("2026-12-08", { kind: "trial", service: "Acme Docs", price: "$79", date: "2026-12-12" }),
      mail("2026-12-02", { kind: "receipt", service: "Undated" }, { category: "order" }),
      mail("2026-12-03", { kind: "ended", service: "Gone" }),
      mail("2026-11-03", { kind: "renewal", service: "Gone", date: "2026-12-20" }),
      mail("2026-12-04", undefined, { category: "order" }),
    ];
    const list = subscriptions(items, items, TODAY);
    expect(list.map((s) => [s.key, s.next, s.trial, s.price])).toEqual([
      ["acme docs", "2026-12-12", true, "$79"],
      ["acme music", "2027-01-05", false, "$9.99"],
      ["undated", undefined, false, undefined],
    ]);
  });

  it("works out the next renewal from the period, also at the end of a month", () => {
    const [s] = subscriptions([mail("2026-10-31", { kind: "receipt", service: "Acme", period: "month" }, { category: "order" })], [], "2026-11-10");
    expect(s).toMatchObject({ next: "2026-11-30", estimated: true });
    const [year] = subscriptions([mail("2026-10-31", { kind: "renewal", service: "Acme", period: "year", date: "2026-11-05" })], [], TODAY);
    expect(year).toMatchObject({ next: "2027-11-05", estimated: true });
  });

  it("shows the old price until an increase starts", () => {
    const items = [mail("2026-12-05", { kind: "price", service: "Acme", price: "$12.99", oldPrice: "$9.99", date: "2027-02-03" })];
    expect(subscriptions(items, items, TODAY)[0]).toMatchObject({ price: "$9.99", priceChange: { from: "$9.99", to: "$12.99", date: "2027-02-03" } });
    expect(subscriptions(items, items, "2027-02-10")[0]).toMatchObject({ price: "$12.99" });
  });
});

describe("logging by hand", () => {
  const charge = (item: MailItem, items = [item], known: ReadonlySet<string> = none, today = TODAY) => subscriptionCharge(subscriptions([item], items, today)[0], items, known, today);
  const notice = mail("2026-12-01", { kind: "renewal", service: "Acme Music", price: "$9.99", date: "2026-12-05" });
  const receipt = (day: string, amount = "$9.99", over: Partial<MailItem> = {}) => mail(day, { kind: "receipt", service: "Acme Music", price: amount }, { category: "order", from: "Acme Music Billing", amount, ...over });

  it("counts a logged renewal once when its receipt arrives, also with tax on it", () => {
    const logged = charge(notice)!;
    expect(logged).toMatchObject({ name: "Acme Music", amount: 9.99, date: "2026-12-05", logged: false });
    const known = new Set([logged.sourceId]);
    expect(charge(notice, [notice], known)?.logged).toBe(true);
    for (const r of [receipt("2026-12-06"), receipt("2026-12-06", "$11.29")]) {
      expect(mailPurchases([notice, r], none)).toHaveLength(1);
      expect(mailPurchases([notice, r], known)).toHaveLength(0);
      expect(charge(r, [notice, r], known)?.logged).toBe(true);
    }
  });

  it("offers nothing to log when the receipt came first", () => {
    const early = receipt("2026-12-04");
    expect(charge(notice, [notice, early], new Set([`mail:${early.id}`]))?.logged).toBe(true);
    expect(charge(notice, [notice, receipt("2026-11-05")])?.logged).toBe(false);
  });

  it("keeps separate purchases: another shop, amount, week, or a second one the same day", () => {
    const known = new Set([charge(notice)!.sourceId]);
    const separate = [
      mail("2026-12-05", undefined, { category: "order", from: "Other Shop", amount: "$9.99" }),
      mail("2026-12-05", undefined, { category: "order", from: "Acme Music", amount: "$12.49" }),
      receipt("2026-12-15"),
      receipt("2026-12-05", "$25.00"),
    ];
    for (const item of separate) expect(mailPurchases([item], known)).toHaveLength(1);
    const first = receipt("2026-12-05");
    const second = receipt("2026-12-06");
    expect(mailPurchases([first, second], known).map((p) => p.sourceId)).toEqual([`mail:${second.id}`]);
  });

  it("gives a payment to the receipt with its exact amount, and to none that was imported before", () => {
    const paid = new Set([oldId("acmemusic", 1099, TODAY, "x")]);
    const other = receipt(TODAY, "$12.49");
    const own = receipt("2026-12-11", "$10.99");
    expect(mailPurchases([other, own], paid).map((p) => p.sourceId)).toEqual([`mail:${other.id}`]);
    expect(mailPurchases([receipt(TODAY, "$12.99")], paid)).toHaveLength(1);
    const imported = receipt(TODAY, "$10.99");
    expect(mailPurchases([imported, receipt("2026-12-12", "$10.99")], new Set([...paid, `mail:${imported.id}`]))).toHaveLength(0);
  });

  it("logs what a receipt charged, and nothing for a refund", () => {
    const r = receipt("2026-12-09", "$9.99", { amount: undefined, details: [{ label: "Total", value: "$11.29" }] });
    expect(charge(r)).toMatchObject({ amount: 11.29, sourceId: `mail:${r.id}` });
    expect(charge(receipt("2026-12-09", "$9.99", { details: [{ label: "Status", value: "Refunded" }] }))).toBeNull();
  });

  it("knows a store's service from the bill, the renewal and a receipt that only names the store", () => {
    const bill = mail("2026-12-09", { kind: "receipt", service: "Acme Cloud", price: "$10.99" }, { category: "bill", from: "Apple", amount: "$10.99", dueDate: "2027-01-05" });
    const paidFor = (service?: string) => mail("2026-12-11", service ? { kind: "receipt", service, price: "$10.99" } : undefined, { category: "order", from: "Apple", amount: "$10.99" });
    const [open] = upcomingBills([bill], none);
    for (const id of [open.payment(TODAY)!.sourceId, oldId("acmecloud", 1099, "2027-01-05", bill.id), oldId("apple", 1099, "2027-01-05", bill.id)]) {
      const known = new Set([id]);
      expect(charge(bill, [bill], known)?.logged).toBe(true);
      expect(mailPurchases([bill, paidFor()], known)).toHaveLength(0);
    }
    const known = new Set([charge(bill)!.sourceId]);
    expect(upcomingBills([bill], known)).toHaveLength(0);
    expect(mailPurchases([bill, paidFor("Acme Cloud")], known)).toHaveLength(0);
    expect(mailPurchases([bill, paidFor("Acme Music")], known)).toHaveLength(1);
  });

  it("settles every notice of a logged renewal, but not another bill", () => {
    const bill = (over: Partial<MailItem> = {}) =>
      mail("2026-12-08", { kind: "renewal", service: "Acme Music", price: "$9.99" }, { category: "bill", amount: "$9.99", dueDate: "2026-12-12", ...over });
    const [first, second] = [bill(), bill({ from: "Acme Music Billing", subscription: undefined, amount: "$11.29" })];
    const known = new Set([charge(first)!.sourceId]);
    expect(upcomingBills([first, second], none)).toHaveLength(2);
    expect(upcomingBills([first, second], known)).toHaveLength(0);
    for (const other of [bill({ dueDate: "2027-01-12" }), bill({ amount: "$25.00" })]) expect(upcomingBills([first, other], known)).toHaveLength(1);
  });

  it("treats bills the same way in both directions", () => {
    const bill = mail("2026-12-09", undefined, { category: "bill", from: "Acme Power", amount: "$80.10", dueDate: "2026-12-20" });
    const paid = (day: string, amount = "$80.10", from = "Acme Power Billing") => mail(day, undefined, { category: "order", from, amount });
    const [open] = upcomingBills([bill], none);
    const known = new Set([open.payment(TODAY)!.sourceId]);
    expect(upcomingBills([bill], known)).toHaveLength(0);
    expect(mailPurchases([bill, paid("2026-12-11")], known)).toHaveLength(0);
    expect(mailPurchases([bill, paid("2026-12-21")], known)).toHaveLength(0);
    expect(mailPurchases([bill, paid("2026-12-15")], known)).toHaveLength(1);
    expect(mailPurchases([bill, paid("2026-12-11", "$81.00")], known)).toHaveLength(1);
    expect(mailPurchases([bill, paid("2026-12-11")], new Set([`mail:${bill.id}`]))).toHaveLength(1);

    expect(upcomingBills([bill, paid("2026-12-19")], none)).toHaveLength(0);
    for (const other of [paid("2026-12-10"), paid("2026-12-19", "$20.00"), paid("2026-12-19", "$80.10", "Other Shop")]) expect(upcomingBills([bill, other], none)).toHaveLength(1);
  });

  it("reads a broken payment id without failing", () => {
    const r = receipt(TODAY);
    for (const id of ["paid:", "paid:v2:a:b", oldId("%E0%A4%A", 999, TODAY, "x"), `paid:v2:%:%:999:-:bill:${TODAY}:${TODAY}:x`]) expect(mailPurchases([r], new Set([id]))).toHaveLength(1);
  });

  it("offers a remembered subscription only near its renewal, and needs a price", () => {
    const kept = mail("2026-01-05", { kind: "receipt", service: "Acme", price: "$50", period: "year", date: "2027-01-05" }, { kept: true });
    expect(charge(kept, [])).toBeNull();
    expect(charge(kept, [], none, "2027-01-02")).toMatchObject({ amount: 50, date: "2027-01-02", logged: false });
    expect(charge(mail("2026-12-09", { kind: "renewal", service: "Acme" }))).toBeNull();
  });
});
