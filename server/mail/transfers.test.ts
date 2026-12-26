import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Connect } from "vite";
import { createMailMiddleware } from "./plugin";
import { createMailStore } from "./store";
import { parseTransfer, scanQuery } from "./transfers";
import type { FetchedMessage } from "./types";

const msg = (subject: string, fromAddress = "notify@payments.interac.ca", messageId = "m1"): FetchedMessage => ({
  messageId,
  from: "Interac e-Transfer",
  fromAddress,
  subject,
  snippet: "",
  receivedAt: "2026-12-01T15:00:00.000Z",
  url: "https://mail/x",
});

describe("parseTransfer", () => {
  it.each([
    ["Interac e-Transfer: You've received $2,000.00 from YANHUA LI and it has been automatically deposited.", "e-Transfer from YANHUA LI", 2000, "income"],
    ["Interac e-Transfer: Your $27.00 transfer to FRED XU has been successfully deposited.", "e-Transfer to FRED XU", 27, "expense"],
    ["Interac e-Transfer: tristab has accepted your transfer of $12.00", "e-Transfer to tristab", 12, "expense"],
    ["Interac e-Transfer: The request for $100.00 transfer to Coinbase Canada Inc. was successfully deposited.", "e-Transfer to Coinbase Canada Inc.", 100, "expense"],
  ])("reads %s", (subject, name, amount, type) => {
    expect(parseTransfer("g", msg(subject))).toEqual({ id: "g:m1", name, amount, type, receivedAt: "2026-12-01T15:00:00.000Z" });
  });

  it("reads bank withdrawal alerts", () => {
    const m = { ...msg("Your BMO account withdrawal alert", "bmoalerts@bmo.com"), text: "Your BMO account withdrawal alert\nThere was a withdrawal from your BMO account for:\nAmount:\n$1,022.36\nAccount:\nEnding in 785\nSign in to review your updated balance" };
    expect(parseTransfer("g", m)).toMatchObject({ name: "BMO withdrawal", amount: 1022.36, type: "expense", withdrawal: true });
    expect(parseTransfer("g", { ...m, text: `${m.text}\nDescription:\nTIM HORTONS #123` })).toMatchObject({ name: "TIM HORTONS #123", amount: 1022.36 });
    expect(parseTransfer("g", { ...m, subject: "Your BMO credit card payment alert", text: "There's been a payment on your credit card of:\nAmount: $600.00" })).toBeNull();
  });

  it("reads PayPal payouts and money received", () => {
    const m = { ...msg("You have a new payout!", "service@intl.paypal.com"), text: "Alex Doe, view details of the money you received.\nHello, Alex Doe\nWFH Tasks has sent you US$65.00.\nNote from WFH Tasks:" };
    expect(parseTransfer("g", m)).toMatchObject({ name: "PayPal from WFH Tasks", amount: 65, type: "income", currency: "USD" });
    expect(parseTransfer("g", { ...m, fromAddress: "service@paypal.ca", text: "Hello, Alex\nJane Doe sent you $12.50 CAD" })).toEqual(expect.not.objectContaining({ currency: "USD" }));
    expect(parseTransfer("g", { ...m, text: "Jane Doe sent you $9.00 USD" })).toMatchObject({ amount: 9, currency: "USD" });
    expect(parseTransfer("g", { ...m, fromAddress: "scam@evil.com" })).toBeNull();
    expect(parseTransfer("g", { ...m, subject: "Your transfer was successful", text: "You transferred $65.00 to your bank" })).toBeNull();
  });

  it("ignores requests, registrations and other senders", () => {
    expect(parseTransfer("g", msg("Interac e-Transfer: Coinbase Canada Inc. has requested $100.00 from you."))).toBeNull();
    expect(parseTransfer("g", msg("Interac e-Transfer: We've received a request to register for Autodeposit!"))).toBeNull();
    expect(parseTransfer("g", msg("Interac e-Transfer: Your $27.00 transfer to FRED XU has been successfully deposited.", "scam@evil.com"))).toBeNull();
  });
});

describe("POST /transactions/scan", () => {
  let server: Server;
  let base: string;
  let dir: string;
  const search = vi.fn(async (): Promise<FetchedMessage[]> => [
    msg("Interac e-Transfer: Your $27.00 transfer to FRED XU has been successfully deposited."),
    { ...msg("New activity on your credit card", "alerts@bank.com", "m2"), snippet: "A purchase of $12.50 was made at Tim Hortons" },
    msg("Your order has shipped", "hello@shop.com", "m3"),
    msg("Lunch?", "friend@mail.com", "m4"),
  ]);

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "mail-scan-"));
    await createMailStore(dir).upsert("google", "me@gmail.com", "token");
    await createMailStore(dir).upsert("microsoft", "me@outlook.com", "token");
    const middleware = createMailMiddleware({ googleClientId: "gid", googleClientSecret: "s", rootDir: dir }, async () => ({ id: "u" }), { searchAccount: search });
    server = createServer((req, res) => middleware(req as Connect.IncomingMessage, res, () => res.end()));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/mail`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  });

  it("scans Gmail accounts only and returns order items plus transfers", async () => {
    expect((await fetch(`${base}/transactions/scan`)).status).toBe(405);
    const body = (await (await fetch(`${base}/transactions/scan`, { method: "POST" })).json()) as { items: { subject: string; category: string }[]; transfers: { name: string }[]; errors: unknown[] };
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0]).toEqual([expect.objectContaining({ email: "me@gmail.com" }), expect.stringMatching(/^after:\d+ \(from:payments\.interac\.ca/)]);
    expect(body.transfers.map((t) => t.name)).toEqual(["e-Transfer to FRED XU"]);
    expect(body.items.every((i) => i.category === "order")).toBe(true);
    expect(body.items.map((i) => i.subject)).toContain("New activity on your credit card");
    expect(body.errors).toEqual([]);
  });

  it("builds a 365 day query", () => {
    const now = Date.UTC(2026, 11, 13);
    expect(scanQuery(now)).toContain(`after:${Math.floor((now - 365 * 86_400_000) / 1000)}`);
  });
});
