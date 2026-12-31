import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import HotkeySettingsDialog from "./HotkeySettingsDialog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function renderDialog(action: "dnd" | "convertSelection", accelerator: string) {
  const setAccelerator = vi.fn().mockResolvedValue(undefined);
  render(
    <HotkeySettingsDialog
      open
      onOpenChange={() => {}}
      action={action}
      status={{ accelerator, registered: accelerator !== "", error: null }}
      setAccelerator={setAccelerator}
      pause={vi.fn().mockResolvedValue(undefined)}
    />,
  );
  return setAccelerator;
}

describe("HotkeySettingsDialog", () => {
  it("clears a combo that has no default", async () => {
    const setAccelerator = renderDialog("convertSelection", "Alt+Shift+KeyV");
    expect(screen.getByText("Current: Alt + Shift + V")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(setAccelerator).toHaveBeenCalledWith("convertSelection", ""));
  });

  it("says an unset combo is not set and offers nothing to clear", () => {
    renderDialog("convertSelection", "");
    expect(screen.getByText("Current: not set")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear" })).toBeDisabled();
  });

  it.each([["KeyF", /“Search settings” \(Settings\)/], ["KeyC", /“Copy”/]])("refuses Ctrl with %s, which Luna's pages use", (code, message) => {
    renderDialog("dnd", "Alt+Shift+KeyD");
    fireEvent.keyDown(screen.getByRole("textbox"), { code, ctrlKey: true });
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("resets a combo with a default to that default", () => {
    renderDialog("dnd", "Alt+Shift+KeyJ");
    expect(screen.getByRole("button", { name: "Reset to Alt + Shift + D" })).toBeEnabled();
  });
});
