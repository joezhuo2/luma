import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { fetchVaultNotes, useVaultNotes } from "@/hooks/useVault";
import { askAi } from "@/lib/ai/ai";
import { useTaskAi } from "@/lib/settings/taskAi";
import { changeNote, readNoteOrNull } from "@/lib/obsidian/noteFiles";
import { toLocalDateStr } from "@/lib/utils";
import type { VaultNote } from "@/lib/obsidian/vaultCore";
import { EVERY_NOTE } from "@/modules/jobs/useJobs";
import { errorText } from "@/modules/observatory/errorText";
import { readLessons, type Lessons } from "../lessons";
import { REEL_TYPE, repairNote } from "../model";
import { parseLessons } from "../postsAi";
import { guideNotes, isInside, signalFolders, useFolderChoice, type SignalFolders } from "../folders";
import { studiedFor } from "../studied";
import { readGuides, useLearner } from "../usePosts";
import { readReelComments, reelCommentsPath, type ReelComment } from "./comments";
import { MIN_REELS, ratedReels, reelLearnInput, reelLessonsNote, reelLessonsPath } from "./lessons";
import { INSTAGRAM, insideFolder, reelFrom, type Reel } from "./model";
import { reelSettings } from "./settings";

type Listed = Pick<VaultNote, "path" | "mtime" | "frontmatter">;

const isReelNote = (n: Listed) => n.frontmatter.type === REEL_TYPE;
const cache = new Map<string, { mtime: number; reel: Reel | null }>();

export async function readReel(path: string): Promise<Reel | null> {
  const raw = (await readNoteOrNull(path))?.content;
  if (!raw) return null;
  const fixed = repairNote(raw);
  const reel = reelFrom(path, fixed ? (await changeNote(path, (now) => (now && repairNote(now)) ?? now ?? fixed)).after : raw);
  return reel && { ...reel, video: insideFolder(reel.video, reelSettings.get().dir) };
}

export async function loadReels(notes: Listed[], folders: SignalFolders): Promise<Reel[]> {
  const reels = await Promise.all(
    notes.filter((n) => isReelNote(n) && isInside(folders, n.path)).map(async ({ path, mtime }) => {
      const known = cache.get(path);
      if (known?.mtime === mtime) return known.reel;
      const reel = await readReel(path);
      cache.set(path, { mtime, reel });
      return reel;
    }),
  );
  return reels.filter((r): r is Reel => !!r);
}

export const allReels = async (folders: SignalFolders) => loadReels(await fetchVaultNotes(), folders);

const NO_REELS: Reel[] = [];
const NO_COMMENTS: ReelComment[] = [];

export function useReels() {
  const listing = useVaultNotes(EVERY_NOTE);
  const notes = listing.data?.notes;
  const choice = useFolderChoice();
  const { listed, folders, guides, signature } = useMemo(() => {
    const paths = (notes ?? []).map((n) => n.path);
    const folders = signalFolders(paths, choice);
    const reels = (notes ?? []).filter((n) => isReelNote(n) && isInside(folders, n.path));
    return {
      listed: reels,
      folders,
      guides: guideNotes(paths, folders, INSTAGRAM),
      signature: reels.map((n) => `${n.path}:${n.mtime}`).sort().join("|"),
    };
  }, [notes, choice]);
  const query = useQuery({ queryKey: ["vault", "reels", signature], queryFn: () => loadReels(listed, folders), enabled: !!notes, placeholderData: keepPreviousData, staleTime: Infinity, gcTime: 60_000 });
  return { reels: query.data ?? NO_REELS, guides, loading: listing.isLoading || (!!notes && query.isLoading), error: query.data ? null : query.error };
}

function useNote<T>(name: string, path: string, read: (raw: string | null) => T, none: T, enabled: boolean) {
  const query = useQuery({ queryKey: ["vault", name, path], queryFn: async () => (await readNoteOrNull(path))?.content ?? null, enabled });
  const value = useMemo(() => {
    try {
      return { value: query.data === undefined ? none : read(query.data), broken: null };
    } catch (err) {
      return { value: none, broken: err };
    }
  }, [query.data, read, none]);
  return { value: value.value, read: query.isSuccess, loading: enabled && query.isLoading, error: value.broken ?? (query.data === undefined ? query.error : null) };
}

export const useReelComments = (folders: SignalFolders, enabled: boolean) => useNote("reel-comments", reelCommentsPath(folders), readReelComments, NO_COMMENTS, enabled);

const NO_LESSONS = { learned: "", updated: "" };
export const useReelLessons = (folders: SignalFolders, enabled: boolean) => useNote("reel-lessons", reelLessonsPath(folders), readLessons, NO_LESSONS, enabled);

export function useReelLearning({ reels, folders, guides, ready, onLearned }: { reels: Reel[]; folders: SignalFolders; guides: string[]; ready: boolean; onLearned: () => void }) {
  const ai = useTaskAi("signal-learn");
  return useLearner("reels", ready, async () => {
    let error: string | null = null;
    try {
      const path = reelLessonsPath(folders);
      let learned: Lessons | null = null;
      if (ai && ratedReels(reels).length >= MIN_REELS) {
        try {
          const read = async (at: string) => (await readNoteOrNull(at))?.content ?? null;
          const [before, studied, notes] = await Promise.all([read(path), studiedFor(folders, INSTAGRAM), readGuides(guides)]);
          learned = parseLessons(await askAi(reelLearnInput(ai, { reels, lessons: readLessons(before).learned, studied, notes })));
        } catch (err) {
          error = errorText(err);
        }
      }
      await changeNote(path, (raw) => reelLessonsNote(raw, reels, learned, toLocalDateStr()));
    } finally {
      onLearned();
    }
    return error;
  });
}
