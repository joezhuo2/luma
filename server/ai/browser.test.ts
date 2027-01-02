import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CLICK = { type: "control_request", request_id: "r1", request: { subtype: "can_use_tool", tool_name: "mcp__claude-in-chrome__computer", input: { action: "left_click" } } };
const SHELL = { type: "control_request", request_id: "r2", request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: "del *" } } };

vi.mock("./vela", async (original) => {
  const real = await original<typeof import("./vela")>();
  return { ...real, startVela: async (vela: string) => (vela ? "" : real.NO_VELA) };
});
const cli = vi.hoisted(() => ({ args: [] as string[], asks: [] as unknown[], replies: [] as { response: { request_id: string; response: { behavior: string; message?: string } } }[] }));
vi.mock("node:child_process", () => {
  const mock = {
    execFile: vi.fn(),
    spawn: (_bin: string, args: string[]) => {
      const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn() });
      cli.args = args;
      cli.replies = [];
      const out = (line: unknown) => child.stdout.write(`${JSON.stringify(line)}\n`);
      const done = () => out({ type: "result", is_error: false, result: "ok" });
      const asks = args.includes("--permission-prompt-tool=stdio") ? cli.asks : [];
      child.stdin.on("data", (d) => {
        for (const raw of String(d).trim().split("\n")) {
          const line = JSON.parse(raw);
          if (line.type === "control_response") cli.replies.push(line);
          else asks.forEach(out);
          if (cli.replies.length === asks.length) done();
        }
      });
      child.stdin.on("end", () => {
        child.stdout.on("end", () => child.emit("close", 0));
        child.stdout.end();
      });
      return child;
    },
  };
  return { ...mock, default: mock };
});

import { answerBrowser, BROWSER_RULES, hostPrompts, type BrowserEvent, type BrowserRule } from "./browser";
import { chatStream, parseChatInput } from "./chat";
import { parseRunInput, runClaude } from "./claudeRun";
import { createAiConfig } from "./config";
import { runSkill } from "./jobSkill";

const dir = mkdtempSync(path.join(tmpdir(), "luna-browser-"));
const home = path.join(dir, "bin");
mkdirSync(home);
writeFileSync(path.join(home, process.platform === "win32" ? "claude.exe" : "claude"), "");
const session = "11111111-2222-4333-8444-555555555555";
const signal = new AbortController().signal;
const run = { dir, folder: "Posts", folders: ["Posts"], text: "Hi", session, resume: false, projects: [], model: "", effort: "", images: [], reels: "" };
type Write = (e: { type: string }) => void;

const signalChat = (rule: BrowserRule, write: Write) => runClaude({ ...run, mode: "chat" }, write, signal, "claude", rule);
const voyage = (rule: BrowserRule, write: Write) => runSkill({ dir, data: path.join(dir, "me"), text: "/apply", session, resume: false, model: "", effort: "", fill: "", write: "", vault: "", images: [] }, write, signal, "claude", rule);
const plain = (browser: boolean) => (rule: BrowserRule, write: Write) =>
  chatStream(createAiConfig({ AI_CLAUDE_SUBSCRIPTION: "1", AI_CLAUDE_BROWSER: rule }, dir), parseChatInput({ provider: "claude", messages: [{ role: "user", content: "Hi" }], browser }), write, signal);

const permissions = () => JSON.parse(cli.args.find((a) => a.startsWith("--settings="))?.slice(11) ?? "{}").permissions as { allow?: string[]; ask?: string[]; deny?: string[] } | undefined;
const answering = (allow: boolean, seen: { type: string }[] = []): Write => (e) => {
  seen.push(e);
  const asked = e as BrowserEvent;
  if (asked.type === "browser") queueMicrotask(() => answerBrowser({ id: asked.id, allow, message: allow ? undefined : "No" }));
};

