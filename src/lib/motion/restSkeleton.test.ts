import { afterEach, describe, expect, it, vi } from "vitest";
import { markRestSkeleton } from "./restSkeleton";

const box = (top: number, width: number, height: number) =>
  ({ top, bottom: top + height, left: 0, right: width, width, height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;

function page(html: string, boxes: Record<string, DOMRect>) {
  document.body.innerHTML = `<div id="root">${html}</div>`;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return boxes[this.id] ?? box(0, 300, 100);
  });
  return document.getElementById("root")!;
}

const kinds = () => Object.fromEntries([...document.querySelectorAll("[data-rest]")].map((el) => [el.id, el.getAttribute("data-rest")]));

describe("markRestSkeleton", () => {
  afterEach(() => vi.restoreAllMocks());

  it("marks cards and the lines of text inside them, and nothing else", () => {
    const root = page(
      `<div id="grid"><div id="card" style="border:1px solid red;border-radius:12px"><p id="line">Six open tasks</p><p id="empty"> </p></div></div>
       <div id="plain"><span id="tiny">x</span></div>`,
      { tiny: box(0, 8, 12) },
    );
    markRestSkeleton(root);
    expect(kinds()).toEqual({ card: "card", line: "line" });
  });

  it("skips what is off screen and forgets the last marks", () => {
    const root = page(`<p id="near">Near</p><div id="far"><p id="deep">Far</p></div>`, { far: box(5000, 300, 100) });
    document.getElementById("deep")!.setAttribute("data-rest", "line");
    markRestSkeleton(root);
    expect(kinds()).toEqual({ near: "line" });
  });

  it("does not count a see-through box as a card", () => {
    const root = page(`<div id="box" style="border-radius:12px;background-color:rgba(0, 0, 0, 0)"></div>`, {});
    markRestSkeleton(root);
    expect(kinds()).toEqual({});
  });
});
