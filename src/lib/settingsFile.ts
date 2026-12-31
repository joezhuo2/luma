import { DEFAULT_BREAK, DEFAULT_WORK } from "@/lib/pomodoro";

export const UNDO_KEY = "luna-settings-undo";
export const MAX_FILE_BYTES = 2_000_000;

const VERSION = 1;
const SETTING_NAME = /^luna-[a-z0-9]+(-[a-z0-9]+)*$/;

const PRIVATE_NAME = /(^|-)(tokens?|secrets?|passwords?|passwd|credentials?|sessions?|sign-?in|oauth|cookies?|api-?keys?|mail|mails|inbox|chats?|messages?|drafts?|answers?|reflections?|debriefs?|transactions?|trades|accounts?|cache|queue|legacy|undo)(-|$)/;

const NAMED_SETTINGS = new Set(["luna-mail-auto-fetch", "luna-orbit-day-drafts", "luna-posts-draft-count"]);

const NOT_SETTINGS = new Set([
  "luna-fun-active", "luna-fun-results", "luna-habit-auto-decided", "luna-jobs-deleted", "luna-jobs-dismissed", "luna-jobs-skill-form",
  "luna-last-version", "luna-ledger-ai-analysis", "luna-ledger-read", "luna-notified", "luna-observatory-marks", "luna-onboarding-dismissed",
  "luna-orbit-auto-exported", "luna-orbit-habit-notes", "luna-orbit-notified", "luna-orbit-seen", "luna-portal-active",
  "luna-posts-changed", "luna-posts-editing", "luna-posts-reel-editing", "luna-posts-reel-links", "luna-posts-reels-sent", "luna-posts-rules-found",
  "luna-posts-rules-paste", "luna-posts-sent", "luna-recent-commands", "luna-settings-nav-open", "luna-settings-section",
  "luna-x-learned-at", "luna-x-to-learn", "luna-linkedin-learned-at", "luna-linkedin-to-learn",
]);

const SECRET_FIELD = /(token|secret|password|passwd|credential|cookie|authorization|api_?key|private_?key|session_?id)/i;
const SECRET_VALUE = /\b(sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[abpr]-[\w-]{10,}|AIza[\w-]{30,}|GOCSPX-[\w-]{10,}|nvapi-[\w-]{20,}|ya29\.[\w-]{20,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,})|-----BEGIN [A-Z ]*PRIVATE KEY-----/;

function tryParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function holdsSecret(value: unknown): boolean {
  if (typeof value === "string") return SECRET_VALUE.test(value);
  if (Array.isArray(value)) return value.some(holdsSecret);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([name, inner]) => (SECRET_FIELD.test(name) && typeof inner === "string" && inner !== "") || holdsSecret(inner));
}

export function isSettingKey(key: string): boolean {
  if (!SETTING_NAME.test(key) || NOT_SETTINGS.has(key)) return false;
  return NAMED_SETTINGS.has(key) || !PRIVATE_NAME.test(key);
}

export const isSetting = (key: string, value: string) => isSettingKey(key) && !holdsSecret(tryParse(value));

export type SettingsMap = Record<string, string>;
type Store = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;

const TIMER_KEY = "luna-pomodoro";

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

function clean(key: string, value: string | null): string | null {
  if (value === null || !isSetting(key, value)) return null;
  return key === TIMER_KEY ? timerLengths(value) : value;
}

function writeTimer(lengths: string | null, storage: Store) {
  const saved = tryParse(storage.getItem(TIMER_KEY) ?? "null");
  if (!lengths && !isObject(saved)) return;
  const pending = lengths ? tryParse(lengths) : { workDuration: DEFAULT_WORK, breakDuration: DEFAULT_BREAK };
  storage.setItem(TIMER_KEY, JSON.stringify({ ...(isObject(saved) ? saved : {}), pending }));
}

function writeSetting(key: string, value: string | null, storage: Store) {
  if (key === TIMER_KEY) writeTimer(value, storage);
  else if (value === null) storage.removeItem(key);
  else storage.setItem(key, value);
}

export function collectSettings(storage: Store = localStorage): SettingsMap {
  const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((key): key is string => key !== null).sort();
  const found: SettingsMap = {};
  for (const key of keys) {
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
  if (key === TIMER_KEY) return "Focus timer lengths";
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
    (entries as [string, string][]).map(([key, value]) => [key, clean(key, value)] as const).filter((entry): entry is [string, string] => entry[1] !== null),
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
  return Object.fromEntries(Object.entries(copy).filter((entry): entry is [string, string] => typeof entry[1] === "string" && isSetting(...(entry as [string, string]))));
}

export const canUndoImport = (storage: Store = localStorage) => undoCopy(storage) !== null;

export function undoImport(storage: Store = localStorage) {
  const copy = undoCopy(storage);
  if (!copy) throw new Error("There is no import to undo.");
  swapSettings(copy, storage);
  storage.removeItem(UNDO_KEY);
}
