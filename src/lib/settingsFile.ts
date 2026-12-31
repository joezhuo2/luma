import { DEFAULT_BREAK, DEFAULT_WORK } from "@/lib/pomodoro";

export const UNDO_KEY = "luna-settings-undo";
export const MAX_FILE_BYTES = 2_000_000;

const VERSION = 1;
const TIMER_KEY = "luna-pomodoro";
const DAY_DRAFTS_KEY = "luna-orbit-day-drafts";

const SETTINGS = new Set([
  "luna-ambient", "luna-assistant", "luna-atmosphere-aurora", "luna-atmosphere-auto-locate", "luna-atmosphere-image-blur", "luna-atmosphere-weather-effects",
  "luna-capacity", "luna-chart-styles", "luna-flux-lines", "luna-fun-games", "luna-google-calendar", "luna-habit-auto-rules", "luna-habit-reminders",
  "luna-header-actions", "luna-hints", "luna-home-backdrops", "luna-home-layout", "luna-home-pins", "luna-home-second-zone", "luna-horizon-view", "luna-jobs-skill", "luna-jobs-tab",
  "luna-keymap", "luna-ledger", "luna-ledger-insight-tab", "luna-look", "luna-mail-auto-fetch", "luna-modules", "luna-nav",
  "luna-nebula-cli-folder", "luna-nebula-codex-folder", "luna-nebula-prefs", "luna-nebula-project-instructions", "luna-nebula-saved-prompts", "luna-nebula-theme", "luna-nebula-view",
  "luna-notifications", "luna-observatory", "luna-observatory-ai-layout", "luna-orbit-auto-export", "luna-orbit-auto-save-daily", DAY_DRAFTS_KEY,
  "luna-orbit-mood-labels", "luna-orbit-mood-tags", "luna-orbit-view", "luna-perf-backdrop-frame-scale", "luna-perf-background-refresh", "luna-perf-cache-calendar",
  "luna-perf-cache-minutes", "luna-perf-free-cache", "luna-perf-lazy-views", "luna-perf-no-card-glow", "luna-perf-no-transitions", "luna-perf-reduce-blur",
  "luna-perf-smooth-scroll", "luna-perf-still-backdrops", "luna-perf-still-buttons", "luna-perf-unload-command-box", "luna-performance-mode", "luna-pinned-notes", TIMER_KEY,
  "luna-portal-apps", "luna-portal-unload-delay", "luna-posts-draft-count", "luna-posts-platform", "luna-posts-project-folders", "luna-posts-reel-tab", "luna-posts-reels",
  "luna-posts-tab", "luna-presets", "luna-privacy-mode", "luna-show-changelog", "luna-sounds", "luna-task-view", "luna-theme", "luna-vault", "luna-vault-tab", "luna-weather-city",
]);
const SETTING_GROUP = /^luna-(backdrop|cards)-[a-z0-9]+(-[a-z0-9]+)*$/;

const SECRET_FIELD = /(token|secret|password|passwd|credential|cookie|authorization|api_?key|private_?key|session_?id)/i;
const SECRET_VALUE = /\b(sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[abpr]-[\w-]{10,}|AIza[\w-]{30,}|GOCSPX-[\w-]{10,}|nvapi-[\w-]{20,}|ya29\.[\w-]{20,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,})|-----BEGIN [A-Z ]*PRIVATE KEY-----/;

