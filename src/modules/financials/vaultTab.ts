import { useSyncExternalStore } from "react";

const TAB_KEY = "luna-vault-tab";

export type VaultTab = "money" | "wishlist";

function load(): VaultTab {
  try {
    return localStorage.getItem(TAB_KEY) === "wishlist" ? "wishlist" : "money";
  } catch {
    return "money";
  }
}

let tab = load();
const listeners = new Set<() => void>();

export const vaultTab = {
  get: () => tab,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  set(next: VaultTab) {
    tab = next;
    listeners.forEach((l) => l());
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      return;
    }
  },
};

export const useVaultTab = () => useSyncExternalStore(vaultTab.subscribe, vaultTab.get);
