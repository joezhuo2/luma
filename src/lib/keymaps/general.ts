import type { KeymapAction } from "@/lib/settings/keymap";

export const SEARCH_ACTION_ID = "general.openSearch";
export const NEXT_PRESET_ACTION_ID = "general.nextPreset";
export const PRIVACY_ACTION_ID = "general.togglePrivacy";

export const GENERAL_KEYS: KeymapAction[] = [
  { id: SEARCH_ACTION_ID, category: "general", title: "Open search bar", defaultKey: "Ctrl+KeyK" },
  { id: "general.nextPage", category: "general", title: "Next page", defaultKey: "KeyJ" },
  { id: "general.previousPage", category: "general", title: "Previous page", defaultKey: "KeyK" },
  { id: PRIVACY_ACTION_ID, category: "general", title: "Toggle privacy mode (hold to peek)", defaultKey: "Ctrl+Shift+KeyH" },
  { id: NEXT_PRESET_ACTION_ID, category: "general", title: "Next layout preset", defaultKey: "Shift+KeyL" },
  { id: "general.quickAddSave", category: "general", title: "Save in quick add", defaultKey: "Ctrl+Enter", scope: "quick-add", needsModifier: true },
];
