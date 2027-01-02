import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/app/toast";
import { apiRequest, apiResponse } from "@/lib/data/apiRequest";
import { browserDesk, type BrowserApp, type BrowserEvent, type BrowserRule } from "@/lib/ai/claudeBrowser";

export const AI_PLANS = ["claude", "codex", "gemini"] as const;
export type AiPlan = (typeof AI_PLANS)[number];
export type AiProvider = AiPlan | "nim" | "omniroute";
export type AiChoice = AiProvider | "none";

export const AI_PROVIDER_LABELS: Record<AiChoice, string> = {
  none: "None",
  claude: "Claude",
  codex: "Codex",
  gemini: "Gemini",
  nim: "NVIDIA NIM",
  omniroute: "OmniRoute",
};

export const AI_CHOICES = Object.keys(AI_PROVIDER_LABELS) as readonly AiChoice[];

export const cleanAiChoice = (v: unknown): AiChoice => (AI_CHOICES.includes(v as AiChoice) ? (v as AiChoice) : "none");

export const cleanAiModel = (v: unknown) => (typeof v === "string" && /^[\w.:/-]{0,120}$/.test(v.trim()) ? v.trim() : "");

export const CLAUDE_MODELS = [
  { id: "claude-fable-5-2", label: "Fable 5.2" },
  { id: "claude-opus-5-6", label: "Opus 5.6" },
  { id: "claude-sonnet-5-6", label: "Sonnet 5.6" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5" },
];

export interface AiStatus {
  claude: { configured: boolean; hasKey: boolean; subscription: boolean; browser: BrowserRule; browserApp: BrowserApp; vela: string; model: string };
  codex: { configured: boolean; model: string };
  gemini: { configured: boolean; model: string };
  nim: { configured: boolean; baseUrl: string; model: string };
  omniroute: { configured: boolean; hasKey: boolean; baseUrl: string; model: string };
}

interface ProviderPatch {
  apiKey?: string | null;
  baseUrl?: string;
  model?: string;
  subscription?: boolean;
  browser?: BrowserRule;
  browserApp?: BrowserApp;
  vela?: string;
}

export type AiConfigPatch = Partial<Record<AiProvider, ProviderPatch>>;

export type AiContentPart = { type: "text"; text: string } | { type: "image"; mediaType: "image/png" | "image/jpeg"; data: string };

export interface AiMessage {
  role: "user" | "assistant";
  content: string | AiContentPart[];
}

export interface AskAiInput {
  provider: AiProvider;
  model?: string;
  system?: string;
  messages: AiMessage[];
  maxTokens?: number;
  effort?: AiEffort;
  browser?: string;
}

export const AI_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type AiEffort = (typeof AI_EFFORTS)[number];
export interface AiUsage { input: number; output: number }

export function contextWindow(model: string): number | null {
  if (/^claude-haiku-4-5/.test(model)) return 200_000;
  return /^claude-(fable|mythos)-5|^claude-[a-z]+-(5|4-[6-9])/.test(model) ? 1_000_000 : null;
}

const request = <T,>(url: string, init?: RequestInit) => apiRequest<T>(url, init, "AI API error");
const post = <T,>(url: string, body: unknown) =>
  request<T>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const STATUS_KEY = ["ai", "status"];

export const startVela = () => post<{ vela: string; problem: string }>("/api/ai/vela", {});
export const usesVela = () => fetchAiStatus().then((s) => s.claude.browserApp === "vela", () => false);

export const fetchAiStatus = () => request<AiStatus>("/api/ai/status");

export function useAiStatus(enabled = true) {
  return useQuery({ queryKey: STATUS_KEY, queryFn: fetchAiStatus, enabled });
}

export interface PlanAccount {
  id: string;
  name: string;
  main: boolean;
  env: Record<string, string>;
  limited: boolean;
  installed: boolean;
  signedIn: boolean;
  plan?: string;
}

type AiPlansState = { next: boolean } & Record<AiPlan, { installed: boolean; accounts: PlanAccount[] }>;
type AccountAction = { action: "add"; plan: AiPlan; name: string } | { action: "first" | "remove"; plan: AiPlan; id: string } | { action: "next"; on: boolean };

const PLANS_KEY = ["ai", "plans"];

export function useAiPlans() {
  return useQuery({ queryKey: PLANS_KEY, queryFn: () => request<AiPlansState>("/api/ai/plans"), refetchOnMount: "always", refetchOnWindowFocus: "always" });
}

export function useAccountAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: AccountAction) => post<{ added: { id: string; env: Record<string, string> } | null }>("/api/ai/accounts", body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: PLANS_KEY }),
  });
}

export interface AgentSkill {
  name: string;
  version: string | null;
  own: boolean;
}

const SKILLS_KEY = ["ai", "skills"];

