import { useCallback, useLayoutEffect, useRef, useState } from "react";

const copies = new Map<string, Set<(stored: unknown) => void>>();

export function readText(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeText(key: string, text: string | null) {
  try {
    if (text === null) localStorage.removeItem(key);
    else localStorage.setItem(key, text);
  } catch {
    return;
  }
}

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
  const take = useRef((stored: unknown) => {
    latest.current = (stored as T | null) ?? fallback;
    setValue(latest.current);
  }).current;
  useLayoutEffect(() => {
    const mounted = copies.get(key) ?? new Set();
    copies.set(key, mounted.add(take));
    return () => {
      mounted.delete(take);
      if (!mounted.size && copies.get(key) === mounted) copies.delete(key);
    };
  }, [key, take]);
  const set = useCallback(
    (next: T | null | ((now: T) => T)) => {
      const mounted = copies.get(key);
      const now = mounted?.has(take) ? latest.current : readStored(key, fallback);
      const stored = typeof next === "function" ? (next as (now: T) => T)(now) : next;
      writeStored(key, stored);
      take(stored);
      mounted?.forEach((copy) => copy !== take && copy(stored));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  return [value, set];
}
