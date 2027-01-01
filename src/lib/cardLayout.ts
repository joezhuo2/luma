import { useSyncExternalStore } from "react";

export const COLS = 3;
export const MAX_H = 6;
export const ROW_PX = 240;
export const GAP_PX = 16;
export const rowPx = (scale: number) => Math.round((ROW_PX + GAP_PX) * scale) - GAP_PX;

export interface CardSize {
  w: number;
  h: number;
}

export interface CardRect extends CardSize {
  x: number;
  y: number;
}

export type CardValue = string | number | boolean;
export type CardValues = Record<string, CardValue>;

export interface CardLayout {
  cards: Record<string, CardRect>;
  hidden: string[];
  settings: Record<string, CardValues>;
  waiting?: (CardSize & { id: string })[];
}

export interface CardSpec {
  id: string;
  defaultSize: CardSize;
  minSize?: CardSize;
  startHidden?: boolean;
  first?: boolean;
}

export type Placed = Record<string, CardRect>;
export type Edge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

const LEGACY_HOME_KEY = "luna-home-layout";
const EMPTY: CardLayout = { cards: {}, hidden: [], settings: {} };
const ONE: CardSize = { w: 1, h: 1 };

export const layoutKey = (page: string) => `luna-cards-${page}`;

const clamp = (n: number, low: number, high: number) => Math.min(Math.max(n, low), high);

