import { useMemo } from "react";
import { useRawNotes, useVaultNotes } from "@/hooks/useVault";
import { dailyNotePath, parseToday, pickDailyFolder, type TodayEntry } from "@/lib/obsidian/dailyNote";
import type { Review } from "@/lib/orbit/orbitReview";

/** The Today entries of the review's days, by day. */
export function useDayEntries(review: Review, on = true): { entries: Map<string, TodayEntry>; loading: boolean; failed: boolean } {
  const notes = useVaultNotes({ limit: 1_000_000 });
  const yearly = review.period.kind === "yearly";
  const paths = useMemo(() => {
    if (!on || !notes.data) return [];
    const all = notes.data.notes.map((n) => n.path);
    const folder = pickDailyFolder(all);
    const have = new Set(all);
    return review.focusByDay.map((d) => ({ day: d.day, path: dailyNotePath(folder, d.day) })).filter((d) => have.has(d.path));
  }, [on, notes.data, review.focusByDay]);
  const raw = useRawNotes(useMemo(() => paths.map((p) => p.path), [paths]));
  const entries = useMemo(
    () => new Map((raw.loading ? [] : paths).flatMap(({ day }, i) => (raw.contents[i] == null ? [] : [[day, parseToday(raw.contents[i] as string)] as const]))),
    [paths, raw.contents, raw.loading],
  );
  return { entries, loading: notes.isLoading || raw.loading, failed: notes.isError };
}
