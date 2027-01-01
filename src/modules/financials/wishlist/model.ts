import { convert, type Currency } from "@/lib/finance/fx";
import type { PlannedAlert } from "@/lib/app/notifications";
import { sameProduct } from "@/lib/finance/productLink";
import { toLocalDateStr } from "@/lib/utils";

export type Availability = "in" | "out" | "preorder" | "limited";
export type Priority = "high" | "normal" | "low";

export interface ProductDetails {
  url: string;
  name: string | null;
  image: string | null;
  store: string;
  currency: string | null;
  price: number | null;
  listPrice: number | null;
  availability: Availability | null;
}

export interface PricePoint {
  at: string;
  price: number;
  listPrice: number | null;
  currency: string;
}

export type OwnField = "name" | "image" | "store";

export interface WishItem {
  id: string;
  url: string | null;
  landed: string | null;
  moved: string | null;
  name: string;
  image: string | null;
  store: string;
  availability: Availability | null;
  notes: string;
  priority: Priority;
  target: number | null;
  categoryId: string;
  points: PricePoint[];
  typed: OwnField[];
  addedAt: string;
  checkedAt: string | null;
  triedAt: string | null;
  error: string | null;
  boughtAt: string | null;
}

export interface CartLine {
  url: string | null;
  name: string;
  image: string | null;
  price: number | null;
  currency: string | null;
  quantity: number;
}

export interface Cart {
  id: string;
  store: string;
  url: string;
  at: string;
  lines: CartLine[];
}

export interface Wishlist {
  items: WishItem[];
  carts: Cart[];
}

export const EMPTY: Wishlist = { items: [], carts: [] };
export const PRIORITIES: { value: Priority; label: string }[] = [
  { value: "high", label: "High" },
  { value: "normal", label: "Normal" },
  { value: "low", label: "Low" },
];
export const AVAILABILITY_LABEL: Record<Availability, string> = { in: "In stock", out: "Out of stock", preorder: "Pre-order", limited: "Few left" };
export const CURRENCIES = ["CAD", "USD", "EUR", "GBP", "JPY", "AUD", "CHF", "SEK", "INR", "MXN", "BRL", "PLN"];

const HOUR = 3_600_000;
export const CHECK_EVERY_MS = 24 * HOUR;
export const RETRY_AFTER_MS = 6 * HOUR;
const round2 = (n: number) => Math.round(n * 100) / 100;

const isCurrency = (v: unknown): v is string => typeof v === "string" && /^[A-Z]{3}$/.test(v);
const text = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);
const maybeText = (v: unknown) => (typeof v === "string" && v ? v : null);
const amount = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
const oneOf = <T extends string>(v: unknown, all: readonly T[], fallback: T): T => (all.includes(v as T) ? (v as T) : fallback);
const rows = (v: unknown) => (Array.isArray(v) ? v : []).filter((r): r is Record<string, unknown> => !!r && typeof r === "object");
const date = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null);
const stock = (v: unknown) => (v === "in" || v === "out" || v === "preorder" || v === "limited" ? v : null);

export function safeLink(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const raw = value.trim();
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".") && !url.username ? url.href : null;
  } catch {
    return null;
  }
}

const safeImage = (value: unknown) => {
  const link = safeLink(value);
  return link?.startsWith("https:") ? link : null;
};

export const storeOf = (url: string | null) => (url ? new URL(url).hostname.replace(/^www\./, "") : "Other");

function readPoint(p: Record<string, unknown>): PricePoint[] {
  const at = date(p.at);
  const price = amount(p.price);
  return at && price !== null && isCurrency(p.currency) ? [{ at, price, listPrice: amount(p.listPrice), currency: p.currency }] : [];
}

function readLine(l: Record<string, unknown>): CartLine[] {
  const name = text(l.name).trim();
  if (!name) return [];
  const quantity = Math.trunc(Number(l.quantity));
  return [{ name, url: safeLink(l.url), image: safeImage(l.image), price: amount(l.price), currency: isCurrency(l.currency) ? l.currency : null, quantity: quantity > 0 && quantity < 1000 ? quantity : 1 }];
}

export const readLines = (value: unknown): CartLine[] => rows(value).flatMap(readLine);

