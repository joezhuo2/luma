import { readStored, writeText } from "@/lib/data/stored";
import { createListeners, useStore } from "@/lib/data/store";
import { useEffect, useState } from "react";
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

const load = () => readPins(readStored<unknown>(PINS_KEY, null));

let pins = load();
const { emit, subscribe } = createListeners();

function set(next: Pin[]) {
  pins = next;
  writeText(PINS_KEY, JSON.stringify(next));
  emit();
}

export const cardPins = {
  getState: () => pins,
  subscribe,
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
    emit();
  },
};

export const usePins = () => useStore(cardPins);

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
