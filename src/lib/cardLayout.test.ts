import { beforeEach, describe, expect, it } from "vitest";
import { arrange, cardLayouts, GAP_PX, ROW_PX, rowPx, layoutKey, migrateHome, moveCard, narrow, overlaps, pack, readingOrder, readLayout, resizeCard, settle, type CardRect, type Placed } from "./cardLayout";

const at = (x: number, y: number, w = 1, h = 1): CardRect => ({ x, y, w, h });
const specs = (...ids: string[]) => ids.map((id) => ({ id, defaultSize: { w: 1, h: 1 } }));

const clash = (cards: Placed) => {
  const list = Object.values(cards);
  return list.some((a, i) => list.some((b, j) => i < j && overlaps(a, b)));
};

beforeEach(() => {
  localStorage.clear();
  cardLayouts._reset();
});

describe("collisions", () => {
  it("pushes the card it lands on down, and the ones below that", () => {
    const next = moveCard({ a: at(0, 0), b: at(1, 0), c: at(1, 1) }, "a", 1, 0);
    expect(next).toEqual({ a: at(1, 0), b: at(1, 1), c: at(1, 2) });
  });

  it("keeps the gap a card leaves behind", () => {
    const next = moveCard({ a: at(0, 0), b: at(0, 1) }, "a", 2, 3);
    expect(next).toEqual({ a: at(2, 3), b: at(0, 1) });
  });

  it("leaves at most one empty row under the lowest other card", () => {
    expect(moveCard({ a: at(0, 0), b: at(0, 1) }, "a", 0, 40).a).toEqual(at(0, 3));
    expect(moveCard({ a: at(0, 9), b: at(0, 1) }, "a", 1, 40).a).toEqual(at(1, 9));
  });

  it("keeps a move inside the grid", () => {
    expect(moveCard({ a: at(0, 0, 2) }, "a", 5, -3).a).toEqual(at(1, 0, 2));
  });

  it("grows over neighbours by pushing them down", () => {
    const next = resizeCard({ a: at(0, 0), b: at(1, 0), c: at(0, 1) }, "a", "se", 1, 1);
    expect(next.a).toEqual(at(0, 0, 2, 2));
    expect(next.b).toEqual(at(1, 2));
    expect(next.c).toEqual(at(0, 2));
  });

  it("resizes from the left and top edges without moving the far edge", () => {
    expect(resizeCard({ a: at(1, 1) }, "a", "nw", -1, -1).a).toEqual(at(0, 0, 2, 2));
    expect(resizeCard({ a: at(1, 1, 2, 2) }, "a", "nw", 9, 9, { w: 1, h: 2 }).a).toEqual(at(2, 1, 1, 2));
  });

  it("stops at the minimum size and the grid's edge", () => {
    expect(resizeCard({ a: at(1, 0, 2, 2) }, "a", "se", -9, -9, { w: 2, h: 1 }).a).toEqual(at(1, 0, 2, 1));
    expect(resizeCard({ a: at(1, 0) }, "a", "e", 9, 0).a).toEqual(at(1, 0, 2, 1));
  });

  it("never leaves an overlap", () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    let cards = pack(Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, w: 1 + random(3), h: 1 + random(3) })), 3);
    for (let i = 0; i < 200; i++) {
      const id = `c${random(12)}`;
      cards = random(2) ? moveCard(cards, id, random(3), random(12)) : resizeCard(cards, id, "se", random(3) - 1, random(3) - 1);
      expect(clash(cards)).toBe(false);
    }
  });

  it("separates cards saved on top of each other", () => {
    expect(clash(settle({ a: at(0, 0, 3, 2), b: at(0, 0), c: at(2, 1) }))).toBe(false);
  });
});

