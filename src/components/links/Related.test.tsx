import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ItemRef } from "@/lib/items/items";

const state = vi.hoisted(() => ({ links: [] as { link: object; other: ItemRef }[], failed: false, tasks: [] as object[], live: new Map<string, object>(), all: [] as object[] }));
const remove = vi.fn();
const add = vi.fn();
const updateTask = vi.fn(async () => true);
vi.mock("@/contexts/AppContext", () => ({ useTasks: () => state.tasks, useAppActions: () => ({ updateTask }) }));
vi.mock("@/hooks/useItemLinks", () => ({ useRelated: () => ({ links: state.links, loading: false, failed: state.failed, retry: vi.fn() }), useLinkActions: () => ({ add, remove }) }));
vi.mock("@/hooks/useItems", () => ({
  useItems: () => ({ find: (r: ItemRef) => state.live.get(r.id), gone: (r: ItemRef) => r.id === "gone", all: state.all }),
  useLoadOnline: () => ({ loading: false }),
}));

import { appUi } from "@/lib/app/appUi";
import { leaveWhen } from "@/lib/items/openItem";
import { recordRecent, setRecentsOwner } from "@/lib/items/recents";
import { RelatedList } from "./Related";

const note: ItemRef = { kind: "note", id: "Plan.md", title: "Plan" };
const show = (item: ItemRef, leave?: () => boolean) =>
  render(
    <TooltipProvider>
      <RelatedList item={item} leave={leave} />
    </TooltipProvider>,
  );

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Object.assign(state, { links: [], failed: false, tasks: [], live: new Map(), all: [] });
  vi.clearAllMocks();
  appUi.setOpenItem(null);
});

describe("Related", () => {
  it("opens the linked item and shows its fact", () => {
    state.links = [{ link: {}, other: { kind: "transaction", id: "x1", title: "Old title" } }];
    state.live.set("x1", { kind: "transaction", id: "x1", title: "Rent", fact: "$900" });
    show(note);
    fireEvent.click(screen.getByRole("button", { name: /Rent.*\$900/ }));
    expect(appUi.getState().openItem).toMatchObject({ kind: "transaction", id: "x1" });
  });

  it("keeps the saved title of an item that is not loaded", () => {
    state.links = [{ link: {}, other: { kind: "mail", id: "a:1", title: "Invoice" } }];
    show(note);
    expect(screen.getByText("Invoice").closest("button")).toBeEnabled();
  });

  it("shows a deleted item as gone, not clickable, and still removable", () => {
    const link = {};
    state.links = [{ link, other: { kind: "task", id: "gone", title: "Old task" } }];
    show(note);
    expect(screen.getByText("Gone")).toBeInTheDocument();
    expect(screen.getByText("Old task").closest("button")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove the link to Old task" }));
    expect(remove).toHaveBeenCalledWith(link);
  });

  it("lists a task that has this note and unlinks it", async () => {
    state.tasks = [{ id: "t1", name: "Write it", notePath: "Plan.md" }];
    show(note);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Remove the link to Write it" })));
    expect(updateTask).toHaveBeenCalledWith("t1", { notePath: undefined });
  });

  it("stays put when a form has unsaved changes", () => {
    state.links = [{ link: {}, other: { kind: "job", id: "Jobs/fern.md", title: "Fern" } }];
    const close = vi.fn();
    const { unmount } = show(note, leaveWhen(true, close));
    fireEvent.click(screen.getByText("Fern"));
    expect(appUi.getState().openItem).toBeNull();
    expect(close).not.toHaveBeenCalled();
    unmount();
    show(note, leaveWhen(false, close));
    fireEvent.click(screen.getByText("Fern"));
    expect(close).toHaveBeenCalled();
    expect(appUi.getState().openItem).toMatchObject({ id: "Jobs/fern.md" });
  });

  it("picks from every section, last opened first, without what is linked", async () => {
    setRecentsOwner("me");
    recordRecent({ kind: "note", id: "Ideas.md", title: "Ideas" });
    state.links = [{ link: {}, other: { kind: "task", id: "t1", title: "Linked" } }];
    state.all = [{ kind: "task", id: "t1", title: "Linked" }, { kind: "job", id: "Jobs/fern.md", title: "Fern", at: new Date().toISOString() }, { kind: "note", id: "Ideas.md", title: "Ideas", at: "2020-01-01" }];
    show(note);
    fireEvent.click(screen.getByRole("button", { name: "Link an item" }));
    const names = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(names).toEqual([expect.stringContaining("Ideas"), expect.stringContaining("Fern")]);
    fireEvent.change(screen.getByPlaceholderText("Search every section"), { target: { value: "fer" } });
    fireEvent.click(await screen.findByRole("option", { name: /Fern/ }));
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ id: "Plan.md" }), expect.objectContaining({ kind: "job", id: "Jobs/fern.md" }));
  });

  it("says when the links could not be read", () => {
    state.failed = true;
    show(note);
    expect(screen.getByRole("alert")).toHaveTextContent("The links could not be read");
  });
});
