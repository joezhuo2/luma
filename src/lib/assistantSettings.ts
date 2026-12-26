import { useMemo, useSyncExternalStore } from "react";
import { AI_PROVIDER_LABELS, type AiChoice, type AiProvider } from "./ai";

export const ASSISTANT_KEY = "luma-assistant";

export const AI_FEATURES = [
  { id: "capture", label: "Log anything", hint: "Sorts what you type or say and answers questions about your life." },
  { id: "orbit", label: "Evening draft", hint: "Writes the first draft of your daily review." },
  { id: "voyage", label: "The Voyage", hint: "Prepares calls and writes debriefs." },
  { id: "signal", label: "The Signal", hint: "The chat, drafts, responses, lessons and rules." },
  { id: "downloads", label: "Downloads", hint: "Picks a folder when your own rules do not match. Sends the file name and your folder names." },
] as const;
export type AiFeature = (typeof AI_FEATURES)[number]["id"];

export interface FeatureAi {
  aiProvider: AiChoice;
  aiModel: string;
}

export interface AssistantSettings extends FeatureAi {
  features: Partial<Record<AiFeature, FeatureAi>>;
}

const OFF_BY_DEFAULT: readonly AiFeature[] = ["downloads"];

const CHOICES = Object.keys(AI_PROVIDER_LABELS) as AiChoice[];
const DEFAULTS: AssistantSettings = { aiProvider: "none", aiModel: "", features: {} };

const one = (v: Partial<FeatureAi> | null | undefined): FeatureAi => ({
  aiProvider: CHOICES.includes(v?.aiProvider as AiChoice) ? (v!.aiProvider as AiChoice) : "none",
  aiModel: typeof v?.aiModel === "string" && /^[\w.:/-]{0,120}$/.test(v.aiModel.trim()) ? v.aiModel.trim() : "",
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
  setFeature(feature: AiFeature, own: Partial<FeatureAi> | null) {
    const { [feature]: old, ...features } = state.features;
    this.set({ features: own ? { ...features, [feature]: { ...(old ?? DEFAULTS), ...own } } : features });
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

const toAi = (settings: AssistantSettings, feature: AiFeature): AssistantAi | null => {
  const { aiProvider, aiModel } = settings.features[feature] ?? (OFF_BY_DEFAULT.includes(feature) ? DEFAULTS : settings);
  return aiProvider === "none" ? null : { provider: aiProvider, model: aiModel || undefined };
};

/** The AI picked for a feature, or null when none is picked in Settings. */
export const assistantAi = (feature: AiFeature) => toAi(state, feature);

export const useAssistantSettings = () => useSyncExternalStore(assistantSettings.subscribe, assistantSettings.getState);

export function useAssistantAi(feature: AiFeature): AssistantAi | null {
  const settings = useAssistantSettings();
  return useMemo(() => toAi(settings, feature), [settings, feature]);
}

export const NO_ASSISTANT = "Pick an AI in Settings, The assistant";
