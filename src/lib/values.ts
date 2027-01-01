export const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

export const toRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};

export function parseJson(text: string | null | undefined): unknown {
  try {
    return JSON.parse(text ?? "null");
  } catch {
    return null;
  }
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

export const pad2 = (n: number) => String(n).padStart(2, "0");

export const clamp = (n: number, low: number, high: number) => Math.min(Math.max(n, low), high);

/** Whole number 0–100. Anything unreadable falls back to `fallback`. */
export function clampPercent(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100, Math.max(0, Math.round(n)));
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
