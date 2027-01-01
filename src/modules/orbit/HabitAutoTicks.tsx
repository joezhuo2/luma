import { useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useHabitActions, useHabitsData } from "@/hooks/useHabits";
import { historyQuery } from "@/hooks/useOrbitReview";
import { useToday } from "@/hooks/useToday";
import { useVaultNotes } from "@/hooks/useVault";
import { applicationsIn, ticksDue, useAutoHabits, type AutoKind } from "@/lib/orbit/autoHabits";
import { dayOfInstant } from "@/lib/orbit/orbitReview";
import { isDesktop } from "@/lib/native/platform";
import { addDays } from "@/lib/utils";
import { githubQuery, useOrbitMail, usePcTimes } from "@/modules/orbit/sources";

const RETRY_MS = 15 * 60_000;

function AutoTicks({ kinds }: { kinds: Set<AutoKind> }) {
  const today = useToday();
  const yesterday = addDays(today, -1);
  const state = useAutoHabits();
  const habits = useHabitsData().data;
  const { setToday, setAmount } = useHabitActions();

  const applied = kinds.has("applied");
  const { items: mail } = useOrbitMail(applied);
  const notes = useVaultNotes({ limit: 1_000_000 }, applied).data?.notes;
  const times = usePcTimes(kinds.has("wake")).data;
  const commit = kinds.has("commit") && isDesktop();
  const commitsToday = useQuery({ ...githubQuery(today, today), enabled: commit }).data?.commits;
  const commitsYesterday = useQuery({ ...githubQuery(yesterday, yesterday), enabled: commit }).data?.commits;
  const focus = useQuery({ ...historyQuery(yesterday, today), enabled: kinds.has("focus") }).data?.focus;

  const due = useMemo(() => {
    if (!habits) return [];
    const applications = applied ? applicationsIn(mail ?? [], notes ?? [], yesterday, today) : undefined;
    const day = (d: string, commits: typeof commitsToday) => ({
      day: d,
      facts: {
        applications,
        commits,
        times,
        focusMinutes: focus && focus.filter((f) => dayOfInstant(f.endedAt) === d).reduce((sum, f) => sum + f.seconds, 0) / 60,
      },
    });
    return ticksDue(state, habits.habits, habits.checks, [day(yesterday, commitsYesterday), day(today, commitsToday)]);
  }, [habits, applied, mail, notes, times, focus, commitsToday, commitsYesterday, state, yesterday, today]);

  // A write that fails is undone, which makes its tick due again: wait before the next try.
  const tried = useRef(new Map<string, number>());
  useEffect(() => {
    for (const { habit, day, why } of due) {
      const key = `${habit.id}|${day}`;
      if (Date.now() - (tried.current.get(key) ?? 0) < RETRY_MS) continue;
      tried.current.set(key, Date.now());
      void (habit.target ? setAmount(habit.id, habit.target, day, why) : setToday(habit.id, true, day, why));
    }
  }, [due, setAmount, setToday]);

  return null;
}

/**
 * Ticks the habits that have a rule, for today and for yesterday. It looks
 * when its sources refresh, on a new day and when the window comes back to
 * the front, and does nothing while no habit has a rule.
 */
export default function HabitAutoTicks() {
  const { rules } = useAutoHabits();
  const kinds = useMemo(() => new Set(Object.values(rules).map((r) => r.kind)), [rules]);
  return kinds.size ? <AutoTicks kinds={kinds} /> : null;
}
