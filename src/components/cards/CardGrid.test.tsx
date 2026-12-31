import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cardLayouts, layoutKey } from "@/lib/cardLayout";
import { CardControls } from "./CardControls";
import { CardFrame } from "./CardFrame";
import { CardGrid } from "./CardGrid";
import type { CardDef } from "./card";

const opened = vi.fn();
let width = 1200;
const realMatch = window.matchMedia;

const cards: CardDef[] = ["a", "b", "c"].map((id) => ({
  id,
  label: `Card ${id.toUpperCase()}`,
  defaultSize: { w: 1, h: 1 },
  settings: [
    { key: "items", type: "number", label: "Items", min: 1, max: 9, default: 4 },
    { key: "style", type: "choice", label: "Chart style", options: [{ id: "bars", label: "Bars" }, { id: "line", label: "Line" }], default: "bars" },
  ],
  onOpen: () => opened(id),
  render: ({ w, h, settings }) => (
    <CardFrame>
      <p>{`Box ${id} ${w}x${h} ${settings.items} ${settings.style}`}</p>
      <button type="button">Action {id}</button>
    </CardFrame>
  ),
}));

const view = (list = cards) =>
  render(
    <TooltipProvider>
      <CardControls page="test" cards={list} />
      <CardGrid page="test" cards={list} />
    </TooltipProvider>,
  );

const tile = (id: string) => document.querySelector<HTMLElement>(`[data-card="${id}"]`)!;
const saved = () => JSON.parse(localStorage.getItem(layoutKey("test")) ?? "null");
const edit = () => fireEvent.click(screen.getByRole("button", { name: "Edit layout" }));

function pointer(type: string, target: EventTarget, x: number, y = 10) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 });
  Object.assign(event, { pointerId: 1, isPrimary: true });
  act(() => {
    target.dispatchEvent(event);
  });
}

beforeEach(async () => {
  localStorage.clear();
  cardLayouts._reset();
  opened.mockClear();
  width = 1200;
  window.matchMedia = ((query: string) => ({ ...realMatch(query), matches: width >= Number(/min-width: (\d+)/.exec(query)?.[1] ?? Infinity), addEventListener: () => {}, removeEventListener: () => {} })) as typeof window.matchMedia;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 884, height: 0, right: 884, bottom: 0 } as DOMRect);
  await new Promise((resolve) => setTimeout(resolve, 0));
});

afterEach(() => {
  window.matchMedia = realMatch;
  vi.restoreAllMocks();
});

