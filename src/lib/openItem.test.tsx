import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appUi } from "./appUi";
import { openItem, pageOf, useOpened, useOpenRequest } from "./openItem";
import { spotItem } from "./spotItem";

afterEach(() => {
  vi.useRealTimers();
  appUi.setOpenItem(null);
});

describe("opening items", () => {
  it("keeps what Send to needs of the open item", () => {
    const item = { kind: "event" as const, id: "e1", title: "Lab", info: { date: "2027-01-05", time: "14:00" } };
    const { unmount } = renderHook(() => useOpened(item));
    expect(appUi.getState().opened!.item).toEqual(item);
    unmount();
    expect(appUi.getState().opened).toBeNull();
  });

  it("stops looking for a row when the page closes", () => {
    vi.useFakeTimers();
    const missing = vi.fn();
    const { unmount } = renderHook(() => useOpenRequest("mail", (item) => spotItem(item, missing)));
    act(() => openItem({ kind: "mail", id: "m1", title: "Bill" }));
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(missing).not.toHaveBeenCalled();
  });

  it("knows the page of each item", () => {
    expect(pageOf({ kind: "subscription", id: "mail:x", title: "" })).toBe("mail");
    expect(pageOf({ kind: "subscription", id: "rec:x", title: "" })).toBe("financials");
  });
});
