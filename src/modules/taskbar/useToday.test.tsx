import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { Task } from "@/contexts/AppContext";
import { HABITS_QUERY_KEY } from "@/hooks/useHabits";
import { db } from "@/lib/data/localDb";
import { toLocalDateStr } from "@/lib/utils";

const h = vi.hoisted(() => ({ addTask: vi.fn(), completeTask: vi.fn(), fetchInbox: vi.fn(), fetchRepos: vi.fn(), tasks: [] as Task[], desktop: false }));

vi.mock("@/contexts/AppContext", () => {
  const none: never[] = [];
  return {
    useTasks: () => h.tasks,
    useTransactions: () => none,
    useFinancialCategories: () => none,
    useTaskCategories: () => none,
    useAppLoading: () => false,
    useAppActions: () => ({ addTask: h.addTask, completeTask: h.completeTask }),
  };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/hooks/useWeather", async (load) => ({ ...(await load<typeof import("@/hooks/useWeather")>()), useWeather: () => ({ data: undefined }) }));
vi.mock("@/lib/search/github", () => ({ fetchInbox: h.fetchInbox, fetchRepos: h.fetchRepos }));
vi.mock("@/lib/native/platform", async (load) => ({ ...(await load<typeof import("@/lib/native/platform")>()), isDesktop: () => h.desktop }));

const { useToday, useTodayActions } = await import("./useToday");

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

describe("useToday", () => {
  it("stays empty, stable and quiet while off", () => {
    const { result, rerender } = renderHook(() => useToday(false), { wrapper });
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
    expect(first.at).toBe(0);
    expect(h.fetchInbox).not.toHaveBeenCalled();
  });

  it("keeps the same object while nothing changed", () => {
    const { result, rerender } = renderHook(() => useToday(true), { wrapper });
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
    expect(first.pages.length).toBeGreaterThan(0);
    expect(first.tasks).toEqual({ today: 0, all: 0, upcoming: 0, items: [] });
    expect(first.packages).toContain("mail");
  });

  it("sends your repositories, even when the inbox cannot be read", async () => {
    h.desktop = true;
    h.fetchInbox.mockRejectedValue(new Error("rate limit"));
    h.fetchRepos.mockResolvedValue(["me/luna", "me/nova"]);
    const { result } = renderHook(() => useToday(true), { wrapper });
    await waitFor(() => expect(result.current.repos).toEqual(["me/luna", "me/nova"]));
    expect(result.current.github).toBeNull();
    h.desktop = false;
  });

  it("rejects with a readable message when a task is not saved", async () => {
    h.addTask.mockResolvedValue(null);
    const { result } = renderHook(() => useTodayActions(), { wrapper });
    await expect(result.current({ type: "quick-add", text: "milk at 1pm", day: "2026-12-11" })).rejects.toThrow("could not save the task");
    expect(h.addTask).toHaveBeenCalledWith(expect.objectContaining({ name: "milk", startTime: "13:00", endTime: "14:00", startDate: "2026-12-11" }));
  });

  it("saves two quick clicks on a habit in order", async () => {
    let on = false;
    const set = (to: boolean, ms: number) => new Promise((done) => setTimeout(() => done({ error: ((on = to), null) }), ms));
    const from = vi.spyOn(db, "from").mockReturnValue({
      upsert: () => set(true, 20),
      delete: () => ({ eq: () => ({ eq: () => set(false, 1) }) }),
      select: () => ({ eq: () => ({ eq: async () => ({ data: on ? [{}] : [], error: null }) }) }),
    } as never);
    const client = new QueryClient();
    client.setQueryData(HABITS_QUERY_KEY, { habits: [{ id: "h1", name: "Gym" }], checks: [] });
    const { result } = renderHook(() => useTodayActions(), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
    await Promise.all([result.current({ type: "habit", id: "h1", done: true }), result.current({ type: "habit", id: "h1", done: false })]);
    expect(on).toBe(false);
    from.mockRestore();
  });

  it("ticks a due task once and refuses one that is not due any more", async () => {
    const day = toLocalDateStr();
    const due = { id: "a", name: "Lab", startDate: day, startTime: "09:00", endDate: day, endTime: "10:00", priority: "medium", categoryId: "", completed: false } as Task;
    h.tasks = [due, { ...due, id: "b", startDate: "2999-01-01", endDate: "2999-01-01" }];
    const { result } = renderHook(() => useTodayActions(), { wrapper });
    await result.current({ type: "task-done", id: "a" });
    await expect(result.current({ type: "task-done", id: "b" })).rejects.toThrow("already done");
    const soon = toLocalDateStr(new Date(Date.now() + 2 * 86_400_000));
    const next = { ...due, id: "c", startDate: soon, endDate: soon };
    h.tasks = [next];
    await renderHook(() => useTodayActions(), { wrapper }).result.current({ type: "task-done", id: "c" });
    expect(h.completeTask.mock.calls).toEqual([[due], [next]]);
  });
});
