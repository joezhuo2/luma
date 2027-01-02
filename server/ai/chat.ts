import { openBrowser, type BrowserEvent } from "./browser";
import { askClaudeCode } from "./claudeCode";
import type { Account, Plan } from "./accounts";
import { AI_PROVIDERS, AiError, LABELS, type AiConfig, type AiProvider } from "./config";
import { askPlan } from "./planCli";
import { errorText } from "../../src/lib/values";

export type ChatPart = { type: "text"; text: string } | { type: "image"; mediaType: "image/png" | "image/jpeg"; data: string };

interface ChatMessage {
  role: "user" | "assistant";
  content: string | ChatPart[];
}

export interface ChatInput {
  provider: AiProvider;
  model?: string;
  apiKey?: string;
  system?: string;
  messages: ChatMessage[];
  maxTokens?: number;
  effort?: Effort;
  browser?: boolean;
}

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
type Effort = (typeof EFFORTS)[number];
export interface Usage { input: number; output: number }

const MAX_TOKENS = 32000;
const DEFAULT_TOKENS = 2048;
const MISSING: Record<AiProvider, string> = {
  claude: "Claude is not set up. Sign in with your subscription or add an API key in Settings → AI.",
  codex: "",
  gemini: "",
  nim: "No NVIDIA NIM API key is set. Add one in Settings → AI.",
  omniroute: "No OmniRoute endpoint is set. Add one in Settings → AI.",
};

function parsePart(raw: unknown): ChatPart {
  const p = (raw ?? {}) as Record<string, unknown>;
  if (p.type === "text" && typeof p.text === "string") return { type: "text", text: p.text };
  if (
    p.type === "image" &&
    (p.mediaType === "image/png" || p.mediaType === "image/jpeg") &&
    typeof p.data === "string" &&
    /^[A-Za-z0-9+/]+=*$/.test(p.data)
  ) {
    return { type: "image", mediaType: p.mediaType, data: p.data };
  }
  throw new AiError("Each content part must be text or a base64 PNG/JPEG image");
}

export function parseChatInput(body: unknown): Omit<ChatInput, "apiKey"> {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!AI_PROVIDERS.includes(b.provider as AiProvider)) throw new AiError(`provider must be one of ${AI_PROVIDERS.join(", ")}`);
  if (b.model !== undefined && (typeof b.model !== "string" || (b.model && !/^[\w.:/-]{1,120}$/.test(b.model)))) {
    throw new AiError("That does not look like a model id");
  }
  if (b.system !== undefined && typeof b.system !== "string") throw new AiError("system must be a string");
  if (b.maxTokens !== undefined && !Number.isInteger(b.maxTokens)) throw new AiError("maxTokens must be a whole number");
  if (b.effort !== undefined && !EFFORTS.includes(b.effort as Effort)) throw new AiError(`effort must be one of ${EFFORTS.join(", ")}`);
  if (b.browser !== undefined && typeof b.browser !== "boolean") throw new AiError("browser must be true or false");
  if (!Array.isArray(b.messages) || b.messages.length === 0) throw new AiError("messages must be a non-empty array");
  const messages = b.messages.map((raw): ChatMessage => {
    const m = (raw ?? {}) as Record<string, unknown>;
    if (m.role !== "user" && m.role !== "assistant") throw new AiError("Each message role must be user or assistant");
    if (typeof m.content === "string") return { role: m.role, content: m.content };
    if (!Array.isArray(m.content) || m.content.length === 0) throw new AiError("Each message needs text or content parts");
    return { role: m.role, content: m.content.map(parsePart) };
  });
  return {
    provider: b.provider as AiProvider,
    model: b.model as string | undefined,
    system: b.system as string | undefined,
    maxTokens: b.maxTokens as number | undefined,
    effort: b.effort as Effort | undefined,
    ...(b.browser === true && { browser: true }),
    messages,
  };
}

const messageParts = (parts: ChatPart[]) =>
  parts.map((p) => (p.type === "text" ? p : { type: "image", source: { type: "base64", media_type: p.mediaType, data: p.data } }));

const claudeContent = (content: ChatMessage["content"]) => (typeof content === "string" ? content : messageParts(content));

const textPart = (text: string): ChatPart => ({ type: "text", text });

function turnParts(messages: ChatMessage[]): ChatPart[][] {
  return messages.map((m, i) => {
    const parts = (typeof m.content === "string" ? [textPart(m.content)] : m.content).filter((p) => p.type !== "text" || p.text.trim()).map((p) => (p.type === "text" && p.text.trimStart().startsWith("/") ? textPart(`Message: ${p.text}`) : p));
    const label = i === messages.length - 1 ? "Answer this message now:" : m.role === "user" ? "Earlier in this chat the user wrote:" : "Earlier in this chat you answered:";
    return messages.length > 1 ? [textPart(label), ...parts] : parts;
  });
}

export const oneTurn = (messages: ChatMessage[]): unknown[] => turnParts(messages).flatMap(messageParts);

