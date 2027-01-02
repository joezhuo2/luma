import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, expect, it, vi } from "vitest";

const ran = vi.hoisted(() => ({ calls: [] as unknown[][], fails: false }));
vi.mock("node:child_process", async (original) => {
  const execFile = (...args: unknown[]) => {
    ran.calls.push(args.slice(0, 2));
    (args[3] as (err: Error | null) => void)(ran.fails ? new Error("no") : null);
  };
  const mock = { ...(await original<typeof import("node:child_process")>()), execFile };
  return { ...mock, default: mock };
});

import { createAiConfig, envSaved } from "./config";
import { cleanVela, findVela, NO_START, NO_VELA, startVela } from "./vela";

const dir = mkdtempSync(path.join(tmpdir(), "luna-vela-"));
const vela = path.join(dir, "vela.exe").replace(/\\/g, "/");
writeFileSync(vela, "");
writeFileSync(path.join(dir, "other.exe"), "");

afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await envSaved();
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

it("takes only the path of a vela.exe that is there", () => {
  expect(cleanVela(undefined)).toBeUndefined();
  expect(cleanVela(null)).toBe("");
  expect(cleanVela(` "${vela}" `)).toBe(vela);
  for (const bad of ["vela.exe", path.join(dir, "gone", "vela.exe"), path.join(dir, "other.exe"), `${vela}\nX=1`]) expect(() => cleanVela(bad)).toThrow("There is no Vela at that path");
});

it("finds the Vela that Claude Code knows when no path is set", () => {
  expect(findVela("", dir)).toBe("");
  writeFileSync(path.join(dir, ".claude.json"), JSON.stringify({ mcpServers: { vela: { command: vela, args: ["mcp"] } } }));
  expect(findVela("", dir)).toBe(vela);
  expect(findVela(path.join(dir, "gone", "vela.exe"), dir)).toBe("");
  writeFileSync(path.join(dir, ".claude.json"), JSON.stringify({ mcpServers: { vela: { command: path.join(dir, "other.exe") } } }));
  expect(findVela("", dir)).toBe("");
});

it("saves the browser, and only offers Vela when it is picked", async () => {
  const ai = createAiConfig({}, dir);
  await ai.update({ claude: { vela } });
  expect(ai.vela()).toBeUndefined();
  await ai.update({ claude: { browserApp: "vela" } });
  expect(ai.vela()).toBe(vela);
  expect(ai.status().claude).toMatchObject({ browserApp: "vela", vela });
  expect(() => ai.update({ claude: { browserApp: "edge" } })).toThrow("browserApp must be one of");
  expect(createAiConfig({ AI_CLAUDE_BROWSER_APP: "vela", VELA_PATH: vela }).vela()).toBe(vela);
});

it("starts Vela once and stays connected, so that it does not close between steps", async () => {
  expect(await startVela("")).toBe(NO_VELA);
  ran.fails = true;
  expect(await startVela(vela)).toBe(NO_START);
  ran.fails = false;
  const said: string[] = [];
  const hub = createServer((s) => s.on("data", (d) => said.push(String(d))));
  await new Promise<void>((done) => hub.listen(0, "127.0.0.1", done));
  mkdirSync(path.join(dir, "home"));
  writeFileSync(path.join(dir, "home", "hub.json"), JSON.stringify({ port: (hub.address() as AddressInfo).port, token: "secret" }));
  vi.stubEnv("VELA_HOME", path.join(dir, "home"));
  ran.calls = [];
  expect(await startVela(vela)).toBe("");
  expect(await startVela(vela)).toBe("");
  expect(ran.calls).toEqual([[vela, ["status"]]]);
  await vi.waitFor(() => expect(said.join("")).toBe("secret\n"));
  hub.close();
});
