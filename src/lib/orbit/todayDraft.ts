import { createVaultNote, fetchRawNote, saveVaultNote, vaultErrorCode } from "@/hooks/useVault";
import { mergeToday, toMood, type TodayEntry } from "@/lib/notes/dailyNote";

const KEY = "luna-orbit-today-drafts";
const KEEP_DAYS = 14;

export interface TodayDraft {
  path: string;
  entry: TodayEntry;
}

export type TodayDrafts = Record<string, TodayDraft>;

export function readDrafts(): TodayDrafts {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    const drafts: TodayDrafts = parsed && typeof parsed === "object" ? parsed : {};
    for (const draft of Object.values(drafts)) if (draft?.entry) draft.entry.mood = toMood(draft.entry.mood);
    return drafts;
  } catch {
    return {};
  }
}

/** Sets (or, with null, clears) the day's unsaved entry, dropping drafts older than two weeks. */
export function writeDraft(day: string, draft: TodayDraft | null, now = new Date()) {
  const cutoff = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  const drafts = Object.fromEntries(Object.entries(readDrafts()).filter(([d]) => d !== day && d >= cutoff));
  if (draft) drafts[day] = draft;
  try {
    localStorage.setItem(KEY, JSON.stringify(drafts));
  } catch {
    // Storage blocked: the entry lives only until the card closes.
  }
}

export async function saveDraft(day: string, { path, entry }: TodayDraft) {
  try {
    const raw = await fetchRawNote(path);
    await saveVaultNote({ path, content: mergeToday(raw.content, entry), expectedMtime: raw.mtime });
  } catch (err) {
    if (vaultErrorCode(err) !== "not_found") throw err;
    await createVaultNote({ path, content: mergeToday(null, entry), overwrite: false });
  }
  writeDraft(day, null);
}

export const pastDrafts = (drafts: TodayDrafts, today: string) => Object.entries(drafts).filter(([day, draft]) => day < today && !!draft?.path && !!draft.entry);
