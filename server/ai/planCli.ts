import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import type { ChatInput, ChatPart, StreamEvent } from "./chat";
import { takeSlot } from "./claudeCode";
import { AiError } from "./errors";

type Env = Record<string, string | undefined>;
export type OtherPlan = "codex" | "gemini";

export const PROGRAM: Record<OtherPlan, string> = { codex: "Codex", gemini: "Antigravity" };
const TIMEOUT = 10 * 60 * 1000;
const NO_TOOLS = "You have no tools here. Answer only from this message.";

const CODEX_OFF = ["shell_tool", "unified_exec", "code_mode_host", "apps", "plugins", "browser_use", "browser_use_external", "computer_use", "hooks", "image_generation", "view_image", "skill_mcp_dependency_install", "tool_suggest", "goals", "sleep_tool", "multi_agent", "shell_snapshot"];
const AGY_SETTINGS = JSON.stringify({
  enableTerminalSandbox: true,
  permissions: { allow: [], ask: [], deny: ["read_file(*)", "write_file(*)", "command(*)", "read_url(*)", "execute_url(*)", "mcp(*)", "unsandboxed(*)"] },
});

export function findPlanProgram(plan: OtherPlan, env: Env = process.env, home = homedir(), windows = process.platform === "win32"): string | null {
  const dirs = (env.PATH ?? env.Path ?? "").split(path.delimiter).filter((dir) => path.isAbsolute(dir));
  const local = env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
  const name = `${plan === "codex" ? "codex" : "agy"}${windows ? ".exe" : ""}`;
  const arch = process.arch === "arm64" ? ["win32-arm64", "aarch64"] : ["win32-x64", "x86_64"];
  const npm = (dir: string) => path.join(dir, "node_modules", "@openai", "codex", "node_modules", "@openai", `codex-${arch[0]}`, "vendor", `${arch[1]}-pc-windows-msvc`, "bin", name);
  const places = [
    ...dirs.flatMap((dir) => [path.join(dir, name), ...(windows && plan === "codex" ? [npm(dir)] : [])]),
    ...(windows ? [plan === "codex" ? path.join(local, "Programs", "OpenAI", "Codex", "bin", name) : path.join(local, "agy", "bin", name)] : []),
    path.join(home, ".local", "bin", name),
  ];
  return places.find((file) => existsSync(file)) ?? null;
}

export function planEnv(extra: Env, env: Env = process.env): Env {
  const kept = Object.entries(env).filter(([name]) => !/^(OPENAI|CODEX|GEMINI|GOOGLE|ANTIGRAVITY|ANTHROPIC|CLAUDE|CRYSTAL|NVIDIA|OMNIROUTE|MICROSOFT|PLAID|SUPABASE)_|KEY$|TOKEN|SECRET|PASSWORD/i.test(name) || name.toUpperCase() === "CODEX_HOME");
  return { ...Object.fromEntries(kept), ...extra };
}

export function planLogin(plan: OtherPlan, extra: Env, bin = findPlanProgram(plan)): Promise<{ installed: boolean; signedIn: boolean }> {
  if (!bin) return Promise.resolve({ installed: false, signedIn: false });
  const args = plan === "codex" ? ["login", "status"] : ["models"];
  return new Promise((resolve) => {
    const child = execFile(bin, args, { env: planEnv(extra) as NodeJS.ProcessEnv, windowsHide: true, timeout: 20_000 }, (err, stdout, stderr) => {
      const said = `${stdout}${stderr}`;
      resolve({ installed: true, signedIn: !err && (plan === "codex" ? /^logged in/im.test(said) : /^gemini-/m.test(said)) });
    });
    child.stdin?.end();
  });
}

const EFFORT = (effort: ChatInput["effort"]) => (effort ? [`--effort=${effort}`] : []);

export function codexArgs(input: Pick<ChatInput, "model" | "effort">, systemFile: string, images: string[]): string[] {
  return [
    "exec",
    "--json",
    "--ephemeral",
    "--skip-git-repo-check",
    "--ignore-user-config",
    "--ignore-rules",
    "--sandbox=read-only",
    "--web-search=disabled",
    "--no-subagents",
    ...CODEX_OFF.map((f) => `--disable=${f}`),
    ...["approval_policy=\"never\"", "project_doc_max_bytes=0", `model_instructions_file=${JSON.stringify(systemFile)}`].map((c) => `--config=${c}`),
    ...(input.model ? [`--model=${input.model}`] : []),
    ...EFFORT(input.effort),
    ...images.map((file) => `--image=${file}`),
    "-",
  ];
}

export function agyArgs(input: Pick<ChatInput, "model" | "effort">): string[] {
  return [
    "--no-server",
    "--sandbox",
    "--disable-slash-commands",
    "--input-format=stream-json",
    "--output-format=stream-json",
    `--settings=${AGY_SETTINGS}`,
    ...(input.model ? [`--model=${input.model}`] : []),
    ...(/-(low|medium|high|xhigh)$/.test(input.model ?? "") ? [] : EFFORT(input.effort)),
  ];
}

