import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { backdropSettings } from "../settings/backdropSettings";
import { useImageBackdrop } from "./imageBackdrop";

vi.mock("@/lib/weather/atmosphereImage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/weather/atmosphereImage")>()),
  blurImage: (blob: Blob) => Promise.resolve(blob),
}));

let made = 0;
const revoke = vi.fn();

beforeEach(() => {
  localStorage.clear();
  backdropSettings._reset();
  made = 0;
  revoke.mockClear();
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(new Blob(["x"]))));
  URL.createObjectURL = () => `blob:bake-${++made}`;
  URL.revokeObjectURL = revoke;
  HTMLImageElement.prototype.decode = () => Promise.resolve();
});

describe("useImageBackdrop", () => {
  it("frees the bake a new blur replaces, and keeps the one still shown", async () => {
    const { result } = renderHook(() => useImageBackdrop("engine", "page"));
    await waitFor(() => expect(result.current.url).toBe("blob:bake-1"));

    act(() => backdropSettings.setAmount("engine", "pageBlur", 40));
    await waitFor(() => expect(result.current.url).toBe("blob:bake-2"));
    expect(revoke).toHaveBeenCalledWith("blob:bake-1");
    expect(revoke).not.toHaveBeenCalledWith("blob:bake-2");
  });

  it("bakes again when it returns to a blur that was replaced mid-bake", async () => {
    const { result } = renderHook(() => useImageBackdrop("archive", "page"));
    const first = backdropSettings.getState().archive.pageBlur;
    act(() => backdropSettings.setAmount("archive", "pageBlur", 40));
    await waitFor(() => expect(result.current.url).not.toBeNull());

    act(() => backdropSettings.setAmount("archive", "pageBlur", first));
    await waitFor(() => expect(result.current.url).not.toBeNull());
    expect(revoke).not.toHaveBeenCalledWith(result.current.url);
  });
});
