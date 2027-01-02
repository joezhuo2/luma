import type { ServerResponse } from "node:http";
import type { Connect, Plugin } from "vite";
import type { RequireUser } from "../auth/requireUser";
import { apiPlugin, checkUser, readJsonBody, sendError, sendJson } from "../http";
import { chat, chatStream, parseChatInput } from "./chat";
import { MAIN, PLANS, type Plan } from "./accounts";
import { answerBrowser } from "./browser";
import { startVela } from "./vela";
import { claudeLogin } from "./claudeCode";
import { parseRunInput, runClaude } from "./claudeRun";
import { AiError, type AiConfig } from "./config";
import { importResume, parseSkillRun, readSkill, runSkill, writeSkill } from "./jobSkill";
import { planLogin } from "./planCli";
import { listSkills, updateSkills } from "./skills";
import { errorText } from "../../src/lib/values";

const ROUTE_PREFIX = "/api/ai";
const MAX_CHAT_BYTES = 15 * 1024 * 1024;

async function stream(res: ServerResponse, work: (write: (e: unknown) => void, signal: AbortSignal) => Promise<unknown>) {
  const stop = new AbortController();
  res.on("close", () => stop.abort());
  const write = (e: unknown) => {
    if (stop.signal.aborted) return;
    if (!res.headersSent) {
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
    }
    res.write(`${JSON.stringify(e)}\n`);
  };
  try {
    await work(write, stop.signal);
  } catch (err) {
    if (!res.headersSent) throw err;
    if (!stop.signal.aborted) write({ type: "error", error: errorText(err) });
  }
  res.end();
}

async function plans(ai: AiConfig) {
  const one = async (plan: Plan) => {
    const accounts = await Promise.all(
      ai.accounts.of(plan).map(async (a) => {
        const env = ai.accounts.env(a);
        const login = plan === "claude" ? await claudeLogin(env) : await planLogin(plan, env);
        return { id: a.id, name: a.name, main: a.id === MAIN, env, limited: ai.accounts.isLimited(a), ...login };
      }),
    );
    return { installed: accounts.some((a) => a.installed), accounts };
  };
  const [claude, codex, gemini] = await Promise.all(PLANS.map(one));
  return { next: ai.accounts.next(), claude, codex, gemini };
}

export function createAiMiddleware(ai: AiConfig, requireUser?: RequireUser): Connect.NextHandleFunction {
  return (req, res, next) => {
    const url = new URL(req.url ?? "", "http://localhost");
    if (url.pathname !== ROUTE_PREFIX && !url.pathname.startsWith(`${ROUTE_PREFIX}/`)) return next();

    return (async () => {
      try {
        await checkUser(req, requireUser);
        const route = url.pathname.slice(ROUTE_PREFIX.length);
        const method = (req.method ?? "GET").toUpperCase();

        if (route === "/status") {
          if (method !== "GET") throw new AiError("Use GET", 405);
          sendJson(res, 200, ai.status());
          return;
        }

        if (route === "/plans") {
          if (method !== "GET") throw new AiError("Use GET", 405);
          sendJson(res, 200, await plans(ai));
          return;
        }

        if (route === "/accounts") {
          if (method !== "POST") throw new AiError("Use POST", 405);
          const { action, plan, id, name, on } = ((await readJsonBody(req)) ?? {}) as Record<string, unknown>;
          let added: { id: string; env: Record<string, string> } | null = null;
          if (action === "add") {
            const account = ai.accounts.add(plan, name);
            added = { id: account.id, env: ai.accounts.env(account) };
          } else if (action === "first") ai.accounts.first(plan, id);
          else if (action === "remove") await ai.accounts.remove(plan, id);
          else if (action === "next" && typeof on === "boolean") ai.accounts.setNext(on);
          else throw new AiError("Unknown account action");
          sendJson(res, 200, { added });
          return;
        }

        if (route === "/config") {
          if (method !== "POST") throw new AiError("Use POST", 405);
          await ai.update(await readJsonBody(req));
          sendJson(res, 200, ai.status());
          return;
        }

        if (route === "/chat") {
          if (method !== "POST") throw new AiError("Use POST", 405);
          sendJson(res, 200, await chat(ai, parseChatInput(await readJsonBody(req, MAX_CHAT_BYTES))));
          return;
        }

        if (route === "/chat/stream") {
          if (method !== "POST") throw new AiError("Use POST", 405);
          const input = parseChatInput(await readJsonBody(req, MAX_CHAT_BYTES));
          await stream(res, (write, signal) => chatStream(ai, input, write, signal));
          return;
        }

        if (route === "/browser") {
          if (method !== "POST") throw new AiError("Use POST", 405);
          sendJson(res, 200, answerBrowser(await readJsonBody(req)));
          return;
        }

        if (route === "/vela") {
          if (method !== "POST") throw new AiError("Use POST", 405);
          const vela = ai.vela();
          sendJson(res, 200, { vela: vela ?? "", problem: vela === undefined ? "" : await startVela(vela) });
          return;
        }

        if (route === "/run") {
          if (method !== "POST") throw new AiError("Use POST", 405);
          const input = parseRunInput(await readJsonBody(req, MAX_CHAT_BYTES));
          await stream(res, (write, signal) => runClaude(input, write, signal, undefined, ai.get("claude").browser, ai.rootDir, ai.vela()));
          return;
        }

        if (route === "/skills") {
          if (method !== "GET" && method !== "POST") throw new AiError("Use GET or POST", 405);
          sendJson(res, 200, { skills: method === "GET" ? await listSkills() : await updateSkills(await readJsonBody(req)) });
          return;
        }

        if (route.startsWith("/skill/")) {
          if (method !== "POST") throw new AiError("Use POST", 405);
          const body = await readJsonBody(req, MAX_CHAT_BYTES);
          if (route === "/skill/read") return void sendJson(res, 200, readSkill(body));
          if (route === "/skill/write") return void sendJson(res, 200, writeSkill(body));
          if (route === "/skill/resume") return void sendJson(res, 200, importResume(body));
          if (route === "/skill/run") {
            const input = parseSkillRun(body);
            await stream(res, (write, signal) => runSkill(input, write, signal, undefined, ai.get("claude").browser, ai.vela()));
            return;
          }
        }

        throw new AiError(`Unknown route: ${url.pathname}`, 404);
      } catch (err) {
        sendError(res, err, "ai");
      }
    })();
  };
}

export function aiApi(ai: AiConfig, requireUser?: RequireUser): Plugin {
  return apiPlugin("ai", createAiMiddleware(ai, requireUser));
}
