import { createStore, useStore } from "@/lib/data/store";
import { readText, writeText } from "@/lib/data/stored";

const TAB_KEY = "luna-vault-tab";

export type VaultTab = "money" | "wishlist";

const store = createStore<VaultTab>(readText(TAB_KEY) === "wishlist" ? "wishlist" : "money");

export const vaultTab = {
  get: store.getState,
  subscribe: store.subscribe,
  set(next: VaultTab) {
    store.setState(next);
    writeText(TAB_KEY, next);
  },
};

export const useVaultTab = () => useStore(store);
