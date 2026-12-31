import { describe, expect, it } from "vitest";
import { addPoint, applyRead, budgetFit, byStore, failRead, lastPoint, newItem, nextDue, parseWishlist, price, priceStats, relink, safeLink, sumByCurrency, typePrice, wishlistAlerts, type PricePoint, type ProductDetails, type WishItem } from "./model";

const day = (n: number) => new Date(2026, 11, n, 12);
const point = (n: number, value: number, over: Partial<PricePoint> = {}): PricePoint => ({ at: day(n).toISOString(), price: value, listPrice: null, currency: "CAD", ...over });
const item = (over: Partial<WishItem> = {}) => newItem("https://shop.example/lamp", day(1), { name: "Lamp", ...over });
const read = (over: Partial<ProductDetails> = {}): ProductDetails => ({ url: "https://shop.example/lamp", name: "Lamp", image: null, store: "Shop", currency: "CAD", price: 10, listPrice: null, availability: "in", ...over });

describe("price history", () => {
  it("gives lowest, highest, current and biggest discount with the first day", () => {
    const points = [point(1, 80, { listPrice: 100 }), point(2, 50, { listPrice: 100 }), point(3, 90, { listPrice: 100 })];
    expect(priceStats({ points })).toMatchObject({ lowest: 50, highest: 90, discount: 10, bestDiscount: 50, since: day(1).toISOString(), current: { price: 90 } });
    expect(priceStats({ points: [] })).toBeNull();
  });

  it("never compares prices of two currencies", () => {
    expect(priceStats({ points: [point(1, 5, { currency: "USD" }), point(2, 80), point(3, 70)] })).toMatchObject({ lowest: 70, highest: 80, since: day(2).toISOString() });
  });

  it("ignores a list price below the price and keeps one point while nothing changes", () => {
    expect(priceStats({ points: [point(1, 80, { listPrice: 60 })] })).toMatchObject({ discount: 0, bestDiscount: 0 });
    const points = [point(1, 80)];
    expect(addPoint(points, point(2, 80))).toBe(points);
  });

  it("replaces a price typed twice on one day, so a slip is not the lowest price", () => {
    expect(typePrice([point(1, 80), point(2, 8)], point(2, 88)).map((p) => p.price)).toEqual([80, 88]);
    expect(typePrice([point(1, 80)], point(2, 88))).toHaveLength(2);
  });
});

