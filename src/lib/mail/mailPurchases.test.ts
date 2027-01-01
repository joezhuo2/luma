import { describe, expect, it } from "vitest";
import type { MailItem } from "@/lib/mail/mail";
import { billAlerts, isInvestmentMail, mailPurchases, mailTransfers, parseAmount, upcomingBills } from "./mailPurchases";

let seq = 0;
const mail = (over: Partial<MailItem>): MailItem => ({
  id: `m${++seq}`,
  accountId: "a",
  provider: "google",
  account: "me@example.com",
  category: "order",
  confident: true,
  classifiedBy: "rules",
  from: "Shop",
  fromAddress: "orders@shop.example",
  subject: "Your order",
  snippet: "",
  receivedAt: "2026-11-10T15:00:00Z",
  url: "https://mail.example/1",
  ...over,
});
const total = (value: string, order?: string) => [{ label: "Total", value }, ...(order ? [{ label: "Order number", value: order }] : [])];

describe("parseAmount", () => {
  it("reads the number out of a money string", () => {
    expect(parseAmount("CA$1,234.50")).toBe(1234.5);
    expect(parseAmount("45 CAD")).toBe(45);
    expect(parseAmount("€9,99/month")).toBe(9.99);
    expect(parseAmount("€1.234,56")).toBe(1234.56);
    expect(parseAmount("$1,234")).toBe(1234);
    expect(parseAmount("$0.00")).toBeNull();
    expect(parseAmount("free")).toBeNull();
    expect(parseAmount(undefined)).toBeNull();
  });
});

describe("mailPurchases", () => {
  it("takes order emails with a total, once per order", () => {
    const items = [
      mail({ id: "ship", details: total("$20.00", "A-12345"), receivedAt: "2026-11-12T15:00:00Z" }),
      mail({ id: "confirm", details: total("$20.00", "a-12345"), receivedAt: "2026-11-10T15:00:00Z" }),
      mail({ id: "plain", from: "Cafe", details: total("$4.50") }),
      mail({ id: "nototal" }),
      mail({ id: "bill", category: "bill", amount: "$80.00" }),
    ];
    expect(mailPurchases(items, new Set())).toEqual([
      { sourceId: "order:shop.example:a-12345", name: "Shop", amount: 20, date: "2026-11-10" },
      { sourceId: "mail:plain", name: "Cafe", amount: 4.5, date: "2026-11-10" },
    ]);
  });

  it("logs a card alert under the merchant, once per email", () => {
    const card = (id: string) => mail({ id, from: "Example Bank", subject: "New activity on your credit card", details: [{ label: "Total", value: "$12.34" }, { label: "Merchant", value: "ACME COFFEE" }] });
    expect(mailPurchases([card("c1"), card("c2")], new Set(["mail:c2"]))).toEqual([{ sourceId: "mail:c1", name: "ACME COFFEE", amount: 12.34, date: "2026-11-10" }]);
  });

  it("does not log a sign-in security alert", () => {
    const signIn = mail({ category: "security", from: "Example Bank", subject: "New sign-in to your account", details: undefined, amount: "$12.34" });
    expect(mailPurchases([signIn], new Set())).toEqual([]);
  });

  it("skips investments, refunds and anything already logged or dismissed", () => {
    const items = [
      mail({ id: "ws", from: "Wealthsimple", fromAddress: "support@wealthsimple.com", details: total("$500.00") }),
      mail({ id: "fill", subject: "Your order has been filled", details: total("$500.00") }),
      mail({ id: "refund", details: [...total("$9.00"), { label: "Status", value: "Refunded" }] }),
      mail({ id: "seen", details: total("$9.00") }),
      mail({ id: "seen2", details: total("$9.00", "B-99999") }),
    ];
    expect(mailPurchases(items, new Set(["mail:seen", "order:shop.example:b-99999"]))).toEqual([]);
    expect(isInvestmentMail(mail({ from: "Questrade" }))).toBe(true);
    expect(isInvestmentMail(mail({}))).toBe(false);
  });
});

describe("mailTransfers", () => {
  const transfer = (id: string, name: string, type: "income" | "expense" = "expense") => ({ id, name, amount: 27, type, receivedAt: "2026-11-10T15:00:00.000Z" });

  it("maps e-Transfers to entries and skips investment platforms and known ones", () => {
    const transfers = [transfer("g:1", "e-Transfer from YANHUA LI", "income"), transfer("g:2", "e-Transfer to Coinbase Canada Inc."), transfer("g:3", "e-Transfer to FRED XU")];
    const result = mailTransfers(transfers, new Set(["mail:g:3"]));
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ sourceId: "mail:g:1", name: "e-Transfer from YANHUA LI", amount: 27, type: "income" });
  });

  it("drops a bank withdrawal that repeats a sent e-Transfer", () => {
    const transfers = [transfer("g:1", "e-Transfer to FRED XU"), { ...transfer("g:2", "TIM HORTONS"), withdrawal: true }, { ...transfer("g:3", "Withdrawal from BMO account ending 785"), amount: 12 }];
    expect(mailTransfers(transfers, new Set()).map((t) => t.sourceId)).toEqual(["mail:g:1", "mail:g:3"]);
  });
});

describe("bills", () => {
  it("lists unpaid bills by due date and reminds the day before and on the day", () => {
    const items = [
      mail({ id: "hydro", category: "bill", from: "Hydro", amount: "$80.10", dueDate: "2026-11-20" }),
      mail({ id: "phone", category: "bill", from: "Phone", dueDate: "2026-11-19" }),
      mail({ id: "paid", category: "bill", dueDate: "2026-11-19" }),
      mail({ id: "undated", category: "bill" }),
    ];
    const bills = upcomingBills(items, new Set(["mail:paid"]));
    expect(bills.map((b) => [b.name, b.amount, b.dueDate])).toEqual([["Phone", null, "2026-11-19"], ["Hydro", 80.1, "2026-11-20"]]);
    expect(billAlerts(bills, "2026-11-18", "2026-11-19").map((a) => a.title)).toEqual(["Phone bill due tomorrow"]);
    expect(billAlerts(bills, "2026-11-20", "2026-11-21").map((a) => a.key)).toEqual(["bill-due:mail:hydro:today"]);
    expect(billAlerts(bills, "2026-11-19", "2026-11-20").map((a) => a.key)).toEqual(["bill-due:mail:phone:today", "bill-due:mail:hydro:tomorrow"]);
  });
});
