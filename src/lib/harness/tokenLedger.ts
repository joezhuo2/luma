import type { DailyTokens, Ledger, TokenCounts } from "./types";

export const EMPTY_COUNTS: TokenCounts = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, estimated: false };

export function addCounts(ledger: Ledger, model: string, delta: Partial<TokenCounts>): Ledger {
  const prev = ledger[model] ?? EMPTY_COUNTS;
  return {
    ...ledger,
    [model]: {
      input: prev.input + Math.max(0, delta.input ?? 0),
      output: prev.output + Math.max(0, delta.output ?? 0),
      cacheRead: prev.cacheRead + Math.max(0, delta.cacheRead ?? 0),
      cacheWrite: prev.cacheWrite + Math.max(0, delta.cacheWrite ?? 0),
      estimated: prev.estimated || Boolean(delta.estimated),
    },
  };
}

export function mergeLedgers(a: Ledger, b: Ledger): Ledger {
  return Object.entries(b).reduce((acc, [model, counts]) => addCounts(acc, model, counts), a);
}

export function addDaily(daily: DailyTokens, day: string, projectId: string, ledger: Ledger): DailyTokens {
  return { ...daily, [day]: { ...daily[day], [projectId]: mergeLedgers(daily[day]?.[projectId] ?? {}, ledger) } };
}

const PRICES: [RegExp, { input: number; output: number; cacheRead: number }][] = [
  [/(fable|mythos)-5[-.]2/, { input: 8, output: 40, cacheRead: 0.2 }],
  [/fable|mythos/, { input: 10, output: 50, cacheRead: 1 }],
  [/opus-5[-.][56]/, { input: 4, output: 20, cacheRead: 0.2 }],
  [/opus/, { input: 5, output: 25, cacheRead: 0.5 }],
  [/sonnet-5[-.][56]/, { input: 2, output: 10, cacheRead: 0.1 }],
  [/sonnet-5/, { input: 2, output: 10, cacheRead: 0.2 }],
  [/sonnet/, { input: 3, output: 15, cacheRead: 0.3 }],
  [/haiku-5/, { input: 0.1, output: 0.5, cacheRead: 0.01 }],
  [/haiku/, { input: 1, output: 5, cacheRead: 0.1 }],
];

export function costOf(ledger: Ledger): number | null {
  let cost: number | null = null;
  for (const [model, c] of Object.entries(ledger)) {
    const price = PRICES.find(([re]) => re.test(model.toLowerCase()))?.[1];
    if (!price) continue;
    cost = (cost ?? 0) + (c.input * price.input + c.output * price.output + c.cacheRead * price.cacheRead + c.cacheWrite * price.input * 1.25) / 1_000_000;
  }
  return cost;
}

export const formatCost = (cost: number | null) => (cost === null ? "n/a" : cost < 0.01 ? "<$0.01" : `$${cost.toFixed(2)}`);

export function usageByDay(daily: DailyTokens, days = 7): { day: string; ledger: Ledger }[] {
  return Object.keys(daily)
    .sort()
    .slice(-days)
    .reverse()
    .map((day) => ({ day, ledger: Object.values(daily[day]).reduce(mergeLedgers, {} as Ledger) }));
}

export function totalOf(ledger: Ledger): TokenCounts {
  return Object.values(ledger).reduce(
    (sum, c) => ({
      input: sum.input + c.input,
      output: sum.output + c.output,
      cacheRead: sum.cacheRead + c.cacheRead,
      cacheWrite: sum.cacheWrite + c.cacheWrite,
      estimated: sum.estimated || c.estimated,
    }),
    EMPTY_COUNTS,
  );
}

/** Claude's `result.modelUsage` entry (cumulative for the process). */
export interface ClaudeModelUsage {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadInputTokens?: number;
  cacheCreationInputTokens?: number;
  /** The model's context window, when Claude Code reports it. */
  contextWindow?: number;
}

/** An assistant message's Anthropic `usage` block. */
export interface ClaudeStepUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

/**
 * Context size after one Claude step: everything sent in (fresh, cached and
 * newly cached) plus what the step wrote, which the next step re-reads.
 */
export function claudeContextUsed(usage: ClaudeStepUsage): number {
  const n = (v: unknown) => (typeof v === "number" && v > 0 ? v : 0);
  return n(usage.input_tokens) + n(usage.cache_read_input_tokens) + n(usage.cache_creation_input_tokens) + n(usage.output_tokens);
}

/**
 * A model's context window: what the engine reported if anything, else the
 * known Claude sizes (1M for `[1m]` ids, 200k otherwise), else null.
 */
export function contextWindowFor(model: string, reported?: number): number | null {
  if (typeof reported === "number" && reported > 0) return reported;
  if (/\[1m\]/i.test(model)) return 1_000_000;
  if (/claude|opus|sonnet|haiku|fable/i.test(model)) return 200_000;
  return null;
}

/**
 * Exact per-model deltas between two cumulative `modelUsage` snapshots from
 * the same claude process. A model missing from `prev` counts from zero.
 */
export function claudeUsageDelta(prev: Record<string, ClaudeModelUsage>, next: Record<string, ClaudeModelUsage>): Ledger {
  let ledger: Ledger = {};
  for (const [model, usage] of Object.entries(next)) {
    const before = prev[model] ?? {};
    ledger = addCounts(ledger, model, {
      input: (usage.inputTokens ?? 0) - (before.inputTokens ?? 0),
      output: (usage.outputTokens ?? 0) - (before.outputTokens ?? 0),
      cacheRead: (usage.cacheReadInputTokens ?? 0) - (before.cacheReadInputTokens ?? 0),
      cacheWrite: (usage.cacheCreationInputTokens ?? 0) - (before.cacheCreationInputTokens ?? 0),
    });
  }
  return ledger;
}

/**
 * dsh reports context size, not billed tokens. Every model step re-sends the
 * whole context, so the input estimate is the sum of the context size at each
 * step; output is estimated from the text produced (about 4 chars a token).
 */
export function estimateDshTurn(contextSizesPerStep: number[], outputChars: number): Partial<TokenCounts> {
  return {
    input: contextSizesPerStep.reduce((a, b) => a + Math.max(0, b), 0),
    output: Math.ceil(outputChars / 4),
    estimated: true,
  };
}

export function formatTokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
  return `${(n / 1_000_000).toFixed(2)}M`;
}
