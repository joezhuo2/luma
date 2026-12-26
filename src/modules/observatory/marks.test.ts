import { beforeEach, describe, expect, it } from "vitest";
import { anchorPdfMarks, anchorQuote, dragRect, edgeCursor, edgesAt, loadMarks, mergeMarks, parseMarkBlocks, regionMarks, saveMarks, splitMarks, turnRect, type Capture, type Mark } from "./marks";

const page = {
  width: 600,
  height: 800,
  items: [
    { str: "The  Limit", x: 60, y: 80, w: 120, h: 12 },
    { str: "of a function", x: 60, y: 96, w: 150, h: 12 },
    { str: "is L", x: 300, y: 400, w: 30, h: 12 },
  ],
};

beforeEach(() => localStorage.clear());

describe("splitMarks", () => {
  it("removes the fenced block and returns its JSON", () => {
    const out = splitMarks('Here you go.\n\n```marks\n[{"a":1}]\n```');
    expect(out.text).toBe("Here you go.");
    expect(out.blocks).toEqual(['\n[{"a":1}]\n']);
  });

  it("hides an unfinished block and its partial opener while streaming", () => {
    expect(splitMarks('Text\n```marks\n[{"pa', true)).toEqual({ text: "Text", blocks: [] });
    expect(splitMarks("Text\n```ma", true).text).toBe("Text");
    expect(splitMarks("Text\n``", true).text).toBe("Text");
    expect(splitMarks("Text `code`", false).text).toBe("Text `code`");
  });

  it("keeps other code fences and text after the block", () => {
    expect(splitMarks("```js\nx\n```\n```marks\n[]\n```\nBye").text).toBe("```js\nx\n```\n\nBye");
  });
});

describe("parseMarkBlocks", () => {
  it("ignores invalid JSON, accepts an object with marks, and caps the count", () => {
    expect(parseMarkBlocks(["nope", "{}", "5"])).toEqual([]);
    expect(parseMarkBlocks(['{"marks":[1,2]}'])).toEqual([1, 2]);
    expect(parseMarkBlocks([JSON.stringify(Array.from({ length: 40 }, (_, i) => i))])).toHaveLength(12);
  });
});

describe("anchorQuote", () => {
  it("finds a quote ignoring case and whitespace and returns a normalised rect", () => {
    const r = anchorQuote(page, "limit OF a   function")!;
    expect(r.x).toBeCloseTo(60 / 600);
    expect(r.y).toBeCloseTo(80 / 800);
    expect(r.w).toBeCloseTo(150 / 600);
    expect(r.h).toBeCloseTo(28 / 800);
  });

  it("returns null when the quote is absent or empty", () => {
    expect(anchorQuote(page, "derivative")).toBeNull();
    expect(anchorQuote(page, "  ")).toBeNull();
    expect(anchorQuote({ ...page, width: 0 }, "limit")).toBeNull();
  });
});

describe("anchorPdfMarks", () => {
  it("validates, clamps and drops what cannot be anchored", async () => {
    const long = "n".repeat(500);
    const marks = await anchorPdfMarks(
      [
        { page: 1, quote: "is L", note: ` ${long} `, shape: "circle" },
        { page: 1, quote: "is L", note: "bad shape", shape: "star" },
        { page: 1, quote: "missing", note: "x", shape: "box" },
        { page: 9, quote: "is L", note: "no such page", shape: "box" },
        { page: 1.5, quote: "is L", note: "x" },
        { page: 1, quote: "is L", note: "", shape: "box" },
        { page: 1, quote: 7, note: "x" },
        "junk",
        null,
      ],
      async (n) => (n === 1 ? page : null),
    );
    expect(marks).toHaveLength(2);
    expect(marks[0]!.note).toHaveLength(200);
    expect(marks[0]!.shape).toBe("circle");
    expect(marks[1]).toMatchObject({ shape: "highlight", note: "bad shape", page: 1 });
    expect(marks.every((m) => m.x >= 0 && m.x + m.w <= 1 && m.y + m.h <= 1)).toBe(true);
  });
});

