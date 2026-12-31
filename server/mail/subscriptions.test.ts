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

  it.each([
    mail("Refund for your subscription payment", "We sent $9.99 back to your card."),
    mail("Your subscription payment failed", "Update your card to keep Premium for $9.99/month."),
    mail("Netflix is raising the price of its Premium plan to $24.99", "The increase starts in January.", { from: "The Verge" }),
    mail("Your receipt", "Total $42.00", { text: "1 x Mug\nTotal $42.00\nJoin Acme Plus today. Your membership renews automatically at $9.99/month." }),
    mail("Your receipt", "Total $42.00. Become a member: the annual membership auto-renews at $49."),
    mail("Action needed: update your payment method", "There was a problem with your last payment for your Premium subscription. $9.99"),
    mail("A note about your Premium plan", "Thanks for your payment. We're having trouble with your current billing information."),
    mail("You've got a refund", "We've sent back $9.99 you paid for your Premium plan"),
    mail("Your Premium plan payment", "We've issued you a refund of $9.99."),
    mail("Spotify price increase: what your subscription will cost", "From $10.99 to $12.99 a month", { from: "Tech Weekly", fromAddress: "news@techweekly.example" }),
    mail("Thank you for your interest in the Membership Services Intern position", "We will be in touch.", { from: "Northwind" }),
  ])("does not list $subject", (input) => {
    expect(classify(input, ref).subscription).toBeUndefined();
  });

  it.each([
    mail("Your Premium plan receipt", "Thanks for your payment of $9.99. Read how to get a refund for your purchase."),
    mail("Your Premium plan receipt", "Payment of $9.99 received. If your payment failed before, no action is needed. Refunds are available for 14 days."),
    mail("Your Premium plan renews on January 5", "We charge $9.99. You can update your payment method at any time."),
    mail("Upcoming price increase for your subscription", "From $9.99 to $12.99 per month"),
    mail("Acme Music price change", "The price of your subscription is increasing to $12.99"),
  ])("still lists $subject: $snippet", (input) => {
    expect(classify(input, ref).subscription).toBeDefined();
  });

  it.each([
    ["Your Premium subscription renews on January 5", "Keep standing out to hiring managers."],
    ["Your Premium subscription renews on January 5", "Get an interview: message a hiring manager and see other candidates."],
    ["Your Acme Pro trial ends in 3 days", "Thanks for your interest in Acme Pro."],
    ["Your 7-day trial is ending", "See how you compare with other applicants."],
  ])("lets a clear notice beat job words in the preview: %s, %s", (subject, snippet) => {
    expect(classify(mail(subject, snippet), ref)).toMatchObject({ category: "subscription", confident: true, subscription: {} });
  });

  it("asks the AI when a notice with job words has no date", () => {
    for (const subject of ["Your trial is ending", "Your Premium plan will renew"]) {
      expect(classify(mail(subject, "Keep standing out to hiring managers."), ref)).toEqual({ category: "subscription", confident: false });
    }
  });

  it("keeps real job mail out, also with a date in the subject", () => {
    for (const input of [
      mail("Your trial shift ends on January 5", "Thank you for applying."),
      mail("Internship renewal ends January 5", "Your interest in our membership team"),
      mail("Interview for the Membership role on January 5", "The Pro plan team renews its interest"),
    ]) expect(classify(input, ref).subscription).toBeUndefined();
  });

  it("leaves job mail that no rule knows out", () => {
    expect(classify(mail("Thank you for your interest in the Membership Services Intern position", "", { from: "Northwind" }), ref).category).toBeNull();
  });

  it("ends one that stops on a date, unless it only might", () => {
    const kind = (subject: string, snippet = "") => classify(mail(subject, snippet), ref).subscription?.kind;
    expect(kind("Your subscription will end on January 5", "You keep access until then and you won't be charged again.")).toBe("ended");
    expect(kind("Your membership", "It stops soon. You will not be charged again.")).toBe("ended");
    expect(kind("Your Premium plan renews on January 5", "Cancel before then and you won't be charged again.")).toBe("renewal");
    expect(kind("Your free trial ends on January 5", "Cancel before then and you won't be charged.")).toBe("trial");
  });

  it("leaves weak job mail to the job rules and the AI", () => {
    const job = classify(mail("Your interview with the Pro Plan team", "Thank you for your time. Your Pro plan interview is on January 5."), ref);
    expect(job).toMatchObject({ category: "job" });
    expect(job.subscription).toBeUndefined();
    expect(classify(mail("Your interview with the Pro Plan team", "Thanks for booking"), ref)).toMatchObject({ category: "job", confident: false });
  });

  it("names the service a store bills for", () => {
    const service = (subject: string, text = "") => classify(mail(subject, "", { from: "Apple", fromAddress: "no_reply@email.apple.example", text }), ref).subscription?.service;
    expect(service("Your subscription to Acme Music renews on January 5")).toBe("Acme Music");
    expect(service("Your Acme Fit+ subscription renews on January 9")).toBe("Acme Fit+");
    expect(service("Your receipt from Apple", "Report a Problem\nAcme Cloud\nIndividual (Monthly)\nRenews January 5, 2027\n$3.99")).toBe("Acme Cloud");
    expect(service("Your Premium subscription renews on January 9")).toBe("Apple");
    expect(service("Your receipt from Apple", "Acme Cloud+ with 200 GB of storage (Monthly)\nRenews January 5, 2027")).toBe("Acme Cloud+");
    const store = (from: string, text: string) => classify(mail("Your receipt", "", { from, fromAddress: "no-reply@store.example", text }), ref).subscription?.service;
    const next = "\nNext billing date January 20, 2027";
    expect(store("Google Play", `YouTube Premium (YouTube)\n$12.99/month${next}`)).toBe("YouTube Premium");
    expect(store("Google Play", `YouTube Premium (YouTube) $12.99/month\nAuto-renewing subscription${next}`)).toBe("YouTube Premium");
    expect(store("Google Play", `Order number: 123\nTotal: $12.99/month\nVisa-1234${next}`)).toBe("Google Play");
    expect(store("PayPal", `Merchant Spotify\nTotal $11.99 CAD${next}`)).toBe("Spotify");
    expect(store("PayPal", `Jane Doe\nTotal $11.99 CAD${next}`)).toBe("PayPal");
  });

  it("counts days from the reader's own day and reads decimal commas", () => {
    const late = new Date(2026, 11, 10, 21, 0);
    expect(classify(mail("Your subscription renews tomorrow", "€1.234,56/year"), late).subscription).toMatchObject({ date: "2026-12-11", price: "€1.234,56" });
  });

  it("hands a vague mention to the AI", () => {
    expect(classify(mail("Welcome", "Thanks for joining. Your membership is active."), ref)).toEqual({ category: "subscription", confident: false });
  });
});
