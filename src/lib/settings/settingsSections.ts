/**
 * The Settings page's sections, for the command palette to search and jump
 * to. Ids match `<Section id>` in SettingsPage.tsx (`data-settings-section`);
 * keywords are the section's row titles plus words people search for.
 */

import { fuzzyRank, fuzzyScore } from "@/lib/search/fuzzy";
import { KEYMAP, KEYMAP_CATEGORY_LABELS, type KeymapCategory } from "@/lib/settings/keymap";
import type { TabId } from "@/modules/registry";

interface SettingsSectionEntry {
  id: string;
  title: string;
  /** Shown under the title in the palette. */
  hint: string;
  keywords: string[];
  /** Only rendered in the desktop app. */
  desktopOnly?: boolean;
  /** Only rendered while this module is installed. */
  module?: TabId;
  /** Also rendered while this module is installed, when `module` is not. */
  orModule?: TabId;
  children?: readonly SettingsChildEntry[];
}

interface SettingsChildEntry {
  id: string;
  title: string;
  desktopOnly?: boolean;
  module?: TabId;
}

interface SettingsNavEntry {
  id: string;
  title: string;
  children: SettingsChildEntry[];
}

const KEYMAP_GROUP_MODULE: Record<KeymapCategory, TabId | undefined> = {
  general: undefined,
  engine: "tasks",
  horizon: "calendar",
  archive: "archive",
  observatory: "observatory",
  nebula: "nebula",
  orbit: "orbit",
  voyage: "jobs",
  signal: "posts",
  portal: "portal",
  settings: undefined,
};

const KEYMAP_CATEGORIES = (Object.keys(KEYMAP_CATEGORY_LABELS) as KeymapCategory[]).filter((category) =>
  KEYMAP.some((a) => a.category === category),
);

const KEYMAP_CHILDREN: SettingsChildEntry[] = KEYMAP_CATEGORIES.map((category) => ({
  id: `keymap#${category}`,
  title: KEYMAP_CATEGORY_LABELS[category],
  module: KEYMAP_GROUP_MODULE[category],
}));

