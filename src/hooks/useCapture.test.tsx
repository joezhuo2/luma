import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { toLocalDateStr } from "@/lib/utils";

const files = vi.hoisted(() => new Map<string, string>());
const tasks = vi.hoisted(() => ({ addTask: vi.fn(async () => "t1"), deleteTask: vi.fn() }));
vi.mock("@/contexts/AppContext", () => ({ useAppActions: () => tasks, useTasks: () => [], useTaskCategories: () => [] }));
vi.mock("@/lib/obsidian/noteFiles", async (real) => ({
  ...(await real<typeof import("@/lib/obsidian/noteFiles")>()),
  changeDay: async (_day: string, change: (e: object) => object, text: (raw: string) => string) => {
    const before = files.get("day") ?? null;
    change({ habits: [], mood: null, note: "" });
    files.set("day", text(before ?? ""));
    return { path: "day", before, after: files.get("day") };
  },
  undoNoteChange: async ({ path, before }: { path: string; before: string | null }) => void (before === null ? files.delete(path) : files.set(path, before)),
}));
vi.mock("@/hooks/useVault", async (real) => ({ ...(await real<typeof import("@/hooks/useVault")>()), fetchVaultNotes: async () => [] }));
vi.mock("@/hooks/useHabits", async (real) => ({ ...(await real<typeof import("@/hooks/useHabits")>()), fetchHabits: async () => [] }));

import { useCapture } from "./useCapture";

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
beforeEach(() => {
  files.clear();
  vi.clearAllMocks();
});

it("files a note and a task, then takes both back", async () => {
  const { result } = renderHook(() => useCapture(), { wrapper });
  const done = await result.current("x", [
    { kind: "note", text: "bench felt heavy" },
    { kind: "task", title: "follow up with Wafer", day: toLocalDateStr(), time: null },
  ]);
  expect(done.lines).toHaveLength(2);
  expect(files.get("day")).toContain("bench felt heavy");
  expect(tasks.addTask).toHaveBeenCalledTimes(1);
  await done.undo();
  expect(files.has("day")).toBe(false);
  expect(tasks.deleteTask).toHaveBeenCalledWith("t1");
});
