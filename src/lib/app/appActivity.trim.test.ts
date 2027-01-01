import { afterEach, beforeEach, expect, it, vi } from "vitest";

const tauri = vi.hoisted(() => ({ handlers: {} as Record<string, (event: { payload: unknown }) => void>, invoke: vi.fn() }));
vi.mock("@/lib/native/platform", async (original) => ({ ...(await original<object>()), isDesktop: () => true }));
vi.mock("@/lib/native/sidecarNative", () => ({ wakeSidecar: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: tauri.invoke }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ isVisible: async () => true }) }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, handler: (event: { payload: unknown }) => void) => void (tauri.handlers[name] = handler),
}));

import { appActivity, REST_EVENT, startAppActivity, VISIBILITY_EVENT } from "./appActivity";

beforeEach(async () => {
  startAppActivity();
  await vi.waitFor(() => expect(tauri.handlers[REST_EVENT]).toBeDefined());
  await new Promise((done) => setTimeout(done, 20));
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  appActivity._setWindowShown(true);
});

it("asks again each minute while the user is busy, then stops", async () => {
  tauri.invoke.mockResolvedValueOnce(false).mockResolvedValueOnce(false).mockResolvedValue(true);
  tauri.handlers[VISIBILITY_EVENT]({ payload: false });
  tauri.handlers[REST_EVENT]({ payload: null });
  await vi.advanceTimersByTimeAsync(60_000);
  await vi.dynamicImportSettled();
  expect(tauri.invoke).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(60_000);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(tauri.invoke).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(300_000);
  expect(tauri.invoke).toHaveBeenCalledTimes(3);
});
