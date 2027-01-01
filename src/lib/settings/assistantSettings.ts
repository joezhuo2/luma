import { createListeners, useStore } from "@/lib/data/store";
import { readText, writeText } from "@/lib/data/stored";
import { useMemo } from "react";
import { cleanAiChoice, cleanAiModel, type AiChoice, type AiEffort, type AiProvider } from "../ai/ai";

export const ASSISTANT_KEY = "luna-assistant";

export const AI_FEATURES = [
  { id: "capture", label: "Log anything", hint: "Sorts what you type or say and answers questions about your life." },
  { id: "orbit", label: "Evening draft", hint: "Writes the first draft of your daily review." },
  { id: "voyage", label: "The Voyage", hint: "Prepares calls and writes debriefs." },
  { id: "signal", label: "The Signal", hint: "The chat, drafts, responses, lessons and rules." },
  { id: "downloads", label: "Downloads", hint: "Picks a folder when your own rules do not match. Sends the file name, its website and your folder names." },
] as const;
type AiFeature = (typeof AI_FEATURES)[number]["id"];

interface FeatureAi {
  aiProvider: AiChoice;
  aiModel: string;
}

interface AssistantSettings extends FeatureAi {
  features: Partial<Record<AiFeature, FeatureAi>>;
}

const OFF_BY_DEFAULT: readonly AiFeature[] = ["downloads"];

const DEFAULTS: AssistantSettings = { aiProvider: "none", aiModel: "", features: {} };

const one = (v: Partial<FeatureAi> | null | undefined): FeatureAi => ({
  aiProvider: cleanAiChoice(v?.aiProvider),
  aiModel: cleanAiModel(v?.aiModel),
});

export function parseAssistant(raw: string | null): AssistantSettings {
  try {
    const v = JSON.parse(raw ?? "{}") as Partial<AssistantSettings> | null;
    const own = v?.features && typeof v.features === "object" ? v.features : {};
    return { ...one(v), features: Object.fromEntries(AI_FEATURES.filter((f) => own[f.id]).map((f) => [f.id, one(own[f.id])])) };
  } catch {
    return DEFAULTS;
  }
}

const load = (): AssistantSettings => parseAssistant(readText(ASSISTANT_KEY));

let state = load();
const { emit, subscribe } = createListeners();

export const assistantSettings = {
  getState: () => state,
  subscribe,
  set(patch: Partial<AssistantSettings>) {
    state = parseAssistant(JSON.stringify({ ...state, ...patch }));
    writeText(ASSISTANT_KEY, JSON.stringify(state));
    emit();
  },
  setFeature(feature: AiFeature, own: Partial<FeatureAi> | null) {
    const { [feature]: old, ...features } = state.features;
    this.set({ features: own ? { ...features, [feature]: { ...(old ?? DEFAULTS), ...own } } : features });
  },
  _reset() {
    state = load();
    emit();
  },
};

export interface AssistantAi {
  provider: AiProvider;
  model?: string;
  effort?: AiEffort;
}

const toAi = (settings: AssistantSettings, feature: AiFeature): AssistantAi | null => {
  const { aiProvider, aiModel } = settings.features[feature] ?? (OFF_BY_DEFAULT.includes(feature) ? DEFAULTS : settings);
  return aiProvider === "none" ? null : { provider: aiProvider, model: aiModel || undefined };
};

/** The AI picked for a feature, or null when none is picked in Settings. */
export const assistantAi = (feature: AiFeature) => toAi(state, feature);

export const useAssistantSettings = () => useStore(assistantSettings);

export function useAssistantAi(feature: AiFeature): AssistantAi | null {
  const settings = useAssistantSettings();
  return useMemo(() => toAi(settings, feature), [settings, feature]);
}

export const NO_ASSISTANT = "Pick an AI in Settings, The assistant";
