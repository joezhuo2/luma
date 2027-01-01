import { beforeEach, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { autoHabits } from "@/lib/orbit/autoHabits";
import { toLocalDateStr } from "@/lib/utils";

const upsert = vi.fn(async (_row?: unknown, _options?: unknown) => ({ error: null as null | { message: string } }));
const remove = vi.fn(async () => ({ error: null }));
const rows = [{ id: "h1", name: "Focus", color: "red", position: 0, created_at: "2026-01-01T12:00:00Z", archived_at: null }];
vi.mock("@/lib/data/localDb", () => ({
  db: {
    from: (table: string) => ({
      select: () => (table === "habits" ? Promise.resolve({ data: rows }) : { order: () => ({ limit: async () => ({ data: [] }) }) }),
      upsert,
      delete: () => ({ eq: () => ({ eq: remove }) }),
    }),
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" } }) }));
vi.mock("@/hooks/useVault", () => ({ useVaultNotes: () => ({ data: undefined }) }));
vi.mock("@/hooks/useOrbitReview", () => ({
  historyQuery: (from: string, to: string) => ({
    queryKey: ["orbit", "history", from, to],
    queryFn: async () => ({ completions: [], focus: [{ endedAt: new Date().toISOString(), seconds: 45 * 60 }] }),
  }),
}));

const { default: HabitAutoTicks } = await import("./HabitAutoTicks");
const { useHabitActions } = await import("@/hooks/useHabits");

const open = () => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <HabitAutoTicks />
      {children}
    </QueryClientProvider>
  );
  return renderHook(() => useHabitActions(), { wrapper });
};

beforeEach(() => {
  localStorage.clear();
  autoHabits._reset();
  upsert.mockClear();
  remove.mockClear();
});

it("ticks once, says why, and leaves the habit alone after it is unticked", async () => {
  const day = toLocalDateStr();
  autoHabits.setRule("h1", { kind: "focus", minutes: 30 });
  const { result } = open();
  await waitFor(() => expect(upsert).toHaveBeenCalledWith({ habit_id: "h1", day }, expect.anything()));
  expect(autoHabits.getState().decided[`h1|${day}`]).toBe("45 min of focus");

  await act(() => result.current.setToday("h1", false));
  await new Promise((r) => setTimeout(r, 30));
  expect(remove).toHaveBeenCalledTimes(1);
  expect(upsert).toHaveBeenCalledTimes(1);
});

it("does not try again at once when the write fails", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  upsert.mockResolvedValue({ error: { message: "offline" } });
  autoHabits.setRule("h1", { kind: "focus", minutes: 30 });
  open();
  await waitFor(() => expect(upsert).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 50));
  expect(upsert).toHaveBeenCalledTimes(1);
  expect(autoHabits.getState().decided).toEqual({});
});
