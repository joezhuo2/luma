import { afterEach, describe, expect, it, vi } from "vitest";
import { appUi } from "../app/appUi";
import type { Item } from "./items";
import { draftFor, fits, question, sendTo, targetsFor } from "./sendTo";

const TODAY = "2026-12-31";
const mail: Item = { kind: "mail", id: "a:1", title: "Your order: total $24.50", at: "2026-12-29T15:00:00.000Z", info: { url: "https://mail.example/1", amount: 24.5, spend: true } };
const job: Item = { kind: "job", id: "Jobs/fern.md", title: "Fern, Developer", info: { date: "2027-01-05", time: "14:00" } };

afterEach(() => {
  appUi.setDraft(null);
  appUi.setShowTaskForm(false);
  appUi.setGoTo(null);
  appUi.setOneBox(null);
});

describe("send to", () => {
  it("offers only targets that make sense", () => {
    expect(fits(mail)).toContain("transaction");
    expect(fits({ ...mail, info: { ...mail.info, spend: false } })).not.toContain("transaction");
    for (const kind of ["task", "event", "note", "post"] as const) expect(fits({ kind, id: "1", title: "x" })).not.toContain(kind);
    expect(targetsFor(mail, { calendar: false }).map((t) => t.id)).toContain("transaction");
    expect(targetsFor({ kind: "task", id: "1", title: "Buy a lamp" }, { calendar: false }).map((t) => t.id)).toContain("wish");
    expect(targetsFor(job, { calendar: false }).map((t) => t.id)).not.toContain("event");
    expect(targetsFor(job, { calendar: true }).map((t) => t.id)).toContain("event");
  });

  it("fills each form from the item", () => {
    expect(draftFor("task", job, TODAY).fields).toMatchObject({ name: "Fern, Developer", startDate: TODAY, endDate: "2027-01-05", startTime: "14:00", endTime: "15:00" });
    expect(draftFor("event", job, TODAY).fields).toMatchObject({ summary: "Fern, Developer", date: "2027-01-05", start: "14:00", end: "15:00" });
    expect(draftFor("event", { ...job, info: { date: "2026-01-01", time: "14:00" } }, TODAY).fields).toMatchObject({ date: TODAY });
    expect(draftFor("note", mail, TODAY).fields).toMatchObject({ path: "Your order total $24.50.md", text: expect.stringContaining("https://mail.example/1") });
    expect(draftFor("task", { ...mail, fact: "Fern Shop" }, TODAY).fields).toMatchObject({ notes: expect.stringContaining(`Email from Fern Shop: ${mail.title}`) });
    expect(draftFor("transaction", mail, TODAY).fields).toMatchObject({ amount: "24.5", type: "expense", date: "2026-12-29" });
    expect(draftFor("transaction", { ...mail, info: { ...mail.info, currency: "USD" } }, TODAY).fields).toMatchObject({ currency: "USD" });
    expect(draftFor("wish", mail, TODAY).fields).toEqual({ name: mail.title, url: "" });
    expect(fits(mail)).toContain("wish");
    expect(draftFor("transaction", { ...mail, info: { ...mail.info, amount: 14.9, currency: "EUR" } }, TODAY).fields).toMatchObject({ name: `${mail.title} (14.9 EUR)`, amount: "" });
    expect(draftFor("post", job, TODAY).fields).toEqual({ text: "Fern, Developer" });
    expect(draftFor("task", job, TODAY).source).toMatchObject({ kind: "job", id: "Jobs/fern.md" });
  });

  it("opens the form and stops when the open form will not close", () => {
    sendTo("task", mail, () => false);
    expect(appUi.getState()).toMatchObject({ draft: null, showTaskForm: false });
    sendTo("task", mail, () => true);
    expect(appUi.getState()).toMatchObject({ showTaskForm: true, draft: { target: "task", source: { id: "a:1" } } });
    sendTo("post", job);
    expect(appUi.getState()).toMatchObject({ goTo: "posts", draft: { target: "post" } });
  });

  it("asks Claude with the item named and sends nothing itself", () => {
    const leave = vi.fn(() => true);
    sendTo("ask", { ...job, fact: "Applied" }, leave);
    expect(appUi.getState().oneBox).toMatchObject({ mode: "ask", text: question({ ...job, fact: "Applied" }) });
    expect(appUi.getState().draft).toBeNull();
  });
});
