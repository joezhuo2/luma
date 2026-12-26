import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface Call {
  bin: string;
  args: string[];
  env: Record<string, string>;
  stdin: string;
}
const cli = vi.hoisted(() => ({ calls: [] as unknown[], cleaned: [] as string[][], answer: (_env: Record<string, string>): unknown[] => [] }));
vi.mock("node:child_process", () => {
  const mock = {
    execFile: (_bin: string, args: string[]) => {
      cli.cleaned.push(args);
      return { stdin: null };
    },
    spawn: (bin: string, args: string[], opts: { env: Record<string, string> }) => {
      const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn() });
      let stdin = "";
      child.stdin.on("data", (d) => (stdin += d));
      child.stdin.on("end", () => {
        cli.calls.push({ bin, args, env: opts.env, stdin });
        child.stdout.on("end", () => child.emit("close", 0));
        child.stdout.end(cli.answer(opts.env).map((l) => `${JSON.stringify(l)}\n`).join(""));
      });
      return child;
    },
  };
  return { ...mock, default: mock };
});

import { createAccounts, type Plan } from "./accounts";
import { chat } from "./chat";
import { createAiConfig } from "./config";

const calls = cli.calls as Call[];
const codexSays = (text: string) => [{ type: "item.completed", item: { type: "agent_message", text } }, { type: "turn.completed", usage: { input_tokens: 5, output_tokens: 2 } }];
const codexFails = (message: string) => [{ type: "turn.failed", error: { message } }];
const LIMIT = "You've hit your usage limit. Try again at 6:00 PM.";
let root: string;

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), "luma-accounts-"));
  const bin = path.join(root, "bin");
  await mkdir(bin);
  for (const name of ["claude", "codex", "agy"]) await writeFile(path.join(bin, process.platform === "win32" ? `${name}.exe` : name), "");
  vi.stubEnv("PATH", bin);
  cli.calls.length = 0;
  cli.cleaned.length = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

const setup = () => {
  const accounts = createAccounts(path.join(root, "accounts"));
  return { accounts, ask: (provider: Plan = "codex") => chat(createAiConfig({ AI_CLAUDE_SUBSCRIPTION: "1" }, root, accounts), { provider, system: "Be brief.", messages: [{ role: "user", content: "hi" }] }) };
};

describe("accounts", () => {
  it("keeps names, order and the setting, and survives a broken file", () => {
    const { accounts } = setup();
    const work = accounts.add("codex", " Work ");
    accounts.first("codex", work.id);
    accounts.setNext(false);
    const again = createAccounts(path.join(root, "accounts"));
    expect(again.of("codex").map((a) => a.name)).toEqual(["Work", "Main"]);
    expect(again.order("codex").map((a) => a.name)).toEqual(["Work"]);
    writeFileSync(path.join(root, "accounts", "accounts.json"), "{ nope");
    expect(createAccounts(path.join(root, "accounts")).of("codex").map((a) => a.name)).toEqual(["Main"]);
    writeFileSync(path.join(root, "accounts", "accounts.json"), JSON.stringify({ accounts: [{ plan: "codex", id: "../../evil", name: "x" }, { plan: "gemini", id: "0123abcd", name: "x" }, null] }));
    expect(createAccounts(path.join(root, "accounts")).of("codex").concat(accounts.of("gemini")).map((a) => a.id)).toEqual(["main", "main"]);
  });

  it("deletes only the folder of an added account", async () => {
    const { accounts } = setup();
    const work = accounts.add("claude", "Work");
    const dir = accounts.env(work).CLAUDE_CONFIG_DIR;
    expect(existsSync(dir)).toBe(true);
    await accounts.remove("claude", work.id);
    expect(existsSync(dir)).toBe(false);
    await expect(accounts.remove("claude", "main")).rejects.toThrow("belongs to the program");
    expect(() => accounts.add("gemini", "Two")).toThrow("Only Claude and Codex");
    expect(() => accounts.add("codex", "  ")).toThrow("name");
  });

  it("moves to the next account at a limit, says so, and tries the rested one last", async () => {
    const { accounts, ask } = setup();
    const work = accounts.add("codex", "Work");
    cli.answer = (env) => (env.CODEX_HOME?.endsWith(work.id) ? codexSays("from work") : codexFails(LIMIT));
    expect(await ask()).toEqual({ text: "from work", usage: { input: 5, output: 2 }, account: { name: "Work", limited: "Main" } });
    expect(calls).toHaveLength(2);
    expect(await ask()).toMatchObject({ text: "from work" });
    expect(calls).toHaveLength(3);
  });

  it("stops at the first account when the setting is off, and on other errors", async () => {
    const { accounts, ask } = setup();
    accounts.add("codex", "Work");
    cli.answer = () => codexFails("The model is not supported");
    await expect(ask()).rejects.toThrow("not supported");
    accounts.setNext(false);
    cli.answer = () => codexFails(LIMIT);
    await expect(ask()).rejects.toThrow("usage limit");
    expect(calls).toHaveLength(2);
  });

  it("reports the limit, not the second account's sign-in", async () => {
    const { accounts, ask } = setup();
    const work = accounts.add("codex", "Work");
    cli.answer = (env) => codexFails(env.CODEX_HOME?.endsWith(work.id) ? "Not logged in" : LIMIT);
    await expect(ask()).rejects.toThrow("usage limit");
  });

  it("switches Claude accounts through their own folders", async () => {
    const { accounts, ask } = setup();
    const work = accounts.add("claude", "Work");
    cli.answer = (env) =>
      env.CLAUDE_CONFIG_DIR?.endsWith(work.id)
        ? [{ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "ok" } } }, { type: "result", is_error: false }]
        : [{ type: "result", is_error: true, result: "You've hit your limit · resets 6pm" }];
    expect(await ask("claude")).toMatchObject({ text: "ok", account: { name: "Work", limited: "Main" } });
  });
});

