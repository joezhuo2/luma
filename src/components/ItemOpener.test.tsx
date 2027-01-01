import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { appUi } from "@/lib/app/appUi";
import { openItem } from "@/lib/items/openItem";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/contexts/AppContext", () => {
  const tasks = [{ id: "t1", name: "Essay" }];
  const transactions = [{ id: "x1", name: "Rent" }];
  return { useTasks: () => tasks, useTransactions: () => transactions };
});
const external = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/lib/native/platform", async (original) => ({ ...(await original<object>()), openExternal: external }));

import { ItemOpener } from "./ItemOpener";

const go = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  appUi.setOpenItem(null);
  appUi.setShowTaskForm(false);
  render(<ItemOpener onOpen={go} />);
});

const state = () => appUi.getState();

describe("open this item", () => {
  it("opens a task and a transaction in their forms", () => {
    act(() => openItem({ kind: "task", id: "t1", title: "" }));
    expect(state()).toMatchObject({ showTaskForm: true, editingTask: { id: "t1" }, openItem: null });
    act(() => openItem({ kind: "transaction", id: "x1", title: "" }));
    expect(state()).toMatchObject({ showTransactionForm: true, editingTransaction: { id: "x1" } });
    expect(go).not.toHaveBeenCalled();
  });

  it("opens a subscription in The Vault or The Courier, by where it came from", () => {
    act(() => openItem({ kind: "subscription", id: "rec:1", title: "Plan" }));
    expect(go).toHaveBeenLastCalledWith("financials");
    act(() => openItem({ kind: "subscription", id: "mail:acme", title: "Acme" }));
    expect(go).toHaveBeenLastCalledWith("mail");
  });

  it("says when the item is gone", () => {
    act(() => openItem({ kind: "task", id: "t2", title: "Old" }));
    expect(state()).toMatchObject({ showTaskForm: false, openItem: null });
    expect(toast.mock.calls.length + toast.error.mock.calls.length).toBe(1);
  });

  it("opens events, notes, topics and emails where they live", () => {
    act(() => openItem({ kind: "event", id: "e1", title: "Lab", meta: { calendarId: "c", date: "2026-12-31" } }));
    expect(state().openEvent).toEqual({ id: "e1", calendarId: "c", date: "2026-12-31" });
    expect(go).toHaveBeenLastCalledWith("calendar");
    act(() => openItem({ kind: "note", id: "Plan.md", title: "Plan" }));
    expect(state().selectedNotePath).toBe("Plan.md");
    act(() => openItem({ kind: "topic", id: "MATH101/limits", title: "Limits" }));
    expect(state().observatoryTarget).toMatchObject({ code: "MATH101", topic: "limits" });
    act(() => openItem({ kind: "mail", id: "a:1", title: "Hi", meta: { url: "https://mail.example/1" } }));
    expect(external).toHaveBeenCalledWith("https://mail.example/1");
  });

  it("leaves the request for a page that opens its own items", () => {
    act(() => openItem({ kind: "job", id: "Jobs/fern.md", title: "Fern" }));
    expect(go).toHaveBeenLastCalledWith("jobs");
    expect(state().openItem).toMatchObject({ id: "Jobs/fern.md" });
  });
});
