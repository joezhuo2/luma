import { describe, expect, it, vi } from "vitest";
import { createStore } from "./store";

describe("createStore", () => {
  it("has the new state when listeners run, and stops after unsubscribe", () => {
    const store = createStore(1);
    const seen: number[] = [];
    const listener = vi.fn(() => seen.push(store.getState()));
    const stop = store.subscribe(listener);
    store.setState(2);
    stop();
    store.setState(3);
    expect(seen).toEqual([2]);
    expect(store.getState()).toBe(3);
  });
});
