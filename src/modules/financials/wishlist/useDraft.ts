import { useCallback, useState } from "react";

const keyOf = (name: string) => `luna-wishlist-draft:${name}`;

function read<T extends object>(name: string, initial: T): T {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(keyOf(name)) ?? "null");
    if (!saved || typeof saved !== "object") return initial;
    const kept = Object.entries(saved).filter(([k, v]) => k in initial && typeof v === typeof initial[k as keyof T]);
    return { ...initial, ...Object.fromEntries(kept) };
  } catch {
    return initial;
  }
}

export function useDraft<T extends object>(name: string, initial: T) {
  const [value, setValue] = useState(() => read(name, initial));
  const change = useCallback(
    (patch: Partial<T>) =>
      setValue((old) => {
        const next = { ...old, ...patch };
        try {
          localStorage.setItem(keyOf(name), JSON.stringify(next));
        } catch {
          return next;
        }
        return next;
      }),
    [name],
  );
  const forget = useCallback(() => {
    try {
      localStorage.removeItem(keyOf(name));
    } catch {
      return;
    }
  }, [name]);
  return { value, change, forget };
}
