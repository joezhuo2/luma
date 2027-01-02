import type { SignalFolders } from "../folders";
import { fetchVaultNotes } from "@/hooks/useVault";
import { changeNote, readNoteOrNull, type NoteChange } from "@/lib/obsidian/noteFiles";
import { createNote, localNow } from "@/modules/jobs/noteBody";
import { signalChats } from "../chatStore";
import { syncProgress } from "../syncProgress";
import { saveCovers } from "./covers";
import { mergeReelComments, readReelComments, reelCommentsNote, reelCommentsPath } from "./comments";
import { addNewFiles, scanReels, type Found } from "./files";
import { planReels, type SeenReel } from "./match";
import { editReel, INSTAGRAM, isPost, reelNote, reelSlug, type Reel } from "./model";
import { reelSettings } from "./settings";
import { readStars, repoFor, repoNames, starsAround } from "./stars";
import { loadReels } from "./useReels";
import { errorText, plural } from "@/lib/values";

interface ReadReels {
  state: "done" | "signed-out" | "changed";
  posts: SeenReel[];
}

export interface ReelSync {
  changes: NoteChange[];
  added: number;
  updated: number;
  comments: number;
  problems: string[];
}

const DAY = 86_400_000;
const STARS_FOR_DAYS = 9;
async function readInstagram(name: string): Promise<ReadReels> {
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const stop = await listen<{ platform: string; found: number }>("posts-progress", ({ payload }) => payload.platform === INSTAGRAM && syncProgress.found(INSTAGRAM, "posts", payload.found));
  let found = 0;
  try {
    const page = await invoke<ReadReels>("reels_read", { name });
    found = page.posts.length;
    return page;
  } finally {
    stop();
    syncProgress.finish(INSTAGRAM, "posts", found);
  }
}

const wantsStars = (r: Reel, now: Date) => {
  if (isPost(r)) return false;
  const age = (now.getTime() - new Date(r.posted_at).getTime()) / DAY;
  return r.status === "posted" && !!r.posted_at && (r.stars_week === null || age < STARS_FOR_DAYS);
};

async function addStars(reels: Reel[], now: Date, result: ReelSync) {
  const due = reels.filter((r) => (r.project || r.repo) && wantsStars(r, now));
  if (!due.length) return;
  const names = due.some((r) => !r.repo) ? await repoNames() : [];
  const withRepo = due.flatMap((r) => {
    const repo = r.repo || repoFor(r.project, names);
    return repo ? [{ r, repo }] : [];
  });
  const stars = await readStars([...new Set(withRepo.map((x) => x.repo))]);
  for (const { r, repo } of withRepo) {
    const at = stars.get(repo.toLowerCase());
    const gained = at && starsAround(r.posted_at, at, now);
    if (!gained || (gained.stars_day === r.stars_day && gained.stars_week === r.stars_week && gained.stars_usual === r.stars_usual)) continue;
    result.changes.push(await changeNote(r.path, (raw) => editReel(raw, { ...gained, repo })));
  }
}

function joined(changes: NoteChange[]): NoteChange[] {
  const all = new Map<string, NoteChange>();
  for (const c of changes) all.set(c.path, { ...c, before: all.has(c.path) ? all.get(c.path)!.before : c.before });
  return [...all.values()];
}

let going: Promise<ReelSync> | null = null;

export const syncReels = (folders: SignalFolders): Promise<ReelSync> =>
  (going ??= sync(folders).finally(() => {
    going = null;
  }));

async function sync(folders: SignalFolders): Promise<ReelSync> {
  const { dir, name } = reelSettings.get();
  const result: ReelSync = { changes: [], added: 0, updated: 0, comments: 0, problems: [] };
  let found: Found[] = [];
  let sure = true;
  if (dir) {
    try {
      found = await scanReels(dir);
      if (signalChats.instagram.running() !== "run") result.added += await addNewFiles(folders, found);
    } catch (err) {
      sure = false;
      result.problems.push(`Reels folder: ${errorText(err)}`);
    }
  }
  if (!name) return result;
  let page: ReadReels;
  try {
    page = await readInstagram(name);
  } catch (err) {
    result.problems.push(`Instagram: ${errorText(err)}`);
    return result;
  }
  if (page.state !== "done" || !page.posts.length) {
    result.problems.push(page.state === "signed-out" ? "Instagram wants a sign-in. Open Instagram in The Portal, sign in, then sync again." : `Instagram: Luna found no reels on the page of @${name}.`);
    return result;
  }
  await saveCovers(page.posts).catch(() => result.problems.push("Instagram: the previews could not be saved on this computer. Sync again."));
  const notes = await fetchVaultNotes();
  const paths = notes.map((n) => n.path);
  const now = new Date();
  const { edits, adds } = planReels(await loadReels(notes, folders), found, page.posts, localNow(now), sure);
  let failed = 0;
  for (const { reel, fields, caption } of edits) {
    try {
      result.changes.push(await changeNote(reel.path, (raw) => editReel(raw, fields, caption)));
      result.updated++;
    } catch {
      failed++;
    }
  }
  for (const { fields, caption } of adds) {
    try {
      const after = reelNote(fields, caption);
      const path = await createNote(folders.instagram, reelSlug({ ...fields, text: caption }, fields.posted_at.slice(0, 10)), after, paths);
      paths.push(path);
      result.changes.push({ path, before: null, after });
      result.added++;
    } catch {
      failed++;
    }
  }
  if (failed) result.problems.push(`Instagram: ${plural(failed, "reel")} could not be saved to your vault.`);
  const said = page.posts.flatMap((p) => (p.said?.length ? [{ reel: p.code, said: p.said }] : []));
  if (said.length) {
    try {
      const path = reelCommentsPath(folders);
      const { added, changed } = mergeReelComments(readReelComments((await readNoteOrNull(path))?.content ?? null), said);
      if (changed) result.changes.push(await changeNote(path, (raw) => reelCommentsNote(raw, mergeReelComments(readReelComments(raw), said).list)));
      result.comments = added;
    } catch (err) {
      result.problems.push(`The comments on your reels could not be saved. ${errorText(err)}`);
    }
  }
  try {
    await addStars(await loadReels(await fetchVaultNotes(), folders), now, result);
  } catch (err) {
    result.problems.push(`GitHub stars: ${errorText(err)}`);
  }
  result.changes = joined(result.changes);
  return result;
}