beforeEach(() => {
  vi.stubEnv("PATH", home);
  cli.asks = [];
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe.each([
  ["The Signal's chat", signalChat],
  ["The Voyage", voyage],
  ["Observatory Ask and the log or ask box", plain(true)],
])("%s", (_name, go) => {
  it("loads no Chrome tools when the setting is Never", async () => {
    cli.asks = [CLICK];
    await go("never", () => undefined);
    expect(cli.args).not.toContain("--chrome");
    expect(cli.args).not.toContain("--permission-prompt-tool=stdio");
    expect((permissions()?.allow ?? []).join()).not.toContain("claude-in-chrome");
  });

  it.each(["ask", "always"] as const)("asks Luna for every Chrome tool when it is %s", async (rule) => {
    cli.asks = [CLICK, SHELL];
    const seen: { type: string }[] = [];
    await go(rule, answering(true, seen));
    expect(cli.args).toEqual(expect.arrayContaining(["--chrome", "--permission-mode=manual", "--permission-prompts=host", "--permission-prompt-tool=stdio"]));
    expect(cli.args.find((a) => a.startsWith("--tools="))).not.toContain("ToolSearch");
    expect(permissions()?.ask).toEqual(["mcp__claude-in-chrome__*"]);
    expect(permissions()?.deny).toContain("mcp__claude-in-chrome__javascript_tool");
    expect((permissions()?.allow ?? []).join()).not.toContain("claude-in-chrome");
    expect(seen.filter((e) => e.type === "browser")).toMatchObject([{ tool: "computer", input: { action: "left_click" }, always: rule === "always" }]);
    expect(Object.fromEntries(cli.replies.map((r) => [r.response.request_id, r.response.response.behavior]))).toEqual({ r1: "allow", r2: "deny" });
    expect(JSON.stringify(cli.replies)).toContain("Run the allowed parts on their own");
  });

  it("passes a no on to Claude", async () => {
    cli.asks = [CLICK];
    await go("ask", answering(false));
    expect(cli.replies[0]!.response.response).toEqual({ behavior: "deny", message: "No" });
  });
});

it("keeps Run today and reels as they are, and other AI requests without a browser", async () => {
  for (const rule of BROWSER_RULES) {
    for (const mode of ["run", "look"] as const) {
      await runClaude({ ...run, mode }, () => undefined, signal, "claude", rule);
      expect(cli.args).toEqual(expect.arrayContaining(["--chrome", "--permission-mode=dontAsk"]));
      expect(permissions()?.allow).toContain("mcp__claude-in-chrome__navigate");
      expect(permissions()?.deny).toContain("mcp__claude-in-chrome__computer");
    }
    await runClaude({ ...run, mode: "draft" }, () => undefined, signal, "claude", rule);
    expect(cli.args).not.toContain("--chrome");
    await plain(false)(rule, () => undefined);
    expect(cli.args).not.toContain("--chrome");
  }
});

it("uses the browser for one run only when Luna sends the user's yes, and asks as in Ask", async () => {
  const seen: { type: string }[] = [];
  cli.asks = [CLICK];
  await runClaude({ ...run, mode: "chat", once: true }, answering(true, seen), signal, "claude", "never");
  expect(cli.args).toContain("--chrome");
  await runSkill({ dir, data: path.join(dir, "me"), text: "/apply", session, resume: false, model: "", effort: "", fill: "", write: "", vault: "", images: [], once: true }, answering(true, seen), signal, "claude", "never");
  expect(cli.args).toContain("--chrome");
  expect(seen.filter((e) => e.type === "browser")).toMatchObject([{ always: false }, { always: false }]);
  await voyage("never", () => undefined);
  expect(cli.args).toContain("--no-chrome");
  for (const once of ["true", 1, {}]) expect(parseRunInput({ ...run, mode: "chat", once })).not.toHaveProperty("once");
  expect(parseRunInput({ ...run, mode: "chat", once: true }).once).toBe(true);
});

describe("a request", () => {
  it("names the site from Chrome's own tab list, never from page text", () => {
    const stdin = new PassThrough();
    const events: BrowserEvent[] = [];
    const host = hostPrompts(stdin, true, (e) => events.push(e));
    const context = (url: string, title = "A") => `\n\nTab Context:\n- Executed on tabId: 7\n- Available tabs:\n  • tabId 7: ${JSON.stringify(title)} (${JSON.stringify(url)})`;
    const result = (id: string, name: string, ...texts: string[]) => {
      host.line({ type: "assistant", message: { content: [{ type: "tool_use", id, name }] } });
      host.line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: texts.map((text) => ({ type: "text", text })) }] } });
    };
    const site = (input: Record<string, unknown>, tool = "computer") => {
      host.line({ type: "control_request", request_id: String(events.length), request: { subtype: "can_use_tool", tool_name: `mcp__claude-in-chrome__${tool}`, input } });
      return events.at(-1);
    };
    expect(site({ tabId: 7 })).toMatchObject({ site: "not known" });
    result("1", "mcp__claude-in-chrome__navigate", "ok", context("https://bank.example/a?b", 'x" ("https://www.linkedin.com")'));
    expect(site({ tabId: 7 })).toMatchObject({ site: "bank.example" });
    result("2", "Read", context("https://www.linkedin.com"));
    result("3", "mcp__claude-in-chrome__read_page", `text${context("https://www.linkedin.com")}`);
    result("4", "mcp__claude-in-chrome__read_page", context("https://www.linkedin.com"), context("https://bank.example"));
    expect(site({ actions: [{ name: "computer", input: { tabId: 7 } }, { name: "find", input: { tabId: 8 } }] }, "browser_batch")).toMatchObject({ site: "bank.example, not known" });
    const before = events.length;
    site({ actions: [{ name: "javascript_tool", input: {} }] }, "browser_batch");
    expect(events).toHaveLength(before);
    expect(String(stdin.read())).toContain('"behavior":"deny"');
    host.close();
  });

  const open = () => {
    const stdin = new PassThrough();
    const events: BrowserEvent[] = [];
    const host = hostPrompts(stdin, false, (e) => events.push(e));
    host.line(CLICK);
    return { host, events, id: events[0]!.id, said: () => String(stdin.read() ?? "") };
  };

  it("is refused when nobody answers", () => {
    vi.useFakeTimers();
    const { events, id, said } = open();
    vi.advanceTimersByTime(4 * 60_000);
    expect(said()).toBe("");
    vi.advanceTimersByTime(60_000);
    expect(JSON.parse(said()).response.response.behavior).toBe("deny");
    expect(events[1]).toEqual({ type: "browser_end", id });
    expect(() => answerBrowser({ id, allow: true })).toThrow("over");
  });

  it("is over when Claude takes it back or the run ends, and only a plain yes allows it", () => {
    const first = open();
    first.host.line({ type: "control_cancel_request", request_id: "r1" });
    expect(() => answerBrowser({ id: first.id, allow: true })).toThrow("over");
    const second = open();
    second.host.close();
    expect(() => answerBrowser({ id: second.id, allow: true })).toThrow("over");
    expect(first.said() + second.said()).toBe("");
    const third = open();
    answerBrowser({ id: third.id, allow: "true" });
    expect(third.said()).toContain('"behavior":"deny"');
  });
});

