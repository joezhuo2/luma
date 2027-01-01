import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { appUi } from "@/lib/app/appUi";
import { sendTo } from "@/lib/items/sendTo";

const add = vi.hoisted(() => vi.fn());
const mutate = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useItemLinks", () => ({ useLinkActions: () => ({ add }) }));
vi.mock("@/hooks/usePortal", () => ({ usePortalOcclusion: () => {} }));
vi.mock("@/hooks/useVault", () => ({ useQuickAdd: () => ({ mutate, reset: () => {}, isPending: false }), useVaultNotes: () => ({ data: undefined }) }));

import QuickAddDialog from "./QuickAddDialog";

beforeEach(() => {
  vi.clearAllMocks();
  appUi.setShowQuickAdd(false);
  render(<QuickAddDialog />);
  act(() => sendTo("note", { kind: "task", id: "t1", title: "Plan the trip", info: { text: "Book it" } }));
});

describe("a note made from an item", () => {
  it("opens filled in and links the note once it is saved", () => {
    expect(screen.getByDisplayValue(/From task: Plan the trip/)).toBeInTheDocument();
    expect(screen.getByDisplayValue("Plan the trip.md")).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^(Add|Save|Append)/ }));
    expect(add).not.toHaveBeenCalled();
    act(() => mutate.mock.calls[0][1].onSuccess({ path: "Plan the trip.md", created: true, tagsAdded: [] }));
    expect(add).toHaveBeenCalledWith({ kind: "note", id: "Plan the trip.md", title: "Plan the trip" }, expect.objectContaining({ kind: "task", id: "t1" }));
    expect(appUi.getState().draft).toBeNull();
  });

  it("leaves nothing when cancelled", () => {
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(appUi.getState()).toMatchObject({ draft: null, quickAddDraft: "", showQuickAdd: false });
    expect(mutate).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
  });
});
