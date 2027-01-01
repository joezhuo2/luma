import type { KeymapAction } from "@/lib/settings/keymap";

export const ENGINE_KEYS: KeymapAction[] = [
  { id: "engine.cycleView", category: "engine", title: "Switch to the next view", defaultKey: "KeyV" },
  { id: "engine.editCategories", category: "engine", title: "Edit categories", defaultKey: "KeyC" },
  { id: "engine.newTask", category: "engine", title: "New task", defaultKey: "KeyN" },
  { id: "engine.search", category: "engine", title: "Search tasks", defaultKey: "Slash" },
  { id: "engine.sort", category: "engine", title: "Sort and filter tasks", defaultKey: "KeyS" },
  { id: "engine.timerToggle", category: "engine", title: "Pause or continue the timer", defaultKey: "KeyP" },
  { id: "engine.timerReset", category: "engine", title: "Reset the timer (skips a break)", defaultKey: "KeyR" },
];