describe("CardGrid", () => {
  it("moves a card dragged by its box, pushes what it lands on down, and does not open it", () => {
    view();
    pointer("pointerdown", screen.getByText(/Box a/), 10);
    pointer("pointermove", window, 310);
    expect(document.querySelector("[data-card-ghost]")).not.toBeNull();
    pointer("pointerup", window, 310);
    expect(saved().cards).toEqual({ a: { x: 1, y: 0, w: 1, h: 1 }, b: { x: 1, y: 1, w: 1, h: 1 }, c: { x: 2, y: 0, w: 1, h: 1 } });
    expect(document.querySelector("[data-card-ghost]")).toBeNull();
    fireEvent.click(screen.getByText(/Box a/));
    expect(opened).not.toHaveBeenCalled();
  });

  it("puts a card back when Escape is pressed", () => {
    view();
    pointer("pointerdown", screen.getByText(/Box a/), 10);
    pointer("pointermove", window, 310);
    fireEvent.keyDown(window, { key: "Escape" });
    pointer("pointerup", window, 310);
    expect(saved()).toBeNull();
  });

  it("does not drag from a control, but does from the card's own link", () => {
    view();
    pointer("pointerdown", screen.getByRole("button", { name: "Action a" }), 10);
    pointer("pointermove", window, 310);
    pointer("pointerup", window, 310);
    expect(saved()).toBeNull();
    pointer("pointerdown", screen.getByRole("button", { name: "Open Card A" }), 10);
    pointer("pointermove", window, 310);
    pointer("pointerup", window, 310);
    expect(saved().cards.a.x).toBe(1);
  });

  it("opens from a plain press on the box or its link", () => {
    view();
    pointer("pointerdown", screen.getByText(/Box b/), 310);
    pointer("pointerup", window, 312);
    fireEvent.click(screen.getByText(/Box b/));
    fireEvent.click(screen.getByRole("button", { name: "Open Card B" }));
    fireEvent.click(screen.getByRole("button", { name: "Action b" }));
    expect(opened.mock.calls).toEqual([["b"], ["b"]]);
  });

  it("resizes from a corner in whole units", () => {
    view();
    expect(document.querySelector("[data-resize]")).toBeNull();
    edit();
    pointer("pointerdown", tile("a").querySelector('[data-resize="se"]')!, 290, 230);
    pointer("pointermove", window, 560, 450);
    pointer("pointerup", window, 560, 450);
    expect(saved().cards.a).toEqual({ x: 0, y: 0, w: 2, h: 2 });
    expect(screen.getByText(/Box a 2x2/)).toBeInTheDocument();
  });

  it("glides a card into its new size, and the card it pushes, with transforms only", () => {
    const animate = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "animate", { value: animate, configurable: true });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(884);
    try {
      view();
      edit();
      tile("a").focus();
      animate.mockClear();
      fireEvent.keyDown(tile("a"), { key: "ArrowRight", shiftKey: true });
      const frames = new Map(animate.mock.calls.map((call, i) => [(animate.mock.contexts[i] as HTMLElement).dataset.card, call[0]]));
      expect(frames.get("a")).toEqual([{ transform: `translate(-150px, 0px) scale(${284 / 584}, 1)` }, { transform: "translate(0, 0) scale(1, 1)" }]);
      expect(frames.get("b")).toEqual([{ transform: "translate(0px, -256px)" }, { transform: "translate(0, 0)" }]);
    } finally {
      delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
    }
  });

  it("moves and resizes with the arrow keys, only while editing", () => {
    view();
    fireEvent.keyDown(tile("a"), { key: "ArrowDown" });
    expect(saved()).toBeNull();
    edit();
    tile("a").focus();
    fireEvent.keyDown(tile("a"), { key: "ArrowDown" });
    fireEvent.keyDown(tile("a"), { key: "ArrowRight", shiftKey: true });
    expect(saved().cards.a).toEqual({ x: 0, y: 1, w: 2, h: 1 });
    expect(document.activeElement).toBe(tile("a"));
  });

  it("hides a card, shows it again and resets", async () => {
    view();
    edit();
    fireEvent.click(screen.getByRole("button", { name: "Hide Card B" }));
    expect(tile("b")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "Show a hidden card" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Show Card B" }));
    expect(tile("b")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reset layout", hidden: true }));
    expect(saved()).toEqual({ cards: {}, hidden: [], settings: {} });
  });

  it("changes a card's title, accent and own settings", async () => {
    view();
    edit();
    fireEvent.click(screen.getByRole("button", { name: "Card A settings" }));
    fireEvent.change(await screen.findByRole("textbox", { name: "Title" }), { target: { value: "Mine" } });
    fireEvent.click(screen.getByRole("radio", { name: "Line" }));
    fireEvent.click(screen.getAllByRole("radio", { name: /^hsl/ })[0]);
    expect(screen.getByText("Mine")).toBeInTheDocument();
    expect(screen.getByText(/Box a 1x1 4 line/)).toBeInTheDocument();
    expect(tile("a").style.getPropertyValue("--primary")).toBe("190 95% 82%");
  });

  it("ignores saved settings that no longer fit the card", () => {
    localStorage.setItem(layoutKey("test"), JSON.stringify({ cards: {}, hidden: [], settings: { a: { items: 99, style: "pie", title: 4, accent: "red" } } }));
    view();
    expect(screen.getByText(/Box a 1x1 4 bars/)).toBeInTheDocument();
    expect(screen.getByText("Card A")).toBeInTheDocument();
  });

  it("packs into one column in a narrow window without saving", () => {
    localStorage.setItem(layoutKey("test"), JSON.stringify({ cards: { a: { x: 2, y: 5, w: 1, h: 1 }, b: { x: 0, y: 0, w: 3, h: 2 } }, hidden: ["c"], settings: {} }));
    width = 600;
    view();
    expect(tile("b").style.gridColumn).toBe("1 / span 1");
    expect(tile("a").style.gridRow).toBe("3 / span 1");
    pointer("pointerdown", screen.getByText(/Box a/), 10);
    pointer("pointermove", window, 10, 700);
    pointer("pointerup", window, 10, 700);
    expect(saved().cards.a).toEqual({ x: 2, y: 5, w: 1, h: 1 });
  });
});
