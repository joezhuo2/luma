import { useSyncExternalStore } from "react";
import { formatAccelerator, isPaletteShortcut, paletteShortcutLabel } from "@/lib/native/hotkey";
import { ARCHIVE_KEYS } from "@/lib/keymaps/archive";
import { OBSERVATORY_KEYS } from "@/lib/keymaps/observatory";
import { ENGINE_KEYS } from "@/lib/keymaps/engine";
import { GENERAL_KEYS, SEARCH_ACTION_ID } from "@/lib/keymaps/general";
import { HORIZON_KEYS } from "@/lib/keymaps/horizon";
import { NEBULA_KEYS } from "@/lib/keymaps/nebula";
import { PORTAL_KEYS } from "@/lib/keymaps/portal";
import { SETTINGS_KEYS } from "@/lib/keymaps/settings";
import { ORBIT_KEYS } from "@/lib/keymaps/orbit";
import { SIGNAL_KEYS } from "@/lib/keymaps/signal";
import { VOYAGE_KEYS } from "@/lib/keymaps/voyage";

export type KeymapCategory = "general" | "engine" | "horizon" | "archive" | "nebula" | "orbit" | "observatory" | "voyage" | "signal" | "portal" | "settings";

export interface KeymapAction {
  id: string;
  category: KeymapCategory;
  title: string;
  defaultKey: string;
  scope?: string;
  needsModifier?: boolean;
}

export const KEYMAP_CATEGORY_LABELS: Record<KeymapCategory, string> = {
  general: "General",
  engine: "The Engine",
  horizon: "The Horizon",
  archive: "The Archive",
  observatory: "The Observatory",
  nebula: "The Nebula",
  orbit: "The Orbit",
  voyage: "The Voyage",
  signal: "The Signal",
  portal: "The Portal",
  settings: "Settings",
};

export const KEYMAP: KeymapAction[] = [
  ...GENERAL_KEYS,
  ...ENGINE_KEYS,
  ...HORIZON_KEYS,
  ...ARCHIVE_KEYS,
  ...OBSERVATORY_KEYS,
  ...NEBULA_KEYS,
  ...ORBIT_KEYS,
  ...VOYAGE_KEYS,
  ...SIGNAL_KEYS,
  ...PORTAL_KEYS,
  ...SETTINGS_KEYS,
];

export const KEYMAP_KEY = "luna-keymap";

const MODIFIER_CODES = new Set([
  "ControlLeft", "ControlRight", "AltLeft", "AltRight",
  "ShiftLeft", "ShiftRight", "MetaLeft", "MetaRight", "OSLeft", "OSRight",
]);

type KeyLike = Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;

export function bindingFromEvent(e: KeyLike): string | null {
  if (!e.code || MODIFIER_CODES.has(e.code)) return null;
  const code = e.code === "NumpadEnter" ? "Enter" : e.code;
  const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean);
  return [...mods, code].join("+");
}

export function formatBinding(binding: string): string {
  if (!binding) return "Not set";
  return formatAccelerator(binding).replace(/\bSlash$/, "/").replace(/\bBracketLeft$/, "[").replace(/\bBracketRight$/, "]");
}

export function shortcutBlocked(e: Pick<KeyboardEvent, "target" | "defaultPrevented" | "isComposing">): boolean {
  if (e.defaultPrevented || e.isComposing) return true;
  const target = e.target instanceof Element ? e.target : null;
  if (target?.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), .xterm")) return true;
  return document.querySelector("[role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']") !== null;
}

export const hasModifier = (binding: string) => /(Ctrl|Alt|Super)\+/.test(binding) || /(^|\+)F\d+$/.test(binding);

const BINDING = /^(Ctrl\+)?(Alt\+)?(Shift\+)?(Super\+)?([A-Z][A-Za-z0-9]*)$/;
const PAGE_KEY = /^(Shift\+)?(Enter|Space|Tab|Escape)$/;

