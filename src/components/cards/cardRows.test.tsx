import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CardLine, CardSections } from "./CardFrame";
import { BARS_PX, LINE_PX, NUMBER_PX, bodyPx, fitRows, listRoom } from "./cardRows";

describe("fitRows", () => {
  it("shows everything that fits, and no more line", () => {
    expect(fitRows(4, 96)).toEqual({ shown: 4, more: 0 });
    expect(fitRows(0, 96)).toEqual({ shown: 0, more: 0 });
  });

  it("gives up one line to say how many are left", () => {
    expect(fitRows(5, 96)).toEqual({ shown: 3, more: 2 });
    expect(fitRows(5, 119)).toEqual({ shown: 3, more: 2 });
    expect(fitRows(5, 120)).toEqual({ shown: 5, more: 0 });
  });

  it("puts the count beside the only row that fits, and shows nothing when no row fits", () => {
    expect(fitRows(5, 24)).toEqual({ shown: 1, more: 4, inline: true });
    expect(fitRows(5, 24, { more: false })).toEqual({ shown: 1, more: 0 });
    expect(fitRows(1, 24)).toEqual({ shown: 1, more: 0 });
    expect(fitRows(5, 23)).toEqual({ shown: 0, more: 0 });
    expect(fitRows(5, -40)).toEqual({ shown: 0, more: 0 });
  });

  it("keeps to the card's own maximum", () => {
    expect(fitRows(9, 480, { max: 3 })).toEqual({ shown: 3, more: 6 });
    expect(fitRows(3, 480, { max: 3 })).toEqual({ shown: 3, more: 0 });
  });

  it("counts taller rows, and can leave the rest unsaid", () => {
    expect(fitRows(5, 106, { rowPx: 40 })).toEqual({ shown: 2, more: 3 });
    expect(fitRows(12, 58, { more: false })).toEqual({ shown: 2, more: 0 });
  });

  it("never needs more height than it has", () => {
    for (let room = 0; room <= 700; room += 7)
      for (const rowPx of [LINE_PX, 40])
        for (let total = 0; total <= 30; total++) {
          const { shown, more, inline } = fitRows(total, room, { rowPx });
          expect(shown * rowPx + (more && !inline ? LINE_PX : 0)).toBeLessThanOrEqual(room);
        }
  });
});

describe("listRoom", () => {
  it("leaves four lines under a number at 1x1, and more with height", () => {
    expect(bodyPx(1)).toBe(150);
    expect(Math.floor(listRoom(1, 1, NUMBER_PX, 0) / LINE_PX)).toBe(4);
    expect(Math.floor(listRoom(1, 2, NUMBER_PX, 0) / LINE_PX)).toBe(15);
  });

  it("puts the list beside the number on a wide, short card", () => {
    expect(listRoom(2, 1, NUMBER_PX, 0)).toBe(150);
    expect(listRoom(3, 1, NUMBER_PX, BARS_PX)).toBe(150);
  });

  it("keeps room for the chart only when it is stacked", () => {
    expect(listRoom(1, 3, NUMBER_PX, BARS_PX)).toBe(bodyPx(3) - 180);
    expect(listRoom(2, 2, NUMBER_PX, BARS_PX)).toBe(bodyPx(2) - 44);
  });
});

describe("CardSections", () => {
  const items = Array.from({ length: 12 }, (_, i) => `Row ${i + 1}`);
  const view = (w: number, h: number, props = {}) =>
    render(<CardSections w={w} h={h} top={<p>12</p>} items={items} row={(item) => <CardLine key={item}>{item}</CardLine>} {...props} />);

  it("fills a 1x1 card with rows and says how many are left", () => {
    view(1, 1);
    expect(screen.getAllByText(/^Row/)).toHaveLength(3);
    expect(screen.getByText("+9 more")).toBeInTheDocument();
  });

  it("shows every row once the card is tall enough", () => {
    view(1, 2);
    expect(screen.getAllByText(/^Row/)).toHaveLength(12);
    expect(screen.queryByText(/more$/)).toBeNull();
  });

  it("still says how many are left when only one row fits", () => {
    view(1, 1, { topPx: 108 });
    expect(screen.getAllByText(/^Row/)).toHaveLength(1);
    expect(screen.getByText("+11 more")).toBeInTheDocument();
  });

  it("counts rows the page did not load", () => {
    view(1, 2, { total: 40 });
    expect(screen.getAllByText(/^Row/)).toHaveLength(12);
    expect(screen.getByText("+28 more")).toBeInTheDocument();
  });

  it("says so when there is nothing to list", () => {
    view(2, 1, { items: [], empty: "Nothing here." });
    expect(screen.getByText("Nothing here.")).toBeInTheDocument();
  });
});
