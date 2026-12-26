/**
 * Accelerator strings for the desktop global hotkeys, in the format the Tauri
 * global-shortcut plugin parses: modifiers first, then one key, joined by `+`
 * (e.g. `Alt+Space`, `Ctrl+Shift+KeyK`).
 */

/** Mirrors `HotkeyAction` in src-tauri/src/hotkey.rs. */
export type HotkeyAction =
  | "toggle"
  | "palette"
  | "home"
  | "dnd"
  | "command"
  | "convertSelection"
  | "convertClipboard";

export const DEFAULT_ACCELERATORS: Record<HotkeyAction, string> = {
  toggle: "Alt+Space",
  palette: "Alt+Shift+Space",
  home: "Alt+Shift+KeyH",
  dnd: "Alt+Shift+KeyD",
  command: "Alt+Shift+KeyC",
  convertSelection: "",
  convertClipboard: "",
};

export const HOTKEY_COPY: Record<HotkeyAction, { title: string; description: string }> = {
  toggle: {
    title: "Show / hide Luma",
    description: "Shows Luma from any app. Press it again while Luma is focused to hide it.",
  },
  palette: {
    title: "Open search bar",
    description: "Shows Luma from any app and opens the search bar over the current page. Press it again while Luma is focused to close the bar.",
  },
  home: {
    title: "Go to Home",
    description: "Shows Luma from any app and opens the Home page, from whichever tab you were on.",
  },
  dnd: {
    title: "Do Not Disturb",
    description: "Turns Do Not Disturb on or off from any app, without showing Luma.",
  },
  command: {
    title: "Log or ask",
    description: "Opens a small box over any app. Type or say what happened and Luma files it, or ask a question. \"focus 25\" starts a focus session.",
  },
  convertSelection: {
    title: "Convert the Explorer selection",
    description: "Opens the taskbar's Convert tab with the files selected in File Explorer. Works while the taskbar is on.",
  },
  convertClipboard: {
    title: "Convert the clipboard",
    description: "Opens the taskbar's Convert tab with the copied files, image or image link. Works while the taskbar is on.",
  },
};

/** True for the in-app shortcut that opens or closes the search bar: Ctrl+K, or Cmd+K on macOS. */
export function isPaletteShortcut(e: Pick<KeyboardEvent, "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): boolean {
  return e.code === "KeyK" && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
}

/** Keys typed into the Terminal tab belong to the shell. */
export function inTerminal(e: Pick<KeyboardEvent, "target">): boolean {
  return e.target instanceof Element && e.target.closest(".xterm") !== null;
}

/** Display form of the in-app search shortcut for this platform. */
export function paletteShortcutLabel(): string {
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);
  return mac ? "⌘ K" : "Ctrl + K";
}

type KeyLike = Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;

const MODIFIER_CODES = new Set([
  "ControlLeft", "ControlRight", "AltLeft", "AltRight",
  "ShiftLeft", "ShiftRight", "MetaLeft", "MetaRight", "OSLeft", "OSRight",
]);

/** Keys the plugin accepts by their `KeyboardEvent.code` name. */
const NAMED_CODES = new Set([
  "Space", "Enter", "Tab", "Backspace", "Delete", "Insert", "Home", "End",
  "PageUp", "PageDown", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
  "Backquote", "Backslash", "BracketLeft", "BracketRight", "Comma", "Equal",
  "Minus", "Period", "Quote", "Semicolon", "Slash",
]);

const FUNCTION_KEY = /^F([1-9]|1[0-9]|2[0-4])$/;

function isSupportedCode(code: string): boolean {
  return /^Key[A-Z]$/.test(code) || /^Digit[0-9]$/.test(code) || FUNCTION_KEY.test(code) || NAMED_CODES.has(code);
}

export type CaptureResult =
  | { kind: "pending" }
  | { kind: "invalid"; reason: string }
  | { kind: "ok"; accelerator: string };

/**
 * Build an accelerator from a keydown. A lone modifier is still being held, so
 * it is `pending`. At least one modifier is required, except for F-keys, so a
 * system-wide hotkey can never swallow ordinary typing.
 */
export function acceleratorFromEvent(e: KeyLike): CaptureResult {
  if (MODIFIER_CODES.has(e.code)) return { kind: "pending" };
  if (!isSupportedCode(e.code)) return { kind: "invalid", reason: "That key can't be used in a shortcut" };

  const mods = [
    e.ctrlKey && "Ctrl",
    e.altKey && "Alt",
    e.shiftKey && "Shift",
    e.metaKey && "Super",
  ].filter((m): m is string => Boolean(m));

  if (mods.length === 0 && !FUNCTION_KEY.test(e.code)) {
    return { kind: "invalid", reason: "Add Ctrl, Alt, Shift, or Win" };
  }
  return { kind: "ok", accelerator: [...mods, e.code].join("+") };
}

/** Display form: `Ctrl+Shift+KeyK` becomes `Ctrl + Shift + K`. */
export function formatAccelerator(accelerator: string): string {
  return accelerator
    .split("+")
    .map((part) =>
      part
        .replace(/^Key([A-Z])$/, "$1")
        .replace(/^Digit([0-9])$/, "$1")
        .replace(/^Super$/, "Win"),
    )
    .join(" + ");
}
