import { useSyncExternalStore } from "react";
import { createListeners } from "@/lib/data/store";
import { readStored, writeStored } from "@/lib/data/stored";
import { homeFolder } from "@/modules/jobs/useJobs";
import { PLATFORMS, type Platform } from "./model";
import { INSTAGRAM, type Site } from "./reels/model";

export type SignalFolders = Record<Site | "shared", string>;
export type FolderName = keyof SignalFolders;
type SiteNote = "guide" | "rules" | "lessons" | "findings" | "studied" | "analysis" | "queue" | "comments" | "replies";

const KEY = "luna-posts-folders";
const NAMES: Record<FolderName, string> = { linkedin: "linkedin", x: "x", instagram: "reels", shared: "signal" };
const OLD_POSTS = /(^|\/)posts$/i;
const OLD_REELS = /^(.*(?:^|\/)posts)\/reels$/i;

const { emit, subscribe } = createListeners();
let chosen: Partial<SignalFolders> | null = null;

export const folderChoice = {
  get(): Partial<SignalFolders> {
    if (chosen) return chosen;
    const saved = readStored<Record<string, unknown> | null>(KEY, null) ?? {};
    return (chosen = Object.fromEntries((Object.keys(NAMES) as FolderName[]).flatMap((name) => (typeof saved[name] === "string" && saved[name] ? [[name, saved[name]]] : []))));
  },
  set(name: FolderName, folder: string) {
    const { [name]: _, ...rest } = folderChoice.get();
    chosen = folder ? { ...rest, [name]: folder } : rest;
    writeStored(KEY, Object.keys(chosen).length ? chosen : null);
    emit();
  },
  subscribe,
  _reset: () => (chosen = null),
};
export const useFolderChoice = () => useSyncExternalStore(folderChoice.subscribe, folderChoice.get);

const depth = (path: string) => path.split("/").length;

function ownFolder(paths: string[], name: string): string | undefined {
  const found = new Set(
    paths.flatMap((path) => {
      const parts = path.split("/");
      return parts.length > 1 && parts.at(-1)!.startsWith("_") && parts.at(-2)!.toLowerCase() === name ? [parts.slice(0, -1).join("/")] : [];
    }),
  );
  return [...found].sort((a, b) => depth(a) - depth(b) || a.localeCompare(b))[0];
}

export function signalFolders(paths: string[], picked: Partial<SignalFolders> = folderChoice.get()): SignalFolders {
  const old = homeFolder(paths, "posts", "Posts");
  const at = (name: FolderName, usual: string) => picked[name] ?? ownFolder(paths, NAMES[name]) ?? usual;
  return { linkedin: at("linkedin", old), x: at("x", old), instagram: at("instagram", `${old}/reels`), shared: at("shared", old) };
}

export const hasOwnFolder = (folders: SignalFolders, site: Site) => (site === INSTAGRAM ? !OLD_REELS.test(folders.instagram) : folders.x !== folders.linkedin && !OLD_POSTS.test(folders[site]));

export function siteNote(folders: SignalFolders, site: Site, name: SiteNote): string {
  const old = site === INSTAGRAM ? OLD_REELS.exec(folders.instagram)?.[1] : undefined;
  if (old) return `${old}/${name === "studied" ? "_studied" : `_reel-${name}`}.md`;
  return `${folders[site]}/_${name}.md`;
}

export const postFolders = (folders: SignalFolders): { folder: string; sites: Platform[] }[] =>
  [...new Set(PLATFORMS.map((p) => folders[p]))].map((folder) => ({ folder, sites: PLATFORMS.filter((p) => folders[p] === folder) }));

export const allFolders = (folders: SignalFolders) => [...new Set(Object.values(folders))];

export const isInside = (folders: SignalFolders, path: string) => allFolders(folders).some((folder) => path.startsWith(`${folder}/`));

const GUIDES: SiteNote[] = ["guide", "rules", "findings", "queue"];
const OLD_GUIDES = { post: /(^|\/)(x-scoreboard|post-performance-rules)\.md$/i, reel: /(^|\/)(?!_)[^/]*(?:video-machine|reel)[^/]*\.md$/i };

export function guideNotes(paths: string[], folders: SignalFolders, site: Site): string[] {
  if (hasOwnFolder(folders, site)) return GUIDES.map((name) => siteNote(folders, site, name)).filter((path) => paths.includes(path));
  return paths.filter((p) => (site === INSTAGRAM ? OLD_GUIDES.reel.test(p) && !isInside(folders, p) : OLD_GUIDES.post.test(p))).slice(0, 4);
}
