import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render as rtlRender, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Resource } from "./resources/ingest";
import { TooltipProvider } from "@/components/ui/tooltip";

const render = (ui: React.ReactNode) => rtlRender(ui, { wrapper: TooltipProvider });

const R = "Observatory/MATH117/resources/textbooks/calc";
const book = `---\ntype: textbook\nsource: "[[${R}/book.pdf]]"\ntitle: Calculus\nchapters:\n  - {number: '1', title: Limits, start: 1, end: 1}\n  - {number: '2', title: Derivatives, start: 2, end: 2}\nneeds_ocr: [2]\n---\n`;

const revealVaultPath = vi.fn(async (_path: string) => {});
let desktop = false;
vi.mock("@/lib/native/platform", async (orig) => ({ ...(await orig<object>()), isDesktop: () => desktop }));
vi.mock("@/hooks/useVault", () => ({ fetchRawNote: vi.fn(async (path: string) => ({ path, content: book, mtime: 1 })) }));
vi.mock("@/lib/native/vaultNative", async (orig) => ({ ...(await orig<object>()), readVaultBinary: vi.fn(async () => new ArrayBuffer(4)), revealVaultPath: (path: string) => revealVaultPath(path) }));
vi.mock("./resources/pdf", () => ({
  openPdf: vi.fn(async () => ({ numPages: 2, loadingTask: { destroy: vi.fn(async () => {}) } })),
  renderPage: vi.fn(async () => document.createElement("canvas")),
  readOutline: vi.fn(async () => [{ title: "Chapter 1 Limits", page: 1, children: [{ title: "1.1 One-sided limits", page: 1, children: [] }] }, { title: "Chapter 2 Derivatives", page: 2, children: [] }]),
  readPdf: vi.fn(async () => ({ pages: [], outline: [] })),
}));
vi.mock("./resources/ocr", () => ({ ocrPage: vi.fn(async () => ({ text: "F = ma scribble", confidence: 0.3, words: [] })) }));
const streamCapture = vi.fn(async (..._a: unknown[]) => {});
vi.mock("./aiStudy", async (orig) => ({ ...(await orig<object>()), streamCapture: (...a: unknown[]) => streamCapture(...a) }));
vi.mock("./PoolView", () => ({ PoolView: ({ path }: { path: string }) => <p>Pool {path}</p> }));

const { ReaderView } = await import("./ReaderView");
const { enterPlace, resetPlaces } = await import("./places");
const { loadMarks, saveMarks } = await import("./marks");
const { saveChat, restoreChats } = await import("./chatStore");
const { setObservatoryAiProvider, setObservatoryFlag } = await import("./settings");

const resource: Resource = { sidecar: `${R}/_book.md`, pdf: `${R}/book.pdf`, name: "calc.pdf", title: "Calculus", type: "textbook", added: null, processed: true };

const paneOf = (container: HTMLElement) => container.querySelector<HTMLElement>(".cursor-crosshair")!;

function mockPages(size: () => number) {
  const nth = (el: HTMLElement) => Number(el.dataset.page ?? 1) - 1;
  const top = vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) { return nth(this) * size(); });
  const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(size);
  return () => {
    top.mockRestore();
    height.mockRestore();
  };
}

const drawSpy = (ctx: { mock: { results: { value: unknown }[] } }) =>
  ctx.mock.results.reduce((n, r) => n + (r.value as { drawImage: { mock: { calls: unknown[] } } }).drawImage.mock.calls.length, 0);

