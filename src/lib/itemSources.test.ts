import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_JOB } from "@/modules/jobs/model";
import { jobItem, mailItem } from "./itemSources";

const info = (amount: string) => mailItem({ id: "m", subject: "Bill", from: "Hydro", receivedAt: "2026-12-30T12:00:00Z", url: "", amount }).info;

beforeEach(() => void vi.useFakeTimers({ now: new Date(2026, 11, 31, 9) }));
afterEach(() => void vi.useRealTimers());

describe("item sources", () => {
  it("reads amounts with either decimal sign, and their currency", () => {
    expect(info("14,90 $")).toMatchObject({ amount: 14.9 });
    expect(info("\u20ac1.234,56")).toMatchObject({ amount: 1234.56, currency: "EUR" });
    expect(info("US$1,234.56")).toMatchObject({ amount: 1234.56, currency: "USD" });
    expect(info("\u00a312")).toMatchObject({ amount: 12, currency: "GBP" });
  });

  it("dates an application by its coming call, else by its next step", () => {
    const at = (call_at: string, next_date: string) => jobItem({ ...EMPTY_JOB, path: "Jobs/a.md", call_at, next_date }).info;
    expect(at("2026-12-20T14:00", "2027-01-04")).toEqual(expect.objectContaining({ date: "2027-01-04" }));
    expect(at("2026-12-20T14:00", "2027-01-04")).not.toHaveProperty("time");
    expect(at("2027-01-02T14:00", "2027-01-04")).toMatchObject({ date: "2027-01-02", time: "14:00" });
  });
});