export const useAgentSkills = () => useQuery({ queryKey: SKILLS_KEY, queryFn: async () => (await request<{ skills: AgentSkill[] }>("/api/ai/skills")).skills, retry: false, staleTime: 60_000 });

export function useUpdateSkills() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (replace: string | null) => (await post<{ skills: AgentSkill[] }>("/api/ai/skills", { replace })).skills,
    onSuccess: (skills) => queryClient.setQueryData(SKILLS_KEY, skills),
    onError: () => queryClient.invalidateQueries({ queryKey: SKILLS_KEY }),
  });
}

export function useSaveAiConfig() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: AiConfigPatch) => post<AiStatus>("/api/ai/config", patch),
    onSuccess: (status) => {
      queryClient.setQueryData(STATUS_KEY, status);
      // The Courier's "configured" depends on the master key.
      void queryClient.invalidateQueries({ queryKey: ["mail", "status"] });
    },
  });
}

interface OtherAccount {
  name: string;
  limited: string;
}

let told = "";
function tellAccount({ name, limited }: OtherAccount) {
  if (told === `${limited} ${name}`) return;
  told = `${limited} ${name}`;
  toast.info(`${limited} is at its limit`, { description: `${name} answers for now.` });
}

export async function askAiWithUsage(input: AskAiInput): Promise<{ text: string; usage?: AiUsage }> {
  const { account, ...reply } = await post<{ text: string; usage?: AiUsage; account?: OtherAccount }>("/api/ai/chat", input);
  if (account) tellAccount(account);
  return reply;
}

export async function askAi(input: AskAiInput): Promise<string> {
  return (await askAiWithUsage(input)).text;
}

export type AiStreamEvent = { type: "thinking" | "text"; text: string } | ({ type: "usage" } & AiUsage) | { type: "done"; truncated: boolean };

export const streamAi = ({ browser, ...input }: AskAiInput, onEvent: (e: AiStreamEvent) => void, signal?: AbortSignal) =>
  streamEvents("/api/ai/chat/stream", { ...input, ...(browser && { browser: true }) }, onEvent, signal, browser);

export interface ClaudeRunInput {
  dir: string;
  folder: string;
  folders?: string[];
  text: string;
  session: string;
  resume: boolean;
  projects: string[];
  effort?: string;
  mode?: "run" | "draft" | "chat" | "look" | "make";
  model?: string;
  images?: string[];
  reels?: string;
  once?: boolean;
}

export type ClaudeRunEvent = { type: "step" | "text" | "thought" | "done"; text: string } | { type: "tool"; id: string; name: string; text: string; sub?: true } | { type: "failed"; id: string } | { type: "file"; path: string };

export const streamRun = (input: ClaudeRunInput, onEvent: (e: ClaudeRunEvent) => void, signal?: AbortSignal, chat?: string) => streamEvents("/api/ai/run", input, onEvent, signal, chat);

const replyToBrowser = (id: string, answer: { allow: boolean; message?: string }) => post<{ ok: true }>("/api/ai/browser", { id, ...answer });

export async function streamEvents<E extends { type: string }>(url: string, input: unknown, onEvent: (e: E) => void, signal?: AbortSignal, chat?: string): Promise<void> {
  const browser = chat ? browserDesk.run(chat, (input as { once?: boolean }).once) : null;
  try {
    await readEvents(url, input, onEvent, (e) => browser?.event(e, replyToBrowser), signal);
  } finally {
    browser?.end();
  }
}

async function readEvents<E extends { type: string }>(url: string, input: unknown, onEvent: (e: E) => void, onBrowser: (e: BrowserEvent) => void, signal?: AbortSignal): Promise<void> {
  const res = await apiResponse(
    url,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), signal },
    "AI API error",
  );
  if (!res.body) throw new Error("The AI reply was empty");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split("\n");
    buffer = done ? "" : lines.pop()!;
    for (const line of lines) {
      if (!line.trim()) continue;
      const e = JSON.parse(line) as E | { type: "error"; error: string } | ({ type: "account" } & OtherAccount);
      if (e.type === "error") throw new Error((e as { error: string }).error);
      if (e.type === "browser" || e.type === "browser_end") {
        onBrowser(e as unknown as BrowserEvent);
        continue;
      }
      if (e.type === "account") {
        tellAccount(e as unknown as OtherAccount);
        continue;
      }
      onEvent(e as E);
    }
    if (done) return;
  }
}

function closingIndex(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export function parseJsonReply<T = unknown>(text: string): T {
  for (let start = 0; start < text.length; start++) {
    if (text[start] !== "{" && text[start] !== "[") continue;
    const end = closingIndex(text, start);
    if (end < 0) continue;
    try {
      return JSON.parse(text.slice(start, end + 1)) as T;
    } catch {
      // Not JSON (e.g. "[sic]"): try the next bracket.
    }
  }
  throw new Error("The AI reply did not contain any JSON");
}
