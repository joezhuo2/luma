import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Copy, RefreshCw } from "lucide-react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LazyMotion, domAnimation } from "framer-motion";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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

  it("shows an early result at once, and takes it back when the action fails", async () => {
    let finish = (_ok: boolean) => {};
    render(ui({ early: true, doneLabel: "Posted", action: () => new Promise<boolean>((r) => (finish = r)) }));
    const button = screen.getByRole("button");
    fireEvent.click(button);
    expect(button).toHaveAccessibleName("Posted");
    await flush(500);
    expect(button).not.toHaveAttribute("aria-busy");
    await act(async () => finish(false));
    expect(button).toHaveAccessibleName("Copy link");
  });

  it("names a disabled button on hover", async () => {
    render(ui({ disabled: true }));
    const button = screen.getByRole("button");
    expect(button).toHaveClass("disabled:pointer-events-auto");
    expect(button).not.toHaveClass("disabled:pointer-events-none");
    fireEvent.pointerMove(button);
    await flush(300);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Copy link");
  });

  it.each(["dialog", "modal", "popover"])("lets one Escape close a %s under an open tooltip", async (kind) => {
    const onClose = vi.fn();
    const onOpenChange = (open: boolean) => !open && onClose();
    const button = <IconButton icon={Copy} label="Copy link" />;
    render(
      kind === "modal" ? (
        <LazyMotion features={domAnimation}>
          <ModalDialog onClose={onClose}>
            <DialogTitle>Form</DialogTitle>
            {button}
          </ModalDialog>
        </LazyMotion>
      ) : kind === "dialog" ? (
        <Dialog open onOpenChange={onOpenChange}>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>Form</DialogTitle>
            {button}
          </DialogContent>
        </Dialog>
      ) : (
        <Popover open onOpenChange={onOpenChange}>
          <PopoverTrigger>Open</PopoverTrigger>
          <PopoverContent>{button}</PopoverContent>
        </Popover>
      ),
      { wrapper: TooltipProvider },
    );
    fireEvent.pointerMove(screen.getByRole("button", { name: "Copy link" }));
    await flush(300);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(onClose).toHaveBeenCalledOnce();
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
