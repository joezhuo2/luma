import { useMemo, useSyncExternalStore } from "react";
import { AI_CHOICES, type AiChoice, type AiProvider } from "../ai/ai";
import type { TradeRules } from "../trades/tradeRules";

export const LEDGER_SETTINGS_KEY = "luna-ledger";

export type ResultUnit = "dollars" | "r";

export interface LedgerSettings {
  unit: ResultUnit;
  accountSize: number | null;
  benchmark: string;
  aiProvider: AiChoice;
  aiModel: string;
  rules: TradeRules;
}

const DEFAULT_RULES: TradeRules = { on: true, maxTrades: 2, maxLosses: 1, riskPct: 1, stopPct: 20, lastEntry: "11:00" };

export const DEFAULT_LEDGER_SETTINGS: LedgerSettings = { unit: "dollars", accountSize: null, benchmark: "SPY", aiProvider: "none", aiModel: "", rules: DEFAULT_RULES };

const cleanProvider = (v: unknown): AiChoice => (AI_CHOICES.includes(v as AiChoice) ? (v as AiChoice) : "none");
const cleanModel = (v: unknown) => (typeof v === "string" && /^[\w.:/-]{0,120}$/.test(v.trim()) ? v.trim() : "");

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const count = (v: unknown, fallback: number) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 99 ? (v as number) : fallback);
const percent = (v: unknown, fallback: number) => (typeof v === "number" && v > 0 && v <= 100 ? v : fallback);

function cleanRules(raw: unknown, base = DEFAULT_RULES): TradeRules {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    on: typeof r.on === "boolean" ? r.on : base.on,
    maxTrades: count(r.maxTrades, base.maxTrades),
    maxLosses: count(r.maxLosses, base.maxLosses),
    riskPct: percent(r.riskPct, base.riskPct),
    stopPct: percent(r.stopPct, base.stopPct),
    lastEntry: r.lastEntry === null ? null : typeof r.lastEntry === "string" && CLOCK.test(r.lastEntry) ? r.lastEntry : base.lastEntry,
  };
}

const SYMBOL = /^[A-Z0-9.^=-]{1,12}$/;

export const cleanBenchmark = (raw: string): string | null => {
  const symbol = raw.trim().toUpperCase();
  return SYMBOL.test(symbol) ? symbol : null;
};

export function parseLedgerSettings(raw: string | null): LedgerSettings {
  let data: unknown = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  const s = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const size = typeof s.accountSize === "number" && Number.isFinite(s.accountSize) && s.accountSize > 0 ? s.accountSize : null;
  return {
    unit: s.unit === "r" ? "r" : "dollars",
    accountSize: size,
    benchmark: (typeof s.benchmark === "string" && cleanBenchmark(s.benchmark)) || DEFAULT_LEDGER_SETTINGS.benchmark,
    aiProvider: cleanProvider(s.aiProvider),
    aiModel: cleanModel(s.aiModel),
    rules: cleanRules(s.rules),
  };
}

function load(): LedgerSettings {
  try {
    return parseLedgerSettings(localStorage.getItem(LEDGER_SETTINGS_KEY));
  } catch {
    return { ...DEFAULT_LEDGER_SETTINGS };
  }
}

let state: LedgerSettings = load();
const listeners = new Set<() => void>();

function set(patch: Partial<LedgerSettings>) {
  const next = { ...state, ...patch };
  if ((Object.keys(next) as (keyof LedgerSettings)[]).every((k) => next[k] === state[k])) return;
  state = next;
  try {
    localStorage.setItem(LEDGER_SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // Storage blocked: the change still applies for this session.
  }
  listeners.forEach((l) => l());
}

export const ledgerSettings = {
  getState: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  setUnit: (unit: ResultUnit) => set({ unit }),
  setAccountSize: (accountSize: number | null) => set({ accountSize: accountSize !== null && accountSize > 0 && Number.isFinite(accountSize) ? accountSize : null }),
  setAiProvider: (aiProvider: AiChoice) => set(aiProvider === state.aiProvider ? {} : { aiProvider: cleanProvider(aiProvider), aiModel: "" }),
  setAiModel: (aiModel: string) => set({ aiModel: cleanModel(aiModel) }),
  setRules(patch: Partial<TradeRules>) {
    const rules = cleanRules({ ...state.rules, ...patch }, state.rules);
    if ((Object.keys(rules) as (keyof TradeRules)[]).some((k) => rules[k] !== state.rules[k])) set({ rules });
  },
  setBenchmark(raw: string): boolean {
    const symbol = cleanBenchmark(raw);
    if (!symbol) return false;
    set({ benchmark: symbol });
    return true;
  },
  _reset() {
    state = load();
    listeners.forEach((l) => l());
  },
};

export function useLedgerSettings(): LedgerSettings {
  return useSyncExternalStore(ledgerSettings.subscribe, ledgerSettings.getState);
}

const toAi = (aiProvider: AiChoice, model: string): { provider: AiProvider; model: string } | null => (aiProvider === "none" ? null : { provider: aiProvider, model });

export const ledgerAi = () => toAi(state.aiProvider, state.aiModel);

export function useLedgerAi(): { provider: AiProvider; model: string } | null {
  const { aiProvider, aiModel } = useLedgerSettings();
  return useMemo(() => toAi(aiProvider, aiModel), [aiProvider, aiModel]);
}
