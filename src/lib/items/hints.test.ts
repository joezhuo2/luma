import { beforeEach, describe, expect, it } from "vitest";
import type { Task, Transaction } from "@/contexts/AppContext";
import type { CalendarEvent } from "@/hooks/useGoogleCalendar";
import type { WishItem } from "@/modules/financials/wishlist/model";
import { EMPTY_JOB, type Job } from "@/modules/jobs/model";
import type { Recurring } from "../finance/finance";
import { callEvent, examReview, findHints, mailJob, pickHints, purchaseSub, purchaseWish, taskEvent, type HintInput } from "./hints";
import { hintStore } from "./hintStore";
import type { MailItem } from "../mail/mail";

const now = new Date(2026, 11, 31, 9, 0);
const job = (over: Partial<Job> = {}): Job => ({ ...EMPTY_JOB, company: "Fern", role: "Developer", status: "applied", applied: "2026-12-01", path: "Jobs/fern.md", ...over });
const mail = (over: Partial<MailItem> = {}) => ({ id: "m1", accountId: "a", category: "job", confident: true, from: "Fern", company: "Fern", subject: "Next steps", receivedAt: new Date(2026, 11, 30, 12).toISOString(), url: "", ...over }) as MailItem;
const bought = (over: Partial<Transaction> = {}) => ({ id: "x1", name: "Lampshop order", amount: 113, type: "expense", categoryId: "c", date: "2026-12-29", ...over }) as Transaction;
const wish = (over: Partial<WishItem> = {}) => ({ id: "w1", name: "Lamp", store: "lampshop.example", points: [{ at: "2026-12-01", price: 100, currency: "CAD" }], addedAt: "2026-12-01T12:00:00.000Z", boughtAt: null, ...over }) as unknown as WishItem;
const rent = (over: Partial<Recurring> = {}) => ({ id: "r1", name: "Streamly", amount: 12, type: "expense", nextDate: "2026-12-30", ...over }) as Recurring;
const event = (over: Partial<CalendarEvent> = {}) =>
  ({ id: "e1", calendarId: "c", summary: "Lab", description: "", location: "", allDay: false, startDate: "2027-01-02", endDate: "2027-01-02", startTime: "13:00", endTime: "15:00", startISO: new Date(2027, 0, 2, 13).toISOString(), endISO: new Date(2027, 0, 2, 15).toISOString(), ...over }) as CalendarEvent;
const task = (over: Partial<Task> = {}) => ({ id: "t1", name: "Essay", startDate: "2027-01-02", startTime: "13:00", endDate: "2027-01-02", endTime: "14:00", priority: "medium", categoryId: "c", completed: false, ...over }) as Task;