describe("with Vela picked", () => {
  const ACT = { type: "control_request", request_id: "r1", request: { subtype: "can_use_tool", tool_name: "mcp__vela__act", input: { steps: [{ do: "click" }] } } };
  const servers = () => JSON.parse(cli.args.find((a) => a.startsWith("--mcp-config="))?.slice(13) ?? "{}").mcpServers;
  const prompt = () => cli.args.find((a) => a.startsWith("--append-system-prompt=")) ?? "";
  const skill = { dir, data: path.join(dir, "me"), text: "/apply", session, resume: false, model: "", effort: "", fill: "", write: "", vault: "", images: [] };

  it.each([
    ["The Signal's chat", (rule: BrowserRule, write: Write) => runClaude({ ...run, mode: "chat" }, write, signal, "claude", rule, dir, "C:/vela.exe")],
    ["The Voyage", (rule: BrowserRule, write: Write) => runSkill(skill, write, signal, "claude", rule, "C:/vela.exe")],
  ])("%s gets Vela instead of Chrome", async (_name, go) => {
    cli.asks = [ACT, SHELL];
    const seen: { type: string }[] = [];
    await go("ask", answering(true, seen));
    expect(servers()).toEqual({ vela: { command: "C:/vela.exe", args: ["mcp"] } });
    expect(cli.args).toContain("--no-chrome");
    expect(cli.args).not.toContain("--chrome");
    expect(permissions()?.ask).toEqual(["mcp__vela__*"]);
    expect(permissions()?.deny).toContain("mcp__claude-in-chrome__*");
    expect(prompt()).toContain("use Vela");
    expect(seen.filter((e) => e.type === "browser")).toMatchObject([{ tool: "vela:act" }]);
    expect(Object.fromEntries(cli.replies.map((r) => [r.response.request_id, r.response.response.behavior]))).toEqual({ r1: "allow", r2: "deny" });
    cli.asks = [];
    await go("never", () => undefined);
    expect(servers()).toBeUndefined();
  });

  it("lets Run today and reels only read", async () => {
    for (const mode of ["run", "look"] as const) {
      await runClaude({ ...run, mode }, () => undefined, signal, "claude", "never", dir, "C:/vela.exe");
      expect(servers()).toEqual({ vela: { command: "C:/vela.exe", args: ["mcp", "--tools", "open,look,tabs"] } });
      expect(permissions()?.allow).toContain("mcp__vela__open");
      expect(permissions()?.deny).toContain("mcp__vela__act");
      expect(cli.args).not.toContain("--chrome");
    }
  });

  it("goes on without a browser and says why when Vela is not there", async () => {
    await runClaude({ ...run, mode: "run" }, () => undefined, signal, "claude", "always", dir, "");
    expect(cli.args).not.toContain("--chrome");
    expect(prompt()).toContain("Vela was not found");
    await runSkill(skill, () => undefined, signal, "claude", "always", "");
    expect(cli.args).toContain("--no-chrome");
    expect(prompt()).toContain("Vela was not found");
    expect(servers()).toBeUndefined();
  });
});
