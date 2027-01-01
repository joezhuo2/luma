import type { KeymapAction } from "@/lib/settings/keymap";

export const VOYAGE_KEYS: KeymapAction[] = [
  { id: "voyage.new", category: "voyage", title: "Add application", defaultKey: "KeyN" },
  { id: "voyage.search", category: "voyage", title: "Search applications", defaultKey: "Slash" },
];
