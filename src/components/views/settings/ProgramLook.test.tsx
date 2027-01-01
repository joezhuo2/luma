import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ProgramLook } from "./ProgramLook";

const call = vi.hoisted(() => vi.fn());
vi.mock("@/modules/taskbar/api", () => ({ call }));
vi.mock("@/lib/native/platform", async (real) => ({ ...(await real<object>()), isDesktop: () => true }));

const show = () => render(<TooltipProvider><ProgramLook /></TooltipProvider>);

beforeEach(() => {
  call.mockReset();
  call.mockImplementation((command: string) => Promise.resolve(command === "program_styles" ? { taskbar: { accent: "#ff0000" }, files: {}, terminal: {} } : {}));
});

describe("ProgramLook", () => {
  it("shows the saved look and sends only what changed, once", async () => {
    const page = show();
    const reset = await screen.findByRole("button", { name: "Taskbar accent: back to default" });
    await waitFor(() => expect(reset).toBeVisible());
    fireEvent.click(reset);
    act(() => page.unmount());
    expect(call.mock.calls.slice(1)).toEqual([["program_style_set", { program: "taskbar", style: { accent: "" } }]]);
  });

  it("says so when the looks cannot be read", async () => {
    call.mockRejectedValue(new Error("no"));
    show();
    expect(await screen.findByText(/could not be read/)).toBeInTheDocument();
  });
});