export const overlaps = (a: CardRect, b: CardRect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export const readingOrder = (cards: Placed): string[] =>
  Object.keys(cards).sort((a, b) => cards[a].y - cards[b].y || cards[a].x - cards[b].x);

const bottomOf = (cards: Placed) => Object.values(cards).reduce((max, c) => Math.max(max, c.y + c.h), 0);

function pushDown(card: CardRect, placed: CardRect[]): CardRect {
  let y = card.y;
  for (let hit = placed.find((p) => overlaps(p, { ...card, y })); hit; hit = placed.find((p) => overlaps(p, { ...card, y }))) y = hit.y + hit.h;
  return y === card.y ? card : { ...card, y };
}

export function settle(cards: Placed, first?: string): Placed {
  const order = readingOrder(cards);
  if (first && cards[first]) order.unshift(...order.splice(order.indexOf(first), 1));
  const placed: CardRect[] = [];
  const next: Placed = {};
  for (const id of order) {
    next[id] = pushDown(cards[id], placed);
    placed.push(next[id]);
  }
  return next;
}

export function pack(items: readonly (CardSize & { id: string })[], cols: number, dense = true): Placed {
  const next: Placed = {};
  const placed: CardRect[] = [];
  let from = 0;
  for (const { id, w: wide, h } of items) {
    const w = Math.min(wide, cols);
    for (let cell = dense ? 0 : from; ; cell++) {
      const spot = { x: cell % cols, y: Math.floor(cell / cols), w, h };
      if (spot.x + w > cols || placed.some((p) => overlaps(p, spot))) continue;
      next[id] = spot;
      placed.push(spot);
      from = cell + w;
      break;
    }
  }
  return next;
}

export const narrow = (cards: Placed, cols: number): Placed => (cols >= COLS ? cards : pack(readingOrder(cards).map((id) => ({ id, ...cards[id] })), cols));

const fit = ({ x, y, w, h }: CardRect, { minSize = ONE }: Pick<CardSpec, "minSize">): CardRect => {
  const wide = clamp(w, Math.min(minSize.w, COLS), COLS);
  return { x: clamp(x, 0, COLS - wide), y: Math.max(0, y), w: wide, h: clamp(h, minSize.h, Math.max(MAX_H, minSize.h)) };
};

export const isHidden = (layout: CardLayout, { id, startHidden }: Pick<CardSpec, "id" | "startHidden">) =>
  layout.hidden.includes(id) || (!!startHidden && !layout.cards[id] && !layout.waiting?.some((c) => c.id === id));

function closeRows(cards: Placed, absent: CardRect[]): Placed {
  const holds = (y: number) => Object.values(cards).some((c) => c.y <= y && y < c.y + c.h);
  const rows = [...new Set(absent.flatMap((c) => Array.from({ length: c.h }, (_, i) => c.y + i)))].filter((y) => !holds(y));
  if (!rows.length) return cards;
  return Object.fromEntries(Object.entries(cards).map(([id, c]) => [id, { ...c, y: c.y - rows.filter((y) => y < c.y).length }]));
}

export function arrange(layout: CardLayout, specs: readonly CardSpec[]): Placed {
  const shown = specs.filter((s) => !isHidden(layout, s));
  const known = shown.filter((s) => layout.cards[s.id]);
  const absent = Object.keys(layout.cards).filter((id) => !specs.some((s) => s.id === id));
  const placed = closeRows(settle(Object.fromEntries(known.map((s) => [s.id, fit(layout.cards[s.id], s)]))), absent.map((id) => layout.cards[id]));
  const leads = known.length ? shown.filter((s) => s.first && !layout.cards[s.id]) : [];
  const missing = new Map(shown.filter((s) => !layout.cards[s.id]).map((s) => [s.id, { id: s.id, ...s.defaultSize }]));
  const add = (items: (CardSize & { id: string })[], dense: boolean) => {
    const top = bottomOf(placed);
    for (const [id, rect] of Object.entries(pack(items, COLS, dense))) {
      placed[id] = { ...rect, y: rect.y + top };
      missing.delete(id);
    }
  };
  leads.forEach((s) => missing.delete(s.id));
  add((layout.waiting ?? []).filter((c) => missing.has(c.id)), false);
  add([...missing.values()], true);
  return leads.reduceRight((cards, s) => settle({ ...cards, [s.id]: { x: 0, y: 0, ...s.defaultSize } }, s.id), placed);
}

export const moveCard = (cards: Placed, id: string, x: number, y: number): Placed => {
  const { [id]: card, ...others } = cards;
  const lowest = Math.max(bottomOf(others) + 1, card.y);
  return settle({ ...cards, [id]: { ...card, x: clamp(x, 0, COLS - card.w), y: clamp(y, 0, lowest) } }, id);
};

export function resizeRect(card: CardRect, edge: Edge, dx: number, dy: number, min: CardSize = ONE): CardRect {
  const next = { ...card };
  if (edge.includes("e")) next.w = clamp(card.w + dx, min.w, COLS - card.x);
  if (edge.includes("s")) next.h = clamp(card.h + dy, min.h, Math.max(MAX_H, min.h));
  if (edge.includes("w")) {
    next.x = clamp(card.x + dx, 0, card.x + card.w - min.w);
    next.w = card.x + card.w - next.x;
  }
  if (edge.includes("n")) {
    const end = card.y + card.h;
    next.y = clamp(card.y + dy, Math.max(0, end - MAX_H), end - min.h);
    next.h = end - next.y;
  }
  return next;
}

export const resizeCard = (cards: Placed, id: string, edge: Edge, dx: number, dy: number, min?: CardSize): Placed =>
  settle({ ...cards, [id]: resizeRect(cards[id], edge, dx, dy, min) }, id);

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const strings = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((s): s is string => typeof s === "string"))] : []);
const isUnit = (v: unknown, low: number, high: number): v is number => Number.isInteger(v) && (v as number) >= low && (v as number) <= high;
const isValue = (v: unknown): v is CardValue => typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));
const isRect = (v: unknown): v is Record<keyof CardRect, number> =>
  isObject(v) && isUnit(v.w, 1, COLS) && isUnit(v.h, 1, 100) && isUnit(v.x, 0, COLS - v.w) && isUnit(v.y, 0, 10_000);

export function readLayout(raw: unknown): CardLayout {
  if (!isObject(raw)) return EMPTY;
  const cards: Placed = {};
  if (isObject(raw.cards)) for (const [id, r] of Object.entries(raw.cards)) if (isRect(r)) cards[id] = { x: r.x, y: r.y, w: r.w, h: r.h };
  const settings: CardLayout["settings"] = {};
  if (isObject(raw.settings))
    for (const [id, values] of Object.entries(raw.settings))
      if (isObject(values)) settings[id] = Object.fromEntries(Object.entries(values).filter((e): e is [string, CardValue] => isValue(e[1])));
  const waiting = Array.isArray(raw.waiting)
    ? raw.waiting.filter((c) => isObject(c) && typeof c.id === "string" && isUnit(c.w, 1, COLS) && isUnit(c.h, 1, 100)).map(({ id, w, h }) => ({ id, w, h }))
    : [];
  return { cards, hidden: strings(raw.hidden), settings, ...(waiting.length && { waiting }) };
}

