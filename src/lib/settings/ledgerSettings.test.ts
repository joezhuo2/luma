import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_LEDGER_SETTINGS, LEDGER_SETTINGS_KEY, ledgerAi, ledgerSettings, parseLedgerSettings } from "./ledgerSettings";

beforeEach(() => {
  localStorage.clear();
  ledgerSettings._reset();
});

describe("ledger settings", () => {
  it("defaults to dollars, no account size and SPY", () => {
    expect(ledgerSettings.getState()).toEqual(DEFAULT_LEDGER_SETTINGS);
  });

  it("persists changes across a reload", () => {
    ledgerSettings.setUnit("r");
    ledgerSettings.setAccountSize(25_000);
    expect(ledgerSettings.setBenchmark(" qqq ")).toBe(true);
    ledgerSettings._reset();
    expect(ledgerSettings.getState()).toEqual({ ...DEFAULT_LEDGER_SETTINGS, unit: "r", accountSize: 25_000, benchmark: "QQQ" });
    expect(JSON.parse(localStorage.getItem(LEDGER_SETTINGS_KEY) ?? "null")).toEqual({ ...DEFAULT_LEDGER_SETTINGS, unit: "r", accountSize: 25_000, benchmark: "QQQ" });
  });

  it("refuses a bad benchmark and clears a non-positive account size", () => {
    expect(ledgerSettings.setBenchmark("A/B")).toBe(false);
    expect(ledgerSettings.setBenchmark("")).toBe(false);
    ledgerSettings.setAccountSize(1000);
    ledgerSettings.setAccountSize(-5);
    expect(ledgerSettings.getState()).toEqual(DEFAULT_LEDGER_SETTINGS);
  });

  it("falls back to defaults for anything malformed", () => {
    expect(parseLedgerSettings(null)).toEqual(DEFAULT_LEDGER_SETTINGS);
    expect(parseLedgerSettings("nope")).toEqual(DEFAULT_LEDGER_SETTINGS);
    expect(parseLedgerSettings(JSON.stringify({ unit: "euros", accountSize: "10", benchmark: "bad symbol" }))).toEqual(DEFAULT_LEDGER_SETTINGS);
    expect(parseLedgerSettings(JSON.stringify({ unit: "r", accountSize: 5000, benchmark: "^gspc" }))).toEqual({ ...DEFAULT_LEDGER_SETTINGS, unit: "r", accountSize: 5000, benchmark: "^GSPC" });
  });

  it("stores the trading rules and replaces only the values that are broken", () => {
    ledgerSettings.setRules({ maxTrades: 3, lastEntry: null });
    ledgerSettings.setRules({ maxTrades: 0, riskPct: NaN, lastEntry: "25:00" });
    ledgerSettings._reset();
    expect(ledgerSettings.getState().rules).toEqual({ ...DEFAULT_LEDGER_SETTINGS.rules, maxTrades: 3, lastEntry: null });
    for (const rules of [undefined, null, "on", [], { on: 1, maxTrades: 1.5, maxLosses: -1, riskPct: 101, stopPct: "20", lastEntry: 11 }])
      expect(parseLedgerSettings(JSON.stringify({ rules })).rules).toEqual(DEFAULT_LEDGER_SETTINGS.rules);
    expect(parseLedgerSettings(JSON.stringify({ rules: { on: false, stopPct: 35, maxLosses: "x" } })).rules).toEqual({ ...DEFAULT_LEDGER_SETTINGS.rules, on: false, stopPct: 35 });
  });

  it("keeps AI off by default and stores the Ledger provider and model", () => {
    expect(ledgerAi()).toBeNull();
    ledgerSettings.setAiProvider("claude");
    ledgerSettings.setAiModel(" claude-haiku-5-5 ");
    ledgerSettings._reset();
    expect(ledgerAi()).toEqual({ provider: "claude", model: "claude-haiku-5-5" });
    ledgerSettings.setAiModel("bad model!");
    ledgerSettings.setAiProvider("none");
    expect(ledgerAi()).toBeNull();
    expect(ledgerSettings.getState().aiModel).toBe("");
    expect(parseLedgerSettings(JSON.stringify({ aiProvider: "gpt" })).aiProvider).toBe("none");
  });
});
