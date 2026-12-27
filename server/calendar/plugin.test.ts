import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { Connect } from "vite";
import { createCalendarMiddleware } from "./plugin";

vi.mock("google-auth-library", () => ({
  OAuth2Client: class {
    setCredentials() {}
    generateAuthUrl({ state }: { state: string }) {
      return `https://google/?state=${state}`;
    }
    async getToken() {
      return { tokens: { refresh_token: "rt" } };
    }
    async request() {
      return { data: { id: "me@x.com" } };
    }
  },
}));

let server: Server;
let base: string;
let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "calendar-plugin-"));
  const middleware = createCalendarMiddleware({ clientId: "id", clientSecret: "secret", rootDir: dir }, async () => ({ id: "u" }), { returnUrl: null });
  server = createServer((req, res) => middleware(req as Connect.IncomingMessage, res, () => res.end()));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/calendar`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(dir, { recursive: true, force: true });
});

const signIn = async () => {
  const { url } = (await (await fetch(`${base}/auth/start`)).json()) as { url: string };
  return fetch(`${base}/auth/callback?code=c&state=${new URL(url).searchParams.get("state")}`);
};

it("says connected only once the sign-in is saved", async () => {
  const env = path.join(dir, ".env.local");
  await mkdir(env);
  const failed = await signIn();
  expect(failed.status).toBe(500);
  expect(await failed.text()).toMatch(/could not save this to \.env\.local/);
  await rm(env, { recursive: true });

  const saved = await signIn();
  expect(saved.status).toBe(200);
  expect(await readFile(env, "utf-8")).toBe("GOOGLE_REFRESH_TOKEN=rt\n");
});
