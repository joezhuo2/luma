import { useMemo } from "react";
import { AI_EFFORTS, cleanAiChoice, cleanAiModel, type AiEffort, type AiProvider } from "@/lib/ai/ai";
import { createListeners, useStore } from "@/lib/data/store";
import { readStored, writeStored } from "@/lib/data/stored";
import { isObject } from "@/lib/values";
import { assistantAi, useAssistantSettings, type AssistantAi } from "./assistantSettings";

export const AI_TASKS = [
  { id: "signal-chat", area: "signal", any: true, label: "Chat", hint: "Answers questions and works on posts with you." },
  { id: "signal-drafts", area: "signal", any: true, label: "Drafts and responses", hint: "The Draft button, and answers to people." },
  { id: "signal-learn", area: "signal", any: true, label: "Lessons and rules", hint: "Runs by itself after new results, and for Import rules." },
  { id: "signal-today", area: "signal", any: false, label: "Run today", hint: "Reads pages in the browser and changes your notes." },
  { id: "signal-study", area: "signal", any: false, label: "Study" },
  { id: "signal-reels", area: "signal", any: false, label: "Reel ideas and reel chat" },
  { id: "signal-film", area: "signal", any: false, label: "Filming reels" },
  { id: "voyage-chat", area: "voyage", any: false, label: "Chat", hint: "Also every command without a row of its own." },
  { id: "voyage-search", area: "voyage", any: false, label: "Job search", hint: "Finding, reading and scoring postings." },
  { id: "voyage-apply", area: "voyage", any: false, label: "Resumes, letters and answers", hint: "Also leads Apply, and hands the forms to the row below." },
  { id: "voyage-forms", area: "voyage", any: false, label: "Filling in forms", hint: "One agent for each form, all at the same time.", helper: true },
  { id: "voyage-calls", area: "voyage", any: true, label: "Call prep and debriefs", hint: "Reads the posting, your mails and your notes on a call." },
] as const satisfies readonly { id: string; area: "signal" | "voyage"; any: boolean; label: string; hint?: string; helper?: boolean }[];

export type AiTask = (typeof AI_TASKS)[number];
export type AiTaskId = AiTask["id"];
export type AnyAiTask = Extract<AiTask, { any: true }>["id"];

export interface TaskChoice {
  provider?: AiProvider;
  model?: string;
  effort?: AiEffort;
}

const KEY = "luna-task-ai";
const { emit, subscribe } = createListeners();
let state: Partial<Record<AiTaskId, TaskChoice>> | null = null;

function clean(v: unknown): TaskChoice {
  if (!isObject(v)) return {};
  const provider = cleanAiChoice(v.provider);
  const effort = AI_EFFORTS.find((e) => e === v.effort);
  return { ...(provider !== "none" && { provider }), ...(typeof v.model === "string" && { model: cleanAiModel(v.model) }), ...(effort && { effort }) };
}

export const taskChoices = {
  getState(): Partial<Record<AiTaskId, TaskChoice>> {
    if (state) return state;
    const saved = readStored<unknown>(KEY, null);
    return (state = isObject(saved) ? Object.fromEntries(AI_TASKS.filter((t) => saved[t.id]).map((t) => [t.id, clean(saved[t.id])])) : {});
  },
  set(id: AiTaskId, patch: TaskChoice) {
    const all = taskChoices.getState();
    state = { ...all, [id]: clean({ ...all[id], ...patch }) };
    writeStored(KEY, state);
    emit();
  },
  subscribe,
  _reset: () => (state = null),
};

const areaOf = (id: AiTaskId) => AI_TASKS.find((t) => t.id === id)!.area;

export function taskAi(id: AnyAiTask): AssistantAi | null {
  const own = taskChoices.getState()[id] ?? {};
  const usual = assistantAi(areaOf(id));
  const provider = own.provider ?? usual?.provider;
  if (!provider) return null;
  const model = own.model || (provider === usual?.provider ? usual.model : undefined);
  return { provider, model, ...(own.effort && { effort: own.effort }) };
}

const VOYAGE_MODELS: Partial<Record<AiTaskId, string>> = { "voyage-search": "haiku", "voyage-apply": "opus", "voyage-forms": "haiku" };
const savedVoyageModel = () => cleanAiModel(readStored<{ model?: unknown } | null>("luna-jobs-skill", null)?.model);

export function claudeFor(id: AiTaskId): { model: string; effort: string } {
  const own = taskChoices.getState()[id] ?? {};
  const { any, area } = AI_TASKS.find((t) => t.id === id)!;
  const signal = area === "signal";
  const usual = assistantAi("signal");
  const model = any ? ((own.provider ?? usual?.provider) === "claude" && own.model) || undefined : own.model;
  return {
    model: model ?? (signal ? (usual?.provider === "claude" && usual.model) || "opus" : (VOYAGE_MODELS[id] ?? savedVoyageModel())),
    effort: own.effort ?? (signal ? "high" : ""),
  };
}

export const useTaskChoices = () => useStore(taskChoices);

export function useTaskAi(id: AnyAiTask): AssistantAi | null {
  const settings = useAssistantSettings();
  const choices = useTaskChoices();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => taskAi(id), [id, settings, choices]);
}
