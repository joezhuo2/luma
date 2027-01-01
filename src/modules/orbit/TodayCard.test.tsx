import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { appActivity } from "@/lib/app/appActivity";
import { EMPTY_ENTRY, mergeToday } from "@/lib/obsidian/dailyNote";
import { readDrafts, writeDraft } from "@/lib/orbit/todayDraft";
import { TodayCard } from "./TodayCard";

const vault = vi.hoisted(() => ({ notes: { notes: [] as { path: string; mtime: number }[] }, raw: {} as Record<string, { content: string; mtime: number }> }));
vi.mock("@/hooks/useVault", () => ({
  useVaultNotes: () => ({ data: vault.notes }),
  useRawNote: (path: string | null) => ({ data: path ? vault.raw[path] : undefined, isError: false, refetch: vi.fn() }),
  useSaveNote: () => ({ mutate: vi.fn(), isPending: false }),
  useCreateNote: () => ({ mutate: vi.fn(), isPending: false }),
  vaultErrorCode: () => null,
}));
vi.mock("@/hooks/useHabits", () => ({ useHabitsData: () => ({ data: undefined }) }));
vi.mock("./sources", () => ({ usePcTimes: () => ({ data: undefined }) }));
vi.mock("./MoodSettings", () => ({ MoodSettings: () => null }));
vi.mock("./PastDrafts", () => ({ PastDrafts: () => null }));

afterEach(() => {
  act(() => appActivity._setWindowShown(true));
  vi.useRealTimers();
});

it("moves to the new day while hidden, so an auto-saved entry does not come back as a draft", () => {
  vi.useFakeTimers({ now: new Date("2026-10-14T23:50:00") });
  localStorage.clear();
  const old = "Daily/2026-10-14.md";
  const blank = mergeToday(null, EMPTY_ENTRY);
  vault.notes = { notes: [{ path: old, mtime: 1 }] };
  vault.raw = { [old]: { content: blank, mtime: 1 }, "Daily/2026-10-15.md": { content: blank, mtime: 1 } };
  const card = () => (
    <TooltipProvider>
      <TodayCard w={3} h={2} settings={{}} />
    </TooltipProvider>
  );
  const { rerender } = render(card());
  fireEvent.change(screen.getByLabelText("Focus"), { target: { value: "Ship it" } });
  const draft = readDrafts()["2026-10-14"];
  expect(draft.entry.focus).toBe("Ship it");

  act(() => appActivity._setWindowShown(false));
  act(() => vi.advanceTimersByTime(11 * 60_000));
  writeDraft("2026-10-14", null);
  vault.raw = { ...vault.raw, [old]: { content: mergeToday(blank, draft.entry), mtime: 2 } };
  vault.notes = { notes: [{ path: old, mtime: 2 }] };
  rerender(card());

  expect(readDrafts()).toEqual({});
  expect(screen.getByLabelText("Focus")).toHaveValue("");
  expect(screen.getByText(/Oct 15/)).toBeInTheDocument();
});
