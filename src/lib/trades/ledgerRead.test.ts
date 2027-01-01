import { beforeEach, describe, expect, it } from "vitest";
import { isUnreadFill, LEDGER_READ_KEY, ledgerRead, readCutoff } from "./ledgerRead";
import type { TradeEvent } from "./trades";

const fill = (time: Date, status: TradeEvent["status"] = "filled"): TradeEvent => ({
  id: "a",
  source: "email",
  status,
  account: "TFSA",
  side: "buy",
  orderType: "Limit",
  symbol: "QQQ",
  quantity: 1,
  currency: "USD",
  time: time.toISOString(),
});

beforeEach(() => {
  localStorage.clear();
  ledgerRead._reset();
});

describe("ledger read time", () => {
  it("treats everything before today as read on the first run", () => {
    const now = new Date(2026, 11, 10, 15, 0).getTime();
    expect(ledgerRead.getState()).toBe(0);
    const cutoff = readCutoff(0, now);
    expect(isUnreadFill(fill(new Date(2026, 11, 9, 23, 59)), cutoff)).toBe(false);
    expect(isUnreadFill(fill(new Date(2026, 11, 10, 0, 0)), cutoff)).toBe(true);
    expect(isUnreadFill(fill(new Date(2026, 11, 10, 9, 40), "cancelled"), cutoff)).toBe(false);
  });

  it("keeps the marked time across a reload", () => {
    const now = new Date(2026, 11, 10, 15, 0).getTime();
    ledgerRead.markAll(now);
    ledgerRead._reset();
    expect(ledgerRead.getState()).toBe(now);
    const cutoff = readCutoff(now, now + 86_400_000);
    expect(isUnreadFill(fill(new Date(now)), cutoff)).toBe(false);
    expect(isUnreadFill(fill(new Date(now + 60_000)), cutoff)).toBe(true);
  });

  it("ignores a corrupted stored time", () => {
    for (const bad of ["nope", "-5", "Infinity", "{}"]) {
      localStorage.setItem(LEDGER_READ_KEY, bad);
      ledgerRead._reset();
      expect(ledgerRead.getState()).toBe(0);
    }
  });
});
