import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useVaultNotes } from "@/hooks/useVault";
import { applicationsIn } from "@/lib/orbit/autoHabits";
import { buildFinished, finishedMarkdown, githubCovers, type FinishedGroup } from "@/lib/orbit/finished";
import { useIsInstalled } from "@/lib/settings/installedModules";
import type { Review, ReviewPeriod } from "@/lib/orbit/orbitReview";
import { isDesktop } from "@/lib/native/platform";
import { toLocalDateStr } from "@/lib/utils";
import { useCourses } from "@/modules/observatory/useObservatory";
import { githubQuery, useOrbitMail } from "@/modules/orbit/sources";

export interface Finished {
  groups: FinishedGroup[];
  loading: boolean;
  githubError: Error | null;
  retryGithub: () => void;
}

/** Everything finished in the period. A source that fails or is not set up only leaves its own kind out. */
export function useFinished(period: ReviewPeriod, review: Review | null, enabled = true): Finished {
  const today = toLocalDateStr();
  const { start, end } = period;
  const studying = useIsInstalled("observatory");
  const github = useQuery({ ...githubQuery(start, end < today ? end : today), enabled: enabled && isDesktop() && githubCovers(period, today) });
  const { items: mail, loading: mailLoading } = useOrbitMail(enabled);
  const notes = useVaultNotes({ limit: 1_000_000 });
  const { courses } = useCourses();
  const tasks = review?.completedTitles;

  const groups = useMemo(
    () =>
      buildFinished({
        period: { start, end },
        github: github.data,
        tasks: tasks ?? [],
        courses: studying ? courses.map((c) => c.course) : [],
        applications: applicationsIn(mail ?? [], notes.data?.notes ?? [], start, end),
      }),
    [start, end, github.data, tasks, studying, courses, mail, notes.data],
  );
  return {
    groups,
    loading: !review || github.isLoading || mailLoading || notes.isLoading,
    githubError: github.isError && !github.data ? github.error : null,
    retryGithub: () => void github.refetch(),
  };
}

export function useFinishedMarkdown(period: ReviewPeriod, review: Review | null, enabled = true): { markdown: string | null; loading: boolean } {
  const { groups, loading } = useFinished(period, review, enabled);
  return { markdown: useMemo(() => finishedMarkdown(groups), [groups]), loading };
}
