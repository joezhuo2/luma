import { useSyncExternalStore } from "react";

export function readMark(key: string) {
  const load = (): number => {
    try {
      const raw = localStorage.getItem(key) ?? "";
      const at = Number(raw) || Date.parse(raw);
      return Number.isFinite(at) && at > 0 ? at : 0;
    } catch {
      return 0;
    }
  };
  let readAt = load();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  return {
    getState: () => readAt,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    markAll(now = Date.now()) {
      readAt = now;
      try {
        localStorage.setItem(key, String(now));
      } catch {
        // Storage blocked: the change still applies for this session.
      }
      emit();
    },
    _reset() {
      readAt = load();
      emit();
    },
  };
}

export const useReadMark = (mark: ReturnType<typeof readMark>): number => useSyncExternalStore(mark.subscribe, mark.getState);
