import { createAccounts, type Accounts } from "./accounts";
import { BROWSER_RULES, browserRule, type BrowserRule } from "./browser";
import { AiError } from "./errors";
import { cleanVela, findVela } from "./vela";
import { removeEnvValue, upsertEnvValue } from "../calendar/envFile";
import { errorText } from "../../src/lib/values";

export { AiError };

export type AiProvider = "claude" | "codex" | "gemini" | "nim" | "omniroute";
export type AiChoice = AiProvider | "none";
export const BROWSER_APPS = ["chrome", "vela"] as const;
export type BrowserApp = (typeof BROWSER_APPS)[number];
export const AI_PROVIDERS: readonly AiProvider[] = ["claude", "codex", "gemini", "nim", "omniroute"];

const ENV_NAMES = {
  claude: { apiKey: "ANTHROPIC_API_KEY", model: "AI_CLAUDE_MODEL", subscription: "AI_CLAUDE_SUBSCRIPTION", browser: "AI_CLAUDE_BROWSER", browserApp: "AI_CLAUDE_BROWSER_APP", vela: "VELA_PATH" },
  codex: { model: "AI_CODEX_MODEL" },
  gemini: { model: "AI_GEMINI_MODEL" },
  nim: { apiKey: "NVIDIA_API_KEY", baseUrl: "NVIDIA_BASE_URL", model: "NVIDIA_MODEL" },
  omniroute: { apiKey: "OMNIROUTE_API_KEY", baseUrl: "OMNIROUTE_BASE_URL", model: "OMNIROUTE_MODEL" },
} as const;

type EnvName = { [P in AiProvider]: (typeof ENV_NAMES)[P][keyof (typeof ENV_NAMES)[P]] }[AiProvider];
export type AiEnv = Partial<Record<EnvName, string>>;

const AI_DEFAULTS: Record<AiProvider, { baseUrl: string; model: string }> = {
  claude: { baseUrl: "https://api.anthropic.com/v1", model: "claude-sonnet-5-6" },
  codex: { baseUrl: "", model: "" },
  gemini: { baseUrl: "", model: "" },
  nim: { baseUrl: "https://integrate.api.nvidia.com/v1", model: "moonshotai/kimi-k3" },
  omniroute: { baseUrl: "http://localhost:20128/v1", model: "auto/coding" },
};

export const LABELS: Record<AiProvider, string> = { claude: "Claude", codex: "Codex", gemini: "Gemini", nim: "NVIDIA NIM", omniroute: "OmniRoute" };

interface ProviderConfig {
  apiKey?: string;
  baseUrl: string;
  model: string;
  subscription?: boolean;
  browser?: BrowserRule;
  browserApp?: BrowserApp;
  vela?: string;
}

export interface AiStatus {
  claude: { configured: boolean; hasKey: boolean; subscription: boolean; browser: BrowserRule; browserApp: BrowserApp; vela: string; model: string };
  codex: { configured: boolean; model: string };
  gemini: { configured: boolean; model: string };
  nim: { configured: boolean; baseUrl: string; model: string };
  omniroute: { configured: boolean; hasKey: boolean; baseUrl: string; model: string };
}

function text(v: unknown, field: string): string | undefined {
  if (v === undefined) return undefined;
  if (v === null) return "";
  if (typeof v !== "string") throw new AiError(`${field} must be a string`);
  return v.trim();
}

export function cleanApiKey(v: unknown, label = "an API key"): string | undefined {
  const key = text(v, "apiKey");
  if (key && !/^[\w.-]{10,300}$/.test(key)) throw new AiError(`That does not look like ${label}`);
  return key;
}

export function cleanModel(v: unknown): string | undefined {
  const model = text(v, "model");
  if (model && !/^[\w.:/-]{1,120}$/.test(model)) throw new AiError("That does not look like a model id");
  return model;
}

function cleanBaseUrl(v: unknown): string | undefined {
  const url = text(v, "baseUrl");
  if (!url) return url;
  let parsed: URL | null = null;
  // Checked raw because URL() silently drops newlines, which would land in .env.local.
  if (url.length <= 300 && !/[\s"'#\\]/.test(url)) {
    try {
      parsed = new URL(url);
    } catch {
      parsed = null;
    }
  }
  if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
    throw new AiError("The base URL must be an http:// or https:// address");
  }
  return url.replace(/\/+$/, "");
}

let envQueue: Promise<void> = Promise.resolve();

export function saveEnv(rootDir: string, changes: [string, string | null][]): Promise<void> {
  const run = envQueue.then(async () => {
    try {
      for (const [key, value] of changes) await (value ? upsertEnvValue(rootDir, key, value) : removeEnvValue(rootDir, key));
    } catch (err) {
      const reason = (err as NodeJS.ErrnoException).code ?? errorText(err);
      throw new AiError(`Luna could not save this to .env.local (${reason}). Close any program using that file, then try again.`, 500);
    }
  });
  envQueue = run.catch(() => undefined);
  return run;
}

export const envSaved = (): Promise<void> => envQueue;

const asObject = (v: unknown, field: string) => {
  if (v === null || typeof v !== "object" || Array.isArray(v)) throw new AiError(`${field} must be an object`);
  return v as Record<string, unknown>;
};

