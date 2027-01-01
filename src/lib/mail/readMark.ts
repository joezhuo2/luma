import { createListeners, useStore } from "@/lib/data/store";
import { readText, writeText } from "@/lib/data/stored";

export function readMark(key: string) {
  const load = (): number => {
    const raw = readText(key) ?? "";
    const at = Number(raw) || Date.parse(raw);
    return Number.isFinite(at) && at > 0 ? at : 0;
  };
  let readAt = load();
  const { emit, subscribe } = createListeners();
  return {
    getState: () => readAt,
    subscribe,
    markAll(now = Date.now()) {
      readAt = now;
      writeText(key, String(now));
      emit();
    },
    _reset() {
      readAt = load();
      emit();
    },
  };
}

export const useReadMark = (mark: ReturnType<typeof readMark>): number => useStore(mark);
