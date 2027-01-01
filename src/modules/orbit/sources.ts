import { useQuery } from "@tanstack/react-query";
import { useMailDigest, useMailStatus } from "@/hooks/useMail";
import { fetchGithubActivity, fetchPcTimes } from "@/lib/orbit/activity";
import { useIsInstalled } from "@/lib/settings/installedModules";
import { mailWasConnected } from "@/lib/mail/mail";
import { isDesktop, usesSidecar } from "@/lib/native/platform";

/** Reading GitHub starts the GitHub CLI, so a range is asked for at most every quarter of an hour. */
export const githubQuery = (start: string, end: string) => ({
  queryKey: ["github-activity", start, end],
  queryFn: () => fetchGithubActivity(start, end),
  staleTime: 15 * 60_000,
  retry: false,
});

export const pcTimesQuery = { queryKey: ["pc-times"], queryFn: fetchPcTimes, staleTime: 5 * 60_000, retry: false };

export const usePcTimes = (enabled = true) => useQuery({ ...pcTimesQuery, enabled: enabled && isDesktop() });

/** The Courier's sorted mail, when it is installed and signed in. */
export function useOrbitMail(enabled = true) {
  const on = useIsInstalled("mail") && enabled && (!usesSidecar() || mailWasConnected());
  const status = useMailStatus(on);
  const digest = useMailDigest(on ? status.data?.accounts : undefined);
  return { items: digest.data?.items, loading: status.isLoading || digest.isLoading };
}
