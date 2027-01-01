export const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
