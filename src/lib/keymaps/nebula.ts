import type { KeymapAction } from "@/lib/settings/keymap";

export const NEBULA_KEYS: KeymapAction[] = [
  { id: "nebula.newChat", category: "nebula", title: "New chat", defaultKey: "KeyN" },
  { id: "nebula.newProject", category: "nebula", title: "New project", defaultKey: "KeyP" },
  { id: "nebula.cycleEffort", category: "nebula", title: "Cycle thinking effort", defaultKey: "KeyE" },
  { id: "nebula.cycleMode", category: "nebula", title: "Cycle permission mode", defaultKey: "KeyM" },
  { id: "nebula.changeNext", category: "nebula", title: "Next changed file, in Changes", defaultKey: "KeyJ", scope: "changes" },
  { id: "nebula.changePrevious", category: "nebula", title: "Previous changed file, in Changes", defaultKey: "KeyK", scope: "changes" },
  { id: "nebula.changeAccept", category: "nebula", title: "Accept a changed file, in Changes", defaultKey: "KeyA", scope: "changes" },
  { id: "nebula.changeRevert", category: "nebula", title: "Revert a changed file, in Changes (press twice)", defaultKey: "KeyR", scope: "changes" },
  { id: "nebula.paneNew", category: "nebula", title: "New tab, in a terminal pane", defaultKey: "Ctrl+Shift+KeyT", scope: "pane", needsModifier: true },
  { id: "nebula.paneClose", category: "nebula", title: "Close the tab, in a terminal pane", defaultKey: "Ctrl+Shift+KeyW", scope: "pane", needsModifier: true },
  { id: "nebula.paneNext", category: "nebula", title: "Next tab, in a terminal pane", defaultKey: "Ctrl+Tab", scope: "pane", needsModifier: true },
  { id: "nebula.panePrevious", category: "nebula", title: "Previous tab, in a terminal pane", defaultKey: "Ctrl+Shift+Tab", scope: "pane", needsModifier: true },
];
