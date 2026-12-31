import { describe, expect, it } from "vitest";
import { AMOUNT, classify, extractCompany, extractDeliveryDate, extractDueDate } from "./classify";
import { extractOrderDetails } from "./details";

const ref = new Date("2026-11-10T12:00:00Z");
const mail = (from: string, fromAddress: string, subject: string, snippet = "") => ({
  from,
  fromAddress,
  subject,
  snippet,
});

describe("classify", () => {
  it.each([
    [
      "bill",
      mail("Hydro One", "billing@hydroone.com", "Your bill is ready", "Amount due: $42.10. Payment due on Nov 20."),
      { category: "bill", confident: true, amount: "$42.10", dueDate: "2026-11-20" },
    ],
    [
      "job",
      mail("Stripe Hiring Team", "no-reply@greenhouse.io", "Thank you for applying to Stripe", "We received your application"),
      { category: "job", confident: true, company: "Stripe", jobStatus: "applied" },
    ],
    [
      "order",
      mail("Amazon.ca", "shipment-tracking@amazon.ca", "Your order has shipped", "Track your package"),
      { category: "order", confident: true, orderStatus: "shipped" },
    ],
    [
      "security",
      mail("Google", "no-reply@accounts.google.com", "Security alert", "New sign-in from Windows. If this was you, ignore"),
      { category: "security", confident: true },
    ],
  ])("classifies a %s email", (_, input, expected) => {
    expect(classify(input, ref)).toEqual(expected);
  });

  it.each([
    ["interview", "Interview invitation", "We'd like to schedule a call"],
    ["offer", "Your offer letter", "We are pleased to offer you the role"],
    ["rejected", "Your application", "Unfortunately we have decided to move forward with other candidates"],
    ["update", "Your application status", "Your application status has changed"],
  ])("reads job status %s", (status, subject, snippet) => {
    expect(classify(mail("Acme Recruiting", "jobs@acme.com", subject, snippet), ref).jobStatus).toBe(status);
  });

  it.each([
    mail("LinkedIn Job Alerts", "jobalerts-noreply@linkedin.com", "Software engineer: 30 new jobs", "Your application"),
    mail("Indeed", "alert@indeed.com", "Jobs you may like at Shopify", "Interview tips"),
    mail("Old Navy", "orders@oldnavy.com", "40% off your next order", "Your order"),
    mail("Best Buy", "news@bestbuy.ca", "Black Friday sale: order now", "Track your order"),
  ])("ignores marketing look-alikes ($subject)", (input) => {
    expect(classify(input, ref).category).toBeNull();
  });

  it("returns null without any signal", () => {
    expect(classify(mail("Mom", "mom@gmail.com", "Dinner Sunday?", "Bring dessert"), ref)).toEqual({
      category: null,
      confident: false,
    });
  });

  it("is not confident on a weak match", () => {
    expect(classify(mail("Someone", "a@b.com", "Re: the invoice", "see attached"), ref)).toMatchObject({
      category: "bill",
      confident: false,
    });
  });

  it("is not confident on a tie", () => {
    const result = classify(mail("Someone", "a@b.com", "Order and invoice", ""), ref);
    expect(result.category).not.toBeNull();
    expect(result.confident).toBe(false);
  });
});

describe("extractDueDate", () => {
  it.each([
    ["Payment due by 2026-12-01", "2026-12-01"],
    ["due on November 20, 2026", "2026-11-20"],
    ["Pay by Friday, Dec 5", "2026-12-05"],
    ["due 3 January", "2027-01-03"],
    ["Amount due: $42.10 by 11/25/2026", "2026-11-25"],
    ["Statement date November 1", undefined],
    ["due on Feb 30", undefined],
  ])("%s -> %s", (text, expected) => {
    expect(extractDueDate(text, ref)).toBe(expected);
  });
});

