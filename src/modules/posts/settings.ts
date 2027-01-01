import { useSyncExternalStore } from "react";
import { createListeners } from "@/lib/data/store";
import { readStored, writeStored } from "@/lib/data/stored";
import { cleanDir, dirProblem, NOT_A_PATH } from "./reels/settings";

export const MAX_DRAFTS = 10;
export const MAX_STUDY = 20;

function countSetting(key: string, max: number, usual: number) {
  const clean = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(1, Math.round(v))) : usual);
  const { emit, subscribe } = createListeners();
  return {
    get: () => clean(readStored<unknown>(key, usual)),
    set(count: string) {
      if (!count.trim()) return;
      writeStored(key, clean(Number(count)));
      emit();
    },
    subscribe,
  };
}

export const draftCount = countSetting("luna-posts-draft-count", MAX_DRAFTS, 5);
export const studyCount = countSetting("luna-posts-study-count", MAX_STUDY, 6);

export const useStudyCount = () => useSyncExternalStore(studyCount.subscribe, studyCount.get);
export const useDraftCount = () => useSyncExternalStore(draftCount.subscribe, draftCount.get);

const FOLDERS_KEY = "luna-posts-project-folders";
const MAX_FOLDERS = 20;
const { emit, subscribe } = createListeners();
let folders: string[] | null = null;

const setFolders = (next: string[]) => {
  folders = next;
  writeStored(FOLDERS_KEY, next);
  emit();
};

export const projectFolders = {
  get(): string[] {
    if (folders) return folders;
    const saved = readStored<unknown>(FOLDERS_KEY, []);
    return (folders = Array.isArray(saved) ? saved.filter((f): f is string => typeof f === "string") : []);
  },
  add(text: string): string | null {
    const dir = cleanDir(text);
    const now = projectFolders.get();
    const problem = dir ? dirProblem(dir) : NOT_A_PATH;
    if (problem) return problem;
    if (now.some((f) => f.toLowerCase() === dir.toLowerCase())) return "That folder is already listed";
    if (now.length >= MAX_FOLDERS) return `Up to ${MAX_FOLDERS} folders`;
    setFolders([...now, dir]);
    return null;
  },
  remove: (dir: string) => setFolders(projectFolders.get().filter((f) => f !== dir)),
  subscribe,
  _reset: () => (folders = null),
};

export const useProjectFolders = () => useSyncExternalStore(projectFolders.subscribe, projectFolders.get);
