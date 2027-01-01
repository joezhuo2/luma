import { fireEvent, render as rtlRender, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { OneBox } from "./OneBox";
import type { BoxState } from "@/lib/ai/oneBox";

vi.mock("@/lib/ai/voice", () => ({ VOICE_LABEL: { off: "Speak" }, useVoice: () => ({ phase: "off", toggle: vi.fn(), cancel: vi.fn() }) }));

const render = (ui: React.ReactElement) => rtlRender(ui, { wrapper: TooltipProvider });
const spies = () => ({ onRun: vi.fn(), onUndo: vi.fn(), onStop: vi.fn(), onOpen: vi.fn(), onClose: vi.fn(), onBrowser: vi.fn() });
const saved = (more: Partial<Extract<BoxState, { phase: "saved" }>> = {}): BoxState => ({ phase: "saved", lines: [{ icon: "habit", label: "Habit", text: "Gym" }], ask: null, rest: "", canUndo: true, hint: null, ...more });
const box = () => screen.getByRole("textbox") as HTMLTextAreaElement;

beforeEach(() => localStorage.clear());

describe("OneBox", () => {
  it("shows a browser request with Allow and Deny while it is busy", () => {
    const on = spies();
    render(<OneBox state={{ phase: "browser", ask: { id: "1", title: "Claude wants to read pages in your Chrome", detail: "url: https://example.com" }, problem: "" }} {...on} />);
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Deny" }));
    expect(on.onBrowser).toHaveBeenCalledWith("1", false);
    fireEvent.click(screen.getByRole("button", { name: "Allow" }));
    expect(on.onBrowser).toHaveBeenLastCalledWith("1", true);
  });

  it("logs with Enter and asks when the text ends as a question", () => {
    const on = spies();
    render(<OneBox state={null} {...on} />);
    fireEvent.change(box(), { target: { value: "gym, tired" } });
    fireEvent.keyDown(box(), { key: "Enter", shiftKey: true });
    expect(on.onRun).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(on.onRun).toHaveBeenCalledWith({ mode: "log", text: "gym, tired" });
    fireEvent.click(screen.getByRole("radio", { name: "Ask" }));
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(on.onRun).toHaveBeenLastCalledWith({ mode: "ask", text: "gym, tired" });
  });

  it("clears the text once saved, but keeps what still needs an answer", () => {
    const on = spies();
    const { rerender } = render(<OneBox state={null} {...on} />);
    fireEvent.change(box(), { target: { value: "gym, call them" } });
    rerender(<OneBox state={saved({ ask: "Call who?", rest: "call them" })} {...on} />);
    expect(box().value).toBe("call them");
    expect(screen.getByText("Call who?")).toBeInTheDocument();
    expect(screen.getByText("Gym")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(on.onUndo).toHaveBeenCalled();
    rerender(<OneBox state={saved()} {...on} />);
    expect(box().value).toBe("");
  });

  it("keeps the text when saving fails and after closing", () => {
    const on = spies();
    const { rerender, unmount } = render(<OneBox state={null} {...on} />);
    fireEvent.change(box(), { target: { value: "an idea" } });
    rerender(<OneBox state={{ phase: "failed", message: "No vault" }} {...on} />);
    expect(screen.getByText("No vault")).toBeInTheDocument();
    unmount();
    render(<OneBox state={null} {...on} />);
    expect(box().value).toBe("an idea");
  });

  it("stops while it works, and opens a source", () => {
    const on = spies();
    const { rerender } = render(<OneBox state={{ phase: "working", text: "Reading" }} {...on} />);
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(on.onStop).toHaveBeenCalled();
    expect(on.onClose).not.toHaveBeenCalled();
    const open = { kind: "note" as const, id: "a.md" };
    rerender(<OneBox state={{ phase: "answer", text: "Badly [1]", done: true, sources: [{ n: 1, title: "A", detail: "note", open }] }} {...on} />);
    fireEvent.click(screen.getByRole("button", { name: /A/ }));
    expect(on.onOpen).toHaveBeenCalledWith(open);
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(on.onClose).toHaveBeenCalled();
  });
});
