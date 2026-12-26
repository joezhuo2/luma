import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { EventEmitter } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface Call {
  args: string[];
  cwd: string;
  env: Record<string, string>;
  system: string;
  stdin: string;
}
const cli = vi.hoisted(() => ({ calls: [] as unknown[], lines: [] as unknown[], status: "" }));
vi.mock("node:child_process", () => {
  const mock = {
    execFile: (_bin: string, _args: string[], _opts: unknown, done: (err: unknown, stdout: string) => void) => done(null, cli.status),
    spawn: (_bin: string, args: string[], opts: { cwd: string; env: Record<string, string> }) => {
      const system = readFileSync(args.find((a) => a.startsWith("--system-prompt-file="))!.split("=")[1], "utf-8");
      const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn() });
      let stdin = "";
      child.stdin.on("data", (d) => (stdin += d));
      child.stdin.on("end", () => {
        cli.calls.push({ args, cwd: opts.cwd, env: opts.env, system, stdin });
        child.stdout.on("end", () => child.emit("close", 0));
        child.stdout.end(cli.lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
      });
      return child;
    },
  };
  return { ...mock, default: mock };
});

import { chat, oneTurn } from "./chat";
import { claudeEnv, claudeLogin, findClaude } from "./claudeCode";
import { createAiConfig } from "./config";

const text = (t: string) => ({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: t } } });
const calls = cli.calls as Call[];
const subscription = createAiConfig({ AI_CLAUDE_SUBSCRIPTION: "1", ANTHROPIC_API_KEY: "sk-ant-master-key" }, tmpdir());
let home: string;

beforeEach(async () => {
  cli.calls.length = 0;
  cli.lines = [text("Hel"), text("lo"), { type: "result", is_error: false }];
  home = await mkdtemp(path.join(tmpdir(), "claude-home-"));
  const bin = path.join(home, "bin");
  await mkdir(bin);
  await writeFile(path.join(bin, process.platform === "win32" ? "claude.exe" : "claude"), "");
  vi.stubEnv("PATH", bin);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await rm(home, { recursive: true, force: true });
});

const ask = (extra = {}) => chat(subscription, { provider: "claude", system: "Be brief.", messages: [{ role: "user", content: "hi" }], ...extra });

describe("Claude on a subscription", () => {
  it("runs Claude Code with no tools, settings, history or file mentions", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-from-the-shell");
    vi.stubEnv("CRYSTAL_API_TOKEN", "secret");
    expect((await ask({ model: "--resume", effort: "low" })).text).toBe("Hello");
    const [{ args, env, system, stdin, cwd }] = calls;
    expect(args).toEqual(expect.arrayContaining(["--tools=", "--setting-sources=", "--safe-mode", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence", "--model=--resume", "--effort=low"]));
    expect(env).toMatchObject({ CLAUDE_CODE_DISABLE_ATTACHMENTS: "1" });
    expect(Object.keys(env).filter((k) => /^(ANTHROPIC|CRYSTAL)/i.test(k))).toEqual([]);
    expect(system).toBe("Be brief.");
    expect(JSON.parse(stdin).message.content).toEqual([{ type: "text", text: "hi" }]);
    await vi.waitFor(() => expect(existsSync(cwd)).toBe(false));
  });

  it("uses an area's own key over the subscription", async () => {
    const fetched = vi.fn().mockResolvedValue(new Response(JSON.stringify({ content: [{ type: "text", text: "api" }] })));
    vi.stubGlobal("fetch", fetched);
    expect((await ask({ apiKey: "sk-ant-courier" })).text).toBe("api");
    expect(calls).toHaveLength(0);
  });

  it("says what went wrong and frees its place", async () => {
    cli.lines = [{ type: "assistant", error: "authentication_failed" }, { type: "result", is_error: true, result: "Not logged in" }];
    await expect(ask()).rejects.toThrow("Claude Code is signed out");
    cli.lines = [{ type: "result", is_error: true, result: "You've hit your limit" }];
    await expect(ask()).rejects.toThrow("You've hit your limit");
    cli.lines = [];
    await expect(ask()).rejects.toThrow("closed before it answered");
    vi.stubEnv("PATH", "");
    vi.stubEnv("USERPROFILE", home);
    vi.stubEnv("HOME", home);
    await expect(ask()).rejects.toThrow("not installed");
  });

  it("puts a chat into one turn and never sends a command", () => {
    const turn = JSON.stringify(oneTurn([{ role: "user", content: "a" }, { role: "assistant", content: "b" }, { role: "user", content: " /clear" }]));
    expect(turn).toMatch(/user wrote.*"a".*you answered.*"b".*Answer this message now.*Message: {2}\/clear/);
    expect(oneTurn([{ role: "user", content: "/usage" }])).toEqual([{ type: "text", text: "Message: /usage" }]);
  });

  it("reports the sign-in without the account's details", async () => {
    cli.status = JSON.stringify({ loggedIn: true, authMethod: "claude.ai", subscriptionType: "max", email: "me@example.com" });
    expect(await claudeLogin({}, "claude")).toEqual({ installed: true, signedIn: true, plan: "max" });
    cli.status = JSON.stringify({ loggedIn: true, authMethod: "api_key" });
    expect(await claudeLogin({}, "claude")).toEqual({ installed: true, signedIn: false });
    cli.status = "not json";
    expect(await claudeLogin({}, "claude")).toEqual({ installed: true, signedIn: false });
    expect(await claudeLogin({}, null)).toEqual({ installed: false, signedIn: false });
  });

  it("finds the program and keeps a moved Claude folder", () => {
    expect(findClaude({ PATH: "relative" }, home)).toBeNull();
    expect(findClaude(process.env, home)).toContain(home);
    expect(claudeEnv({ CLAUDE_CONFIG_DIR: "x", CLAUDECODE: "1", PATH: "p" })).toEqual({ CLAUDE_CONFIG_DIR: "x", PATH: "p", CLAUDE_CODE_DISABLE_ATTACHMENTS: "1" });
  });
});
