import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { browserArgs, browserPermissions, browserPrompt, hostPrompts, type BrowserEvent } from "./browser";
import { AiError } from "./errors";

export interface ClaudeLogin {
  installed: boolean;
  signedIn: boolean;
  plan?: string;
}

export interface ClaudeCodeInput {
  model: string;
  effort?: string;
  system?: string;
  content: unknown[];
  browser?: { rule: "ask" | "always"; write: (e: BrowserEvent) => void };
}

type Env = Record<string, string | undefined>;

const TIMEOUT = 10 * 60 * 1000;
const BROWSER_TIMEOUT = 60 * 60 * 1000;
const MAX_RUNNING = 2;
export const NOT_INSTALLED = "Claude Code is not installed on this computer. Install it, then sign in from Settings → AI.";
export const SIGNED_OUT = "Claude Code is signed out. Sign in again in Settings → AI.";

export function findClaude(env: Env = process.env, home = homedir(), windows = process.platform === "win32"): string | null {
  const dirs = (env.PATH ?? env.Path ?? "").split(path.delimiter).filter((dir) => path.isAbsolute(dir));
  const name = windows ? "claude.exe" : "claude";
  const places = dirs.flatMap((dir) => [path.join(dir, name), ...(windows ? [path.join(dir, "node_modules", "@anthropic-ai", "claude-code", "bin", name)] : [])]);
  return [...places, path.join(home, ".local", "bin", name)].find((file) => existsSync(file)) ?? null;
}

export function claudeEnv(env: Env = process.env): Env {
  const kept = Object.entries(env).filter(([name]) => !/^(ANTHROPIC|CLAUDE|CRYSTAL)/i.test(name) || name.toUpperCase() === "CLAUDE_CONFIG_DIR");
  return { ...Object.fromEntries(kept), CLAUDE_CODE_DISABLE_ATTACHMENTS: "1" };
}

export function claudeArgs(input: Pick<ClaudeCodeInput, "model" | "effort" | "browser">, systemFile: string): string[] {
  return [
    "-p",
    "--input-format=stream-json",
    "--output-format=stream-json",
    "--include-partial-messages",
    "--verbose",
    "--safe-mode",
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--no-session-persistence",
    "--setting-sources=",
    "--tools=",
    `--system-prompt-file=${systemFile}`,
    ...(input.browser ? [...browserArgs(input.browser.rule), `--settings=${JSON.stringify({ disableAllHooks: true, permissions: browserPermissions(input.browser.rule) })}`] : []),
    `--model=${input.model}`,
    ...(input.effort ? [`--effort=${input.effort}`] : []),
  ];
}

export function claudeLogin(extra: Env = {}, bin = findClaude()): Promise<ClaudeLogin> {
  if (!bin) return Promise.resolve({ installed: false, signedIn: false });
  return new Promise((resolve) => {
    execFile(bin, ["auth", "status"], { env: { ...claudeEnv(), ...extra } as NodeJS.ProcessEnv, windowsHide: true, timeout: 20_000 }, (_err, stdout) => {
      let status: Record<string, unknown> = {};
      try {
        status = (JSON.parse(stdout) ?? {}) as Record<string, unknown>;
      } catch {
        status = {};
      }
      const signedIn = status.loggedIn === true && status.authMethod === "claude.ai";
      const plan = signedIn && typeof status.subscriptionType === "string" && /^\w{1,20}$/.test(status.subscriptionType) ? status.subscriptionType : undefined;
      resolve({ installed: true, signedIn, ...(plan ? { plan } : {}) });
    });
  });
}

let running = 0;
const waiting: (() => void)[] = [];

export async function takeSlot(): Promise<() => void> {
  if (running < MAX_RUNNING) running += 1;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  return () => {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  };
}

interface ClaudeLine {
  type?: string;
  event?: unknown;
  error?: unknown;
  is_error?: boolean;
  result?: unknown;
}

export async function askClaudeCode(input: ClaudeCodeInput, signal?: AbortSignal, extra: Env = {}, bin = findClaude()): Promise<Response> {
  if (!bin) throw new AiError(NOT_INSTALLED);
  const { browser } = input;
  const release = browser ? () => undefined : await takeSlot();
  let dir = "";
  const cleanUp = () => {
    release();
    if (dir) void rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
  };
  try {
    if (signal?.aborted) throw new AiError("Stopped");
    dir = await mkdtemp(path.join(tmpdir(), "luna-claude-"));
    const systemFile = path.join(dir, "system.txt");
    await writeFile(systemFile, [input.system || "Answer the user.", browser && browserPrompt(browser.rule)].filter(Boolean).join("\n\n"), { mode: 0o600 });

    const child = spawn(bin, claudeArgs(input, systemFile), { cwd: dir, env: { ...claudeEnv(), ...extra } as NodeJS.ProcessEnv, windowsHide: true, timeout: browser ? BROWSER_TIMEOUT : TIMEOUT, signal });
    const asks = browser ? hostPrompts(child.stdin, browser.rule === "always", browser.write) : null;
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        let buffer = "";
        let answered = false;
        let ended = false;
        let signedOut = false;
        let said = false;
        const send = (event: unknown) => !ended && controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n`));
        const fail = (message: string) => {
          answered = true;
          send({ type: "error", error: { message } });
        };
        const line = (raw: string) => {
          let d: ClaudeLine;
          try {
            d = JSON.parse(raw) as ClaudeLine;
          } catch {
            return;
          }
          if (asks?.line(d)) return;
          if (d.type === "stream_event") {
            const event = (d.event ?? {}) as { type?: string; delta?: { type?: string } };
            if (asks && said && event.type === "message_start") {
              said = false;
              send({ type: "content_block_delta", delta: { type: "text_delta", text: "\n\n" } });
            }
            if (event.delta?.type === "text_delta") said = true;
            send(d.event);
          }
          if (d.type === "assistant" && d.error === "authentication_failed") signedOut = true;
          if (d.type !== "result") return;
          if (asks) child.stdin.end();
          if (d.is_error) fail(signedOut ? SIGNED_OUT : typeof d.result === "string" && d.result ? d.result.slice(0, 300) : "Claude Code gave no answer");
          answered = true;
        };
        const finish = () => {
          if (ended) return;
          asks?.close();
          if (buffer.trim()) line(buffer);
          if (!answered) fail("Claude Code closed before it answered. Update it with `claude update` and try again.");
          ended = true;
          try {
            controller.close();
          } catch {
            return;
          }
        };
        child.stdout.setEncoding("utf8");
        child.stdout.on("data", (chunk: string) => {
          const lines = (buffer + chunk).split("\n");
          buffer = lines.pop() ?? "";
          lines.forEach(line);
        });
        child.stderr.resume();
        child.stdin.on("error", () => undefined);
        child.on("error", finish);
        child.on("close", () => {
          finish();
          cleanUp();
        });
        child.stdin.write(`${JSON.stringify({ type: "user", message: { role: "user", content: input.content } })}\n`);
        if (!asks) child.stdin.end();
      },
      cancel() {
        child.kill();
      },
    });
    return new Response(body);
  } catch (err) {
    cleanUp();
    throw err;
  }
}