describe("order tracking", () => {
  it.each([
    ["Arriving Thursday", "2026-11-12"],
    ["Your package arrives tomorrow", "2026-11-11"],
    ["Estimated delivery: November 20", "2026-11-20"],
    ["Expected by 2026-12-01", "2026-12-01"],
    ["Thanks for your order", undefined],
  ])("%s -> %s", (text, expected) => {
    expect(extractDeliveryDate(text, ref)).toBe(expected);
  });

  it("reads the status and the arrival date of an order email", () => {
    const shipped = classify(mail("Amazon.ca", "shipment-tracking@amazon.ca", "Shipped: your order", "Arriving November 14"), ref);
    expect(shipped).toMatchObject({ category: "order", orderStatus: "shipped", deliveryDate: "2026-11-14" });
    const out = classify(mail("Canada Post", "tracking@canadapost.ca", "Your package is out for delivery"), ref);
    expect(out).toMatchObject({ orderStatus: "out", deliveryDate: "2026-11-10" });
    const done = classify(mail("Amazon.ca", "order-update@amazon.ca", "Delivered: your order", "Your package was delivered today"), ref);
    expect(done.orderStatus).toBe("delivered");
    expect(done.deliveryDate).toBeUndefined();
  });
});

describe("extractCompany", () => {
  it.each([
    ["Stripe Recruiting", "no-reply@greenhouse.io", "Stripe"],
    ["Jane Doe at Shopify", "jane@hire.lever.co", "Shopify"],
    ["no-reply", "careers@acme.com", "Acme"],
    ["", "no-reply@myworkdayjobs.com", undefined],
    ["", "someone@gmail.com", undefined],
    ["LinkedIn", "jobs-noreply@linkedin.com", undefined],
  ])("%s <%s> -> %s", (from, address, expected) => {
    expect(extractCompany(from, address)).toBe(expected);
  });
});

describe("card transaction alerts", () => {
  const bank = (subject: string, snippet = "") => mail("Example Bank", "alerts@bank.example", subject, snippet);
  const body = "New activity on your credit card\nThere's been a transaction on your credit card for:\nAmount: $12.34\nCredit card: Ending in 1234\nAt: ACME COFFEE";

  it.each([
    bank("New activity on your credit card", "There's been a transaction on your credit card for: Amount: $12.34"),
    bank("Transaction on your credit card"),
    bank("Purchase on your card", "A purchase was made on your Visa card"),
    bank("Your card was charged", "$5.00 at Cafe"),
    bank("Credit card transaction alert"),
    bank("BMO Credit Card Alert", "BMO Logo New activity on your credit card There's been a transaction on your credit card for: Amount: $17.39 At: MIZU RESTAURANT Sign in to review your updated balance"),
  ])("treats $subject as a purchase", (input) => {
    expect(classify(input, ref)).toEqual({ category: "order", confident: true });
  });

  it.each([
    bank("New sign-in to your account", "New sign-in from Windows"),
    bank("Suspicious transaction on your credit card", "We noticed unusual activity"),
    bank("Security alert", "Your password was changed"),
  ])("keeps $subject as a security alert", (input) => {
    expect(classify(input, ref).category).toBe("security");
  });

  it("reads the amount and merchant from the email body", () => {
    expect(extractOrderDetails("New activity on your credit card", body)).toEqual([
      { label: "Total", value: "$12.34" },
      { label: "Merchant", value: "ACME COFFEE" },
    ]);
    expect(extractOrderDetails("New activity on your credit card", body.replace(/\n(Amount|Credit card|At):/g, " $1:"))).toEqual([
      { label: "Total", value: "$12.34" },
      { label: "Merchant", value: "ACME COFFEE" },
    ]);
  });
});

describe("AMOUNT", () => {
  it("takes a currency code beside the number, never from the next line", () => {
    expect(AMOUNT.exec("Order total: $15.20\nUSD 10.99 at 1.383")?.[0]).toBe("$15.20");
    expect(AMOUNT.exec("Order total: $15.20 USD")?.[0]).toBe("$15.20 USD");
  });
});