describe("readings", () => {
  it("records a price and keeps what the user typed", () => {
    const next = applyRead(item({ name: "My lamp", typed: ["name"] }), read({ name: "Lamp 3000", store: "Shop", image: "https://cdn.example/a.jpg", url: "https://shop.example/lamp?v=1" }), day(2));
    expect(next).toMatchObject({ name: "My lamp", store: "Shop", image: "https://cdn.example/a.jpg", url: "https://shop.example/lamp?v=1", error: null, checkedAt: day(2).toISOString() });
    expect(next.points).toHaveLength(1);
  });

  it("records nothing for a failed read, a page without a price or one without a currency", () => {
    const before = item({ points: [point(1, 80)], checkedAt: day(1).toISOString() });
    for (const after of [failRead(before, "blocked", day(2)), applyRead(before, read({ price: null, name: "Store home", url: "https://shop.example/" }), day(2))]) {
      expect(after).toMatchObject({ points: before.points, checkedAt: before.checkedAt, triedAt: day(2).toISOString(), name: "Lamp", url: before.url });
      expect(after.error).toBeTruthy();
    }
    expect(applyRead(item(), read({ currency: null }), day(2))).toMatchObject({ points: [], error: expect.stringContaining("currency") });
    expect(applyRead(before, read({ currency: null, price: 70 }), day(2)).points).toBe(before.points);
  });

  it("refuses the price of another page the link leads to later", () => {
    const before = item({ url: "https://shop.example/lamp?variant=2", points: [point(1, 80)], checkedAt: day(1).toISOString() });
    for (const url of ["https://shop.example/lamps", "https://shop.example/lamp", "https://shop.example/lamp?variant=3", "https://other.example/lamp?variant=2"]) {
      const after = applyRead(before, read({ url, name: "Other", availability: "out" }), day(2));
      expect(after).toMatchObject({ name: "Lamp", url: before.url, points: before.points, checkedAt: before.checkedAt, availability: null, error: expect.stringContaining("another page") });
      expect(wishlistAlerts([after], day(2))).toEqual([]);
    }
    expect(lastPoint(applyRead(before, read({ url: "http://www.shop.example/lamp/?a=1&variant=2" }), day(2)))?.price).toBe(10);
  });

  it("follows a link that always redirects once a price was typed, but not to a third page", () => {
    const long = "https://shop.example/lamp/desk";
    const first = applyRead(item(), read({ url: long, price: null }), day(1));
    expect(first).toMatchObject({ url: "https://shop.example/lamp", points: [], checkedAt: null });
    const [typed] = parseWishlist(JSON.stringify({ items: [{ ...first, points: [point(1, 50)] }] })).items;
    expect(applyRead(typed, read({ url: "https://shop.example/lamps", price: 5 }), day(2)).points).toHaveLength(1);
    const next = applyRead(typed, read({ url: long, price: 45 }), day(2));
    expect(next).toMatchObject({ url: long, error: null });
    expect(next.points.map((p) => p.price)).toEqual([50, 45]);
    expect(applyRead(next, read({ url: "https://shop.example/lamp", price: 5 }), day(3)).points).toHaveLength(2);
  });

  it("keeps what was typed or imported when the first page is not the same product", () => {
    const at = "https://shop.example/lamps";
    for (const over of [{ points: [point(1, 50)] }, { typed: ["name" as const] }, { landed: at, typed: ["name" as const], points: [point(1, 50)] }]) {
      const before = item(over);
      const after = applyRead(before, read({ url: at, name: "Other", price: 5 }), day(2));
      expect(after).toEqual({ ...before, moved: at, triedAt: day(2).toISOString(), error: expect.stringContaining("another page") });
      expect(wishlistAlerts([after], day(2))).toEqual([]);
      expect(parseWishlist(JSON.stringify({ items: [after] })).items[0].moved).toBe(at);
      expect(applyRead(relink(after, after.moved), read({ url: at, price: 5 }), day(3))).toMatchObject({ url: at, moved: null, error: null });
    }
    expect(applyRead(item(), read({ url: at, name: "Lamp 2" }), day(2))).toMatchObject({ url: at, name: "Lamp 2", error: null, points: [{ price: 10 }] });
  });

  it("updates a typed price from the same product under a cleaner address", () => {
    const before = item({ url: "https://www.amazon.ca/Some-Name/dp/B0ABCDEF12/ref=sr_1_1?tag=abc", points: [point(1, 50)] });
    const after = applyRead(before, read({ url: "https://www.amazon.ca/dp/B0ABCDEF12", price: 45 }), day(2));
    expect(after).toMatchObject({ url: "https://www.amazon.ca/dp/B0ABCDEF12", error: null });
    expect(after.points.map((p) => p.price)).toEqual([50, 45]);
  });
});

describe("alerts", () => {
  const seen = (points: PricePoint[], over: Partial<WishItem> = {}) => item({ points, checkedAt: points[points.length - 1].at, ...over });
  const titles = (i: WishItem, now = day(3)) => wishlistAlerts([i], now).map((a) => a.title);

  it("tells of a new low and of a reached target once", () => {
    expect(titles(seen([point(1, 80), point(3, 70)]))).toEqual(["New low price: Lamp"]);
    expect(titles(seen([point(1, 80), point(3, 70)], { target: 75 }))).toEqual(["Target price reached: Lamp"]);
    expect(titles(seen([point(1, 60), point(2, 80), point(3, 70)], { target: 75 }))).toEqual(["Target price reached: Lamp"]);
  });

  it("stays quiet for a first price, a rise, an old change, a typed price, another currency and a bought item", () => {
    expect(titles(seen([point(3, 70)], { target: 75 }))).toEqual([]);
    expect(titles(seen([point(1, 70), point(3, 80)]))).toEqual([]);
    expect(titles(seen([point(1, 80), point(2, 70)]), day(5))).toEqual([]);
    expect(titles(item({ points: [point(1, 80), point(3, 70)], checkedAt: point(1, 80).at }))).toEqual([]);
    expect(titles(seen([point(1, 80), point(3, 60, { currency: "USD" })]))).toEqual([]);
    expect(titles(seen([point(1, 80), point(3, 70)], { boughtAt: day(3).toISOString() }))).toEqual([]);
  });
});