describe("ReaderView", () => {
  it("shows pages, a chapter dropdown, the chapter's questions and Unclear OCR text for scanned pages", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReaderView resource={resource} code="MATH117" topics={[]} onBack={() => {}} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("1. Limits (pp. 1-1)")).toBeInTheDocument();
    expect(screen.getByText(`Pool ${R}/chapters/ch01.md`)).toBeInTheDocument();
    expect(await screen.findByRole("combobox", { name: "Subchapter" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole("img", { name: /^page \d$/i })).toHaveLength(2));
    expect(await screen.findByText("F = ma scribble")).toBeInTheDocument();
    expect(screen.getByText("Unclear")).toBeInTheDocument();
  });

  it("fills the window on Full screen and leaves it on Escape", async () => {
    Element.prototype.scrollIntoView ??= () => {};
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <ReaderView resource={resource} code="MATH117" topics={[]} onBack={() => {}} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getAllByRole("img", { name: /^page \d$/i })).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
    expect(container.firstElementChild).toHaveClass("fixed");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("button", { name: "Full screen" })).toBeInTheDocument();
    expect(container.firstElementChild).not.toHaveClass("fixed");
  });

  it("zooms the pages on Ctrl + scroll and toggles full screen on F", async () => {
    Element.prototype.scrollIntoView ??= () => {};
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <ReaderView resource={resource} code="MATH117" topics={[]} onBack={() => {}} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getAllByRole("img", { name: /^page \d$/i })).toHaveLength(2));
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => window.setTimeout(() => cb(0), 0));
    const page = container.querySelector("[data-page]")!;
    fireEvent.wheel(page, { deltaY: -100 });
    expect(screen.queryByRole("button", { name: "Reset zoom" })).toBeNull();
    fireEvent.wheel(page, { deltaY: -100, ctrlKey: true });
    await waitFor(() => expect(screen.getByRole("button", { name: "Reset zoom" })).toHaveTextContent("111%"), { timeout: 10000 });
    fireEvent.click(screen.getByRole("button", { name: "Reset zoom" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Reset zoom" })).toBeNull(), { timeout: 10000 });
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Reset zoom" })).toHaveTextContent("125%"), { timeout: 10000 });
    fireEvent.keyDown(document, { code: "Minus" });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Reset zoom" })).toBeNull(), { timeout: 10000 });
    fireEvent.wheel(page, { deltaY: -3, ctrlKey: true });
    await waitFor(() => expect(screen.getByRole("button", { name: "Reset zoom" })).toHaveTextContent("103%"), { timeout: 10000 });
    vi.unstubAllGlobals();
    fireEvent.keyDown(document, { code: "KeyF" });
    expect(container.firstElementChild).toHaveClass("fixed");
  }, 40000);

  it("captures a dragged box for the AI panel and folds the panels", async () => {
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, right: 200, bottom: 200, width: 200, height: 200, x: 0, y: 0, toJSON: () => ({}) });
    const ctx = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect: vi.fn(), drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
    const url = vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AAAA");
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <ReaderView resource={resource} code="MATH117" topics={[]} onBack={() => {}} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(container.querySelectorAll("[data-canvas] canvas")).toHaveLength(2));
    const page = container.querySelector("[data-page]")!;
    fireEvent.mouseDown(page, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.mouseMove(window, { clientX: 12, clientY: 12 });
    fireEvent.mouseUp(window);
    expect(drawSpy(ctx)).toBe(0);
    fireEvent.mouseDown(page, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.mouseMove(window, { clientX: 90, clientY: 70 });
    fireEvent.mouseUp(window);
    expect(drawSpy(ctx)).toBeGreaterThan(0);
    expect(screen.queryByRole("group", { name: "Chats" })).toBeNull();
    fireEvent.mouseDown(page, { button: 0, clientX: 20, clientY: 20 });
    fireEvent.mouseMove(window, { clientX: 90, clientY: 90 });
    fireEvent.mouseUp(window);
    expect(screen.getByRole("button", { name: "Chat 2" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Chat 1" }));
    expect(screen.getByRole("button", { name: "Chat 1" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Chat 2" })).toHaveAttribute("aria-pressed", "false");
    const ai = screen.getByRole("button", { name: "AI" });
    expect(ai).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(ai);
    expect(ai).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: /^Questions/ })).toHaveAttribute("aria-expanded", "true");
    rect.mockRestore();
    ctx.mockRestore();
    url.mockRestore();
  });

  it("draws saved AI marks over the page, shows the note on focus, hides and deletes them", async () => {
    localStorage.clear();
    saveMarks(resource.pdf, [
      { id: "m1", page: 1, x: 0.1, y: 0.2, w: 0.3, h: 0.05, note: "Check this limit", shape: "box" },
      { id: "m2", page: 2, x: 0.5, y: 0.5, w: 0, h: 0, note: "Pinned here", shape: "pin" },
    ]);
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <ReaderView resource={resource} code="MATH117" topics={[]} onBack={() => {}} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(container.querySelectorAll("[data-canvas] canvas")).toHaveLength(2));
    const mark = screen.getByRole("button", { name: "Check this limit" });
    expect(mark.closest("[data-page]")).toHaveAttribute("data-page", "1");
    expect(mark.closest("[data-mark]")).toHaveStyle({ left: "10%", top: "20%", width: "30%", height: "5%" });
    expect(screen.getByRole("button", { name: "Pinned here" }).closest("[data-page]")).toHaveAttribute("data-page", "2");
    expect(container.querySelectorAll("[data-canvas] [data-mark]")).toHaveLength(0);
    act(() => mark.focus());
    expect((await screen.findAllByText("Check this limit")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Hide AI marks" }));
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Check this limit" })).toBeNull();
    expect(container.querySelectorAll("[data-canvas] canvas")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Show AI marks" }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Delete mark: Check this limit" }));
    expect(screen.queryByRole("button", { name: "Check this limit" })).toBeNull();
    expect(loadMarks(resource.pdf).map((x) => x.id)).toEqual(["m2"]);
  });

  it("moves and resizes an AI mark by dragging it instead of starting a capture", async () => {
    localStorage.clear();
    saveMarks(resource.pdf, [{ id: "m1", page: 1, x: 0.1, y: 0.2, w: 0.3, h: 0.1, note: "Check this limit", shape: "box" }]);
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <ReaderView resource={resource} code="MATH117" topics={[]} onBack={() => {}} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(container.querySelectorAll("[data-canvas] canvas")).toHaveLength(2));
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const [left, top, width, height] = this.tagName === "BUTTON" ? [100, 200, 300, 100] : [0, 0, 1000, 1000];
      return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) };
    });
    const mark = screen.getByRole("button", { name: "Check this limit" });
    const drag = (from: [number, number], to: [number, number]) => {
      fireEvent.mouseDown(mark, { button: 0, clientX: from[0], clientY: from[1] });
      fireEvent.mouseMove(window, { clientX: to[0], clientY: to[1] });
      expect(container.querySelector(".border-sky-500")).toBeNull();
      fireEvent.mouseUp(window);
    };
    const saved = () => loadMarks(resource.pdf)[0]!;
    drag([250, 250], [350, 300]);
    expect(saved().x).toBeCloseTo(0.2);
    expect(saved().y).toBeCloseTo(0.25);
    expect(saved().w).toBeCloseTo(0.3);
    drag([399, 250], [499, 250]);
    expect(saved().x).toBeCloseTo(0.2);
    expect(saved().w).toBeCloseTo(0.4);
    fireEvent.keyDown(mark, { key: "ArrowRight" });
    expect(saved().x).toBeCloseTo(0.205);
    expect(screen.queryByAltText("Captured region")).toBeNull();
    rect.mockRestore();
  });

  it("shows the open PDF in File Explorer", async () => {
    desktop = true;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReaderView resource={resource} code="MATH117" topics={[]} onBack={() => {}} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Show in File Explorer" }));
    await waitFor(() => expect(revealVaultPath).toHaveBeenCalledWith(resource.pdf));
    desktop = false;
  });

  it("restores a saved chat without asking again, hides the marks block, adds marks and deletes the chat on close", async () => {
    localStorage.clear();
    setObservatoryAiProvider("claude");
    setObservatoryFlag("aiCaptureAsk", true);
    saveChat({
      id: "region:1",
      resource: resource.pdf,
      image: { name: "calc page 1", mediaType: "image/jpeg", data: "AAAA" },
      capture: { page: 1, x: 0.2, y: 0.2, w: 0.5, h: 0.5 },
      turns: [{ role: "user", text: "Help" }, { role: "assistant", text: "Earlier answer" }],
    });
    streamCapture.mockImplementationOnce(async (...a: unknown[]) => {
      (a[2] as (e: { type: string; text: string }) => void)({ type: "text", text: 'Looks right.\n```marks\n[{"x":0.5,"y":0.5,"w":0.2,"h":0.2,"note":"Slip here","shape":"circle"}]\n```' });
    });
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <ReaderView resource={resource} code="MATH117" topics={[]} onBack={() => {}} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Earlier answer")).toBeInTheDocument();
    expect(screen.getByAltText("Captured region")).toBeInTheDocument();
    expect(streamCapture).not.toHaveBeenCalled();
    await waitFor(() => expect(container.querySelectorAll("[data-canvas] canvas")).toHaveLength(2));

    fireEvent.change(screen.getByLabelText("Ask about the captured region"), { target: { value: "Is it right?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask the AI" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Ask the AI" })).toBeEnabled());
    expect(screen.getByText("Looks right.")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("```marks");
    expect(document.body.textContent).not.toContain('"note"');
    const slip = await screen.findByRole("button", { name: "Slip here" });
    expect(slip.closest("[data-mark]")).toHaveStyle({ left: "45%", top: "45%", width: "10%", height: "10%" });
    expect(restoreChats(resource.pdf)[0]!.turns).toHaveLength(4);

    fireEvent.click(screen.getByRole("button", { name: "Remove captured region" }));
    expect(restoreChats(resource.pdf)).toEqual([]);
    expect(loadMarks(resource.pdf)).toHaveLength(1);
    setObservatoryAiProvider("none");
    setObservatoryFlag("aiCaptureAsk", false);
  });

  it("keeps the pages mounted and the page in view across full screen with a short animation", async () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <ReaderView resource={resource} code="MATH117" topics={[]} onBack={() => {}} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(container.querySelectorAll("[data-canvas] canvas")).toHaveLength(2));
    const canvas = container.querySelector("[data-canvas] canvas");
    const root = container.firstElementChild;
    const restore = mockPages(() => (root!.classList.contains("fixed") ? 200 : 100));
    const pane = paneOf(container);
    pane.scrollTop = 150;
    fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
    await act(async () => {});
    expect(pane.scrollTop).toBe(300);
    restore();
    expect(container.firstElementChild).toHaveClass("fixed");
    expect(container.firstElementChild).toBe(root);
    expect(container.querySelector("[data-canvas] canvas")).toBe(canvas);
    fireEvent.click(screen.getByRole("button", { name: "Exit full screen" }));
    expect(container.querySelector("[data-canvas] canvas")).toBe(canvas);
    expect(container.firstElementChild).not.toHaveClass("fixed");
  });

  it("opens at the saved spot and remembers the spot it is left at", async () => {
    localStorage.clear();
    resetPlaces();
    const place = enterPlace({ section: "courses", code: "MATH117", tab: "Resources", pdf: resource.pdf });
    const restore = mockPages(() => 100);
    const { container, unmount } = render(
      <QueryClientProvider client={new QueryClient()}>
        <ReaderView resource={resource} code="MATH117" topics={[]} onBack={() => {}} spot={{ page: 2, at: 0.25, zoom: 1.25 }} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(paneOf(container).scrollTop).toBe(125));
    expect(screen.getByRole("button", { name: "Reset zoom" })).toHaveTextContent("125%");
    await waitFor(() => expect(container.querySelectorAll("[data-canvas] canvas")).toHaveLength(2));
    paneOf(container).scrollTop = 50;
    unmount();
    expect(place.spot).toMatchObject({ page: 1, at: 0.5, zoom: 1.25 });
    restore();
  });

  it("shows the last used chat on reopen even when the whole-PDF chat is on", async () => {
    localStorage.clear();
    setObservatoryAiProvider("claude");
    setObservatoryFlag("aiAskResource", true);
    saveChat({
      id: "region:1",
      resource: resource.pdf,
      image: { name: "calc page 1", mediaType: "image/jpeg", data: "AAAA" },
      turns: [{ role: "user", text: "Help" }, { role: "assistant", text: "Earlier answer" }],
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReaderView resource={resource} code="MATH117" topics={[]} onBack={() => {}} />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("button", { name: "Chat 1" })).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByText("Earlier answer")).toBeVisible();
    setObservatoryAiProvider("none");
    setObservatoryFlag("aiAskResource", false);
  });

  it("keeps an unfinished answer when the reader closes, but not one whose chat was removed", async () => {
    localStorage.clear();
    setObservatoryAiProvider("claude");
    const turns = [{ role: "user" as const, text: "Help" }, { role: "assistant" as const, text: "Earlier answer" }];
    const image = { name: "calc page 1", mediaType: "image/jpeg" as const, data: "AAAA" };
    const open = async () => {
      saveChat({ id: "region:1", resource: resource.pdf, image, turns });
      streamCapture.mockImplementationOnce((...a: unknown[]) => {
        (a[2] as (e: { type: string; text: string }) => void)({ type: "text", text: "Half an ans" });
        return new Promise(() => {});
      });
      const view = render(
        <QueryClientProvider client={new QueryClient()}>
          <ReaderView resource={resource} code="MATH117" topics={[]} onBack={() => {}} />
        </QueryClientProvider>,
      );
      await act(async () => {});
      fireEvent.change(screen.getByLabelText("Ask about the captured region"), { target: { value: "Why?" } });
      fireEvent.click(screen.getByRole("button", { name: "Ask the AI" }));
      await act(async () => {});
      return view;
    };
    (await open()).unmount();
    expect(restoreChats(resource.pdf)[0]!.turns.slice(2)).toEqual([{ role: "user", text: "Why?" }, { role: "assistant", text: "Half an ans", truncated: true }]);

    const second = await open();
    fireEvent.click(screen.getByRole("button", { name: "Remove captured region" }));
    second.unmount();
    expect(restoreChats(resource.pdf)).toEqual([]);

    saveChat({ id: "region:2", resource: resource.pdf, image, turns: [{ role: "user", text: "Unanswered" }] });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReaderView resource={resource} code="MATH117" topics={[]} onBack={() => {}} />
      </QueryClientProvider>,
    );
    expect(await screen.findByLabelText("Ask about the captured region")).toHaveValue("Unanswered");
    setObservatoryAiProvider("none");
  });
});