describe("narrow windows", () => {
  const wide = { a: at(0, 0, 3), b: at(2, 1), c: at(0, 4, 2, 2) };

  it("packs into fewer columns in reading order", () => {
    expect(narrow(wide, 2)).toEqual({ a: at(0, 0, 2), b: at(0, 1), c: at(0, 2, 2, 2) });
    expect(readingOrder(narrow(wide, 1))).toEqual(["a", "b", "c"]);
    expect(Object.values(narrow(wide, 1)).every((c) => c.w === 1)).toBe(true);
  });

  it("leaves the wide layout alone", () => {
    const before = structuredClone(wide);
    narrow(wide, 1);
    expect(wide).toEqual(before);
    expect(narrow(wide, 3)).toBe(wide);
  });
});

describe("arrange", () => {
  it("adds new cards below the saved ones and skips hidden and unknown cards", () => {
    const placed = arrange({ cards: { a: at(1, 0), old: at(0, 0), h: at(2, 0) }, hidden: ["h"], settings: {} }, specs("a", "h", "new"));
    expect(placed).toEqual({ a: at(1, 0), new: at(0, 1) });
  });

  it("puts a card marked first above a saved layout", () => {
    const layout = { cards: { a: at(0, 0, 3), b: at(0, 1) }, hidden: [], settings: {} };
    expect(arrange(layout, [{ id: "new", defaultSize: { w: 3, h: 1 }, first: true }, ...specs("a", "b")])).toEqual({ new: at(0, 0, 3), a: at(0, 1, 3), b: at(0, 2) });
  });

  it("closes rows only an absent card held, and gives them back with it", () => {
    const layout = { cards: { a: at(0, 0, 3), gone: at(0, 1, 3), b: at(0, 2) }, hidden: [], settings: {} };
    expect(arrange(layout, specs("a", "b"))).toEqual({ a: at(0, 0, 3), b: at(0, 1) });
    expect(arrange(layout, specs("a", "gone", "b"))).toEqual(layout.cards);
  });

  it("raises a card to its minimum size", () => {
    const placed = arrange({ cards: { a: at(2, 0) }, hidden: [], settings: {} }, [{ id: "a", defaultSize: { w: 2, h: 2 }, minSize: { w: 2, h: 2 } }]);
    expect(placed.a).toEqual(at(1, 0, 2, 2));
  });
});

describe("the home layout from before", () => {
  const old = { order: ["b", "a", "terminal", "c", "d"], hidden: ["d", "terminal"], sizes: { a: 3, b: 2, c: 9 } };

  it("keeps the order, widths and hidden cards", () => {
    const layout = migrateHome(old);
    expect(layout.hidden).toEqual(["d"]);
    expect(arrange(layout, specs("a", "b", "c", "d"))).toEqual({ b: at(0, 0, 2), a: at(0, 1, 3), c: at(0, 2) });
  });

  it("leaves no hole for a card that is off or unknown, and gives it its width once it is back", () => {
    const layout = migrateHome({ order: ["gone", "off", "a", "b"], sizes: { gone: 3, off: 2, a: 2 } });
    const placed = arrange(layout, specs("a", "b"));
    expect(placed).toEqual({ a: at(0, 0, 2), b: at(2, 0) });
    cardLayouts.set("test", layout);
    cardLayouts.place("test", placed);
    cardLayouts._reset();
    expect(arrange(cardLayouts.get("test"), specs("a", "b", "off")).off).toEqual(at(0, 1, 2));
  });

  it("shows a hidden card again in its old width", () => {
    const layout = migrateHome({ order: ["mail", "a"], hidden: ["mail"], sizes: { mail: 3 } });
    cardLayouts.set("test", layout);
    cardLayouts.show("test", "mail", arrange(layout, specs("mail", "a")));
    expect(arrange(cardLayouts.get("test"), specs("mail", "a"))).toEqual({ a: at(0, 0), mail: at(0, 1, 3) });
  });

  it("is read once, then the new layout wins", () => {
    localStorage.setItem("luna-home-layout", JSON.stringify(old));
    expect(cardLayouts.get("home").waiting?.map((c) => c.id)).toEqual(["b", "a", "c", "d"]);
    cardLayouts.reset("home", ["a", "b", "c", "d", ...cardLayouts.get("home").hidden]);
    cardLayouts._reset();
    expect(cardLayouts.get("home")).toEqual({ cards: {}, hidden: [], settings: {} });
  });

  it("does not reach other pages", () => {
    localStorage.setItem("luna-home-layout", JSON.stringify(old));
    expect(cardLayouts.get("orbit").cards).toEqual({});
  });
});