describe("Codex and Gemini", () => {
  it("runs Codex with no tools, settings or keys of its surroundings", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-from-the-shell");
    vi.stubEnv("CRYSTAL_API_TOKEN", "secret");
    let system = "";
    cli.answer = () => {
      system = readFileSync(JSON.parse(calls[0].args.find((a) => a.startsWith("--config=model_instructions_file="))!.split("=").slice(2).join("=")), "utf8");
      return codexSays("Hello");
    };
    expect((await setup().ask()).text).toBe("Hello");
    const [{ args, env, stdin }] = calls;
    expect(args).toEqual(expect.arrayContaining(["--ephemeral", "--ignore-user-config", "--ignore-rules", "--sandbox=read-only", "--web-search=disabled", "--disable=shell_tool", "--disable=unified_exec", "--disable=code_mode_host", "--disable=view_image", "--config=project_doc_max_bytes=0"]));
    expect(Object.keys(env).filter((k) => /^(OPENAI|CRYSTAL)/i.test(k))).toEqual([]);
    expect(stdin).toBe("hi");
    expect(system).toMatch(/^Be brief\./);
  });

  it("denies Antigravity every tool and clears its saved chat", async () => {
    cli.answer = () => [
      { event: "init", conversation_id: "92507d4a-fc25-46c8" },
      { event: "step_update", step_update: { step_type: "agent_response", text_delta: "Hel" } },
      { event: "step_update", step_update: { step_type: "tool", text_delta: "ignored" } },
      { event: "step_update", step_update: { step_type: "agent_response", text_delta: "lo" } },
      { event: "result", result: { status: "SUCCESS", usage: { input_tokens: 3, output_tokens: 1 } } },
    ];
    expect(await setup().ask("gemini")).toEqual({ text: "Hello", usage: { input: 3, output: 1 } });
    const settings = JSON.parse(calls[0].args.find((a) => a.startsWith("--settings="))!.slice(11));
    expect(settings.permissions).toMatchObject({ allow: [], deny: expect.arrayContaining(["read_file(*)", "write_file(*)", "command(*)", "read_url(*)", "mcp(*)"]) });
    expect(JSON.parse(calls[0].stdin).message.content).toMatch(/Be brief\.[\s\S]*hi$/);
    expect(cli.cleaned).toEqual([["conversations", "clean", "92507d4a-fc25-46c8"]]);
  });
});
