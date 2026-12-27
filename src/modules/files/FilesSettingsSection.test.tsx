import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FilesSettingsSection } from "./FilesSettingsSection";

const { call, toastError, heard } = vi.hoisted(() => ({ call: vi.fn(), toastError: vi.fn(), heard: { current: () => {} } }));
vi.mock("@/modules/taskbar/api", () => ({ call, taskbarApi: {}, TASKBAR_CHANGED_EVENT: "taskbar://changed" }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn((_: string, on: () => void) => {
    heard.current = on;
    return Promise.resolve(() => undefined);
  }),
}));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

const Row = ({ title, description, children }: { title: string; description: string; children: ReactNode }) => (
  <div role="group" aria-label={title}>
    {description}
    {children}
  </div>
);

let saved: Record<string, unknown>;
let failed: boolean;
const info = () => ({ supported: true, failed, config: saved });
const main = () => screen.findByRole("switch", { name: "Open folders in Luna Files" });

beforeEach(() => {
  vi.clearAllMocks();
  saved = {};
  failed = false;
  call.mockImplementation(async (cmd: string, args?: { changes: Record<string, unknown> }) => {
    if (cmd === "files_set") saved = { ...saved, ...args?.changes };
    return cmd === "files_open" ? undefined : info();
  });
});

describe("FilesSettingsSection", () => {
  it("is off at first and sends only what changed", async () => {
    render(<FilesSettingsSection Row={Row} />);
    expect((await main()).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("switch", { name: "File name extensions" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(await main());
    await waitFor(() => expect(call).toHaveBeenCalledWith("files_set", { changes: { enabled: true } }));
    await waitFor(async () => expect((await main()).getAttribute("aria-checked")).toBe("true"));
  });

  it("goes back when the switch could not be turned on", async () => {
    call.mockImplementation(async (cmd: string) => {
      if (cmd === "files_set") throw "The Luna Files program is missing. Install Luna again.";
      return info();
    });
    render(<FilesSettingsSection Row={Row} />);
    fireEvent.click(await main());
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("The Luna Files program is missing. Install Luna again."));
    await waitFor(async () => expect((await main()).getAttribute("aria-checked")).toBe("false"));
  });

  it("says when folders went back to File Explorer", async () => {
    saved = { enabled: true };
    render(<FilesSettingsSection Row={Row} />);
    expect((await screen.findByRole("group", { name: "Open folders in Luna Files" })).textContent).toContain("while Luna runs");
    failed = true;
    act(() => heard.current());
    await waitFor(() => expect(screen.getByRole("group", { name: "Open folders in Luna Files" }).textContent).toContain("folders open in File Explorer"));
  });

  it("opens a window with the switch off", async () => {
    render(<FilesSettingsSection Row={Row} />);
    fireEvent.click(await screen.findByRole("button", { name: "Open Files" }));
    await waitFor(() => expect(call).toHaveBeenCalledWith("files_open"));
  });
});
