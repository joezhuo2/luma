import { dailyNotePath, mergeToday, parseToday, pickDailyFolder } from "@/lib/obsidian/dailyNote";
import { toLocalDateStr } from "@/lib/utils";
import { NativeVaultError, createNoteNative, importVaultFile, listNotesNative, readRawNoteNative, saveNoteNative, type RawNote } from "@/lib/native/vaultNative";
import { attachmentPath, composeNote, parseNoteFile } from "./snapshot";
import type { NoteAction } from "./types";

async function notePath(file: string): Promise<string> {
  if (!file.trim()) return dailyNotePath(pickDailyFolder((await listNotesNative()).map((n) => n.path)), toLocalDateStr());
  const parsed = parseNoteFile(file);
  if ("error" in parsed) throw new Error(parsed.error);
  return parsed.path;
}

export async function writeNote({ file, tags, text: typed, attachments = [] }: Omit<NoteAction, "type">): Promise<string> {
  if (!typed.trim() && !attachments.length) throw new Error("Note is empty");
  const path = await notePath(file);
  const embeds: string[] = [];
  for (const source of attachments) {
    const saved = await importVaultFile(source, attachmentPath(path, source)).catch((err) => {
      if (!(err instanceof NativeVaultError && err.code === "conflict")) throw err;
      return importVaultFile(source, attachmentPath(path, source, `-${Date.now()}`));
    });
    embeds.push(`![[${saved.path}]]`);
  }
  let existing: RawNote | null = null;
  try {
    existing = await readRawNoteNative(path);
  } catch (err) {
    if (!(err instanceof NativeVaultError && err.code === "not_found")) throw err;
  }
  const before = existing?.content ?? (file.trim() ? null : mergeToday(null, parseToday("")));
  const content = composeNote(before, [typed.trim(), embeds.join("\n")].filter(Boolean).join("\n\n"), tags);
  const written = existing
    ? await saveNoteNative({ path, content, expectedMtime: existing.mtime })
    : await createNoteNative({ path, content, overwrite: false });
  return written.path;
}
