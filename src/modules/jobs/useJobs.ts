import { useMemo } from "react";
import { useVaultNotes } from "@/hooks/useVault";
import { useMailDigest, useMailStatus } from "@/hooks/useMail";
import { useIsInstalled } from "@/lib/settings/installedModules";
import { mailWasConnected, type MailItem } from "@/lib/mail/mail";
import { findFolder } from "@/lib/obsidian/noteFiles";
import { usesSidecar } from "@/lib/native/platform";
import { jobFrom, type Job } from "./model";

export const EVERY_NOTE = { limit: 100_000 };

export const homeFolder = (paths: string[], name: string, fallback: string) =>
  findFolder(paths, name, paths.some((p) => p.toLowerCase().startsWith("career/")) ? `career/${name}` : fallback);

export function useJobs() {
  const listing = useVaultNotes(EVERY_NOTE);
  const notes = listing.data?.notes;
  return useMemo(() => {
    const paths = (notes ?? []).map((n) => n.path);
    return {
      jobs: (notes ?? []).flatMap((n): Job | Job[] => jobFrom(n) ?? []),
      paths,
      folder: homeFolder(paths, "jobs", "Jobs"),
      loading: listing.isLoading,
      error: notes ? null : listing.error,
    };
  }, [notes, listing.isLoading, listing.error]);
}

const NONE: MailItem[] = [];

export function useJobMail(): MailItem[] {
  const installed = useIsInstalled("mail");
  const status = useMailStatus(installed && (!usesSidecar() || mailWasConnected()));
  const digest = useMailDigest(installed ? status.data?.accounts : undefined);
  return installed ? (digest.data?.items ?? NONE) : NONE;
}
