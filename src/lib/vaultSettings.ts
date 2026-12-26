import { useSyncExternalStore } from "react";
import type { AiChoice, AiProvider } from "./ai";

export const VAULT_SETTINGS_KEY = "luma-vault";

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

const AI_CHOICES: readonly AiChoice[] = ["none", "claude", "nim", "omniroute"];

export function parseVaultSettings(raw: string | null): VaultSettings {
  let s: Record<string, unknown> = {};
  try {
    const data: unknown = raw ? JSON.parse(raw) : null;
    if (data && typeof data === "object") s = data as Record<string, unknown>;
  } catch {
    s = {};
  }
  return {
    cardPeriod: CARD_PERIODS.find((p) => p.value === s.cardPeriod)?.value ?? "7d",
    aiProvider: AI_CHOICES.includes(s.aiProvider as AiChoice) ? (s.aiProvider as AiChoice) : "none",
    aiModel: typeof s.aiModel === "string" && /^[\w.:/-]{0,120}$/.test(s.aiModel.trim()) ? s.aiModel.trim() : "",
  };
}

const load = () => {
  try {
    return parseVaultSettings(localStorage.getItem(VAULT_SETTINGS_KEY));
  } catch {
    return parseVaultSettings(null);
  }
};

let state = load();
const listeners = new Set<() => void>();

function set(patch: Partial<VaultSettings>) {
  state = parseVaultSettings(JSON.stringify({ ...state, ...patch }));
  try {
    localStorage.setItem(VAULT_SETTINGS_KEY, JSON.stringify(state));
  } catch {
    // Storage blocked: the change still applies for this session.
  }
  listeners.forEach((l) => l());
}

export const vaultSettings = {
  getState: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  setCardPeriod: (cardPeriod: CardPeriod) => set({ cardPeriod }),
  setAiProvider: (aiProvider: AiChoice) => set({ aiProvider }),
  setAiModel: (aiModel: string) => set({ aiModel }),
};

export const useVaultSettings = () => useSyncExternalStore(vaultSettings.subscribe, vaultSettings.getState);

export const vaultAi = (): { provider: AiProvider; model: string } | null =>
  state.aiProvider === "none" ? null : { provider: state.aiProvider, model: state.aiModel };
