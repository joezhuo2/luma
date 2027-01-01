import { parseJson, toRecord } from "@/lib/values";
import { createListeners, useStore } from "@/lib/data/store";
import { readText, writeText } from "@/lib/data/stored";
import { cleanAiChoice, cleanAiModel, type AiChoice, type AiProvider } from "../ai/ai";

export const VAULT_SETTINGS_KEY = "luna-vault";

export const CARD_PERIODS = [
  { value: "7d", label: "Past 7 days" },
  { value: "30d", label: "Past 30 days" },
  { value: "month", label: "This month" },
  { value: "3m", label: "Last 3 months" },
] as const;
export type CardPeriod = (typeof CARD_PERIODS)[number]["value"];

export interface VaultSettings {
  cardPeriod: CardPeriod;
  aiProvider: AiChoice;
  aiModel: string;
}


export function parseVaultSettings(raw: string | null): VaultSettings {
  const s = toRecord(parseJson(raw));
  return {
    cardPeriod: CARD_PERIODS.find((p) => p.value === s.cardPeriod)?.value ?? "7d",
    aiProvider: cleanAiChoice(s.aiProvider),
    aiModel: cleanAiModel(s.aiModel),
  };
}

const load = () => parseVaultSettings(readText(VAULT_SETTINGS_KEY));

let state = load();
const { emit, subscribe } = createListeners();

function set(patch: Partial<VaultSettings>) {
  state = parseVaultSettings(JSON.stringify({ ...state, ...patch }));
  writeText(VAULT_SETTINGS_KEY, JSON.stringify(state));
  emit();
}

export const vaultSettings = {
  getState: () => state,
  subscribe,
  setCardPeriod: (cardPeriod: CardPeriod) => set({ cardPeriod }),
  setAiProvider: (aiProvider: AiChoice) => set(aiProvider === state.aiProvider ? {} : { aiProvider, aiModel: "" }),
  setAiModel: (aiModel: string) => set({ aiModel }),
};

export const useVaultSettings = () => useStore(vaultSettings);

export const vaultAi = (): { provider: AiProvider; model: string } | null =>
  state.aiProvider === "none" ? null : { provider: state.aiProvider, model: state.aiModel };
