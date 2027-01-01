import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { mergeToday } from "@/lib/obsidian/dailyNote";

let files: Record<string, string> = {};
const raw = (path: string) => ({ path, content: files[path], mtime: 1 });
vi.mock("@/hooks/useVault", () => ({
  useVaultNotes: () => ({ data: { notes: Object.keys(files).map((path) => ({ path })) }, isLoading: false, isError: false }),
  useRawNote: (path: string | null) => ({ data: path ? raw(path) : undefined, isLoading: false }),
  fetchVaultNotes: async () => Object.keys(files).map((path) => ({ path })),
  fetchRawNote: async (path: string) => {
    if (!(path in files)) throw Object.assign(new Error("none"), { code: "not_found" });
    return raw(path);
  },
  saveVaultNote: async ({ path, content }: { path: string; content: string }) => void (files[path] = content),
  createVaultNote: async ({ path, content }: { path: string; content: string }) => void (files[path] = content),
  vaultErrorCode: (err: { code?: string }) => err?.code ?? null,
}));
vi.mock("@/hooks/useOrbitReview", () => ({
  historyQuery: (from: string, to: string) => ({
    queryKey: ["orbit", "history", from, to],
    queryFn: async () => ({ completions: [{ title: "Laundry", completedAt: `${from}T12:00:00` }], focus: [] }),
  }),
}));

const { DayDraftCard } = await import("./DayDraftCard");
const { dayDrafts } = await import("./draftDays");

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <DayDraftCard />
      </TooltipProvider>
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-26T09:00:00"), toFake: ["Date"] });
  localStorage.clear();
  dayDrafts._reset();
  files = { "Daily/2026-12-25.md": mergeToday("Typed in Obsidian\n", { focus: "Rest", mood: null, reflection: "" }) };
});

describe("DayDraftCard", () => {
  it("drafts yesterday, writes only on Accept, and keeps the rest of the note", async () => {
    open();
    const text = await screen.findByDisplayValue("- Finished 1 task: Laundry");
    expect(files["Daily/2026-12-25.md"]).not.toContain("luna:day");
    fireEvent.change(text, { target: { value: "Did the laundry." } });
    fireEvent.keyDown(screen.getByRole("slider", { name: "Mood" }), { key: "End" });
    fireEvent.click(screen.getByRole("button", { name: "tired" }));
    fireEvent.change(screen.getByPlaceholderText("Anything your apps could not see"), { target: { value: "Saw Sam" } });
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));

    await waitFor(() => expect(dayDrafts.getState().done).toEqual(["2026-12-25"]));
    const note = files["Daily/2026-12-25.md"];
    expect(note).toContain("Typed in Obsidian");
    expect(note).toContain("**Focus:** Rest\n**Mood:** 10/10\n**Mood tags:** tired");
    expect(note).toContain("## The day\n\nDid the laundry.\n\n**Notes:** Saw Sam");
  });

  it("writes nothing on Dismiss and does not offer the day again", async () => {
    const before = files["Daily/2026-12-25.md"];
    const first = open();
    fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
    first.unmount();
    open();
    expect(await screen.findByText(/No day is waiting/)).toBeInTheDocument();
    expect(files["Daily/2026-12-25.md"]).toBe(before);
  });

  it("passes over a day whose note has its section already, and hides when switched off", async () => {
    files["Daily/2026-12-25.md"] += "\n<!-- luna:day -->\nx\n<!-- /luna:day -->\n";
    open();
    await waitFor(() => expect(dayDrafts.getState().done).toEqual(["2026-12-25"]));
    act(() => {
      dayDrafts._reset();
      dayDrafts.setOn(false);
    });
    expect(await screen.findByText(/switched off/)).toBeInTheDocument();
  });
});
