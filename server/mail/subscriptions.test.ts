import { describe, expect, it } from "vitest";
import { classify } from "./classify";

const ref = new Date("2026-12-10T12:00:00Z");
const mail = (subject: string, snippet = "", over: { from?: string; fromAddress?: string; text?: string } = {}) => ({
  from: "Acme Music",
  fromAddress: "no-reply@acmemusic.example",
  subject,
  snippet,
  ...over,
});

describe("subscriptions in mail", () => {
  it("reads a renewal with its price, period and date", () => {
    expect(classify(mail("Your subscription renews soon", "Your Premium plan renews on January 5, 2027 for $9.99/month."), ref)).toEqual({
      category: "subscription",
      confident: true,
      subscription: { kind: "renewal", service: "Acme Music", price: "$9.99", period: "month", date: "2027-01-05" },
    });
  });

  it("reads a trial about to end and skips the free part", () => {
    expect(classify(mail("Your free trial ends in 3 days", "You pay $0.00 today, then $79.00 per year.", { from: "Acme Docs Billing" }), ref).subscription).toEqual({
      kind: "trial",
      service: "Acme Docs",
      price: "$79.00",
      period: "year",
      date: "2026-12-13",
    });
  });

  it("reads a price increase", () => {
    expect(classify(mail("The price of your subscription is increasing", "It goes from $9.99 to $12.99 per month, starting February 3, 2027."), ref).subscription).toEqual({
      kind: "price",
      service: "Acme Music",
      price: "$12.99",
      oldPrice: "$9.99",
      period: "month",
      date: "2027-02-03",
    });
  });

  it("keeps a subscription receipt an order and an invoice a bill", () => {
    const receipt = classify(mail("Your receipt from Acme", "Total $20.00", { text: "Pro\nTotal $20.00\nNext billing date: January 10, 2027\nBilled monthly" }), ref);
    expect(receipt).toMatchObject({ category: "order", subscription: { kind: "receipt", price: "$20.00", period: "month", date: "2027-01-10" } });
    const invoice = classify(mail("Invoice for your annual membership", "Amount due $50.00 by December 20, 2026"), ref);
    expect(invoice).toMatchObject({ category: "bill", dueDate: "2026-12-20", subscription: { kind: "receipt", period: "year" } });
  });

  it("marks a cancelled one as ended, but not one that renews until cancelled", () => {
    expect(classify(mail("Your subscription has been cancelled"), ref).subscription?.kind).toBe("ended");
    expect(classify(mail("Membership renewed", "Your membership renews automatically until cancelled."), ref).subscription?.kind).toBe("renewal");
  });

  it.each([
    mail("Your receipt", "Order total $42.00", { text: "1 x Mug\nTotal $42.00\nManage your email subscriptions" }),
    mail("Your order has shipped", "Order #12345 is on its way"),
    mail("Start your free trial today", "Offer ends December 15"),
    mail("Your next payment is on December 15", "Car loan payment of $300.00"),
    mail("Weekly notes", "Unsubscribe or manage your subscription"),
    mail("New sign-in to your account", "Security alert from Windows"),
  ])("does not take $subject for a subscription", (input) => {
    expect(classify(input, ref).subscription).toBeUndefined();
  });

  it("hands a vague mention to the AI", () => {
    expect(classify(mail("Welcome", "Thanks for joining. Your membership is active."), ref)).toEqual({ category: "subscription", confident: false });
  });
});
