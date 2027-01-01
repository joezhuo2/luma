import { expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";

const native = vi.hoisted(() => ({ reinstall: vi.fn(), installUpdate: vi.fn() }));
vi.mock("@/lib/native/installerNative", async (original) => ({
  ...(await original<typeof import("@/lib/native/installerNative")>()),
  ...native,
  installerStatus: async () => ({ currentVersion: "1.2.3", repo: "o/r", sourceDir: null, sourceOk: false, building: false, downloading: false }),
  listReleases: async () => [],
  onDownloadProgress: () => () => {},
  onBuildProgress: () => () => {},
  onUpdateProgress: () => () => {},
}));

import InstallerSection from "./InstallerSection";

it("reinstalls the running version once, and can be pressed again after a failure", async () => {
  let fail = (_: Error) => {};
  native.reinstall.mockImplementation(() => new Promise((_, reject) => (fail = reject)));
  render(<InstallerSection />, { wrapper: TooltipProvider });
  const button = await screen.findByRole("button", { name: "Reinstall v1.2.3" });
  fireEvent.click(button);
  await waitFor(() => expect(button).toBeDisabled());
  fireEvent.click(button);
  expect(native.reinstall).toHaveBeenCalledTimes(1);
  expect(native.installUpdate).not.toHaveBeenCalled();
  fail(new Error("offline"));
  await waitFor(() => expect(button).toBeEnabled());
});
