import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ connected: false, openExternal: vi.fn(async () => undefined) }));
vi.mock("@/lib/data/apiRequest", () => ({
  apiRequest: vi.fn(async (url: string) => (url.endsWith("/auth/start") ? { url: "https://google" } : { configured: true, connected: h.connected, accounts: h.connected ? ["me@x.com"] : undefined })),
  shouldRetry: () => false,
}));
vi.mock("@/lib/native/platform", () => ({ isDesktop: () => true, openExternal: h.openExternal }));

const { useCalendarStatus, useConnectCalendar } = await import("./useGoogleCalendar");

it("picks up the connection while the app stays open behind the browser", async () => {
  vi.useFakeTimers();
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => ({ status: useCalendarStatus(), connect: useConnectCalendar() }), { wrapper });
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(result.current.status.data?.connected).toBe(false);

  act(() => result.current.connect.mutate());
  await act(() => vi.advanceTimersByTimeAsync(4_000));
  expect(h.openExternal).toHaveBeenCalledWith("https://google");
  expect(result.current.status.data?.connected).toBe(false);

  h.connected = true;
  await act(() => vi.advanceTimersByTimeAsync(4_000));
  expect(result.current.status.data?.connected).toBe(true);
  vi.useRealTimers();
});