it("checks the longest waiting item once a day, a failed one sooner, and never a bought or linkless one", () => {
  const at = (hours: number) => new Date(day(3).getTime() - hours * 3_600_000).toISOString();
  const now = day(3).getTime();
  expect(nextDue([item({ id: "a", triedAt: at(25) }), item({ id: "b", triedAt: at(30) })], now)?.id).toBe("b");
  expect(nextDue([item({ id: "a", triedAt: at(23) })], now)).toBeNull();
  expect(nextDue([item({ id: "a", triedAt: at(7), error: "blocked" })], now)?.id).toBe("a");
  expect(nextDue([item({ url: null }), item({ boughtAt: at(1) })], now)).toBeNull();
});

it("groups by store and keeps each currency's total apart", () => {
  const groups = byStore([item({ store: "Shop", points: [point(1, 10.1)] }), item({ store: "shop", points: [point(1, 5, { currency: "USD" })], priority: "high" }), item({ store: "Shop", points: [point(1, 20.2)] }), item({ store: "Other" })]);
  expect(groups.map((g) => [g.store, g.items.length, g.unpriced])).toEqual([["Other", 1, 1], ["Shop", 3, 0]]);
  expect(groups[1].totals).toEqual(expect.arrayContaining([{ currency: "CAD", total: 30.3 }, { currency: "USD", total: 5 }]));
  expect(groups[1].items[0].priority).toBe("high");
  expect(sumByCurrency([{ price: 2.5, currency: "EUR", quantity: 3 }])).toEqual({ totals: [{ currency: "EUR", total: 7.5 }], unpriced: 0 });
});

it("tells dollars apart", () => {
  expect(price(5, "USD")).not.toBe(price(5, "CAD"));
});

it("compares with the budget of the item's category, in CAD", () => {
  const budgets = [{ id: "fun", name: "Fun", budget: 100, spent: 40 }];
  const usd = (value: number, categoryId = "fun") => item({ categoryId, points: [point(1, value, { currency: "USD" })] });
  expect(budgetFit(usd(40), budgets, 1.4)).toEqual({ name: "Fun", left: 60, fits: true });
  expect(budgetFit(usd(50), budgets, 1.4)?.fits).toBe(false);
  expect(budgetFit(usd(5, "food"), budgets, 1.4)).toBeNull();
  expect(budgetFit(item({ categoryId: "fun", points: [point(1, 5, { currency: "EUR" })] }), budgets, 1.4)).toBeNull();
});

it("accepts web links only", () => {
  expect(safeLink(" shop.example/a ")).toBe("https://shop.example/a");
  for (const bad of ["", "hello", "javascript:alert(1)", "file:///c:/a", "https://me:pw@shop.example/", 5]) expect(safeLink(bad)).toBeNull();
});

it("reads saved data back, dropping what is broken", () => {
  const good = item({ points: [point(1, 80)] });
  const raw = JSON.stringify({ items: [good, good, { id: "x", url: "javascript:alert(1)", points: [{ price: -1 }], priority: "?" }, 7], carts: [{ id: "a", url: "https://a.example/cart", at: day(1).toISOString(), lines: [{ name: "Mug", quantity: 0 }, {}] }] });
  const { items, carts } = parseWishlist(raw);
  expect(items[0]).toEqual(good);
  expect(items[1]).toMatchObject({ id: "x", url: null, points: [], priority: "normal" });
  expect(items).toHaveLength(2);
  expect(carts[0].lines).toEqual([{ name: "Mug", url: null, image: null, price: null, currency: null, quantity: 1 }]);
  expect(() => parseWishlist("{")).toThrow();
});
