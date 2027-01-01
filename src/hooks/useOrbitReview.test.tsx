import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { periodContaining } from "@/lib/orbit/orbitReview";
import { useOrbitReview } from "./useOrbitReview";

const settled = { isLoading: false, errorUpdateCount: 0, error: null };
const notes = vi.hoisted(() => ({ isLoading: true, errorUpdateCount: 0, isError: false }));

vi.mock("@tanstack/react-query", () => ({ useQuery: () => settled }));
vi.mock("@/lib/data/localDb", () => ({ db: {} }));
vi.mock("@/contexts/AppContext", () => ({
  useAppLoading: () => false,
  useTasks: () => [],
  useTaskCategories: () => [],
  useFinancialCategories: () => [],
}));
vi.mock("@/lib/finance/fx", () => ({ useBaseTransactions: () => [] }));
vi.mock("@/hooks/useVault", () => ({ useVaultNotes: () => notes }));
vi.mock("@/hooks/useHabits", () => ({ useHabitsData: () => settled }));
vi.mock("@/hooks/useGoogleCalendar", () => ({ useCalendarStatus: () => settled, useCalendarEvents: () => settled }));

it("is loading on the first load only, not when a failed vault query is tried again", () => {
  const period = periodContaining("weekly", "2026-12-25");
  const { result, rerender } = renderHook(() => useOrbitReview(period));
  expect(result.current.loading).toBe(true);
  notes.errorUpdateCount = 1;
  rerender();
  expect(result.current.loading).toBe(false);
});
