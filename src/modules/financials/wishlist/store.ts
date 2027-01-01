import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { apiRequest } from "@/lib/data/apiRequest";
import { applyRead, EMPTY, failRead, parseWishlist, type Cart, type ProductDetails, type WishItem, type Wishlist } from "./model";
import { errorText } from "@/lib/values";

export const WISHLIST_KEY = "luna-wishlist";
export const DAMAGED_KEY = "luna-wishlist-damaged";
const DAMAGED_SEEN_KEY = "luna-wishlist-damaged-seen";

let damaged: string | null = null;

function noteDamage(raw: string | null) {
  damaged = raw;
  try {
    const kept = localStorage.getItem(DAMAGED_KEY);
    if (raw && raw !== kept) {
      localStorage.setItem(DAMAGED_KEY, raw);
      localStorage.removeItem(DAMAGED_SEEN_KEY);
    }
    damaged = localStorage.getItem(DAMAGED_SEEN_KEY) ? null : (raw ?? kept);
  } catch (err) {
    console.warn("[wishlist] the damaged list could not be copied:", err);
  }
}

function load(): Wishlist {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(WISHLIST_KEY);
    const list = parseWishlist(raw);
    noteDamage(null);
    return list;
  } catch (err) {
    console.warn("[wishlist] the saved list could not be read:", err);
    noteDamage(raw);
    return EMPTY;
  }
}

let state = load();
let reading: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

function set(next: Wishlist) {
  state = next;
  try {
    localStorage.setItem(WISHLIST_KEY, JSON.stringify(next));
  } catch {
    toast.error("Your wishlist could not be saved", { id: "wishlist-save", description: "App storage is full or blocked. Changes stay until Luna closes." });
  }
  tell();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const setReading = (id: string, on: boolean) => {
  const next = new Set(reading);
  if (on) next.add(id);
  else next.delete(id);
  reading = next;
  tell();
};

const readLink = (url: string) =>
  apiRequest<ProductDetails>("/api/wishlist/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }) }, "The page could not be read");

export const wishlist = {
  getState: () => state,
  subscribe,

  reload() {
    state = load();
    tell();
  },

  dismissDamaged() {
    damaged = null;
    try {
      localStorage.setItem(DAMAGED_SEEN_KEY, "1");
    } catch (err) {
      console.warn("[wishlist] the choice could not be saved:", err);
    }
    tell();
  },

  add(items: WishItem[]) {
    set({ ...state, items: [...items, ...state.items] });
  },

  change(id: string, edit: (item: WishItem) => WishItem) {
    set({ ...state, items: state.items.map((i) => (i.id === id ? edit(i) : i)) });
  },

  remove(id: string): () => void {
    const at = state.items.findIndex((i) => i.id === id);
    const gone = state.items[at];
    if (!gone) return () => undefined;
    set({ ...state, items: state.items.filter((i) => i.id !== id) });
    return () => {
      if (!state.items.some((i) => i.id === id)) set({ ...state, items: [...state.items.slice(0, at), gone, ...state.items.slice(at)] });
    };
  },

  saveCart(cart: Cart) {
    set({ ...state, carts: [cart, ...state.carts.filter((c) => c.id !== cart.id)] });
  },

  removeCart(id: string): () => void {
    const gone = state.carts.find((c) => c.id === id);
    if (!gone) return () => undefined;
    set({ ...state, carts: state.carts.filter((c) => c.id !== id) });
    return () => {
      if (!state.carts.some((c) => c.id === id)) set({ ...state, carts: [gone, ...state.carts] });
    };
  },

  async check(id: string): Promise<boolean> {
    const item = state.items.find((i) => i.id === id);
    if (!item?.url || reading.has(id)) return false;
    setReading(id, true);
    try {
      const read = await readLink(item.url);
      wishlist.change(id, (i) => (i.url === item.url ? applyRead(i, read, new Date()) : i));
    } catch (err) {
      const message = errorText(err);
      wishlist.change(id, (i) => (i.url === item.url ? failRead(i, message, new Date()) : i));
    } finally {
      setReading(id, false);
    }
    return state.items.find((i) => i.id === id)?.error === null;
  },
};

const readingNow = () => reading;
const damagedNow = () => damaged;

export const useWishlist = () => useSyncExternalStore(subscribe, wishlist.getState);
export const useDamagedList = () => useSyncExternalStore(subscribe, damagedNow);
export const useReading = () => useSyncExternalStore(subscribe, readingNow);
