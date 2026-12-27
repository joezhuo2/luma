import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blend, useTween } from "./useTween";

describe("blend", () => {
  it("fits an older list of another length to the new one", () => {
    expect(blend([[0, 10]], [[1, 1, 1]], 0)).toEqual([[0, 5, 10]]);
    expect(blend([[0, 10]], [[1, 1, 1]], 1)).toEqual([[1, 1, 1]]);
    expect(blend([[4, 8]], [[2]], 0.5)).toEqual([[3]]);
  });

  it("starts a list that was not there from its own values or from a given one", () => {
    expect(blend([], [[3, 4]], 0)).toEqual([[3, 4]]);
    expect(blend([[1]], [[1], [6]], 0.5, 0)).toEqual([[1], [3]]);
    expect(blend([[1, 2]], [[]], 0)).toEqual([[]]);
  });
});

describe("useTween", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] }));
  afterEach(() => void vi.useRealTimers());

  it("moves to new values and stops there", () => {
    const { result, rerender } = renderHook(({ to, on }) => useTween(to, on), { initialProps: { to: [[0]], on: true } });
    expect(result.current).toEqual([[0]]);
    const next = [[100]];
    rerender({ to: next, on: true });
    expect(result.current).toEqual([[0]]);
    act(() => void vi.advanceTimersByTime(200));
    expect(result.current[0][0]).toBeGreaterThan(10);
    expect(result.current[0][0]).toBeLessThan(100);
    act(() => void vi.advanceTimersByTime(400));
    expect(result.current).toBe(next);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("has the new shape at once and skips the way with less motion", () => {
    const { result, rerender } = renderHook(({ to, on }) => useTween(to, on), { initialProps: { to: [[0, 10]], on: true } });
    rerender({ to: [[1, 1, 1]], on: true });
    expect(result.current).toEqual([[0, 5, 10]]);
    const still = [[7]];
    rerender({ to: still, on: false });
    expect(result.current).toBe(still);
    expect(vi.getTimerCount()).toBe(0);
  });
});
