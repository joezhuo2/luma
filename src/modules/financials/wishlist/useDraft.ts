import { useCallback, useMemo, useState } from "react";

const keyOf = (name: string) => `luna-wishlist-draft:${name}`;

function read<T extends object>(name: string | null, initial: T): Partial<T> {
  if (name === null) return {};
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(keyOf(name)) ?? "null");
    if (!saved || typeof saved !== "object") return {};
    const kept = Object.entries(saved).filter(([k, v]) => k in initial && typeof v === typeof initial[k as keyof T]);
    return Object.fromEntries(kept) as Partial<T>;
  } catch {
    return {};
  }
}

export function useDraft<T extends object>(name: string | null, initial: T) {
  const [base] = useState(initial);
  const [edits, setEdits] = useState(() => read(name, initial));
  const value = useMemo(() => ({ ...base, ...edits }), [base, edits]);
  const change = useCallback(
    (patch: Partial<T>) =>
      setEdits((old) => {
        const next = Object.fromEntries(Object.entries({ ...old, ...patch }).filter(([k, v]) => v !== base[k as keyof T])) as Partial<T>;
        try {
          if (name !== null) localStorage.setItem(keyOf(name), JSON.stringify(next));
        } catch {
          return next;
        }
        return next;
      }),
    [name, base],
  );
  const forget = useCallback(() => {
    try {
      if (name !== null) localStorage.removeItem(keyOf(name));
    } catch {
      return;
    }
  }, [name]);
  return { value, change, forget };
}
