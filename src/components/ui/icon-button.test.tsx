import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Copy, RefreshCw } from "lucide-react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { IconButton, IconLink, type IconButtonProps } from "./icon-button";

const ui = (props: Partial<IconButtonProps>) => (
  <TooltipProvider>
    <IconButton icon={Copy} label="Copy link" {...props} />
  </TooltipProvider>
);
const flush = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("IconButton", () => {
  it("shows only an icon, named for screen readers and by its tooltip", async () => {
    render(ui({ hint: "Ctrl+C" }));
    const button = screen.getByRole("button", { name: "Copy link" });
    expect(button).toHaveTextContent("");
    expect(button).not.toHaveAttribute("title");
    act(() => button.focus());
    await flush(300);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Copy link");
  });

  it("runs once while busy, then shows its result", async () => {
    let finish = (_ok: boolean) => {};
    const action = vi.fn(() => new Promise<boolean>((r) => (finish = r)));
    render(ui({ action, doneLabel: "Copied" }));
    const button = screen.getByRole("button");
    fireEvent.click(button);
    fireEvent.click(button);
    await flush(200);
    expect(button).toHaveAttribute("aria-busy", "true");
    fireEvent.click(button);
    expect(action).toHaveBeenCalledOnce();
    await act(async () => finish(true));
    expect(button).toHaveAccessibleName("Copied");
    expect(button).not.toHaveAttribute("aria-busy");
    await flush(1300);
    expect(button).toHaveAccessibleName("Copy link");
  });

  it("claims no result when the action fails", async () => {
    render(ui({ action: () => Promise.reject(new Error("no")), doneLabel: "Copied" }));
    fireEvent.click(screen.getByRole("button"));
    await flush();
    expect(screen.getByRole("button")).toHaveAccessibleName("Copy link");
  });

  it("ignores clicks and form submits while outside work runs", () => {
    const onClick = vi.fn();
    const onSubmit = vi.fn((e) => e.preventDefault());
    const form = (spinning: boolean) => <form onSubmit={onSubmit}>{ui({ icon: RefreshCw, spinning, onClick, type: "submit" })}</form>;
    const { rerender } = render(form(true));
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
    rerender(form(false));
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledOnce();
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("renders a link with the same name and look", () => {
    render(<IconLink icon={Copy} label="Open the email" href="https://example.com/" />, { wrapper: TooltipProvider });
    expect(screen.getByRole("link", { name: "Open the email" })).toHaveAttribute("href", "https://example.com/");
  });
});
