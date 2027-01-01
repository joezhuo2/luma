import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readDrafts, writeDraft } from "@/lib/orbit/todayDraft";

const vault = vi.hoisted(() => ({ fetchRawNote: vi.fn(), saveVaultNote: vi.fn(), createVaultNote: vi.fn() }));
vi.mock("@/hooks/useVault", () => ({
  ...vault,
  useVaultNotes: () => ({ data: undefined }),
  vaultErrorCode: (err: { code?: string }) => err.code ?? null,
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const { PastDrafts } = await import("./PastDrafts");

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PastDrafts today={day(0)} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  writeDraft(day(-1), { path: "Daily/y.md", entry: { focus: "Ship it", mood: null, reflection: "" } });
  writeDraft(day(0), { path: "Daily/t.md", entry: { focus: "Rest", mood: null, reflection: "" } });
});

describe("PastDrafts", () => {
  it("saves yesterday's entry to yesterday's note", async () => {
    vault.fetchRawNote.mockRejectedValue({ code: "not_found" });
    vault.createVaultNote.mockResolvedValue({});
    show();
    expect(screen.getByText(/Ship it/)).toBeInTheDocument();
    expect(screen.queryByText(/Rest/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByText(/Ship it/)).toBeNull());
    expect(vault.createVaultNote).toHaveBeenCalledWith(expect.objectContaining({ path: "Daily/y.md", overwrite: false }));
    expect(Object.keys(readDrafts())).toEqual([day(0)]);
  });

  it("keeps the entry when the save fails, and drops it on Discard", async () => {
    vault.fetchRawNote.mockRejectedValue(new Error("offline"));
    show();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeEnabled());
    expect(readDrafts()[day(-1)]).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.queryByText(/Ship it/)).toBeNull();
    expect(readDrafts()[day(-1)]).toBeUndefined();
  });

  it("ignores a broken stored entry", () => {
    localStorage.setItem("luna-orbit-today-drafts", JSON.stringify({ [day(-1)]: { path: "x.md" }, [day(-2)]: null }));
    show();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });
});
