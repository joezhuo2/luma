import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { appActivity } from "@/lib/app/appActivity";
import { useSeenNow } from "./useSeenNow";

afterEach(() => {
  act(() => appActivity._setWindowShown(true));
  vi.useRealTimers();
});

it("stops its timer while the window is hidden and catches up when shown", () => {
  vi.useFakeTimers({ now: new Date("2026-10-14T12:00:00") });
  const { result } = renderHook(() => useSeenNow());
  act(() => vi.advanceTimersByTime(60_000));
  expect(result.current.getMinutes()).toBe(1);
  act(() => appActivity._setWindowShown(false));
  expect(vi.getTimerCount()).toBe(0);
  act(() => vi.advanceTimersByTime(600_000));
  expect(result.current.getMinutes()).toBe(1);
  act(() => appActivity._setWindowShown(true));
  expect(result.current.getMinutes()).toBe(11);
});