export function migrateHome(raw: unknown): CardLayout {
  if (!isObject(raw)) return EMPTY;
  const sizes = isObject(raw.sizes) ? raw.sizes : {};
  const width = (id: string) => (isUnit(sizes[id], 1, COLS) ? (sizes[id] as number) : 1);
  const hidden = strings(raw.hidden).filter((id) => id !== "terminal");
  const order = [...new Set([...strings(raw.order), ...hidden, ...Object.keys(sizes)])].filter((id) => id !== "terminal");
  return { ...EMPTY, hidden, waiting: order.map((id) => ({ id, w: width(id), h: 1 })) };
}

function readKey(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function load(page: string): CardLayout {
  const saved = readKey(layoutKey(page));
  return page === "home" && !isObject(saved) ? migrateHome(readKey(LEGACY_HOME_KEY)) : readLayout(saved);
}

const layouts = new Map<string, CardLayout>();
const listeners = new Set<() => void>();
let editing: string | null = null;

const emit = () => listeners.forEach((l) => l());

export const cardLayouts = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  get(page: string): CardLayout {
    let layout = layouts.get(page);
    if (!layout) layouts.set(page, (layout = load(page)));
    return layout;
  },
  set(page: string, layout: CardLayout) {
    layouts.set(page, layout);
    try {
      localStorage.setItem(layoutKey(page), JSON.stringify(layout));
    } catch {
      /* storage full or blocked: the layout just won't persist */
    }
    emit();
  },
  place(page: string, placed: Placed) {
    const layout = this.get(page);
    this.set(page, { ...layout, cards: { ...layout.cards, ...placed } });
  },
  hide(page: string, id: string, placed: Placed) {
    const layout = this.get(page);
    this.set(page, { ...layout, cards: { ...layout.cards, ...placed }, hidden: [...layout.hidden.filter((h) => h !== id), id] });
  },
  show(page: string, id: string, placed: Placed, size?: CardSize) {
    const layout = this.get(page);
    const cards = { ...layout.cards, ...placed };
    if (cards[id]) cards[id] = pushDown(cards[id], Object.values(placed));
    else if (size) cards[id] = { x: 0, y: bottomOf(placed), ...size };
    this.set(page, { ...layout, cards, hidden: layout.hidden.filter((h) => h !== id) });
  },
  forget(page: string, id: string) {
    const layout = this.get(page);
    const { [id]: _rect, ...cards } = layout.cards;
    const { [id]: _values, ...settings } = layout.settings;
    this.set(page, { ...layout, cards, settings, hidden: layout.hidden.filter((h) => h !== id) });
  },
  setValues(page: string, id: string, values: CardValues) {
    const layout = this.get(page);
    this.set(page, { ...layout, settings: { ...layout.settings, [id]: values } });
  },
  reset(page: string, ids: readonly string[]) {
    const { cards, hidden, settings, waiting } = this.get(page);
    const other = (id: string) => !ids.includes(id);
    const kept = waiting?.filter((c) => other(c.id)) ?? [];
    this.set(page, { cards: Object.fromEntries(Object.entries(cards).filter(([id]) => other(id))), hidden: hidden.filter(other), settings, ...(kept.length && { waiting: kept }) });
  },
  editing: () => editing,
  setEditing(page: string | null) {
    editing = page;
    emit();
  },
  _reset() {
    layouts.clear();
    editing = null;
    emit();
  },
};

export const useCardLayout = (page: string) => useSyncExternalStore(cardLayouts.subscribe, () => cardLayouts.get(page));
export const useCardEditing = (page: string) => useSyncExternalStore(cardLayouts.subscribe, () => editing === page);
