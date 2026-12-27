import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AnimatePresence, LazyMotion, domAnimation } from "framer-motion";
import { ModalDialog } from "./modal-dialog";
import { DialogTitle } from "./dialog";

describe("ModalDialog", () => {
  it("ignores clicks while it fades out", () => {
    const save = vi.fn();
    const ui = (open: boolean) => (
      <LazyMotion features={domAnimation}>
        <AnimatePresence>
          {open && (
            <ModalDialog onClose={() => {}}>
              <DialogTitle>Form</DialogTitle>
              <button onClick={save}>Save</button>
            </ModalDialog>
          )}
        </AnimatePresence>
      </LazyMotion>
    );
    const { rerender } = render(ui(true));
    fireEvent.click(screen.getByText("Save"));
    rerender(ui(false));
    fireEvent.click(screen.getByText("Save"));
    expect(save).toHaveBeenCalledTimes(1);
  });
});
