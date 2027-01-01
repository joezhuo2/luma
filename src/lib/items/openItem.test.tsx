import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appUi } from "../app/appUi";
import type { Task } from "@/contexts/AppContext";
import { leaveWhen, openItem, openTask, pageOf, useFormLeave, useOpened, useOpenRequest } from "./openItem";
import { sendTo } from "./sendTo";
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

  it("offers the item below again once the form over it closes", () => {
    const at = () => appUi.getState().opened?.item.title;
    const below = renderHook(({ title }) => useOpened({ kind: "note", id: "a.md", title }), { initialProps: { title: "Below" } });
    const above = renderHook(() => useOpened({ kind: "task", id: "t1", title: "Above" }));
    below.rerender({ title: "Renamed" });
    expect(at()).toBe("Above");
    above.unmount();
    expect(at()).toBe("Renamed");
    below.unmount();
    expect(at()).toBeUndefined();
  });

  it("keeps a form with typed text when something else is opened over it", () => {
    const close = vi.fn(() => appUi.setShowTaskForm(false));
    openTask(null);
    const { rerender, unmount } = renderHook(({ dirty }) => useFormLeave("task", leaveWhen(dirty, close)), { initialProps: { dirty: true } });
    expect(openTask({ id: "t1" } as Task)).toBe(false);
    expect(sendTo("task", { kind: "mail", id: "m1", title: "Bill" })).toBe(false);
    expect(appUi.getState()).toMatchObject({ showTaskForm: true, editingTask: null, draft: null });
    expect(close).not.toHaveBeenCalled();
    const run = appUi.getState().formRuns.task;
    rerender({ dirty: false });
    expect(sendTo("task", { kind: "mail", id: "m1", title: "Bill" })).toBe(true);
    expect(appUi.getState()).toMatchObject({ showTaskForm: true, draft: { target: "task" }, formRuns: { task: run + 1 } });
    expect(openTask({ id: "t1" } as Task)).toBe(true);
    expect(appUi.getState()).toMatchObject({ editingTask: { id: "t1" }, draft: null });
    unmount();
    appUi.reset();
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