export const SETTINGS_SECTIONS: readonly SettingsSectionEntry[] = [
  { id: "shortcuts", title: "Keyboard shortcuts", hint: "Global hotkeys, search bar", keywords: ["hotkey", "keybinding", "show hide", "open search bar", "go to home", "do not disturb", "dnd", "ctrl k"] },
  { id: "home", title: "The Pulse", hint: "Home cards, their backdrops and layout presets", keywords: ["layout presets", "save this layout as", "schedule", "switch by time", "home", "pulse", "cards", "section backdrops", "card colours", "colors", "neutral", "gray", "layout"] },
  { id: "modules", title: "Packages", hint: "Install or uninstall sections", keywords: ["packages", "modules", "install", "uninstall", "add-ons", "addons", "sections", "pages"] },
  { id: "navbar", title: "Navigation", hint: "Sidebar order, hidden pages, top or bottom", keywords: ["navbar", "sidebar", "navigation", "reorder", "hide pages", "pin to bottom", "menu"] },
  { id: "keymap", title: "In-app shortcuts", hint: "Single-key shortcuts, rebind keys", keywords: ["keyboard shortcuts", "keybinding", "rebind", "hotkey", "keymap", "reset shortcuts"], children: KEYMAP_CHILDREN },
  { id: "startup", title: "Startup", hint: "Launch at login, local API keys", keywords: ["launch at login", "autostart", "boot", "api keys", "google client", "env.local", "setup"], desktopOnly: true },
  { id: "taskbar", title: "Taskbar", hint: "Rings, hiding, keys, pill, stocks, Claude hooks", keywords: ["taskbar", "island", "pill", "dock", "start menu", "alt tab", "win key", "auto hide", "cpu ring", "ram ring", "gpu", "network", "temperature", "ai limits", "nova", "focus timer", "tray icons", "clipboard history", "screenshots", "screen time", "microphone", "camera", "music", "notifications", "sounds", "watchlist", "stocks", "claude code hooks", "session tracking"], desktopOnly: true },
  { id: "files", title: "Files", hint: "Luna's own file explorer, Win+E", keywords: ["files", "file explorer", "luna files", "win+e", "folders", "open folders", "hidden files", "file extensions", "less motion"], desktopOnly: true },
  { id: "converter", title: "Converter", hint: "Output, presets, Explorer menu, tools", keywords: ["converter", "convert", "file converter", "presets", "quick key", "explorer menu", "context menu", "right-click", "output folder", "replace original", "hardware encoding", "parallel", "ffmpeg", "libreoffice", "ghostscript", "whisper", "rembg", "install tools", "import presets", "export presets"], desktopOnly: true },
  { id: "ai", title: "AI", hint: "Claude, Codex and Gemini plans, accounts, keys and models", keywords: ["claude", "codex", "chatgpt", "openai", "gemini", "antigravity", "plan", "account", "limit", "subscription", "sign in", "login", "claude code", "anthropic", "nvidia", "nim", "omniroute", "api key", "model", "base url", "endpoint", "llm", "ai", "provider", "browser", "chrome", "vela"] },
  { id: "assistant", title: "The assistant", hint: "AI that sorts, answers and drafts", keywords: ["assistant", "log anything", "one box", "ask", "voice", "microphone", "day draft", "posts", "ai provider", "model"] },
  { id: "vault", title: "Vault", hint: "Obsidian vault folder", keywords: ["obsidian", "vault folder", "notes", "archive"], desktopOnly: true, module: "archive", orModule: "observatory" },
  { id: "nebula", title: "The Nebula", hint: "API keys, models, projects folder", keywords: ["nvidia", "nim", "omniroute", "api key", "model", "claude", "projects folder", "coding agent", "mcp"], desktopOnly: true, module: "nebula" },
  { id: "engine", title: "The Engine", hint: "Work day hours", keywords: ["tasks", "work day starts", "work day ends", "capacity", "fits today", "focus sounds", "ambient", "noise", "rain", "pomodoro"], module: "tasks" },
  { id: "notifications", title: "Notifications", hint: "Do Not Disturb, reminders", keywords: ["do not disturb", "dnd", "scheduled do not disturb", "quiet hours", "quiet from", "quiet until", "task due times", "task reminders", "deadline", "calendar reminders", "remind before events", "pulse", "leave by", "travel time", "pomodoro", "portal messages", "orbit reviews", "budget alerts", "bill reminders", "expired logins", "sign-in", "reconnect", "habit reminders","startup", "test", "what's new", "changelog", "release notes"] },
  { id: "hints", title: "Hints", hint: "Lines that connect your sections", keywords: ["hints", "smart hints", "suggestions", "tips", "links", "related", "emails about an application", "wishlist", "subscription payments", "tasks due during an event", "reviews before an exam", "calls"] },
  { id: "orbit", title: "The Orbit", hint: "Auto-export reviews, draft my day", keywords: ["auto-export reviews", "draft my day", "daily note", "weekly", "monthly", "yearly", "review"], module: "orbit" },
  { id: "financials", title: "The Vault", hint: "AI categories for mail and bank imports", keywords: ["vault", "money", "finance", "transactions", "categories", "auto categorize", "ai provider", "model", "mail imports", "bank imports", "taskbar charts", "cash flow", "spending", "period", "past 7 days"], module: "financials" },
  { id: "voyage", title: "The Voyage", hint: "Job folder and Claude model", keywords: ["jobs", "job search", "applications", "ai-job-application", "folder", "claude", "model", "resume"], module: "jobs" },
  { id: "signal", title: "The Signal", hint: "Drafts at a time, project folders and reels", keywords: ["posts", "project folders", "changelog", "wsl", "x", "twitter", "linkedin", "drafts", "draft a bunch", "amount", "instagram", "reels", "videos", "film", "render"], module: "posts" },
  { id: "ledger", title: "The Ledger", hint: "Dollars or R, account size, trading rules", keywords: ["trades", "ledger", "trading rules", "trades a day", "stop after losses", "stop distance", "last entry time", "show results in", "r multiple", "risk", "account size", "dollars", "benchmark", "stats"], module: "trades" },
  { id: "observatory", title: "The Observatory", hint: "Topics folder, review, focus, reminder", keywords: ["study", "topics", "courses", "flashcards", "fsrs", "focus", "pomodoro", "auto start", "auto stop", "idle", "review reminder", "sort pdfs", "ai", "claude", "deep sky", "drafting", "ask", "chat", "saved ai chats", "topic map", "chat storage"], module: "observatory" },
  { id: "mail", title: "The Courier", hint: "Mail sorting provider, model and cache", keywords: ["mail", "cache", "fetch window", "retention", "email", "gmail", "bills", "job applications", "orders", "security alerts", "ai provider", "model", "api key override"], module: "mail" },
  { id: "atmosphere", title: "The Atmosphere", hint: "Weather effects, aurora, background", keywords: ["weather effects", "aurora", "background image", "image blur", "sky"], module: "weather" },
  { id: "theme", title: "Appearance", hint: "Theme, colours, fonts, corners, glass, spacing, text, animation", keywords: ["theme", "look", "colour theme", "palette", "chart colours", "suggested colours", "status colours", "background colour", "font", "typeface", "code font", "colour blind", "accent colour", "accent color", "corner radius", "rounded", "glass strength", "transparency", "spacing", "compact", "roomy", "text size", "font size", "animation speed", "per section", "default theme", "orbit theme", "black and white", "monochrome", "flux lines", "animated background", "dark", "colours", "colors"] },
  { id: "backgrounds", title: "Backgrounds", hint: "Page and Home box images, blur, opacity", keywords: ["background image", "backdrop", "wallpaper", "blur", "opacity", "home widgets", "home box", "horizon", "engine", "orbit", "portal", "archive", "observatory"] },
  { id: "privacy", title: "Privacy", hint: "Privacy mode", keywords: ["privacy mode", "blur", "hide money", "amounts", "screen share", "archive notes"] },
  { id: "performance", title: "Performance", hint: "Performance mode", keywords: ["performance mode", "animations", "transitions", "backdrops", "backdrop frame rate", "blur", "reduce blur", "reduced blur", "card glow", "cursor glow", "smooth scrolling", "scroll", "background refresh", "button borders", "command box", "log box", "polling", "cache", "lazy load", "portal unload delay", "speed"] },
  { id: "install", title: "Install & update", hint: "Version, updates", keywords: ["update", "version", "installer", "upgrade"], desktopOnly: true },
  { id: "data", title: "Data", hint: "Export or import settings and layouts", keywords: ["export settings", "import settings", "backup", "restore", "undo import", "json", "layout", "transfer"] },
  { id: "diagnostics", title: "Diagnostics", hint: "Error report", keywords: ["error report", "copy diagnostics", "debug", "bug"] },
];

