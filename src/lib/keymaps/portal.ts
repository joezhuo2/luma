import type { KeymapAction } from "@/lib/settings/keymap";

export const PORTAL_KEYS: KeymapAction[] = [
  { id: "portal.next", category: "portal", title: "Next app", defaultKey: "Ctrl+Tab", needsModifier: true },
  { id: "portal.previous", category: "portal", title: "Previous app", defaultKey: "Ctrl+Shift+Tab", needsModifier: true },
  { id: "portal.close", category: "portal", title: "Remove the open app (asks first)", defaultKey: "Ctrl+KeyW", needsModifier: true },
  { id: "portal.reload", category: "portal", title: "Reload the open app", defaultKey: "Ctrl+KeyR", needsModifier: true },
];
