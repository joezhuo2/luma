import type { KeymapAction } from "@/lib/settings/keymap";

export const ARCHIVE_KEYS: KeymapAction[] = [
  { id: "archive.newNote", category: "archive", title: "New note", defaultKey: "KeyN" },
  { id: "archive.search", category: "archive", title: "Search the vault", defaultKey: "Slash" },
  { id: "archive.saveNote", category: "archive", title: "Save the note you are editing", defaultKey: "Ctrl+KeyS", needsModifier: true },
];
