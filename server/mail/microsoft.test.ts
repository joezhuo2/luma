import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_MESSAGE, listOutlook, microsoftAuthUrl, microsoftProblem } from "./microsoft";
import { accountError } from "./transfers";
import { createMailStore } from "./store";

const config = { microsoftClientId: "cid", redirectUri: "http://localhost:8080/api/mail/auth/callback" };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

beforeEach(() => void vi.stubGlobal("AbortSignal", { timeout: (ms: number) => ({ ms }) }));
afterEach(() => vi.unstubAllGlobals());

describe("microsoft", () => {
  it("always sends a PKCE challenge", () => {
    const url = new URL(microsoftAuthUrl(config, "st", "chal"));
    expect(url.searchParams.get("code_challenge")).toBe("chal");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("scope")).toBe("offline_access Mail.Read User.Read");
  });

  it("persists a rotated refresh token and follows nextLink", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "mail-ms-"));
    try {
      const store = createMailStore(dir);
      const account = await store.upsert("microsoft", "me@outlook.com", "old-rt");
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(json({ access_token: "at", refresh_token: "new-rt" }))
        .mockResolvedValueOnce(
          json({
            value: [{ id: "m1", subject: "Hi", from: { emailAddress: { name: "A", address: "a@x.com" } }, receivedDateTime: "2026-11-10T10:00:00Z", bodyPreview: "p", webLink: "https://outlook/1" }],
            "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/messages?$skip=100",
          }),
        )
        .mockResolvedValueOnce(json({ value: [{ id: "m2", receivedDateTime: "2026-11-09T10:00:00Z" }] }));
      vi.stubGlobal("fetch", fetchMock);

      const messages = await listOutlook(config, account, 0, (t) => store.setToken(account.id, t));

      expect(messages.map((m) => m.messageId)).toEqual(["m1", "m2"]);
      expect(messages[0]).toMatchObject({ from: "A", fromAddress: "a@x.com", url: "https://outlook/1" });
      expect((await store.list())[0].refreshToken).toBe("new-rt");
      const tokenBody = String(fetchMock.mock.calls[0][1].body);
      expect(tokenBody).toContain("grant_type=refresh_token");
      expect(tokenBody).not.toContain("client_secret");
      expect(fetchMock.mock.calls[1][1].headers.authorization).toBe("Bearer at");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("gives every request a time limit and reports a reply that never finishes", async () => {
    const stalled = { ok: true, status: 200, json: () => Promise.reject(new Error("aborted")) };
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ access_token: "at" })).mockResolvedValueOnce(stalled);
    vi.stubGlobal("fetch", fetchMock);
    const account = { id: "1", provider: "microsoft" as const, email: "me@outlook.com", refreshToken: "rt" };
    await expect(listOutlook(config, account, 0, async () => {})).rejects.toThrow("Microsoft did not answer");
    expect(fetchMock.mock.calls.map((c) => c[1].signal)).toEqual([{ ms: 30_000 }, { ms: 30_000 }]);
  });

  it("surfaces a sign-in failure without the token", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ error: "invalid_grant", error_description: "AADSTS70000: expired\r\nTrace" }, 400)));
    const account = { id: "1", provider: "microsoft" as const, email: "me@outlook.com", refreshToken: "secret-rt" };
    await expect(listOutlook({ ...config, microsoftClientSecret: "s" }, account, 0, async () => {})).rejects.toThrow(
      "The sign-in has expired or was revoked. Reconnect to keep it up to date.",
    );
  });

  it("sends Microsoft to localhost, the only http address its portal takes", () => {
    const url = new URL(microsoftAuthUrl({ ...config, redirectUri: "http://127.0.0.1:8787/api/mail/auth/callback" }, "st", "chal"));
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:8787/api/mail/auth/callback");
    expect(url.origin + url.pathname).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
  });

  it.each(["AADSTS65001: not consented", "AADSTS90094: admin consent is required", "AADSTS90095: admin approval"])("says the administrator has to approve on %s", (description) => {
    expect(microsoftProblem("access_denied", description)).toContain(ADMIN_MESSAGE);
  });

  it("tells an expired sign-in from an outage", async () => {
    const account = { id: "1", provider: "microsoft" as const, email: "me@school.example", refreshToken: "rt" };
    const read = () => listOutlook(config, account, 0, async () => undefined).catch((err: unknown) => accountError(account, err));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(json({ error: "invalid_grant", error_description: "AADSTS700082: expired" }, 400)));
    expect(await read()).toMatchObject({ expired: true });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new Error("ENOTFOUND")));
    expect(await read()).not.toHaveProperty("expired");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(json({ error: "temporarily_unavailable" }, 503)));
    expect(await read()).not.toHaveProperty("expired");
    expect(accountError(account, new Error("invalid_grant"))).toMatchObject({ expired: true });
  });

  it("reads a limited text of each mail, sent as text or as HTML, without a wider scope", async () => {
    const at = "2026-11-10T10:00:00Z";
    const value = [
      { id: "t", receivedDateTime: at, body: { contentType: "text", content: `Pro plan\r\n\r\n  Total   $20.00\r\n${"x".repeat(9000)}` } },
      { id: "h", receivedDateTime: at, body: { contentType: "html", content: "<style>p{}</style><p>Pro plan</p><p>Total&nbsp;$20.00</p>" } },
      { id: "n", receivedDateTime: at, bodyPreview: "only this" },
    ];
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ access_token: "at" })).mockResolvedValueOnce(json({ value }));
    vi.stubGlobal("fetch", fetchMock);
    const account = { id: "1", provider: "microsoft" as const, email: "me@school.example", refreshToken: "rt" };
    const [text, html, none] = await listOutlook(config, account, 0, async () => undefined);
    expect(text.text).toMatch(/^Pro plan\nTotal \$20\.00\nx+$/);
    expect(text.text).toHaveLength(4000);
    expect(html.text).toBe("Pro plan\nTotal $20.00");
    expect(none).toMatchObject({ snippet: "only this", text: undefined });
    expect(String(fetchMock.mock.calls[1][0])).toContain("bodyPreview,body,webLink");
    expect(new URLSearchParams(String(fetchMock.mock.calls[0][1].body)).get("scope")).toBe("offline_access Mail.Read User.Read");
  });
});
