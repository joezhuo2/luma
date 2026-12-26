import { useSyncExternalStore } from "react";
import type { TradeEvent } from "./trades";

export const LEDGER_READ_KEY = "luma-ledger-read";

function load(): number {
  try {
    const at = Number(localStorage.getItem(LEDGER_READ_KEY));
    return Number.isFinite(at) && at > 0 ? at : 0;
  } catch {
    return 0;
  }
}

let readAt = load();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const ledgerRead = {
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
      localStorage.setItem(LEDGER_READ_KEY, String(now));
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

export const useReadAt = (): number => useSyncExternalStore(ledgerRead.subscribe, ledgerRead.getState);

export const readCutoff = (at: number, now = Date.now()): number => at || new Date(now).setHours(0, 0, 0, 0) - 1;

export const isUnreadFill = (e: TradeEvent, cutoff: number): boolean => (e.status === "filled" || e.status === "partial") && Date.parse(e.time) > cutoff;
