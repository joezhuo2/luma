import { describe, expect, it } from "vitest";
import type { MailItem, MailSubscription } from "./mail";
import { mailPurchases, subscriptionCharge } from "./mailPurchases";
import { hiddenSubscriptionId, subscriptions } from "./subscriptions";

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

describe("subscriptions", () => {
  it("lists each service once, what comes next first, and leaves out one-off, ended and hidden ones", () => {
    const items = [
      mail("2026-12-01", { kind: "renewal", service: "Acme Music", price: "$9.99", period: "month", date: "2027-01-05" }),
      mail("2026-11-05", { kind: "receipt", service: "ACME Music", price: "$8.99" }, { category: "order" }),
      mail("2026-12-08", { kind: "trial", service: "Acme Docs", price: "$79", date: "2026-12-12" }),
      mail("2026-12-02", { kind: "receipt", service: "Undated" }, { category: "order" }),
      mail("2026-12-03", { kind: "ended", service: "Gone" }),
      mail("2026-11-03", { kind: "renewal", service: "Gone", date: "2026-12-20" }),
      mail("2026-12-03", { kind: "renewal", service: "Wrong", date: "2026-12-11" }),
      mail("2026-12-04", undefined, { category: "order" }),
    ];
    const list = subscriptions(items, new Set([hiddenSubscriptionId("wrong")]), TODAY);
    expect(list.map((s) => [s.key, s.next, s.trial, s.price])).toEqual([
      ["acme docs", "2026-12-12", true, "$79"],
      ["acme music", "2027-01-05", false, "$9.99"],
      ["undated", undefined, false, undefined],
    ]);
  });

  it("works out the next renewal from the period, also at the end of a month", () => {
    const [s] = subscriptions([mail("2026-10-31", { kind: "receipt", service: "Acme", period: "month" }, { category: "order" })], none, "2026-11-10");
    expect(s).toMatchObject({ next: "2026-11-30", estimated: true });
    const [year] = subscriptions([mail("2026-10-31", { kind: "renewal", service: "Acme", period: "year", date: "2026-11-05" })], none, TODAY);
    expect(year).toMatchObject({ next: "2027-11-05", estimated: true });
  });

  it("shows the old price until an increase starts", () => {
    const items = [mail("2026-12-05", { kind: "price", service: "Acme", price: "$12.99", oldPrice: "$9.99", date: "2027-02-03" })];
    expect(subscriptions(items, none, TODAY)[0]).toMatchObject({ price: "$9.99", priceChange: { from: "$9.99", to: "$12.99", date: "2027-02-03" } });
    expect(subscriptions(items, none, "2027-02-10")[0]).toMatchObject({ price: "$12.99" });
  });
});

describe("logging a renewal", () => {
  const notice = mail("2026-12-01", { kind: "renewal", service: "Acme Music", price: "$9.99", date: "2026-12-05" });

  it("logs a renewal once, and not again from its receipt", () => {
    const [s] = subscriptions([notice], none, TODAY);
    const charge = subscriptionCharge(s, none, TODAY);
    expect(charge).toEqual({ sourceId: "renewal:acme music:2026-12-05", name: "Acme Music", amount: 9.99, date: "2026-12-05", logged: false });
    const known = new Set([charge!.sourceId]);
    expect(subscriptionCharge(s, known, TODAY)?.logged).toBe(true);
    const receipt = mail("2026-12-06", { kind: "receipt", service: "Acme Music", price: "$9.99" }, { category: "order", amount: "$9.99" });
    expect(mailPurchases([receipt], none)).toHaveLength(1);
    expect(mailPurchases([receipt], known)).toHaveLength(0);
  });

  it("shares the bill's own id, dates a future one today, and needs a price", () => {
    const bill = mail("2026-12-09", { kind: "receipt", service: "Acme", price: "$5", date: "2026-12-20" }, { category: "bill" });
    expect(subscriptionCharge(subscriptions([bill], none, TODAY)[0], none, TODAY)).toMatchObject({ sourceId: `mail:${bill.id}`, date: TODAY });
    expect(subscriptionCharge(subscriptions([mail("2026-12-09", { kind: "renewal", service: "Acme" })], none, TODAY)[0], none, TODAY)).toBeNull();
  });
});
