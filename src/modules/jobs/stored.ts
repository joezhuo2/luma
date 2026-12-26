import { useCallback, useRef, useState } from "react";

export function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writeStored(key: string, value: unknown) {
  try {
    if (value === null || value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

export function useStored<T>(key: string, fallback: T): [T, (value: T | null | ((now: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => readStored(key, fallback));
  const latest = useRef(value);
  const set = useCallback(
    (next: T | null | ((now: T) => T)) => {
      const stored = typeof next === "function" ? (next as (now: T) => T)(latest.current) : next;
      latest.current = stored ?? fallback;
      setValue(latest.current);
      writeStored(key, stored);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  return [value, set];
}
