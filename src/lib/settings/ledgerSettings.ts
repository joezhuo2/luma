import { parseJson, toRecord } from "@/lib/values";
import { createListeners, useStore } from "@/lib/data/store";
import { readText, writeText } from "@/lib/data/stored";
import { useMemo } from "react";
import { cleanAiChoice, cleanAiModel, type AiChoice, type AiProvider } from "../ai/ai";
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


const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const count = (v: unknown, fallback: number) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 99 ? (v as number) : fallback);
const percent = (v: unknown, fallback: number) => (typeof v === "number" && v > 0 && v <= 100 ? v : fallback);

function cleanRules(raw: unknown, base = DEFAULT_RULES): TradeRules {
  const r = toRecord(raw);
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
  const s = toRecord(parseJson(raw));
  const size = typeof s.accountSize === "number" && Number.isFinite(s.accountSize) && s.accountSize > 0 ? s.accountSize : null;
  return {
    unit: s.unit === "r" ? "r" : "dollars",
    accountSize: size,
    benchmark: (typeof s.benchmark === "string" && cleanBenchmark(s.benchmark)) || DEFAULT_LEDGER_SETTINGS.benchmark,
    aiProvider: cleanAiChoice(s.aiProvider),
    aiModel: cleanAiModel(s.aiModel),
    rules: cleanRules(s.rules),
  };
}

const load = (): LedgerSettings => parseLedgerSettings(readText(LEDGER_SETTINGS_KEY));

let state: LedgerSettings = load();
const { emit, subscribe } = createListeners();

function set(patch: Partial<LedgerSettings>) {
  const next = { ...state, ...patch };
  if ((Object.keys(next) as (keyof LedgerSettings)[]).every((k) => next[k] === state[k])) return;
  state = next;
  writeText(LEDGER_SETTINGS_KEY, JSON.stringify(next));
  emit();
}

export const ledgerSettings = {
  getState: () => state,
  subscribe,
  setUnit: (unit: ResultUnit) => set({ unit }),
  setAccountSize: (accountSize: number | null) => set({ accountSize: accountSize !== null && accountSize > 0 && Number.isFinite(accountSize) ? accountSize : null }),
  setAiProvider: (aiProvider: AiChoice) => set(aiProvider === state.aiProvider ? {} : { aiProvider: cleanAiChoice(aiProvider), aiModel: "" }),
  setAiModel: (aiModel: string) => set({ aiModel: cleanAiModel(aiModel) }),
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
    emit();
  },
};

export function useLedgerSettings(): LedgerSettings {
  return useStore(ledgerSettings);
}

const toAi = (aiProvider: AiChoice, model: string): { provider: AiProvider; model: string } | null => (aiProvider === "none" ? null : { provider: aiProvider, model });

export const ledgerAi = () => toAi(state.aiProvider, state.aiModel);

export function useLedgerAi(): { provider: AiProvider; model: string } | null {
  const { aiProvider, aiModel } = useLedgerSettings();
  return useMemo(() => toAi(aiProvider, aiModel), [aiProvider, aiModel]);
}