const URL_PARAM = /[?&#;]([^=&#;\s]+)=[^&#;\s]/g;
const SECRET_PARAM = /^(auth|key|sig|signature|code|jwt|sid|pwd|pass)$/i;
const URL_LOGIN = /:\/\/[^/?#\s@]*:[^/?#\s@]+@/;

function tryParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function holdsSecret(value: unknown): boolean {
  if (typeof value === "string") return SECRET_VALUE.test(value) || URL_LOGIN.test(value) || [...value.matchAll(URL_PARAM)].some(([, name]) => SECRET_FIELD.test(name) || SECRET_PARAM.test(name));
  if (Array.isArray(value)) return value.some(holdsSecret);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([name, inner]) => (SECRET_FIELD.test(name) && typeof inner === "string" && inner !== "") || holdsSecret(inner));
}

export const isSettingKey = (key: string) => SETTINGS.has(key) || SETTING_GROUP.test(key);

export type SettingsMap = Record<string, string>;
type Store = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const seconds = (value: unknown, fallback: number) => (typeof value === "number" && Number.isInteger(value) && value > 0 ? value : fallback);

function timerLengths(raw: string): string | null {
  const saved = tryParse(raw);
  if (!isObject(saved)) return null;
  const next = isObject(saved.pending) ? saved.pending : {};
  const workDuration = seconds(next.workDuration, seconds(saved.workDuration, DEFAULT_WORK));
  const breakDuration = seconds(next.breakDuration, seconds(saved.breakDuration, DEFAULT_BREAK));
  return workDuration === DEFAULT_WORK && breakDuration === DEFAULT_BREAK ? null : JSON.stringify({ workDuration, breakDuration });
}

function writeTimer(lengths: string | null, storage: Store) {
  const saved = tryParse(storage.getItem(TIMER_KEY) ?? "null");
  if (!lengths && !isObject(saved)) return;
  const pending = lengths ? tryParse(lengths) : { workDuration: DEFAULT_WORK, breakDuration: DEFAULT_BREAK };
  storage.setItem(TIMER_KEY, JSON.stringify({ ...(isObject(saved) ? saved : {}), pending }));
}

function dayDraftsOff(raw: string): string | null {
  const saved = tryParse(raw);
  return isObject(saved) && saved.on === false ? '{"on":false}' : null;
}

function writeDayDrafts(off: string | null, storage: Store) {
  const saved = tryParse(storage.getItem(DAY_DRAFTS_KEY) ?? "null");
  if (!off && !isObject(saved)) return;
  storage.setItem(DAY_DRAFTS_KEY, JSON.stringify({ ...(isObject(saved) ? saved : {}), on: !off }));
}

const PARTS: Record<string, { name: string; read: (raw: string) => string | null; write: (value: string | null, storage: Store) => void }> = {
  [TIMER_KEY]: { name: "Focus timer lengths", read: timerLengths, write: writeTimer },
  [DAY_DRAFTS_KEY]: { name: "Orbit day drafts on or off", read: dayDraftsOff, write: writeDayDrafts },
};

function clean(key: string, value: string | null): string | null {
  if (value === null || !isSettingKey(key)) return null;
  const shared = PARTS[key] ? PARTS[key].read(value) : value;
  return shared === null || holdsSecret(tryParse(shared)) ? null : shared;
}

function writeSetting(key: string, value: string | null, storage: Store) {
  if (PARTS[key]) PARTS[key].write(value, storage);
  else if (value === null) storage.removeItem(key);
  else storage.setItem(key, value);
}

const keysOf = (storage: Store) => Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((key): key is string => key !== null).sort();
const keptBack = (key: string, storage: Store) => isSettingKey(key) && !PARTS[key] && storage.getItem(key) !== null && clean(key, storage.getItem(key)) === null;

export const leftOut = (storage: Store = localStorage) => keysOf(storage).filter((key) => keptBack(key, storage)).map(settingName);

export function collectSettings(storage: Store = localStorage): SettingsMap {
  const found: SettingsMap = {};
  for (const key of keysOf(storage)) {
    const value = clean(key, storage.getItem(key));
    if (value !== null) found[key] = value;
  }
  return found;
}

export function exportSettings(storage: Store = localStorage, now = new Date()): string {
  return JSON.stringify({ app: "luna", kind: "settings", version: VERSION, exportedAt: now.toISOString(), settings: collectSettings(storage) }, null, 2);
}

export type SettingChange = { key: string; name: string; kind: "added" | "changed" | "removed" };

export interface ImportPlan {
  settings: SettingsMap;
  changes: SettingChange[];
  skipped: number;
}

const looksLikeJson = (value: string) => /^\s*[[{]/.test(value);

export function settingName(key: string): string {
  if (PARTS[key]) return PARTS[key].name;
  const words = key.replace(/^luna-/, "").replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function planImport(text: string, storage: Store = localStorage): ImportPlan {
  const file = tryParse(text) as { app?: unknown; kind?: unknown; version?: unknown; settings?: unknown } | null;
  if (!file || typeof file !== "object" || file.app !== "luna" || file.kind !== "settings") throw new Error("This is not a Luna settings file.");
  if (typeof file.version !== "number" || file.version > VERSION) throw new Error("This file comes from a newer Luna. Update Luna, then import it again.");
  if (!file.settings || typeof file.settings !== "object" || Array.isArray(file.settings)) throw new Error("The settings in this file are damaged. Nothing was changed.");
  const entries = Object.entries(file.settings);
  const damaged = entries.find(([, value]) => typeof value !== "string" || (looksLikeJson(value) && typeof tryParse(value) === "string"));
  if (damaged) throw new Error(`“${settingName(damaged[0])}” in this file is damaged. Nothing was changed.`);

  const settings: SettingsMap = Object.fromEntries(
    (entries as [string, string][]).map(([key, value]) => [key, clean(key, value)] as const).filter((entry): entry is [string, string] => entry[1] !== null && !keptBack(entry[0], storage)),
  );
  const current = collectSettings(storage);
  const changes: SettingChange[] = [];
  for (const key of new Set([...Object.keys(current), ...Object.keys(settings)])) {
    if (current[key] === settings[key]) continue;
    changes.push({ key, name: settingName(key), kind: !(key in current) ? "added" : !(key in settings) ? "removed" : "changed" });
  }
  changes.sort((a, b) => a.name.localeCompare(b.name));
  return { settings, changes, skipped: entries.length - Object.keys(settings).length };
}

function replaceSettings(next: SettingsMap, storage: Store) {
  for (const key of Object.keys(collectSettings(storage))) if (!(key in next)) writeSetting(key, null, storage);
  for (const [key, value] of Object.entries(next)) if (clean(key, storage.getItem(key)) !== value) writeSetting(key, value, storage);
}

function swapSettings(next: SettingsMap, storage: Store) {
  const before = collectSettings(storage);
  try {
    replaceSettings(next, storage);
  } catch {
    for (const key of Object.keys(next)) if (!(key in before)) writeSetting(key, null, storage);
    replaceSettings(before, storage);
    throw new Error("Luna's storage is full. Nothing was changed.");
  }
}

export function applyImport(plan: ImportPlan, storage: Store = localStorage) {
  const undo = storage.getItem(UNDO_KEY);
  try {
    storage.setItem(UNDO_KEY, JSON.stringify(collectSettings(storage)));
  } catch {
    throw new Error("Luna's storage is full, so no copy to undo could be kept. Nothing was changed.");
  }
  try {
    swapSettings(plan.settings, storage);
  } catch (err) {
    if (undo === null) storage.removeItem(UNDO_KEY);
    else storage.setItem(UNDO_KEY, undo);
    throw err;
  }
}

function undoCopy(storage: Store): SettingsMap | null {
  const copy = tryParse(storage.getItem(UNDO_KEY) ?? "null");
  if (!copy || typeof copy !== "object" || Array.isArray(copy)) return null;
  return Object.fromEntries(Object.entries(copy).filter((entry): entry is [string, string] => typeof entry[1] === "string" && clean(entry[0], entry[1]) !== null));
}

export const canUndoImport = (storage: Store = localStorage) => undoCopy(storage) !== null;

export function undoImport(storage: Store = localStorage) {
  const copy = undoCopy(storage);
  if (!copy) throw new Error("There is no import to undo.");
  swapSettings(copy, storage);
  storage.removeItem(UNDO_KEY);
}