describe("hint rules", () => {
  it("mail-job: a new email of the one open application", () => {
    expect(mailJob({ now, jobs: [job()], mail: [mail()] })).toHaveLength(2);
    expect(mailJob({ now, jobs: [job(), job({ path: "Jobs/fern-2.md" })], mail: [mail()] })).toEqual([]);
    expect(mailJob({ now, jobs: [job({ last_contact: "2026-12-30" })], mail: [mail()] })).toEqual([]);
    expect(mailJob({ now, jobs: [job()], mail: [mail({ confident: false })] })).toEqual([]);
    expect(mailJob({ now, jobs: [job({ status: "closed" })], mail: [mail()] })).toEqual([]);
  });

  it("purchase-wish: the store and the price with tax", () => {
    expect(purchaseWish({ now, transactions: [bought()], wishes: [wish()] })).toHaveLength(2);
    expect(purchaseWish({ now, transactions: [bought({ amount: 111 })], wishes: [wish()] })).toEqual([]);
    expect(purchaseWish({ now, transactions: [bought({ name: "Corner cafe" })], wishes: [wish()] })).toEqual([]);
    expect(purchaseWish({ now, transactions: [bought()], wishes: [wish(), wish({ id: "w2" })] })).toEqual([]);
    expect(purchaseWish({ now, transactions: [bought({ date: "2026-11-30" })], wishes: [wish()] })).toEqual([]);
  });

  it("purchase-sub: the name, price and day of a subscription", () => {
    const paid = bought({ name: "STREAMLY 4411", amount: 12 });
    expect(purchaseSub({ now, transactions: [paid], recurring: [rent()] })).toHaveLength(1);
    expect(purchaseSub({ now, transactions: [{ ...paid, amount: 12.5 }], recurring: [rent()] })).toEqual([]);
    expect(purchaseSub({ now, transactions: [paid], recurring: [rent({ nextDate: "2027-01-20" })] })).toEqual([]);
    expect(purchaseSub({ now, transactions: [{ ...paid, sourceId: "rec:r1" } as Transaction], recurring: [rent()] })).toEqual([]);
    expect(purchaseSub({ now, transactions: [{ ...paid, currency: "USD" }], recurring: [rent()] })).toEqual([]);
  });

  it("task-event: due while one event runs", () => {
    expect(taskEvent({ now, tasks: [task()], events: [event()] })).toHaveLength(2);
    expect(taskEvent({ now, tasks: [task({ endTime: "15:00" })], events: [event()] })).toEqual([]);
    expect(taskEvent({ now, tasks: [task({ startTime: "09:00", endTime: "10:00" })], events: [event({ startTime: "09:30", endTime: "11:00" })] })).toEqual([]);
    expect(taskEvent({ now, tasks: [task({ name: "Lab report" })], events: [event()] })).toEqual([]);
    expect(taskEvent({ now, tasks: [task({ completed: true })], events: [event()] })).toEqual([]);
  });

  it("exam-review: due cards before an exam that is still ahead", () => {
    const exams = [{ code: "MATH101", name: "Midterm", eventId: "e1", due: 4 }];
    expect(examReview({ now, events: [event()], exams })).toHaveLength(1);
    expect(examReview({ now, events: [event()], exams: [{ ...exams[0], due: 0 }] })).toEqual([]);
    expect(examReview({ now, events: [event({ startDate: "2026-12-30" })], exams })).toEqual([]);
  });

  it("call-event: a call with an empty calendar that is fully loaded", () => {
    const jobs = [job({ call_at: "2027-01-02T10:00" })];
    const covered = () => true;
    expect(callEvent({ now, jobs, events: [], covered })).toMatchObject([{ send: "event" }]);
    expect(callEvent({ now, jobs, events: [], covered: () => false })).toEqual([]);
    expect(callEvent({ now, jobs, events: [event({ startISO: new Date(2027, 0, 2, 10, 15).toISOString(), endISO: new Date(2027, 0, 2, 11).toISOString() })], covered })).toEqual([]);
  });
});

describe("picking hints", () => {
  const jobs = [1, 2, 3].map((n) => job({ company: `Company ${n}`, path: `Jobs/${n}.md`, call_at: `2027-01-0${n + 1}T10:00` }));
  const input: HintInput = { now, tasks: [], transactions: [], events: [], covered: () => true, jobs, mail: [], wishes: [], recurring: [], exams: [] };

  beforeEach(() => {
    localStorage.clear();
    hintStore._reset();
  });

  it("shows two on a page, and the next one after a dismissal", () => {
    const first = pickHints(findHints(input, () => true), new Set());
    expect(first.byPage.get("jobs")).toHaveLength(2);
    const gone = first.byPage.get("jobs")![0].id;
    expect(pickHints(findHints(input, () => true), new Set([gone])).byPage.get("jobs")!.map((h) => h.item.id)).toEqual(["Jobs/2.md", "Jobs/3.md"]);
    expect(pickHints(findHints(input, () => false), new Set()).byItem.size).toBe(0);
  });

  it("shows one match once on a page, and dismisses both of its sides", () => {
    const match = findHints({ ...input, jobs: [], transactions: [bought()], wishes: [wish()] }, () => true);
    const shown = pickHints(match, new Set());
    expect(shown.byItem.size).toBe(2);
    expect(shown.byPage.get("financials")).toHaveLength(1);
    expect(pickHints(match, new Set([match[0].id])).byItem.size).toBe(0);
  });

  it("remembers dismissals and switches after a restart", () => {
    hintStore.dismiss("a");
    hintStore.dismiss("b");
    hintStore.restore("b");
    hintStore.setKind("mail-job", false);
    hintStore._reset();
    expect([...hintStore.dismissed()]).toEqual(["a"]);
    expect(hintStore.settings()).toEqual({ on: true, off: ["mail-job"] });
  });

  it("opens with broken saved data", () => {
    localStorage.setItem("luna-hints", "{oops");
    localStorage.setItem("luna-hints-dismissed", '{"x":1}');
    hintStore._reset();
    expect(hintStore.settings()).toEqual({ on: true, off: [] });
    expect(hintStore.dismissed().size).toBe(0);
  });
});