export function parseWishlist(raw: string | null): Wishlist {
  if (!raw) return EMPTY;
  const data = JSON.parse(raw) as Record<string, unknown> | null;
  if (!data || typeof data !== "object" || !Array.isArray(data.items)) throw new Error("not a wishlist");
  const seen = new Set<string>();
  const items = rows(data.items).flatMap((r): WishItem[] => {
    const id = text(r.id);
    if (!id || seen.has(id)) return [];
    seen.add(id);
    const url = safeLink(r.url);
    return [
      {
        id,
        url,
        landed: safeLink(r.landed),
        moved: safeLink(r.moved),
        name: text(r.name).trim() || storeOf(url),
        image: safeImage(r.image),
        store: text(r.store).trim() || storeOf(url),
        availability: stock(r.availability),
        notes: text(r.notes),
        priority: oneOf(r.priority, ["high", "normal", "low"], "normal"),
        target: amount(r.target),
        categoryId: text(r.categoryId),
        points: rows(r.points).flatMap(readPoint),
        typed: (Array.isArray(r.typed) ? r.typed : []).filter((f): f is OwnField => f === "name" || f === "image" || f === "store"),
        addedAt: date(r.addedAt) ?? new Date().toISOString(),
        checkedAt: date(r.checkedAt),
        triedAt: date(r.triedAt),
        error: maybeText(r.error),
        boughtAt: date(r.boughtAt),
      },
    ];
  });
  const carts = rows(data.carts).flatMap((c): Cart[] => {
    const url = safeLink(c.url);
    const at = date(c.at);
    return url && at && text(c.id) ? [{ id: text(c.id), url, at, store: text(c.store) || storeOf(url), lines: readLines(c.lines) }] : [];
  });
  return { items, carts };
}

export function newItem(url: string | null, now: Date, over: Partial<WishItem> = {}): WishItem {
  return {
    id: crypto.randomUUID(),
    url,
    landed: null,
    moved: null,
    name: storeOf(url),
    image: null,
    store: storeOf(url),
    availability: null,
    notes: "",
    priority: "normal",
    target: null,
    categoryId: "",
    points: [],
    typed: [],
    addedAt: now.toISOString(),
    checkedAt: null,
    triedAt: null,
    error: null,
    boughtAt: null,
    ...over,
  };
}

export const lastPoint = (item: Pick<WishItem, "points">): PricePoint | null => item.points[item.points.length - 1] ?? null;

export function addPoint(points: PricePoint[], next: PricePoint): PricePoint[] {
  const last = points[points.length - 1];
  return last && last.price === next.price && last.listPrice === next.listPrice && last.currency === next.currency ? points : [...points, next];
}

export function typePrice(points: PricePoint[], next: PricePoint): PricePoint[] {
  const last = points[points.length - 1];
  const sameDay = last && toLocalDateStr(new Date(last.at)) === toLocalDateStr(new Date(next.at));
  return addPoint(sameDay ? points.slice(0, -1) : points, next);
}

export function applyRead(item: WishItem, read: ProductDetails, now: Date): WishItem {
  const settled = item.checkedAt || item.landed || item.points.length > 0 || item.typed.length > 0;
  const known = [item.url, item.typed.includes("name") ? null : item.landed].filter((link) => link !== null);
  if (settled && !known.some((link) => sameProduct(link, read.url))) return { ...failRead(item, "The link opens another page, so nothing was taken from it", now), moved: safeLink(read.url) };
  const at = now.toISOString();
  const own = (field: OwnField) => item.typed.includes(field);
  const { currency } = read;
  const priced = read.price !== null && currency !== null;
  const trusted = priced || !item.checkedAt;
  return {
    ...item,
    landed: safeLink(read.url),
    moved: null,
    url: priced && !item.checkedAt ? (safeLink(read.url) ?? item.url) : item.url,
    name: own("name") || !trusted ? item.name : read.name || item.name,
    image: own("image") || !trusted ? item.image : (safeImage(read.image) ?? item.image),
    store: own("store") || !trusted ? item.store : read.store || item.store,
    availability: read.availability,
    points: priced ? addPoint(item.points, { at, price: read.price as number, listPrice: read.listPrice, currency }) : item.points,
    triedAt: at,
    checkedAt: priced ? at : item.checkedAt,
    error: priced ? null : read.availability === "out" ? "Out of stock, and the page shows no price" : read.price !== null ? "The page shows a price without its currency" : "The page shows no price Luna can read",
  };
}

export const failRead = (item: WishItem, message: string, now: Date): WishItem => ({ ...item, moved: null, triedAt: now.toISOString(), error: message });

export const relink = (item: WishItem, url: string | null): WishItem => (url === item.url ? item : { ...item, url, landed: null, moved: null, checkedAt: null, triedAt: null, error: null });

export const discountOf = (p: Pick<PricePoint, "price" | "listPrice">) => (p.listPrice && p.listPrice > p.price ? Math.round((1 - p.price / p.listPrice) * 100) : 0);

