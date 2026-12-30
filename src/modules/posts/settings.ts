import { useSyncExternalStore } from "react";
import { readStored, writeStored } from "@/modules/jobs/stored";

export const MAX_DRAFTS = 10;
const DEFAULT_DRAFTS = 5;
const KEY = "luna-posts-draft-count";

const clean = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.min(MAX_DRAFTS, Math.max(1, Math.round(v))) : DEFAULT_DRAFTS);

const listeners = new Set<() => void>();

export const draftCount = {
  get: () => clean(readStored<unknown>(KEY, DEFAULT_DRAFTS)),
  set(count: string) {
    if (!count.trim()) return;
    writeStored(KEY, clean(Number(count)));
    listeners.forEach((l) => l());
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

export const useDraftCount = () => useSyncExternalStore(draftCount.subscribe, draftCount.get);

const FOLDERS_KEY = "luna-posts-project-folders";
export const MAX_FOLDERS = 20;
const folderListeners = new Set<() => void>();
let folders: string[] | null = null;

const setFolders = (next: string[]) => {
  folders = next;
  writeStored(FOLDERS_KEY, next);
  folderListeners.forEach((l) => l());
};

export const projectFolders = {
  get(): string[] {
    if (folders) return folders;
    const saved = readStored<unknown>(FOLDERS_KEY, []);
    return (folders = Array.isArray(saved) ? saved.filter((f): f is string => typeof f === "string") : []);
  },
  add(text: string): string | null {
    const dir = text.trim().replace(/^"|"$/g, "").replace(/[\\/]+$/, "");
    const now = projectFolders.get();
    if (!/^(?:[a-z]:[\\/]|\\\\[^\\]+\\[^\\]+\\|\/)[^\\/]/i.test(dir)) return "Paste the full path of a folder";
    if (/[()[\]{}*?!]/.test(dir)) return "Folder names with ( ) [ ] { } * ? ! can't be used";
    if (now.some((f) => f.toLowerCase() === dir.toLowerCase())) return "That folder is already listed";
    if (now.length >= MAX_FOLDERS) return `Up to ${MAX_FOLDERS} folders`;
    setFolders([...now, dir]);
    return null;
  },
  remove: (dir: string) => setFolders(projectFolders.get().filter((f) => f !== dir)),
  subscribe(listener: () => void) {
    folderListeners.add(listener);
    return () => void folderListeners.delete(listener);
  },
  _reset: () => (folders = null),
};

export const useProjectFolders = () => useSyncExternalStore(projectFolders.subscribe, projectFolders.get);