describe("saved data", () => {
  const empty = { cards: {}, hidden: [], settings: {} };

  it.each(["not json", "null", "[]", "7", '"x"'])("falls back to the default for %s", (raw) => {
    localStorage.setItem(layoutKey("home"), raw);
    expect(cardLayouts.get("home")).toEqual(empty);
  });

  it("drops broken waiting cards", () => {
    expect(readLayout({ waiting: [null, { id: "a", w: 9, h: 1 }, { id: "b", w: 2, h: 1, x: 1 }] }).waiting).toEqual([{ id: "b", w: 2, h: 1 }]);
    expect(readLayout({ waiting: "no" })).toEqual({ cards: {}, hidden: [], settings: {} });
  });

  it("drops only the broken parts", () => {
    const raw = {
      cards: { ok: at(0, 0), far: at(3, 0), wide: at(1, 0, 3), half: { x: 0.5, y: 0, w: 1, h: 1 }, none: null, text: at("0" as never, 0) },
      hidden: ["ok", 3, "ok"],
      settings: { ok: { items: 3, bad: { deep: true }, title: "Mine" }, none: "x" },
    };
    expect(readLayout(raw)).toEqual({ cards: { ok: at(0, 0) }, hidden: ["ok"], settings: { ok: { items: 3, title: "Mine" } } });
  });

  it("saves changes and keeps card settings through a reset", () => {
    cardLayouts.place("orbit", { a: at(2, 3) });
    cardLayouts.setValues("orbit", "a", { title: "Mine" });
    cardLayouts._reset();
    expect(cardLayouts.get("orbit").cards.a).toEqual(at(2, 3));
    cardLayouts.place("orbit", { other: at(0, 9) });
    cardLayouts.reset("orbit", ["a"]);
    expect(cardLayouts.get("orbit")).toEqual({ ...empty, cards: { other: at(0, 9) }, settings: { a: { title: "Mine" } } });
  });

  it("keeps a card that starts hidden away until it is shown, below the others", () => {
    const list = [...specs("a"), { id: "extra", defaultSize: { w: 2, h: 2 }, startHidden: true }];
    expect(Object.keys(arrange(cardLayouts.get("orbit"), list))).toEqual(["a"]);
    cardLayouts.show("orbit", "extra", arrange(cardLayouts.get("orbit"), list), { w: 2, h: 2 });
    expect(arrange(cardLayouts.get("orbit"), list).extra).toEqual(at(0, 1, 2, 2));
    cardLayouts.hide("orbit", "extra", arrange(cardLayouts.get("orbit"), list));
    expect(Object.keys(arrange(cardLayouts.get("orbit"), list))).toEqual(["a"]);
    cardLayouts.reset("orbit", ["a", "extra"]);
    expect(Object.keys(arrange(cardLayouts.get("orbit"), list))).toEqual(["a"]);
  });

  it("puts a card shown again below what took its place", () => {
    cardLayouts.set("orbit", { cards: { a: at(0, 0), b: at(0, 0) }, hidden: ["b"], settings: {} });
    cardLayouts.show("orbit", "b", { a: at(0, 0) });
    expect(cardLayouts.get("orbit").cards.b).toEqual(at(0, 1));
  });
});

describe("rowPx", () => {
  it("keeps today's height at normal size and leaves room for everything inside when it grows", () => {
    expect(rowPx(1)).toBe(ROW_PX);
    for (const scale of [1.05, 1.2, 1.25])
      for (const h of [1, 2, 3, 4]) expect(h * (rowPx(scale) + GAP_PX) - GAP_PX).toBeGreaterThanOrEqual((h * (ROW_PX + GAP_PX) - GAP_PX) * scale);
  });
});
