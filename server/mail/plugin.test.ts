import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Connect } from "vite";
import { createMailMiddleware } from "./plugin";

let server: Server;
let base: string;
let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "mail-plugin-"));
  const middleware = createMailMiddleware(
    { googleClientId: "gid", googleClientSecret: "gsecret", rootDir: dir },
    async (req) => (req.headers.authorization === "Bearer ok" ? { id: "u" } : null),
  );
  server = createServer((req, res) => middleware(req as Connect.IncomingMessage, res, () => res.end()));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/mail`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(dir, { recursive: true, force: true });
});

const authed = { headers: { authorization: "Bearer ok" } };

describe("mail middleware", () => {
  it("rejects requests without a user", async () => {
    for (const route of ["/status", "/auth/start?provider=google", "/digest"]) {
      expect((await fetch(`${base}${route}`)).status).toBe(401);
    }
  });

  it("reports status without tokens", async () => {
    const res = await fetch(`${base}/status`, authed);
    expect(await res.json()).toEqual({
      providers: { google: { configured: true }, microsoft: { configured: false } },
      ai: { provider: "claude", model: "", keyOverride: false, configured: false },
      cache: { fetchDays: 30, retainDays: 90 },
      accounts: [],
    });
  });

  it("saves cache settings, keeping retention at least as long as the fetch window", async () => {
    const post = (body: unknown) =>
      fetch(`${base}/cache`, { method: "POST", headers: { ...authed.headers, "content-type": "application/json" }, body: JSON.stringify(body) });

    expect((await post({ fetchDays: "7" })).status).toBe(400);
    expect(await (await post({ fetchDays: 60, retainDays: 14 })).json()).toEqual({ fetchDays: 60, retainDays: 60 });
    expect(JSON.parse(await readFile(path.join(dir, "mail-cache.json"), "utf-8")).settings).toEqual({ fetchDays: 60, retainDays: 60 });
    expect(await (await post({ fetchDays: 30, retainDays: 90 })).json()).toEqual({ fetchDays: 30, retainDays: 90 });
  });

  it("names the missing env vars for an unconfigured provider", async () => {
    const res = await fetch(`${base}/auth/start?provider=microsoft`, authed);
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toMatch(/MICROSOFT_CLIENT_ID/);
  });

  it("rejects a callback with an unknown state", async () => {
    const res = await fetch(`${base}/auth/callback?code=c&state=forged`);
    expect(res.status).toBe(400);
    expect(await res.text()).toMatch(/Invalid or expired OAuth state/);
  });

  it("rejects a callback whose state has expired", async () => {
    const start = await fetch(`${base}/auth/start?provider=google`, authed);
    const { url } = (await start.json()) as { url: string };
    const state = new URL(url).searchParams.get("state");
    expect(new URL(url).searchParams.get("scope")).toBe("https://www.googleapis.com/auth/gmail.readonly");

    const spy = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 11 * 60 * 1000);
    try {
      const res = await fetch(`${base}/auth/callback?code=c&state=${state}`);
      expect(res.status).toBe(400);
    } finally {
      spy.mockRestore();
    }
  });

  it("reports AI settings that could not be saved", async () => {
    const env = path.join(dir, ".env.local");
    await mkdir(env);
    const save = () => fetch(`${base}/ai`, { method: "POST", headers: { ...authed.headers, "content-type": "application/json" }, body: JSON.stringify({ provider: "claude" }) });
    const res = await save();
    expect(res.status).toBe(500);
    expect(((await res.json()) as { error: string }).error).toMatch(/could not save this to \.env\.local/);
    await rm(env, { recursive: true });
    expect((await save()).status).toBe(200);
  });

  it("saves the Courier provider, model and override key without ever returning the key", async () => {
    const post = (body: unknown) =>
      fetch(`${base}/ai`, { method: "POST", headers: { ...authed.headers, "content-type": "application/json" }, body: JSON.stringify(body) });

    expect((await post({ apiKey: "sk-ant-x\nEVIL=1" })).status).toBe(400);
    expect((await post({ model: "bad model" })).status).toBe(400);
    expect((await post({ provider: "gpt" })).status).toBe(400);

    const saved = await post({ provider: "nim", apiKey: "nvapi-test-key-123", model: "deepseek-ai/deepseek-v4" });
    expect(await saved.json()).toEqual({ provider: "nim", model: "deepseek-ai/deepseek-v4", keyOverride: true, configured: true });
    const status = await (await fetch(`${base}/status`, authed)).text();
    expect(status).toContain('"keyOverride":true');
    expect(status).not.toContain("nvapi-test-key-123");
    await vi.waitFor(async () => {
      const env = await readFile(path.join(dir, ".env.local"), "utf-8");
      expect(env).toContain("MAIL_AI_PROVIDER=nim");
      expect(env).toContain("MAIL_AI_API_KEY=nvapi-test-key-123");
      expect(env).toContain("MAIL_AI_MODEL=deepseek-ai/deepseek-v4");
    });

    const cleared = await post({ provider: "claude", apiKey: null, model: "" });
    expect(await cleared.json()).toEqual({ provider: "claude", model: "", keyOverride: false, configured: false });
    await vi.waitFor(async () => {
      expect(await readFile(path.join(dir, ".env.local"), "utf-8")).not.toContain("MAIL_AI_API_KEY");
    });
  });

  it("returns an empty digest with no accounts and 404s unknown accounts", async () => {
    const digest = await (await fetch(`${base}/digest?days=500`, authed)).json();
    expect(digest).toMatchObject({ items: [], errors: [] });
    const del = await fetch(`${base}/accounts/nope`, { method: "DELETE", ...authed });
    expect(del.status).toBe(404);
  });

  it("lists every cached message newest first without bodies, and forgets the AI's answers on disconnect", async () => {
    const seeded = await mkdtemp(path.join(tmpdir(), "mail-messages-"));
    const msg = (messageId: string, receivedAt: string) => ({ messageId, from: "Shop", fromAddress: "a@shop.test", subject: messageId, snippet: "s", receivedAt, url: `https://mail/${messageId}`, text: "secret body" });
    await writeFile(path.join(seeded, "mail-accounts.json"), JSON.stringify({ accounts: [{ id: "acc", provider: "google", email: "me@test", refreshToken: "r" }] }));
    await writeFile(path.join(seeded, "mail-cache.json"), JSON.stringify({ accounts: { acc: [msg("old", "2026-12-01T00:00:00Z"), msg("new", "2026-12-05T00:00:00Z")], gone: [msg("x", "2026-12-06T00:00:00Z")] } }));
    const answers = path.join(seeded, "mail-ai.json");
    await writeFile(answers, JSON.stringify({ "acc:new": { category: "bill", amount: "$5" } }));
    const mw = createMailMiddleware({ rootDir: seeded }, async (req) => (req.headers.authorization === "Bearer ok" ? { id: "u" } : null));
    const srv = createServer((req, res) => mw(req as Connect.IncomingMessage, res, () => res.end()));
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
    try {
      const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/mail/messages`;
      expect((await fetch(url)).status).toBe(401);
      const text = await (await fetch(url, authed)).text();
      expect(text).not.toContain("secret body");
      const { items } = JSON.parse(text);
      expect(items.map((i: { id: string }) => i.id)).toEqual(["acc:new", "acc:old"]);
      expect(items[0]).toEqual({ id: "acc:new", accountId: "acc", account: "me@test", provider: "google", from: "Shop", fromAddress: "a@shop.test", subject: "new", snippet: "s", receivedAt: "2026-12-05T00:00:00Z", url: "https://mail/new" });
      expect((await fetch(url.replace("/messages", "/accounts/acc"), { method: "DELETE", ...authed })).status).toBe(200);
      await vi.waitFor(() => expect(access(answers)).rejects.toThrow());
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await rm(seeded, { recursive: true, force: true });
    }
  });

  it("checks what it is told about a subscription", async () => {
    const post = (body: unknown) => fetch(`${base}/subscriptions`, { method: "POST", headers: { ...authed.headers, "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await fetch(`${base}/subscriptions`, { method: "POST" })).status).toBe(401);
    expect((await post({ key: "", action: "hide" })).status).toBe(400);
    expect((await post({ key: "acme", action: "explode" })).status).toBe(400);
    expect(await (await post({ key: "acme", action: "hide" })).json()).toEqual({ subscriptions: [] });
  });
});