export function bindingProblem(action: KeymapAction, binding: string): string | null {
  if (binding === "" || binding === action.defaultKey) return null;
  const code = BINDING.exec(binding)?.[5];
  if (!code || MODIFIER_CODES.has(code)) return "That key can't be used in a shortcut.";
  if (PAGE_KEY.test(binding)) return `${formatBinding(binding)} is needed to use buttons and menus from the keyboard. Hold Ctrl or Alt with it.`;
  if (action.needsModifier && !hasModifier(binding)) return `${formatBinding(binding)} would block typing here. Hold Ctrl or Alt with it.`;
  return null;
}

const PRESET_PREFIX = "preset.";
export const presetKeyId = (id: string) => `${PRESET_PREFIX}${id}`;

const presetAction = (id: string, title: string): KeymapAction => ({ id, category: "general", title, defaultKey: "" });

function readOverrides(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEYMAP_KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object") return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => {
        const action = entry[0].startsWith(PRESET_PREFIX) ? presetAction(entry[0], "") : KEYMAP.find((a) => a.id === entry[0]);
        return !!action && typeof entry[1] === "string" && bindingProblem(action, entry[1]) === null;
      }),
    );
  } catch {
    return {};
  }
}

let overrides = readOverrides();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function bindingFor(id: string): string | undefined {
  return overrides[id] ?? KEYMAP.find((a) => a.id === id)?.defaultKey;
}

export function setBinding(id: string, binding: string | null) {
  const next = { ...overrides };
  if (binding === null || binding === KEYMAP.find((a) => a.id === id)?.defaultKey) delete next[id];
  else next[id] = binding;
  overrides = next;
  try {
    localStorage.setItem(KEYMAP_KEY, JSON.stringify(next));
  } catch {
    // Storage blocked: the rebind still applies for this session.
  }
  listeners.forEach((l) => l());
}

export function setPresetKeys(presets: readonly { id: string; name: string }[]) {
  const next = presets.map((p) => presetAction(presetKeyId(p.id), `Layout preset “${p.name}”`));
  const old = KEYMAP.filter((a) => a.id.startsWith(PRESET_PREFIX));
  if (old.length === next.length && old.every((a, i) => a.id === next[i].id && a.title === next[i].title)) return;
  for (const action of old) KEYMAP.splice(KEYMAP.indexOf(action), 1);
  KEYMAP.push(...next);
  overrides = { ...overrides };
  listeners.forEach((l) => l());
}

export function pressed(id: string, e: KeyLike): boolean {
  const binding = bindingFor(id);
  if (!binding) return false;
  const asCtrl = e.metaKey && !e.ctrlKey && binding.startsWith("Ctrl+") && !binding.includes("Super+");
  return binding === bindingFromEvent({
    code: e.code,
    ctrlKey: e.ctrlKey || asCtrl,
    altKey: e.altKey,
    shiftKey: e.shiftKey,
    metaKey: e.metaKey && !asCtrl,
  });
}

export const keyLabel = (id: string) => formatBinding(bindingFor(id) ?? "");

export function moveBinding(id: string, from: string, binding: string) {
  setBinding(from, "");
  setBinding(id, binding);
}

const SEARCH_DEFAULT = "Ctrl+KeyK";

export function isSearchShortcut(e: KeyLike & Pick<KeyboardEvent, "target" | "defaultPrevented" | "isComposing">): boolean {
  const binding = bindingFor(SEARCH_ACTION_ID) ?? SEARCH_DEFAULT;
  if (binding === SEARCH_DEFAULT) return isPaletteShortcut(e);
  if (bindingFromEvent(e) !== binding) return false;
  return /(Ctrl|Alt|Super)\+/.test(binding) || !shortcutBlocked(e);
}

export function searchShortcutLabel(): string {
  const binding = bindingFor(SEARCH_ACTION_ID) ?? SEARCH_DEFAULT;
  return binding === SEARCH_DEFAULT ? paletteShortcutLabel() : formatBinding(binding);
}

export function useKeymapOverrides(): Record<string, string> {
  return useSyncExternalStore(subscribe, () => overrides);
}
