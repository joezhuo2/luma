import type { SignalFolders } from "../folders";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchVaultNotes } from "@/hooks/useVault";
import { isDesktop } from "@/lib/native/platform";
import { toLocalDateStr } from "@/lib/utils";
import { createNote } from "@/modules/jobs/noteBody";
import { errorText } from "@/modules/observatory/errorText";
import { EMPTY_REEL, reelNote, reelSlug, type Reel, type ReelFields } from "./model";
import { loadReels } from "./useReels";

export interface Opening {
  video: string;
  cover: string | null;
}

export interface Found {
  project: string;
  name: string;
  openings: Opening[];
  seconds: number | null;
  changed: number;
  hook: string;
  word: string;
  text: string;
}

const call = async <T,>(command: string, args: Record<string, unknown>) => (await import("@tauri-apps/api/core")).invoke<T>(command, args);

export const scanReels = (dir: string) => call<Found[]>("reels_scan", { dir });
export const showFile = (dir: string, path: string) => call<void>("reels_show", { dir, path });

export const FILES_KEY = ["reels", "files"];

export const useReelFiles = (dir: string, enabled: boolean) => useQuery({ queryKey: [...FILES_KEY, dir], queryFn: () => scanReels(dir), enabled: enabled && !!dir && isDesktop(), staleTime: 30_000, retry: false });

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export const filesOf = (reel: Pick<Reel, "video">, found: Found[]) => (reel.video ? found.find((f) => f.openings.some((o) => same(o.video, reel.video))) : undefined);

export const newFiles = (found: Found[], reels: Reel[]) => found.filter((f) => !reels.some((r) => r.video && f.openings.some((o) => same(o.video, r.video))));

export const reelOf = (f: Found): ReelFields => ({ ...EMPTY_REEL, project: f.project, hook: f.hook, idea: f.hook ? "" : f.name, video: f.openings[0].video, seconds: f.seconds, keyword: f.word });

let adding: Promise<number> | null = null;

export const addNewFiles = (folders: SignalFolders, found: Found[]): Promise<number> =>
  (adding ??= (async () => {
    const notes = await fetchVaultNotes();
    const taken = notes.map((n) => n.path);
    const fresh = newFiles(found, await loadReels(notes, folders));
    for (const f of fresh) {
      const fields = reelOf(f);
      const day = f.changed ? toLocalDateStr(new Date(f.changed)) : toLocalDateStr();
      taken.push(await createNote(folders.instagram, reelSlug({ ...fields, text: "" }, day), reelNote(fields, ""), taken));
    }
    return fresh.length;
  })().finally(() => {
    adding = null;
  }));

const TYPES: Record<string, string> = { mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

export function useMedia(dir: string, path: string | null, version = 0): { url: string | null; error: string | null } {
  const [media, setMedia] = useState<{ path: string; url: string | null; error: string | null } | null>(null);
  useEffect(() => {
    if (!path || !dir) return;
    let gone = false;
    let url = "";
    call<ArrayBuffer>("reels_file", { dir, path }).then(
      (bytes) => {
        if (gone) return;
        url = URL.createObjectURL(new Blob([bytes], { type: TYPES[path.split(".").pop()!.toLowerCase()] }));
        setMedia({ path, url, error: null });
      },
      (err: unknown) => !gone && setMedia({ path, url: null, error: errorText(err) }),
    );
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [dir, path, version]);
  return media && media.path === path ? media : { url: null, error: null };
}
