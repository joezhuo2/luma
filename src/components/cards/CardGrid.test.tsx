import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Suspense } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cardLayouts, layoutKey } from "@/lib/cards/cardLayout";
import { CardControls } from "./CardControls";
import { CardFrame } from "./CardFrame";
import { CardGrid } from "./CardGrid";
import type { CardDef } from "./card";
import { lazyCard } from "./lazyCard";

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

function pointer(type: string, target: EventTarget, x: number, y = 10, buttons = type === "pointerup" ? 0 : 1) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, buttons });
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
  vi.unstubAllGlobals();
});

describe("CardGrid", () => {
  it("keeps a card that starts hidden out until it is shown, and hides it again on reset", () => {
    const list = [cards[0], { ...cards[1], startHidden: true, defaultSize: { w: 2, h: 1 } }];
    view(list);
    expect(tile("b")).toBeNull();
    edit();
    fireEvent.keyDown(screen.getByRole("button", { name: "Show a hidden card" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Show Card B" }));
    expect(screen.getByText(/Box b 2x1/)).toBeInTheDocument();
    expect(saved().cards.b).toEqual({ x: 0, y: 1, w: 2, h: 1 });
    act(() => cardLayouts.reset("test", ["a", "b"]));
    expect(tile("b")).toBeNull();
  });

  it("puts the scroll position back when a move changes the order of the cards", () => {
    view();
    const box = screen.getByText(/Box a/).parentElement!;
    box.scrollTop = 120;
    fireEvent.scroll(box);
    box.scrollTop = 0;
    act(() => cardLayouts.place("test", { a: { x: 0, y: 5, w: 1, h: 1 } }));
    expect(box.scrollTop).toBe(120);
  });

  it("moves a card dragged by its box, pushes what it lands on down, and does not open it", () => {
    view();
    edit();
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
    edit();
    pointer("pointerdown", screen.getByText(/Box a/), 10);
    pointer("pointermove", window, 310);
    fireEvent.keyDown(window, { key: "Escape" });
    pointer("pointerup", window, 310);
    expect(saved()).toBeNull();
  });

  it("does not open the card when the button comes up after Escape, but opens on the next click", async () => {
    view();
    edit();
    const box = screen.getByText(/Box a/);
    pointer("pointerdown", box, 10);
    pointer("pointermove", window, 30);
    fireEvent.keyDown(window, { key: "Escape" });
    pointer("pointermove", window, 32);
    pointer("pointerup", box, 32);
    fireEvent.click(box);
    expect(opened).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 5));
    fireEvent.click(box);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it("gives up a drag when the window loses focus, or the button came up elsewhere", () => {
    view();
    edit();
    const box = screen.getByText(/Box a/);
    pointer("pointerdown", box, 10);
    pointer("pointermove", window, 310);
    fireEvent.blur(window);
    expect(document.querySelector("[data-card-ghost]")).toBeNull();
    pointer("pointerup", window, 310);

    pointer("pointerdown", box, 10);
    pointer("pointermove", window, 310);
    pointer("pointermove", window, 320, 10, 0);
    expect(document.querySelector("[data-card-ghost]")).toBeNull();
    pointer("pointerup", window, 320);
    expect(saved()).toBeNull();
  });

  it("opens no menu during a drag, and the drag goes on", () => {
    vi.stubGlobal("DOMRect", { fromRect: (rect: object) => ({ ...rect, top: 0, left: 0, right: 0, bottom: 0 }) });
    view();
    edit();
    const box = screen.getByText(/Box a/);
    pointer("pointerdown", box, 10);
    pointer("pointermove", window, 310);
    fireEvent.contextMenu(box);
    expect(screen.queryByRole("menu")).toBeNull();
    pointer("pointerup", window, 310);
    expect(saved().cards.a.x).toBe(1);
    fireEvent.contextMenu(box);
    expect(screen.getByRole("menu")).toBeInTheDocument();
  });

  it("keeps the other cards when one throws or cannot load, and can try again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let broken = true;
    const load = vi.fn(() => (broken ? Promise.reject(new Error("offline")) : Promise.resolve({ default: () => <p>Loaded</p> })));
    const Late = lazyCard(load);
    const list: CardDef[] = [
      { ...cards[0], render: () => { if (broken) throw new Error("bad"); return <p>Fine</p>; } },
      { ...cards[1], render: () => <Suspense fallback={null}><Late /></Suspense> },
      cards[2],
    ];
    const page = view(list);
    await waitFor(() => expect(screen.getAllByText("This card could not be shown.")).toHaveLength(2));
    expect(screen.getByText(/Box c/)).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
    broken = false;
    for (const button of screen.getAllByRole("button", { name: "Try again" })) fireEvent.click(button);
    expect(await screen.findByText("Loaded")).toBeInTheDocument();
    expect(screen.getByText("Fine")).toBeInTheDocument();
    expect(opened).not.toHaveBeenCalled();
    page.unmount();
    view(list);
    expect(screen.getByText("Loaded")).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("offers a setting only at the sizes where it does something", async () => {
    view([{ ...cards[0], settings: [{ key: "extra", type: "switch", label: "Chart", default: true, when: ({ w, h }) => w * h > 2 }] }]);
    edit();
    fireEvent.click(screen.getByRole("button", { name: "Card A settings" }));
    await screen.findByRole("textbox", { name: "Title" });
    expect(screen.queryByRole("switch", { name: "Chart" })).toBeNull();
    act(() => cardLayouts.place("test", { a: { x: 0, y: 0, w: 3, h: 1 } }));
    expect(screen.getByRole("switch", { name: "Chart" })).toBeInTheDocument();
  });

  it("drags only in the edit view, and never from a control", () => {
    const drag = (from: Element) => {
      pointer("pointerdown", from, 10);
      pointer("pointermove", window, 310);
      expect(document.querySelector("[data-card-ghost]")).toBeNull();
      pointer("pointerup", window, 310);
    };
    view();
    for (const from of [screen.getByText(/Box a/), screen.getByRole("button", { name: "Open Card A" }), tile("a")]) drag(from);
    edit();
    drag(screen.getByRole("button", { name: "Card A settings" }));
    expect(saved()).toBeNull();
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

  it("previews a resize at the size it will get, never at the pointer", async () => {
    view();
    edit();
    pointer("pointerdown", tile("a").querySelector('[data-resize="se"]')!, 290, 230);
    const ghost = () => document.querySelector<HTMLElement>("[data-card-ghost]")!;
    pointer("pointermove", window, 350, 300);
    expect(ghost()).toHaveTextContent("1 × 1");
    pointer("pointermove", window, 5000, 400);
    await waitFor(() => expect(ghost()).toHaveTextContent("3 × 2"));
    expect(ghost().style.gridColumn).toBe("1 / span 3");
    expect(tile("a").style.transform).toBe("");
    pointer("pointerup", window, 5000, 400);
    expect(saved().cards.a).toEqual({ x: 0, y: 0, w: 3, h: 2 });
  });

  it("scrolls at the edge only after a pause, slowly, and not past the cards", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => frames.push(run));
    vi.stubGlobal("cancelAnimationFrame", () => {});
    const scroller = document.scrollingElement ?? document.documentElement;
    Object.defineProperty(document, "scrollingElement", { value: scroller, configurable: true });
    scroller.scrollTop = 0;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const [top, height] = this === scroller ? [0, 700] : [-scroller.scrollTop, 900];
      return { left: 0, top, width: 884, height, right: 884, bottom: top + height } as DOMRect;
    });
    const run = (at: number) => act(() => frames.splice(0).forEach((f) => f(at)));
    vi.stubGlobal("innerHeight", 700);
    try {
      view();
      edit();
      pointer("pointerdown", screen.getByText(/Box a/), 10);
      pointer("pointermove", window, 10, 699);
      for (let at = 1000; at <= 1280; at += 16) run(at);
      expect(scroller.scrollTop).toBe(0);
      for (let at = 1290; at <= 1390; at += 10) run(at);
      expect(scroller.scrollTop).toBeGreaterThan(0);
      expect(scroller.scrollTop).toBeLessThan(60);
      for (let at = 1400; at <= 9000; at += 16) run(at);
      expect(scroller.scrollTop).toBe(256);
      expect(frames).toHaveLength(0);
      pointer("pointerup", window, 10, 699);
    } finally {
      scroller.scrollTop = 0;
      Reflect.deleteProperty(document, "scrollingElement");
    }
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

  it("puts a card's scroll position back after a move changes the order", () => {
    view();
    const list = tile("a").querySelector(".overflow-y-auto")!;
    list.scrollTop = 50;
    fireEvent.scroll(list);
    list.scrollTop = 0;
    act(() => cardLayouts.place("test", { a: { x: 0, y: 5, w: 1, h: 1 } }));
    expect(list.scrollTop).toBe(50);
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
    expect(tile("a").style.getPropertyValue("--primary")).toBe("238 79% 72%");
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
    edit();
    expect(tile("a")).toHaveAccessibleName("Card A, column 1, row 3, 1 by 1.");
    fireEvent.click(screen.getByRole("button", { name: "Finish editing" }));
    pointer("pointerdown", screen.getByText(/Box a/), 10);
    pointer("pointermove", window, 10, 700);
    pointer("pointerup", window, 10, 700);
    expect(saved().cards.a).toEqual({ x: 2, y: 5, w: 1, h: 1 });
  });
});