const planOf = (ai: AiConfig, input: ChatInput): Plan | null =>
  input.provider === "codex" || input.provider === "gemini" ? input.provider : input.provider === "claude" && !input.apiKey && ai.get("claude").subscription ? "claude" : null;

const AT_LIMIT = /\b(hit|reached|exceeded)\b.{0,60}\blimit\b|\blimit (reached|exceeded)\b|usage limit|rate.?limit|quota|resource.?exhausted|\b429\b/i;

function openAiContent(content: ChatMessage["content"]) {
  if (typeof content === "string") return content;
  return content.map((p) =>
    p.type === "text" ? p : { type: "image_url", image_url: { url: `data:${p.mediaType};base64,${p.data}` } },
  );
}

function errorMessage(data: unknown): string | undefined {
  const d = (data ?? {}) as { error?: { message?: unknown } | string; detail?: unknown; message?: unknown };
  const msg = typeof d.error === "string" ? d.error : d.error?.message ?? d.detail ?? d.message;
  return typeof msg === "string" ? msg.slice(0, 300) : undefined;
}

const ADAPTIVE_THINKING = /^claude-(fable|mythos)|^claude-[a-z]+-(5|4-[6-9])/;

const NO_XHIGH = /^claude-[a-z]+-4-6/;

const claudeEffort = (model: string, effort: Effort | undefined) =>
  effort && ADAPTIVE_THINKING.test(model) ? { output_config: { effort: effort === "xhigh" && NO_XHIGH.test(model) ? "high" : effort } } : {};
const openAiEffort = (effort: Effort | undefined) => (effort ? { reasoning_effort: effort === "xhigh" || effort === "max" ? "high" : effort } : {});

const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

function usageOf(raw: unknown): Usage | null {
  if (!raw || typeof raw !== "object") return null;
  const u = raw as Record<string, unknown>;
  const input = count(u.input_tokens) + count(u.cache_creation_input_tokens) + count(u.cache_read_input_tokens) + count(u.prompt_tokens);
  const output = count(u.output_tokens) + count(u.completion_tokens);
  return input || output ? { input, output } : null;
}

async function send(ai: AiConfig, input: ChatInput, stream: boolean, signal?: AbortSignal, account?: Account, emit?: (e: BrowserEvent) => void): Promise<Response> {
  const { provider } = input;
  const config = ai.get(provider);
  const apiKey = input.apiKey || config.apiKey;
  if (!ai.configured(provider, input.apiKey)) throw new AiError(MISSING[provider]);
  const model = input.model || config.model;
  const rule = config.browser ?? "never";
  const browser = input.browser && emit && rule !== "never" ? { ...(await openBrowser(rule, ai.vela())), write: emit } : undefined;
  if (account) return askClaudeCode({ model, effort: input.effort, system: input.system, content: oneTurn(input.messages), browser }, signal, ai.accounts.env(account));
  const maxTokens = Math.min(MAX_TOKENS, Math.max(1, input.maxTokens ?? DEFAULT_TOKENS));

  const request: { url: string; headers: Record<string, string>; body: unknown } =
    provider === "claude"
      ? {
          url: `${config.baseUrl}/messages`,
          headers: { "x-api-key": apiKey as string, "anthropic-version": "2023-06-01", "content-type": "application/json" },
          body: {
            model,
            max_tokens: maxTokens,
            ...(input.system ? { system: input.system } : {}),
            messages: input.messages.map((m) => ({ role: m.role, content: claudeContent(m.content) })),
            ...(stream ? { stream: true } : {}),
            ...(stream && ADAPTIVE_THINKING.test(model) ? { thinking: { type: "adaptive", display: "summarized" } } : {}),
            ...claudeEffort(model, input.effort),
          },
        }
      : {
          url: `${config.baseUrl}/chat/completions`,
          headers: { "content-type": "application/json", ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
          body: {
            model,
            max_tokens: maxTokens,
            messages: [
              ...(input.system ? [{ role: "system", content: input.system }] : []),
              ...input.messages.map((m) => ({ role: m.role, content: openAiContent(m.content) })),
            ],
            ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}),
            ...openAiEffort(input.effort),
          },
        };

  let res: Response;
  try {
    res = await fetch(request.url, { method: "POST", headers: request.headers, body: JSON.stringify(request.body), signal });
  } catch (err) {
    throw new AiError(`Could not reach ${LABELS[provider]}: ${errorText(err)}`, 502);
  }
  if (!res.ok) {
    const data: unknown = await res.json().catch(() => null);
    throw new AiError(`${LABELS[provider]} request failed (${res.status})${errorMessage(data) ? `: ${errorMessage(data)}` : ""}`, 502);
  }
  return res;
}

interface SseData {
  type?: string;
  error?: unknown;
  usage?: unknown;
  message?: { usage?: unknown };
  delta?: { type?: string; thinking?: unknown; text?: unknown; stop_reason?: string };
  choices?: { delta?: { content?: unknown; reasoning_content?: unknown; reasoning?: unknown }; finish_reason?: string }[];
}

export type StreamEvent = { type: "thinking" | "text"; text: string } | { type: "account"; name: string; limited: string } | ({ type: "usage" } & Usage) | { type: "done"; truncated: boolean } | BrowserEvent;

