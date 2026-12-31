import { mkdtempSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSubscriptionStore } from "./subscriptionStore";
import type { MailAccount, MailItem, MailSubscription } from "./types";

const me: MailAccount = { id: "a", provider: "google", email: "me@example.com" };
const other: MailAccount = { id: "b", provider: "microsoft", email: "me@school.example" };
const mail = (id: string, day: string, subscription?: MailSubscription, accountId = "a"): MailItem => ({
  id,
  accountId,
  provider: "google",
  account: "me@example.com",
  category: "order",
  confident: true,
  classifiedBy: "rules",
  from: "Acme",
  fromAddress: "billing@example.com",
  subject: "Private subject",
  snippet: "Private preview",
  receivedAt: `${day}T12:00:00.000Z`,
  url: `https://mail.example.com/${id}`,
  subscription,
});
const yearly: MailSubscription = { kind: "receipt", service: "Acme Docs", price: "$50", period: "year", date: "2027-01-05" };
const at = (day: string) => Date.parse(`${day}T12:00:00Z`);
const ids = (...list: string[]) => new Set(list);

let dir: string;
let store: ReturnType<typeof createSubscriptionStore>;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "mail-subs-"));
  store = createSubscriptionStore(dir);
});
const names = async (accounts = [me]) => (await store.list(accounts)).map((i) => i.subscription?.service);

describe("subscription store", () => {
  it("keeps a yearly subscription after its mail left the cache, without the mail's text", async () => {
    await store.sync([me], [mail("1", "2026-01-05", yearly)], ids("1"), at("2026-01-06"));
    await store.sync([me], [], ids(), at("2026-12-30"));
    expect(await store.list([me])).toMatchObject([{ id: "1", kept: true, account: "me@example.com", subject: "Acme Docs", subscription: yearly }]);
    expect(await readFile(path.join(dir, "mail-subscriptions.json"), "utf-8")).not.toContain("Private");
  });

  it("drops one whose renewal passed long ago with no new mail", async () => {
    await store.sync([me], [mail("1", "2026-01-05", yearly), mail("2", "2026-01-05", { kind: "receipt", service: "Monthly", period: "month" })], ids("1", "2"), at("2026-01-06"));
    await store.sync([me], [], ids(), at("2026-03-20"));
    expect(await names()).toEqual(["Acme Docs", "Monthly"]);
    await store.sync([me], [], ids(), at("2026-05-01"));
    expect(await names()).toEqual(["Acme Docs"]);
    await store.sync([me], [], ids(), at("2028-06-01"));
    expect(await names()).toEqual([]);
  });

  it("forgets one that the mail no longer shows as a subscription", async () => {
    await store.sync([me], [mail("1", "2026-12-01", yearly)], ids("1"), at("2026-12-02"));
    await store.sync([me], [mail("1", "2026-12-01")], ids("1"), at("2026-12-02"));
    expect(await names()).toEqual([]);
  });

  it("keeps the period and price an older mail gave", async () => {
    await store.sync([me], [mail("1", "2026-11-01", { ...yearly, period: "month" }), mail("2", "2026-12-01", { kind: "receipt", service: "acme docs" })], ids("1", "2"), at("2026-12-02"));
    await store.sync([me], [mail("2", "2026-12-01", { kind: "receipt", service: "acme docs" })], ids("2"), at("2026-12-03"));
    expect((await store.list([me])).map((i) => i.subscription)).toEqual([{ kind: "receipt", service: "acme docs", price: "$50", period: "month" }]);
  });

  it("hides for good, removes until new mail, and takes both back", async () => {
    const first = mail("1", "2026-12-01", yearly);
    await store.sync([me], [first], ids("1"), at("2026-12-02"));
    await store.act("acme docs", "remove", new Date(at("2026-12-03")));
    expect(await names()).toEqual([]);
    await store.act("acme docs", "restore");
    expect(await names()).toEqual(["Acme Docs"]);
    await store.act("acme docs", "remove", new Date(at("2026-12-03")));
    await store.sync([me], [first, mail("2", "2026-12-09", { ...yearly, kind: "renewal" })], ids("1", "2"), at("2026-12-09"));
    expect((await store.list([me])).map((i) => i.id)).toEqual(["2"]);
    await store.act("acme docs", "hide");
    await store.sync([me], [mail("3", "2026-12-10", yearly)], ids("3"), at("2026-12-10"));
    expect(await names()).toEqual([]);
  });

  it("keeps a hidden one hidden when any of its mails gets another name", async () => {
    const mails = (service: string) => [mail("1", "2026-11-01", { ...yearly, service }), mail("2", "2026-12-01", { ...yearly, service })];
    await store.sync([me], mails("Acme"), ids("1", "2"), at("2026-12-02"));
    await store.act("acme", "hide");
    for (const name of ["Acme Docs", "Docs by Acme"]) {
      await store.sync([me], mails(name), ids("1", "2"), at("2026-12-02"));
      expect(await names()).toEqual([]);
    }
    await store.act("acme", "restore");
    expect(await names()).toEqual(["Acme"]);
  });

  it("skips a field of the wrong type and keeps the rest", async () => {
    const note = { id: "1", category: "order", receivedAt: "2026-12-01T12:00:00.000Z", url: "", kind: "receipt", service: "Acme", price: 9.99, period: "month" };
    writeFileSync(path.join(dir, "mail-subscriptions.json"), JSON.stringify({ entries: [{ accountId: "a", key: "acme", notes: [note, { id: 2 }] }] }));
    expect((await store.list([me])).map((i) => i.subscription)).toEqual([{ kind: "receipt", service: "Acme", period: "month" }]);
  });

  it("remembers who sent it, so a later payment still knows the store", async () => {
    await store.sync([me], [{ ...mail("1", "2026-12-01", yearly), from: "Apple" }], ids("1"), at("2026-12-02"));
    await store.sync([me], [], ids(), at("2026-12-20"));
    expect(await store.list([me])).toMatchObject([{ from: "Apple", subscription: yearly }]);
    expect((await store.list([me]))[0].subscription).toEqual(yearly);
  });

  it("removes only what came from a disconnected account", async () => {
    await store.sync([me, other], [mail("1", "2026-12-01", yearly), mail("2", "2026-12-01", { ...yearly, service: "School" }, "b")], ids("1", "2"), at("2026-12-02"));
    await store.forget("b");
    expect(await names([me, other])).toEqual(["Acme Docs"]);
    await store.sync([], [], ids(), at("2026-12-02"));
    expect(await names()).toEqual(["Acme Docs"]);
  });

  it("sets a damaged file aside", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    writeFileSync(path.join(dir, "mail-subscriptions.json"), "{oops");
    expect(await store.list([me])).toEqual([]);
    spy.mockRestore();
  });
});
