import { createVaultNote, fetchRawNote, fetchVaultNotes, saveVaultNote, vaultErrorCode } from "@/hooks/useVault";
import { dailyNotePath, mergeToday, parseToday, pickDailyFolder, type TodayEntry } from "@/lib/obsidian/dailyNote";
import { isDesktop } from "@/lib/native/platform";
import { readDrafts, writeDraft } from "@/lib/orbit/todayDraft";
import { trashVaultPath } from "@/lib/native/vaultNative";

export interface NoteChange {
  path: string;
  before: string | null;
  after: string;
}

export async function readNoteOrNull(path: string) {
  try {
    return await fetchRawNote(path);
  } catch (err) {
    if (vaultErrorCode(err) === "not_found") return null;
    throw err;
  }
}

/** Reads the note, writes what `change` returns, and starts again once if the file changed in between. */
export async function changeNote(path: string, change: (raw: string | null) => string): Promise<NoteChange> {
  for (let attempt = 0; ; attempt++) {
    const raw = await readNoteOrNull(path);
    const after = change(raw?.content ?? null);
    if (raw?.content === after) return { path, before: after, after };
    try {
      if (raw) await saveVaultNote({ path, content: after, expectedMtime: raw.mtime });
      else await createVaultNote({ path, content: after, overwrite: false });
      return { path, before: raw?.content ?? null, after };
    } catch (err) {
      if (attempt > 0 || vaultErrorCode(err) !== "conflict") throw err;
    }
  }
}

/** Puts a note back as it was. Refuses when it was edited since, so nothing newer is lost. */
export async function undoNoteChange({ path, before, after }: NoteChange): Promise<void> {
  if (before === after) return;
  const raw = await readNoteOrNull(path);
  if (!raw) return;
  if (raw.content !== after) throw new Error(`${path} was edited since, so it was left as it is`);
  if (before !== null) await saveVaultNote({ path, content: before, expectedMtime: raw.mtime });
  else if (isDesktop()) await trashVaultPath(path);
  else await saveVaultNote({ path, content: "", expectedMtime: raw.mtime });
}

export async function dailyPath(day: string): Promise<string> {
  return dailyNotePath(pickDailyFolder((await fetchVaultNotes()).map((n) => n.path)), day);
}

/** Changes the fields of a day's Today block, and the unsaved draft of that day when there is one. */
export async function changeDay(day: string, change: (entry: TodayEntry) => TodayEntry, text: (raw: string) => string = (raw) => raw): Promise<NoteChange> {
  const path = await dailyPath(day);
  const done = await changeNote(path, (raw) => text(mergeToday(raw, change(parseToday(raw ?? "")))));
  const draft = readDrafts()[day];
  if (draft?.path === path) writeDraft(day, { path, entry: change(draft.entry) });
  return done;
}

/** An existing folder with this name (the one nearest the top), or `fallback` when there is none. */
export const cleanVaultFolder = (text: string) => text.trim().replace(/^"|"$/g, "").replace(/\\/g, "/").replace(/\/{2,}/g, "/").replace(/^\/|\/$/g, "");

export function vaultFolderProblem(folder: string, paths: string[] | undefined): string | null {
  if (!folder) return null;
  if (/:/.test(folder) || folder.split("/").some((part) => part.startsWith("."))) return "Enter a folder inside your vault, such as career/x";
  return !paths || paths.some((path) => path.startsWith(`${folder}/`)) ? null : "Your vault has no notes in this folder";
}

export function findFolder(paths: string[], name: string, fallback: string): string {
  const found = new Set<string>();
  for (const path of paths) {
    const parts = path.split("/").slice(0, -1);
    const at = parts.findIndex((p) => p.toLowerCase() === name);
    if (at >= 0) found.add(parts.slice(0, at + 1).join("/"));
  }
  return [...found].sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b))[0] ?? fallback;
}
