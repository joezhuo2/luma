import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ accounts: {} as Record<string, string | Error>, granted: "new" }));

vi.mock("google-auth-library", () => ({
  OAuth2Client: class {
    token = "";
    setCredentials(c: { refresh_token: string }) {
      this.token = c.refresh_token;
    }
    generateAuthUrl({ state }: { state: string }) {
      return `https://google/?state=${state}`;
    }
    async getToken() {
      return { tokens: { refresh_token: h.granted } };
    }
  },
}));
vi.mock("./events", () => ({
  getPrimaryCalendarId: async (client: { token: string }) => {
    const account = h.accounts[client.token];
    if (account instanceof Error) throw account;
    return account;
  },
}));

const { createCalendarAuth } = await import("./oauth");
const { saveEnv } = await import("../ai/config");

const auth = (refreshToken: string, extraRefreshTokens = "") => createCalendarAuth({ clientId: "id", clientSecret: "secret", refreshToken, extraRefreshTokens });
const signIn = async (a: ReturnType<typeof auth>) => a.exchangeCode("code", new URL(a.buildConsentUrl()).searchParams.get("state"));

beforeEach(() => {
  h.accounts = { new: "me@x.com", old: "me@x.com", dead: new Error("invalid_grant"), other: "work@x.com", flaky: new Error("ETIMEDOUT") };
});

describe("calendar sign-in", () => {
  it("drops expired tokens and the old token of the same account", async () => {
    const a = auth("dead", "old,other,flaky");
    await signIn(a);
    expect(await a.getStatus()).toMatchObject({ connected: true, accounts: ["work@x.com", "me@x.com"] });
    h.accounts.flaky = "late@x.com";
    expect((await a.getSources()).map((s) => s.account)).toEqual(["work@x.com", "late@x.com", "me@x.com"]);
  });

  it("marks only the first stored account, even when it is dead", async () => {
    expect((await auth("dead", "other").getSources()).map((s) => [s.account, s.first])).toEqual([["work@x.com", false]]);
  });

  it("keeps every key when settings are saved at the same time", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "calendar-env-"));
    await writeFile(path.join(dir, ".env.local"), "OBSIDIAN_VAULT_PATH=C:/v\n");
    const a = createCalendarAuth({ clientId: "id", clientSecret: "secret", refreshToken: "tok", extraRefreshTokens: "more", rootDir: dir });
    await Promise.all([saveEnv(dir, [["A", "1"]]), a.persistTokens(), saveEnv(dir, [["B", "2"]])]);
    expect(await readFile(path.join(dir, ".env.local"), "utf-8")).toBe(
      "OBSIDIAN_VAULT_PATH=C:/v\nA=1\nGOOGLE_REFRESH_TOKEN=tok\nGOOGLE_REFRESH_TOKENS_EXTRA=more\nB=2\n",
    );
    await rm(dir, { recursive: true, force: true });
  });

  it("stays connected when a live account is offline beside an expired one", async () => {
    expect(await auth("dead", "flaky").getStatus()).toMatchObject({ connected: true, error: "ETIMEDOUT" });
    expect(await auth("dead").getStatus()).toMatchObject({ connected: false });
  });

  it("names the accounts whose sign-in expired, never the offline ones", async () => {
    const a = auth("old", "other,flaky");
    expect(await a.getStatus()).not.toHaveProperty("expired");
    h.accounts.other = new Error("invalid_grant");
    a.recheck();
    expect(await a.getStatus()).toMatchObject({ connected: true, accounts: ["me@x.com"], expired: ["work@x.com"] });
    expect(await auth("flaky").getStatus()).not.toHaveProperty("expired");
    expect(await auth("dead").getStatus()).toMatchObject({ connected: false, expired: ["Google Calendar"] });
  });
});
