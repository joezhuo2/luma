import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dialog, DialogContent, DialogTitle } from "./dialog";
import { NativeTips } from "./native-tips";
import { PillTabs } from "./pill-tabs";
import { TooltipProvider } from "./tooltip";

const over = (el: Element) => fireEvent(el, new MouseEvent("pointerover", { bubbles: true }));
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const shown = () => screen.queryByRole("tooltip")?.textContent ?? null;

beforeEach(() => {
  vi.useFakeTimers();
  render(
    <TooltipProvider>
      <NativeTips />
      <p title="All of the notes" data-private>
        <b>Notes</b>
      </p>
      <button title="Open it">Open</button>
      <i>Nothing</i>
    </TooltipProvider>,
  );
});
afterEach(() => {
  vi.useRealTimers();
  document.documentElement.classList.remove("privacy-mode");
});

describe("NativeTips", () => {
  it("shows a title as the themed tooltip, and gives it back afterwards", () => {
    const line = screen.getByText("Notes").parentElement!;
    over(screen.getByText("Notes"));
    expect(line.hasAttribute("title")).toBe(false);
    expect(shown()).toBeNull();
    wait(250);
    expect(shown()).toBe("All of the notes");
    over(line);
    expect(shown()).toBe("All of the notes");

    over(screen.getByText("Open"));
    expect(line.getAttribute("title")).toBe("All of the notes");
    wait(0);
    expect(shown()).toBe("Open it");

    over(screen.getByText("Nothing"));
    expect(shown()).toBeNull();
    expect(screen.getByText("Open").getAttribute("title")).toBe("Open it");
  });

  it("closes on a press, and never shows private text in private mode", () => {
    over(screen.getByText("Open"));
    wait(250);
    fireEvent.pointerDown(screen.getByText("Open"));
    expect(shown()).toBeNull();

    document.documentElement.classList.add("privacy-mode");
    over(screen.getByText("Notes"));
    wait(1000);
    expect(shown()).toBeNull();
    expect(screen.getByText("Notes").parentElement!.hasAttribute("title")).toBe(false);
  });
});

describe("PillTabs", () => {
  it("wraps instead of scrolling, and moves one highlight between tabs", () => {
    const onChange = vi.fn();
    render(<PillTabs even label="Kinds" value="a" onChange={onChange} items={[{ id: "a", label: "A", count: 2 }, { id: "b", label: "B" }]} />);
    const row = screen.getByRole("tablist");
    expect(row.className).toContain("flex-wrap");
    expect(row.className).not.toContain("overflow-x");
    expect(row.querySelectorAll('[aria-hidden="true"]')).toHaveLength(1);
    fireEvent.click(screen.getByRole("tab", { name: "B" }));
    expect(onChange).toHaveBeenCalledWith("b");
  });

  it("lets one Escape close a dialog under an open tooltip", () => {
    const onClose = vi.fn();
    render(
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Form</DialogTitle>
          <b title="More">Text</b>
        </DialogContent>
      </Dialog>,
    );
    over(screen.getByText("Text"));
    wait(250);
    expect(shown()).toBe("More");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(shown()).toBeNull();
    expect(onClose).toHaveBeenCalledOnce();
  });
});
