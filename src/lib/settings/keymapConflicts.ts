import { HOTKEY_COPY, type HotkeyAction } from "@/lib/native/hotkey";
import { KEYMAP, KEYMAP_CATEGORY_LABELS, bindingFor, type KeymapAction } from "@/lib/settings/keymap";
import { SEARCH_ACTION_ID } from "@/lib/keymaps/general";

export type GlobalKeys = Partial<Record<HotkeyAction, { accelerator: string }>>;

const EDIT_KEYS: Record<string, string> = {
  "Ctrl+KeyA": "Select all",
  "Ctrl+KeyC": "Copy",
  "Ctrl+KeyX": "Cut",
  "Ctrl+KeyV": "Paste",
  "Ctrl+Shift+KeyV": "Paste as plain text",
  "Ctrl+KeyZ": "Undo",
  "Ctrl+Shift+KeyZ": "Redo",
  "Ctrl+KeyY": "Redo",
};

export function takenOutside(binding: string, globals: GlobalKeys | null | undefined): string | undefined {
  if (!binding) return undefined;
  const hotkey = (Object.keys(HOTKEY_COPY) as HotkeyAction[]).find((id) => globals?.[id]?.accelerator === binding);
  return hotkey ? `“${HOTKEY_COPY[hotkey].title}” (Keyboard shortcuts)` : EDIT_KEYS[binding] && `“${EDIT_KEYS[binding]}” in text fields`;
}

export function takenInside(accelerator: string): string | undefined {
  if (!accelerator) return undefined;
  const action = KEYMAP.find((a) => a.id !== SEARCH_ACTION_ID && bindingFor(a.id) === accelerator);
  return action ? `“${action.title}” (${KEYMAP_CATEGORY_LABELS[action.category]})` : takenOutside(accelerator, null);
}

export function findConflict(
  actions: readonly KeymapAction[],
  action: KeymapAction,
  binding: string,
  bindingOf: (id: string) => string | undefined,
): KeymapAction | undefined {
  return actions.find(
    (other) =>
      other.id !== action.id &&
      (other.category === action.category || other.category === "general" || action.category === "general") &&
      other.scope === action.scope &&
      binding !== "" &&
      bindingOf(other.id) === binding,
  );
}