export async function chatStream(ai: AiConfig, input: ChatInput, emit: (e: StreamEvent) => void, signal?: AbortSignal): Promise<void> {
  const plan = planOf(ai, input);
  if (!plan) return streamOnce(ai, input, emit, signal);
  const order = ai.accounts.order(plan);
  let limit: { error: unknown; name: string } | null = null;
  for (const account of order) {
    let answering = false;
    const pass = (e: StreamEvent) => {
      if (!answering && e.type !== "usage" && e.type !== "done") {
        answering = true;
        if (limit) emit({ type: "account", name: account.name, limited: limit.name });
      }
      emit(e);
    };
    try {
      if (plan === "claude") return await streamOnce(ai, input, pass, signal, account);
      const model = input.model || ai.get(plan).model;
      await askPlan(plan, { ...input, model }, turnParts(input.messages).flat(), ai.accounts.env(account), pass, signal);
      return emit({ type: "done", truncated: false });
    } catch (error) {
      const why = error instanceof Error ? error.message : "";
      const atLimit = AT_LIMIT.test(why) && !/context|too long/i.test(why);
      if (atLimit) ai.accounts.markLimited(account);
      if (answering || signal?.aborted || (!atLimit && !limit)) throw error;
      if (atLimit) limit ??= { error, name: account.name };
    }
  }
  throw limit!.error;
}

async function streamOnce(ai: AiConfig, input: ChatInput, emit: (e: StreamEvent) => void, signal?: AbortSignal, account?: Account): Promise<void> {
  const res = await send(ai, input, true, signal, account, emit);
  if (!res.body) throw new AiError(`${LABELS[input.provider]} sent no reply`, 502);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let truncated = false;
  let inThink = false;
  const usage: Usage = { input: 0, output: 0 };
  const out = (type: "thinking" | "text", text: unknown) => typeof text === "string" && text && emit({ type, text });
  // shortcut: a <think> tag split across two chunks is shown as text; parse across chunks if a provider does that
  const content = (text: string) => {
    while (text) {
      const tag = inThink ? "</think>" : "<think>";
      const at = text.indexOf(tag);
      out(inThink ? "thinking" : "text", at < 0 ? text : text.slice(0, at));
      if (at < 0) return;
      inThink = !inThink;
      text = text.slice(at + tag.length);
    }
  };
  const line = (raw: string) => {
    if (!raw.startsWith("data:")) return;
    const payload = raw.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    let d: SseData;
    try {
      d = JSON.parse(payload);
    } catch {
      return;
    }
    if (d.error || d.type === "error") throw new AiError(`${LABELS[input.provider]} stopped: ${errorMessage(d) ?? "unknown error"}`, 502);
    const used = usageOf(d.usage ?? d.message?.usage);
    if (used) {
      usage.input = Math.max(usage.input, used.input);
      usage.output = Math.max(usage.output, used.output);
    }
    if (input.provider === "claude") {
      if (d.type === "content_block_delta") out(d.delta?.type === "thinking_delta" ? "thinking" : "text", d.delta?.thinking ?? d.delta?.text);
      if (d.type === "message_delta" && d.delta?.stop_reason === "max_tokens") truncated = true;
      return;
    }
    const choice = d.choices?.[0];
    out("thinking", choice?.delta?.reasoning_content ?? choice?.delta?.reasoning);
    if (typeof choice?.delta?.content === "string") content(choice.delta.content);
    if (choice?.finish_reason === "length") truncated = true;
  };
  for (;;) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split("\n");
    buffer = done ? "" : lines.pop()!;
    lines.forEach((l) => line(l.trimEnd()));
    if (done) break;
  }
  if (usage.input || usage.output) emit({ type: "usage", ...usage });
  emit({ type: "done", truncated });
}

export async function chat(ai: AiConfig, input: ChatInput): Promise<{ text: string; usage?: Usage; account?: { name: string; limited: string } }> {
  const { provider } = input;
  if (planOf(ai, input)) {
    let text = "";
    let account: { name: string; limited: string } | undefined;
    let used: Usage | undefined;
    await chatStream(ai, input, (e) => {
      if (e.type === "text") text += e.text;
      if (e.type === "account") account = { name: e.name, limited: e.limited };
      if (e.type === "usage") used = { input: e.input, output: e.output };
    });
    return { text, ...(used ? { usage: used } : {}), ...(account ? { account } : {}) };
  }
  const res = await send(ai, input, false);
  const data: unknown = await res.json().catch(() => null);
  const used = usageOf((data as { usage?: unknown } | null)?.usage);
  const usage = used ? { usage: used } : {};
  if (provider === "claude") {
    const content = (data as { content?: { type: string; text?: string }[] } | null)?.content ?? [];
    return { text: content.map((c) => (c.type === "text" ? c.text ?? "" : "")).join(""), ...usage };
  }
  const message = (data as { choices?: { message?: { content?: unknown } }[] } | null)?.choices?.[0]?.message?.content;
  return { text: typeof message === "string" ? message : "", ...usage };
}