export interface PriceStats {
  current: PricePoint;
  lowest: number;
  highest: number;
  discount: number;
  bestDiscount: number;
  since: string;
}

export function priceStats(item: Pick<WishItem, "points">): PriceStats | null {
  const current = lastPoint(item);
  if (!current) return null;
  const same = item.points.filter((p) => p.currency === current.currency);
  const prices = same.map((p) => p.price);
  return {
    current,
    lowest: Math.min(...prices),
    highest: Math.max(...prices),
    discount: discountOf(current),
    bestDiscount: Math.max(...same.map(discountOf)),
    since: same[0].at,
  };
}

const formats = new Map<string, Intl.NumberFormat>();
export function price(value: number, currency: string): string {
  let format = formats.get(currency);
  if (!format) formats.set(currency, (format = new Intl.NumberFormat("en-CA", { style: "currency", currency })));
  return format.format(value);
}

export const atTarget = (item: WishItem) => item.target !== null && (lastPoint(item)?.price ?? Infinity) <= item.target;

export function wishlistAlerts(items: WishItem[], now: Date): PlannedAlert[] {
  return items.flatMap((item): PlannedAlert[] => {
    const last = lastPoint(item);
    if (!last || item.boughtAt || !item.checkedAt || item.checkedAt < last.at || now.getTime() - Date.parse(last.at) > CHECK_EVERY_MS) return [];
    const before = item.points.slice(0, -1).filter((p) => p.currency === last.currency);
    if (before.length === 0) return [];
    const target = atTarget(item) && before[before.length - 1].price > (item.target as number);
    const low = before.every((p) => p.price > last.price);
    if (!target && !low) return [];
    return [
      {
        key: `wish:${item.id}:${last.at}`,
        title: target ? `Target price reached: ${item.name}` : `New low price: ${item.name}`,
        body: `${price(last.price, last.currency)} at ${item.store}, was ${price(before[before.length - 1].price, last.currency)}`,
      },
    ];
  });
}

export function nextDue(items: WishItem[], now: number): WishItem | null {
  const tried = (i: WishItem) => (i.triedAt ? Date.parse(i.triedAt) : 0);
  const due = items.filter((i) => i.url && !i.boughtAt && now - tried(i) >= (i.error ? RETRY_AFTER_MS : CHECK_EVERY_MS));
  return due.reduce<WishItem | null>((first, i) => (!first || tried(i) < tried(first) ? i : first), null);
}

export interface Money {
  currency: string;
  total: number;
}

export function sumByCurrency(lines: { price: number | null; currency: string | null; quantity?: number }[]): { totals: Money[]; unpriced: number } {
  const totals = new Map<string, number>();
  let unpriced = 0;
  for (const l of lines) {
    if (l.price === null || !l.currency) unpriced++;
    else totals.set(l.currency, round2((totals.get(l.currency) ?? 0) + l.price * (l.quantity ?? 1)));
  }
  return { totals: [...totals].map(([currency, total]) => ({ currency, total })), unpriced };
}

export const itemMoney = (item: WishItem) => ({ price: lastPoint(item)?.price ?? null, currency: lastPoint(item)?.currency ?? null });

const RANK: Record<Priority, number> = { high: 0, normal: 1, low: 2 };

export function byStore(items: WishItem[]) {
  const stores = new Map<string, { store: string; items: WishItem[] }>();
  for (const item of items) {
    const key = item.store.toLowerCase();
    const group = stores.get(key) ?? { store: item.store, items: [] };
    group.items.push(item);
    stores.set(key, group);
  }
  return [...stores.values()]
    .map((g) => ({ ...g, items: g.items.sort((a, b) => RANK[a.priority] - RANK[b.priority] || b.addedAt.localeCompare(a.addedAt)), ...sumByCurrency(g.items.map(itemMoney)) }))
    .sort((a, b) => a.store.localeCompare(b.store));
}

export const vaultCurrency = (currency: string | null): Currency | null => (currency === "CAD" || currency === "USD" ? currency : null);

export interface BudgetFit {
  name: string;
  left: number;
  fits: boolean;
}

export function budgetFit(item: WishItem, budgets: { id: string; name: string; budget: number; spent: number }[], cadPerUsd: number): BudgetFit | null {
  const last = lastPoint(item);
  const currency = vaultCurrency(last?.currency ?? null);
  const budget = budgets.find((b) => b.id === item.categoryId);
  if (!last || !currency || !budget) return null;
  const left = round2(budget.budget - budget.spent);
  return { name: budget.name, left, fits: convert(last.price, currency, "CAD", cadPerUsd) <= left };
}
