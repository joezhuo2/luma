import { useMemo, useSyncExternalStore } from "react";
import type { AiChoice, AiProvider } from "./ai";

export const ASSISTANT_KEY = "luma-assistant";

export interface AssistantSettings {
  aiProvider: AiChoice;
  aiModel: string;
}

const CHOICES: readonly AiChoice[] = ["none", "claude", "nim", "omniroute"];
const DEFAULTS: AssistantSettings = { aiProvider: "none", aiModel: "" };

export function parseAssistant(raw: string | null): AssistantSettings {
  try {
    const v = JSON.parse(raw ?? "{}") as Partial<AssistantSettings> | null;
    return {
      aiProvider: CHOICES.includes(v?.aiProvider as AiChoice) ? (v!.aiProvider as AiChoice) : "none",
      aiModel: typeof v?.aiModel === "string" && /^[\w.:/-]{0,120}$/.test(v.aiModel.trim()) ? v.aiModel.trim() : "",
    };
  } catch {
    return DEFAULTS;
  }
}

function load(): AssistantSettings {
  try {
    return parseAssistant(localStorage.getItem(ASSISTANT_KEY));
  } catch {
    return DEFAULTS;
  }
}

let state = load();
const listeners = new Set<() => void>();

export const assistantSettings = {
  getState: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  set(patch: Partial<AssistantSettings>) {
    state = parseAssistant(JSON.stringify({ ...state, ...patch }));
    try {
      localStorage.setItem(ASSISTANT_KEY, JSON.stringify(state));
    } catch {
      // Storage blocked: the change still applies for this session.
    }
    listeners.forEach((l) => l());
  },
  _reset() {
    state = load();
    listeners.forEach((l) => l());
  },
};

export interface AssistantAi {
  provider: AiProvider;
  model?: string;
}

const toAi = ({ aiProvider, aiModel }: AssistantSettings): AssistantAi | null => (aiProvider === "none" ? null : { provider: aiProvider, model: aiModel || undefined });

/** The AI that files, drafts and answers, or null when none is picked in Settings. */
export const assistantAi = () => toAi(state);

export const useAssistantSettings = () => useSyncExternalStore(assistantSettings.subscribe, assistantSettings.getState);

export function useAssistantAi(): AssistantAi | null {
  const settings = useAssistantSettings();
  return useMemo(() => toAi(settings), [settings]);
}

export const NO_ASSISTANT = "Pick an AI in Settings, The assistant";