interface Line {
  type?: string;
  event?: string;
  message?: unknown;
  error?: { message?: unknown };
  item?: { type?: string; text?: unknown };
  usage?: { input_tokens?: number; output_tokens?: number };
  init?: { conversation_id?: string };
  conversation_id?: string;
  step_update?: { step_type?: string; text_delta?: unknown };
  result?: { status?: string; error?: unknown; usage?: { input_tokens?: number; output_tokens?: number } };
}

export async function askPlan(plan: OtherPlan, input: ChatInput, turn: ChatPart[], extra: Env, emit: (e: StreamEvent) => void, signal?: AbortSignal, bin = findPlanProgram(plan)): Promise<void> {
  const name = PROGRAM[plan];
  if (!bin) throw new AiError(`${name} is not installed on this computer. Install it, then sign in from Settings → AI.`);
  const pictures = turn.filter((p) => p.type === "image");
  if (plan === "gemini" && pictures.length) throw new AiError("Gemini reads text only here. Pick another AI for pictures.");
  const release = await takeSlot();
  let dir = "";
  let chat = "";
  const env = planEnv(extra) as NodeJS.ProcessEnv;
  try {
    if (signal?.aborted) throw new AiError("Stopped");
    dir = await mkdtemp(path.join(tmpdir(), "luna-ai-"));
    const text = turn.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n\n");
    const system = `${input.system || "Answer the user."}\n\n${NO_TOOLS}`;
    const systemFile = path.join(dir, "system.txt");
    const images: string[] = [];
    if (plan === "codex") {
      await writeFile(systemFile, system, { mode: 0o600 });
      for (const [i, p] of pictures.entries()) {
        const file = path.join(dir, `${i}.${p.mediaType === "image/png" ? "png" : "jpg"}`);
        await writeFile(file, Buffer.from(p.data, "base64"), { mode: 0o600 });
        images.push(file);
      }
    }
    const args = plan === "codex" ? codexArgs(input, systemFile, images) : agyArgs(input);
    const said = plan === "codex" ? text : `${JSON.stringify({ event: "user", message: { content: `<instructions>\n${system}\n</instructions>\n\n${text}` } })}\n`;
    await new Promise<void>((resolve, reject) => {
      const child = spawn(bin, args, { cwd: dir, env, windowsHide: true, signal, timeout: TIMEOUT });
      let buffer = "";
      let complaint = "";
      let failure = "";
      let done = false;
      const line = (raw: string) => {
        let d: Line;
        try {
          d = JSON.parse(raw) as Line;
        } catch {
          return;
        }
        if (d.conversation_id) chat = d.conversation_id;
        const delta = d.step_update?.step_type === "agent_response" ? d.step_update.text_delta : d.type === "item.completed" && d.item?.type === "agent_message" ? d.item.text : "";
        if (typeof delta === "string" && delta) emit({ type: "text", text: delta });
        const error = d.type === "error" ? d.message : d.type === "turn.failed" ? d.error?.message : d.result && d.result.status !== "SUCCESS" ? d.result.error || "it gave no answer" : "";
        if (typeof error === "string" && error) failure = error;
        const used = d.type === "turn.completed" ? d.usage : d.result?.usage;
        if (used && (used.input_tokens || used.output_tokens)) emit({ type: "usage", input: used.input_tokens ?? 0, output: used.output_tokens ?? 0 });
        if (d.type === "turn.completed" || d.result?.status === "SUCCESS") done = true;
      };
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        const lines = (buffer + chunk).split("\n");
        buffer = lines.pop() ?? "";
        lines.forEach(line);
      });
      child.stderr.on("data", (chunk: string) => (complaint = (complaint + chunk).slice(-2000)));
      child.stdin.on("error", () => undefined);
      child.on("error", (err) => reject(new AiError(signal?.aborted ? "Stopped" : `Could not start ${name}: ${err.message}`, 502)));
      child.on("close", () => {
        if (buffer.trim()) line(buffer);
        if (done) return resolve();
        const why = failure || complaint;
        if (/not logged in|authentication required|sign(ed)? (in|out)|log ?in again|401 unauthorized/i.test(why)) return reject(new AiError(`${name} is signed out. Sign in again in Settings → AI.`, 502));
        reject(new AiError(failure ? `${name} stopped: ${failure.slice(0, 300)}` : `${name} closed before it answered. Update it and try again.`, 502));
      });
      child.stdin.end(said);
    });
  } finally {
    release();
    if (dir) void rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
    if (plan === "gemini" && /^[\w-]{8,64}$/.test(chat)) execFile(bin, ["conversations", "clean", chat], { env, windowsHide: true, timeout: 20_000 }, () => undefined).stdin?.end();
  }
}
