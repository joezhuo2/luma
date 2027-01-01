import { afterEach, describe, expect, it, vi } from "vitest";

const ensureSidecar = vi.fn();
const sidecarLost = vi.fn();
const sidecarUsed = vi.fn();
vi.mock("../native/sidecarNative", () => ({ ensureSidecar, sidecarLost, sidecarUsed, wakeSidecar: vi.fn() }));
vi.mock("../native/platform", () => ({
  isDesktop: () => false,
  usesSidecar: () => true,
  apiUrl: (path: string) => `http://127.0.0.1:8787${path}`,
}));

const { ApiError, apiRequest } = await import("./apiRequest");
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("apiRequest in the packaged desktop app", () => {
  it("starts the sidecar before the first request", async () => {
    const order: string[] = [];
    ensureSidecar.mockImplementation(async () => {
      order.push("ensure");
      return "tok";
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        order.push("fetch");
        return { ok: true, status: 200, json: async () => ({}) };
      }),
    );
    await apiRequest("/api/calendar/status");
    expect(order).toEqual(["ensure", "fetch"]);
  });

  it("reports a sidecar that will not start as a 503", async () => {
    ensureSidecar.mockRejectedValue("The local API (luna-api) did not start in time.");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const err = (await apiRequest("/api/calendar/status").catch((e) => e)) as InstanceType<typeof ApiError>;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(503);
    expect(err.message).toMatch(/did not start/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("tells the sidecar when the window rests", async () => {
    ensureSidecar.mockResolvedValue("tok");
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => ({ ok: true, status: 200, json: async () => ({}) }));
    vi.stubGlobal("fetch", fetchMock);
    const { appActivity } = await import("../app/appActivity");
    appActivity._setWindowShown(false, true);
    await apiRequest("/api/calendar/status");
    appActivity._setWindowShown(true);
    await apiRequest("/api/calendar/status");
    expect(fetchMock.mock.calls.map(([, init]) => new Headers(init.headers).get("X-Luna-Rest"))).toEqual(["1", null]);
    expect(sidecarUsed.mock.calls).toEqual([[true], [false]]);
  });

  it("forgets the sidecar when a request cannot connect", async () => {
    ensureSidecar.mockResolvedValue("tok");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(apiRequest("/api/calendar/status")).rejects.toThrow("Failed to fetch");
    expect(sidecarLost).toHaveBeenCalledTimes(1);
  });
});