const KEYMAP_GROUP_WORDS = ["hotkeys", "shortcuts", "keybinds", "keybindings", "keymap", "keys"];

const groupName = (category: KeymapCategory) =>
  `${category} ${KEYMAP_GROUP_MODULE[category] ?? ""} ${KEYMAP_CATEGORY_LABELS[category].replace(/^The /, "")}`;

export const KEYMAP_GROUP_SECTIONS: readonly SettingsSectionEntry[] = KEYMAP_CATEGORIES.map((category) => ({
  id: `keymap#${category}`,
  title: `In-app shortcuts → ${KEYMAP_CATEGORY_LABELS[category]}`,
  hint: `${KEYMAP_CATEGORY_LABELS[category]} single-key shortcuts`,
  keywords: [groupName(category), ...KEYMAP_GROUP_WORDS],
  module: KEYMAP_GROUP_MODULE[category],
}));

export function buildSettingsNav(gates: { desktop: boolean; has: (module: TabId) => boolean }): SettingsNavEntry[] {
  const visible = (e: { desktopOnly?: boolean; module?: TabId; orModule?: TabId }) =>
    (!e.desktopOnly || gates.desktop) &&
    (!e.module || gates.has(e.module) || (e.orModule !== undefined && gates.has(e.orModule)));
  return SETTINGS_SECTIONS.filter(visible).map((e) => ({
    id: e.id,
    title: e.title,
    children: (e.children ?? []).filter(visible),
  }));
}

export function matchKeymapGroupSections(query: string): SettingsSectionEntry[] {
  const tokens = query.split(/\s+/).filter(Boolean);
  return fuzzyRank(query, KEYMAP_GROUP_SECTIONS, settingsSectionValue).filter((entry) =>
    tokens.some((token) => fuzzyScore(token, groupName(entry.id.split("#")[1] as KeymapCategory)) > 0),
  );
}

/** The text cmdk matches the palette query against. */
export function settingsSectionValue(entry: SettingsSectionEntry): string {
  return `settings-section-${entry.id} ${entry.title} ${entry.keywords.join(" ")}`;
}
