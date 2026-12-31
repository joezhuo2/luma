import { cardSettings, cardTitle, type CardDef } from "@/components/cards/card";
import { arrange, type CardLayout } from "@/lib/cardLayout";
import type { Pin } from "@/lib/cardPins";
import { isModuleId, moduleById } from "@/modules/registry";

export interface Arrangement {
  layouts: Record<string, CardLayout>;
  pins: Pin[];
}

const NO_LAYOUT: CardLayout = { cards: {}, hidden: [], settings: {} };
const known = new Map<string, readonly CardDef[]>();
const listeners = new Set<() => void>();

export const layoutOf = ({ layouts }: Pick<Arrangement, "layouts">, page: string) => (Object.prototype.hasOwnProperty.call(layouts, page) ? layouts[page] : NO_LAYOUT);
export const pagesOf = (...all: Arrangement[]) => [...new Set(all.flatMap((a) => Object.keys(a.layouts)))];

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function tidy(value: unknown): unknown {
  if (Array.isArray(value)) return value.length ? value.map(tidy) : undefined;
  if (!isObject(value)) return value;
  const entries = Object.entries(value).flatMap(([key, inner]) => {
    const kept = tidy(inner);
    return kept === undefined ? [] : [[key, kept] as const];
  });
  return entries.length ? Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1))) : undefined;
}

export const print = (value: unknown) => JSON.stringify(tidy(value)) ?? "";

function printPage(page: string, layout: CardLayout): string {
  const cards = known.get(page);
  if (!cards) return print({ ...layout, hidden: [...layout.hidden].sort() });
  const ids = new Set(cards.map((c) => c.id));
  const others = <T>(values: Record<string, T>) => Object.fromEntries(Object.entries(values).filter(([id]) => !ids.has(id)));
  return print({
    placed: arrange(layout, cards),
    settings: cards.map(({ id, label, settings }) => {
      const saved = layout.settings[id];
      return { ...saved, ...cardSettings(settings, saved), title: cardTitle(label, saved), accent: saved?.accent ?? null };
    }),
    others: { cards: others(layout.cards), settings: others(layout.settings), hidden: layout.hidden.filter((id) => !ids.has(id)).sort() },
  });
}

const samePage = (page: string, a: Arrangement, b: Arrangement) => printPage(page, layoutOf(a, page)) === printPage(page, layoutOf(b, page));

export const sameCards = (a: Arrangement, b: Arrangement) => print(a.pins) === print(b.pins) && pagesOf(a, b).every((page) => samePage(page, a, b));

export const cardLists = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  know(page: string, cards: readonly CardDef[]) {
    if (known.get(page) === cards) return;
    known.set(page, cards);
    listeners.forEach((l) => l());
  },
  learn(a: Arrangement, b: Arrangement) {
    for (const page of pagesOf(a, b)) {
      if (known.has(page) || !isModuleId(page) || samePage(page, a, b)) continue;
      void moduleById[page].cards?.().then((m) => cardLists.know(page, m.default), () => undefined);
    }
  },
  _reset: () => known.clear(),
};
