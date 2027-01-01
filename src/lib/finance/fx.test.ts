import { describe, expect, it } from "vitest";
import type { Transaction } from "@/contexts/AppContext";
import { FALLBACK_CAD_PER_USD, convert, inBase, inView, txCurrency } from "./fx";
import { totals } from "./finance";

const tx = (id: string, amount: number, currency?: Transaction["currency"], type: Transaction["type"] = "expense"): Transaction => ({
  id,
  name: id,
  amount,
  type,
  categoryId: "",
  date: "2026-06-10",
  currency,
});

const list = [tx("cad", 10), tx("usd", 10, "USD"), tx("explicit", 5, "CAD"), tx("pay", 100, "USD", "income")];

describe("fx", () => {
  it("treats a missing or null currency as CAD", () => {
    expect(txCurrency({})).toBe("CAD");
    expect(txCurrency({ currency: null })).toBe("CAD");
    expect(txCurrency({ currency: "USD" })).toBe("USD");
  });

  it("converts both ways and leaves same-currency amounts alone", () => {
    expect(convert(10, "USD", "CAD", 1.4)).toBeCloseTo(14);
    expect(convert(14, "CAD", "USD", 1.4)).toBeCloseTo(10);
    expect(convert(7, "CAD", "CAD", 1.4)).toBe(7);
  });

  it("falls back to the Ledger's 0.72 USD per CAD", () => {
    expect(FALLBACK_CAD_PER_USD).toBeCloseTo(1 / 0.72);
  });

  it("counts USD transactions in CAD in the base view", () => {
    const base = inBase(list, 1.4);
    expect(base.map((t) => t.amount)).toEqual([10, 14, 5, 140]);
    expect(totals(base)).toMatchObject({ income: 140, spent: 29 });
    expect(list[1].amount).toBe(10);
  });

  it("keeps only one currency in the USD and CAD views, in that currency", () => {
    expect(inView(list, "USD", 1.4).map((t) => [t.id, t.amount])).toEqual([["usd", 10], ["pay", 100]]);
    expect(inView(list, "CAD", 1.4).map((t) => [t.id, t.amount])).toEqual([["cad", 10], ["explicit", 5]]);
  });
});
