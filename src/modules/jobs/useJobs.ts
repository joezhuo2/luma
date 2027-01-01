import { useMemo } from "react";
import { useVaultNotes } from "@/hooks/useVault";
import { useMailDigest, useMailStatus } from "@/hooks/useMail";
import { useIsInstalled } from "@/lib/settings/installedModules";
import { mailWasConnected, type MailItem } from "@/lib/mail/mail";
import { findFolder } from "@/lib/obsidian/noteFiles";
import { usesSidecar } from "@/lib/native/platform";
import { jobFrom, type Job } from "./model";
import { useSkillChoice } from "./skill";

export const EVERY_NOTE = { limit: 100_000 };

export const homeFolder = (paths: string[], name: string, fallback: string) =>
  findFolder(paths, name, paths.some((p) => p.toLowerCase().startsWith("career/")) ? `career/${name}` : fallback);

export function useJobs() {
  const listing = useVaultNotes(EVERY_NOTE);
  const notes = listing.data?.notes;
  const { notes: picked } = useSkillChoice();
  return useMemo(() => {
    const paths = (notes ?? []).map((n) => n.path);
    const folder = picked || homeFolder(paths, "jobs", "Jobs");
    const mine = (path: string) => !path.startsWith(`${folder}/me/`) && (!picked || path.startsWith(`${folder}/`));
    return {
      jobs: (notes ?? []).flatMap((n): Job | Job[] => (mine(n.path) && jobFrom(n)) || []),
      paths,
      folder,
      loading: listing.isLoading,
      error: notes ? null : listing.error,
    };
  }, [notes, picked, listing.isLoading, listing.error]);
}

const NONE: MailItem[] = [];

export function useJobMail(): MailItem[] {
  const installed = useIsInstalled("mail");
  const status = useMailStatus(installed && (!usesSidecar() || mailWasConnected()));
  const digest = useMailDigest(installed ? status.data?.accounts : undefined);
  return installed ? (digest.data?.items ?? NONE) : NONE;
}
