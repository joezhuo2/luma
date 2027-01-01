import { useEffect, useState, useSyncExternalStore } from "react";
import type { CardDef } from "@/components/cards/card";
import { cardLayouts, COLS, MAX_H, type CardSize } from "@/lib/cards/cardLayout";
import { isModuleId, moduleById, type TabId } from "@/modules/registry";

export interface Pin {
  page: TabId;
  id: string;
  label: string;
  size: CardSize;
}

export const PINS_KEY = "luna-home-pins";

export const pinId = (pin: Pick<Pin, "page" | "id">) => `${pin.page}:${pin.id}`;

const inRange = (n: unknown, max: number): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= max;

export function readPins(raw: unknown): Pin[] {
  if (!Array.isArray(raw)) return [];
  const pins = raw.filter(
    (p): p is Pin => !!p && typeof p === "object" && isModuleId(p.page) && typeof p.id === "string" && !!p.id && typeof p.label === "string" && inRange(p.size?.w, COLS) && inRange(p.size?.h, MAX_H),
  );
  return pins.filter((p, i) => pins.findIndex((o) => pinId(o) === pinId(p)) === i);
}

function load(): Pin[] {
  try {
    return readPins(JSON.parse(localStorage.getItem(PINS_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

let pins = load();
const listeners = new Set<() => void>();

function set(next: Pin[]) {
  pins = next;
  try {
    localStorage.setItem(PINS_KEY, JSON.stringify(next));
  } catch {
    /* storage full or blocked: the pin lasts for this session */
  }
  listeners.forEach((l) => l());
}

export const cardPins = {
  getState: () => pins,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  find: (homeId: string) => pins.find((p) => pinId(p) === homeId) ?? null,
  replace: set,
  add(pin: Pin) {
    if (!this.find(pinId(pin))) set([...pins, pin]);
  },
  remove(pin: Pick<Pin, "page" | "id">) {
    set(pins.filter((p) => pinId(p) !== pinId(pin)));
    cardLayouts.forget("home", pinId(pin));
  },
  _reset() {
    pins = load();
    listeners.forEach((l) => l());
  },
};

export const usePins = () => useSyncExternalStore(cardPins.subscribe, cardPins.getState);

export type PageCards = readonly CardDef[] | "failed" | undefined;

export function usePageCards(pages: readonly TabId[]) {
  const [loaded, setLoaded] = useState<Partial<Record<TabId, PageCards>>>({});
  const key = [...new Set(pages)].sort().join("|");

  const fetchPage = (page: TabId) => {
    setLoaded((l) => ({ ...l, [page]: undefined }));
    const cards = moduleById[page].cards?.() ?? Promise.resolve({ default: [] });
    void cards.then(
      (m) => setLoaded((l) => ({ ...l, [page]: m.default })),
      () => setLoaded((l) => ({ ...l, [page]: "failed" })),
    );
  };

  useEffect(() => {
    for (const page of key.split("|").filter(isModuleId)) fetchPage(page);
  }, [key]);

  return { loaded, retry: fetchPage };
}