export function createAiConfig(env: AiEnv, rootDir = process.cwd(), accounts: Accounts = createAccounts()) {
  const seed = (provider: AiProvider): ProviderConfig => {
    const names = ENV_NAMES[provider];
    const baseUrl = "baseUrl" in names ? env[names.baseUrl]?.trim().replace(/\/+$/, "") : "";
    return {
      apiKey: ("apiKey" in names && env[names.apiKey]?.trim()) || undefined,
      baseUrl: baseUrl || AI_DEFAULTS[provider].baseUrl,
      model: env[names.model]?.trim() || AI_DEFAULTS[provider].model,
      ...("subscription" in names ? { subscription: env[names.subscription] === "1", browser: browserRule(env[names.browser]), browserApp: env[names.browserApp] === "vela" ? ("vela" as const) : ("chrome" as const), vela: env[names.vela]?.trim() } : {}),
    };
  };
  let state: Record<AiProvider, ProviderConfig> = { claude: seed("claude"), codex: seed("codex"), gemini: seed("gemini"), nim: seed("nim"), omniroute: seed("omniroute") };

  const configured = (provider: AiProvider, keyOverride?: string) =>
    provider === "codex" || provider === "gemini" ? true : provider === "omniroute" ? Boolean(state.omniroute.baseUrl) : Boolean(keyOverride || state[provider].apiKey || state[provider].subscription);

  function status(): AiStatus {
    return {
      claude: { configured: configured("claude"), hasKey: Boolean(state.claude.apiKey), subscription: Boolean(state.claude.subscription), browser: state.claude.browser ?? "never", browserApp: state.claude.browserApp ?? "chrome", vela: state.claude.browserApp === "vela" ? findVela(state.claude.vela) : "", model: state.claude.model },
      codex: { configured: true, model: state.codex.model },
      gemini: { configured: true, model: state.gemini.model },
      nim: { configured: configured("nim"), baseUrl: state.nim.baseUrl, model: state.nim.model },
      omniroute: { configured: configured("omniroute"), hasKey: Boolean(state.omniroute.apiKey), baseUrl: state.omniroute.baseUrl, model: state.omniroute.model },
    };
  }

  function update(patch: unknown): Promise<void> {
    const body = asObject(patch ?? {}, "body");
    const next = { claude: { ...state.claude }, codex: { ...state.codex }, gemini: { ...state.gemini }, nim: { ...state.nim }, omniroute: { ...state.omniroute } };
    const changes: [string, string | null][] = [];
    for (const provider of AI_PROVIDERS) {
      if (body[provider] === undefined) continue;
      const p = asObject(body[provider], provider);
      const names = ENV_NAMES[provider];
      const apiKey = "apiKey" in names ? cleanApiKey(p.apiKey, `a ${LABELS[provider]} API key`) : undefined;
      if (apiKey !== undefined && "apiKey" in names) {
        next[provider].apiKey = apiKey || undefined;
        changes.push([names.apiKey, apiKey || null]);
      }
      const baseUrl = "baseUrl" in names ? cleanBaseUrl(p.baseUrl) : undefined;
      if (baseUrl !== undefined && "baseUrl" in names) {
        next[provider].baseUrl = baseUrl || AI_DEFAULTS[provider].baseUrl;
        changes.push([names.baseUrl, baseUrl || null]);
      }
      const model = cleanModel(p.model);
      if (model !== undefined) {
        next[provider].model = model || AI_DEFAULTS[provider].model;
        changes.push([names.model, model || null]);
      }
      if ("subscription" in names && p.subscription !== undefined) {
        if (typeof p.subscription !== "boolean") throw new AiError("subscription must be true or false");
        next[provider].subscription = p.subscription;
        changes.push([names.subscription, p.subscription ? "1" : null]);
      }
      if ("browser" in names && p.browser !== undefined) {
        const rule = BROWSER_RULES.find((r) => r === p.browser);
        if (!rule) throw new AiError(`browser must be one of ${BROWSER_RULES.join(", ")}`);
        next[provider].browser = rule;
        changes.push([names.browser, rule === "never" ? null : rule]);
      }
      if ("browserApp" in names && p.browserApp !== undefined) {
        const app = BROWSER_APPS.find((a) => a === p.browserApp);
        if (!app) throw new AiError(`browserApp must be one of ${BROWSER_APPS.join(", ")}`);
        next[provider].browserApp = app;
        changes.push([names.browserApp, app === "chrome" ? null : app]);
      }
      const vela = "vela" in names ? cleanVela(p.vela) : undefined;
      if (vela !== undefined && "vela" in names) {
        next[provider].vela = vela || undefined;
        changes.push([names.vela, vela || null]);
      }
    }
    state = next;
    return saveEnv(rootDir, changes);
  }

  return {
    rootDir,
    accounts,
    get: (provider: AiProvider): ProviderConfig => ({ ...state[provider] }),
    vela: () => (state.claude.browserApp === "vela" ? findVela(state.claude.vela) : undefined),
    configured,
    status,
    update,
  };
}

export type AiConfig = ReturnType<typeof createAiConfig>;