describe("regionMarks", () => {
  const cap: Capture = { page: 3, x: 0.2, y: 0.4, w: 0.5, h: 0.2 };

  it("maps image fractions back onto the page through the drawn box", () => {
    const [m] = regionMarks([{ x: 0.5, y: 0.5, w: 0.2, h: 0.4, note: "here", shape: "box" }], cap);
    expect(m).toMatchObject({ page: 3, note: "here", shape: "box" });
    expect(m!.x).toBeCloseTo(0.45);
    expect(m!.y).toBeCloseTo(0.5);
    expect(m!.w).toBeCloseTo(0.1);
    expect(m!.h).toBeCloseTo(0.08);
  });

  it("clamps numbers, keeps pins as points, and drops junk or off-page marks", () => {
    const out = regionMarks(
      [
        { x: 0.9, y: 0.9, w: 5, h: 5, note: "big", shape: "highlight" },
        { x: 0.1, y: 0.1, note: "pin", shape: "pin" },
        { x: "a", y: 0, w: 1, h: 1, note: "nan", shape: "box" },
        { x: 0.1, y: 0.1, w: 0.1, h: 0.1, note: "", shape: "box" },
        { x: 0.1, y: 0.1, w: 0, h: 0.1, note: "flat", shape: "box" },
      ],
      cap,
    );
    expect(out.map((m) => m.note)).toEqual(["big", "pin"]);
    expect(out[0]!.x + out[0]!.w).toBeLessThanOrEqual(1);
    expect(out[1]).toMatchObject({ w: 0, h: 0 });
    expect(regionMarks([{ x: 1, y: 1, w: 0.5, h: 0.5, note: "off", shape: "box" }], { page: 1, x: 0.9, y: 0.9, w: 0.5, h: 0.5 })).toEqual([]);
  });
});

describe("mark storage", () => {
  const m = (id: string): Mark => ({ id, page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.1, note: "n", shape: "box" });

  it("saves per resource, reloads, and drops corrupt entries", () => {
    saveMarks("a.pdf", [m("1"), m("2")]);
    saveMarks("b.pdf", [m("3")]);
    expect(loadMarks("a.pdf").map((x) => x.id)).toEqual(["1", "2"]);
    saveMarks("a.pdf", []);
    expect(loadMarks("a.pdf")).toEqual([]);
    expect(loadMarks("b.pdf")).toHaveLength(1);
    localStorage.setItem("luna-observatory-marks", JSON.stringify({ c: [m("4"), { id: "x" }, { ...m("5"), shape: "zig", w: 9 }] }));
    expect(loadMarks("c.pdf")).toEqual([]);
    expect(loadMarks("c")).toHaveLength(2);
    expect(loadMarks("c")[1]).toMatchObject({ shape: "highlight", w: 0.9 });
    localStorage.setItem("luna-observatory-marks", "not json");
    expect(loadMarks("c")).toEqual([]);
  });

  it("keeps the newest 200 marks", () => {
    const many = mergeMarks(Array.from({ length: 199 }, (_, i) => m(`o${i}`)), [m("a"), m("b"), m("c")]);
    expect(many).toHaveLength(200);
    expect(many[199]!.id).toBe("c");
    expect(many[0]!.id).toBe("o2");
  });
});

describe("dragging a mark", () => {
  const from = { x: 0.2, y: 0.2, w: 0.4, h: 0.2 };
  const near = (r: object, want: Record<string, number>) => Object.entries(want).forEach(([k, v]) => expect((r as Record<string, number>)[k]).toBeCloseTo(v, 6));

  it("moves it and keeps it on the page", () => {
    near(dragRect(from, {}, 0.1, -0.1), { x: 0.3, y: 0.1, w: 0.4, h: 0.2 });
    near(dragRect(from, {}, 5, -5), { x: 0.6, y: 0, w: 0.4, h: 0.2 });
  });

  it("resizes from the grabbed edge without turning inside out", () => {
    near(dragRect(from, { r: true, b: true }, 0.1, 0.1), { x: 0.2, y: 0.2, w: 0.5, h: 0.3 });
    near(dragRect(from, { l: true }, 5, 0), { x: 0.59, y: 0.2, w: 0.01, h: 0.2 });
    near(dragRect(from, { t: true }, 0, -5), { x: 0.2, y: 0, w: 0.4, h: 0.4 });
    near(dragRect(from, { r: true }, 5, 0), { x: 0.2, w: 0.8 });
  });

  it("finds edges near the border and leaves room to move a thin mark", () => {
    const box = { left: 0, top: 0, width: 100, height: 8 };
    expect(edgeCursor(edgesAt(box, 50, 4))).toBe("move");
    expect(edgeCursor(edgesAt(box, 99, 4))).toBe("ew-resize");
    expect(edgeCursor(edgesAt(box, 1, 1))).toBe("nwse-resize");
  });
});

describe("turnRect", () => {
  it("turns a rect a quarter left and back", () => {
    const r = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
    const left = turnRect(r, 1);
    expect(left.x).toBeCloseTo(0.2);
    expect(left.y).toBeCloseTo(0.6);
    expect([left.w, left.h]).toEqual([0.4, 0.3]);
    const back = turnRect(left, -1);
    expect(back.x).toBeCloseTo(r.x);
    expect(back.y).toBeCloseTo(r.y);
    expect(turnRect(r, 4)).toEqual(r);
  });
});
