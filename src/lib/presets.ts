import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { cardLayouts, layoutKey, readLayout, type CardLayout } from "@/lib/cardLayout";
import { cardPins, readPins, type Pin } from "@/lib/cardPins";
import { bindingFor, presetKeyId, setBinding, setPresetKeys } from "@/lib/keymap";
import { look, parseLook, type LookState } from "@/lib/look";
import { undoToast } from "@/lib/undo";

export const PRESETS_KEY = "luna-presets";
export const MAX_PRESETS = 20;
export const PRESET_NAME_MAX = 40;
export const SUGGESTED_NAMES = ["School", "Trading", "Weekend"];

const LOST_MS = 20_000;
const NO_LAYOUT: CardLayout = { cards: {}, hidden: [], settings: {} };

export interface PresetSchedule {
  on: boolean;
  days: number[];
  from: string;
  to: string;
  since: number;
}

export interface Arrangement {
  layouts: Record<string, CardLayout>;
  pins: Pin[];
}

export interface Preset extends Arrangement {
  id: string;
  name: string;
  look?: LookState;
  schedule?: PresetSchedule;
}

export interface PresetState {
  presets: Preset[];
  active: string | null;
  handled: number;
}

export const DEFAULT_SCHEDULE: PresetSchedule = { on: false, days: [1, 2, 3, 4, 5], from: "09:00", to: "17:00", since: 0 };

const PAGE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ID = /^[\w-]{1,64}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isMoment = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const cleanName = (name: string) => name.trim().slice(0, PRESET_NAME_MAX).trim();

function readSchedule(raw: unknown): PresetSchedule | undefined {
  if (!isObject(raw) || typeof raw.from !== "string" || typeof raw.to !== "string" || !TIME.test(raw.from) || !TIME.test(raw.to)) return undefined;
  const days = Array.isArray(raw.days) ? raw.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6) : [];
  return { on: raw.on === true, days: [...new Set(days)], from: raw.from, to: raw.to, since: isMoment(raw.since) ? raw.since : 0 };
}

function readPreset(raw: unknown): Preset[] {
  if (!isObject(raw) || typeof raw.id !== "string" || !ID.test(raw.id) || typeof raw.name !== "string" || !cleanName(raw.name) || !isObject(raw.layouts)) return [];
  const schedule = readSchedule(raw.schedule);
  return [
    {
      id: raw.id,
      name: cleanName(raw.name),
      layouts: Object.fromEntries(Object.entries(raw.layouts).filter(([page]) => PAGE.test(page)).map(([page, layout]) => [page, readLayout(layout)])),
      pins: readPins(raw.pins),
      ...(isObject(raw.look) && { look: parseLook(JSON.stringify(raw.look)) }),
      ...(schedule && { schedule }),
    },
  ];
}

export function readPresets(text: string | null, now = Date.now()): PresetState {
  let raw: unknown = null;
  try {
    raw = JSON.parse(text ?? "null");
  } catch {
    raw = null;
  }
  if (!isObject(raw)) return { presets: [], active: null, handled: now };
  const found = Array.isArray(raw.presets) ? raw.presets.flatMap(readPreset) : [];
  const presets = found.filter((p, i) => found.findIndex((o) => o.id === p.id) === i).slice(0, MAX_PRESETS);
  return { presets, active: presets.find((p) => p.id === (raw as { active?: unknown }).active)?.id ?? null, handled: isMoment(raw.handled) ? raw.handled : now };
}

function load(): PresetState {
  try {
    return readPresets(localStorage.getItem(PRESETS_KEY));
  } catch {
    return readPresets(null);
  }
}

function savedPages(): string[] {
  const start = layoutKey("");
  try {
    return Object.keys(localStorage).flatMap((key) => (key.startsWith(start) && PAGE.test(key.slice(start.length)) ? [key.slice(start.length)] : []));
  } catch {
    return [];
  }
}

const capture = (): Arrangement => ({
  layouts: Object.fromEntries([...new Set(["home", ...savedPages()])].map((page) => [page, cardLayouts.get(page)])),
  pins: cardPins.getState(),
});

function tidy(value: unknown): unknown {
  if (Array.isArray(value)) return value.length ? value.map(tidy) : undefined;
  if (!isObject(value)) return value;
  const entries = Object.entries(value).flatMap(([key, inner]) => {
    const kept = tidy(inner);
    return kept === undefined ? [] : [[key, kept] as const];
  });
  return entries.length ? Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1))) : undefined;
}

const print = (value: unknown) => JSON.stringify(tidy(value)) ?? "";

const printArrangement = ({ layouts, pins }: Arrangement) =>
  print({ pins, layouts: Object.fromEntries(Object.entries(layouts).map(([page, layout]) => [page, { ...layout, hidden: [...layout.hidden].sort() }])) });

const sameCards = (a: Arrangement, b: Arrangement) => printArrangement(a) === printArrangement(b);
const sameLook = (a: LookState | undefined, b: LookState) => !!a && print(a) === print(b);

const matches = (preset: Preset, now: Arrangement) => sameCards(preset, now) && (!preset.look || sameLook(preset.look, look.getState()));

let state = load();
setPresetKeys(state.presets);
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function write(patch: Partial<PresetState>) {
  state = { ...state, ...patch };
  setPresetKeys(state.presets);
  let full = false;
  try {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(state));
  } catch {
    full = true;
  }
  emit();
  if (full) toast.error("Luna could not save your presets", { id: "preset-storage", description: "Its storage is full. The change lasts until you close Luna. Delete a preset to make room." });
}

const byId = (id: string | null) => state.presets.find((p) => p.id === id);
const edit = (id: string, change: (p: Preset) => Preset) => write({ presets: state.presets.map((p) => (p.id === id ? change(p) : p)) });

function freeName(name: string, own?: string): string {
  const taken = new Set(state.presets.filter((p) => p.id !== own).map((p) => p.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (let n = 2; ; n++) {
    const next = `${name.slice(0, PRESET_NAME_MAX - 3).trim()} ${n}`;
    if (!taken.has(next.toLowerCase())) return next;
  }
}

function hasRoom(): boolean {
  if (state.presets.length < MAX_PRESETS) return true;
  toast.error(`Luna keeps up to ${MAX_PRESETS} presets`, { description: "Delete one first." });
  return false;
}

interface Place extends Arrangement {
  active: string | null;
  look?: LookState;
}

function go(to: Place, title: string, start?: number) {
  const now = capture();
  const from: Place = { ...now, active: state.active, ...(to.look && { look: look.getState() }) };
  const lost = !state.presets.some((p) => sameCards(p, now)) || (!!to.look && !sameLook(to.look, look.getState()) && !state.presets.some((p) => sameLook(p.look, look.getState())));
  cardPins.replace(to.pins);
  for (const page of new Set([...Object.keys(now.layouts), ...Object.keys(to.layouts)])) cardLayouts.set(page, to.layouts[page] ?? NO_LAYOUT);
  if (to.look) look.replace(to.look);
  write({ active: byId(to.active)?.id ?? null, handled: start ?? Date.now() });
  undoToast(title, () => go(from, "Layout put back"), lost ? "The layout before it was not saved in a preset." : undefined, lost ? { duration: start === undefined ? LOST_MS : Infinity } : { id: "preset-switch" });
}

export const presets = {
  getState: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  changed() {
    const active = byId(state.active);
    return !!active && !matches(active, capture());
  },

  saveAs(name: string, withLook = false): boolean {
    const wanted = cleanName(name);
    if (!wanted || !hasRoom()) return false;
    const preset: Preset = { id: crypto.randomUUID(), name: freeName(wanted), ...capture(), ...(withLook && { look: look.getState() }) };
    write({ presets: [...state.presets, preset], active: preset.id, handled: Date.now() });
    toast.success(`Saved “${preset.name}”`);
    return true;
  },

  switchTo(id: string, start?: number) {
    const preset = byId(id);
    if (!preset) return;
    if (id === state.active && (start !== undefined || !this.changed())) return write({ handled: start ?? Date.now() });
    go({ ...preset, active: id }, id === state.active ? `Back to the saved “${preset.name}”` : `Switched to “${preset.name}”`, start);
  },

  next() {
    const at = state.presets.findIndex((p) => p.id === state.active);
    const preset = state.presets[(at + 1) % state.presets.length];
    if (preset) this.switchTo(preset.id);
    else toast("No layout presets yet", { id: "preset-switch", description: "Save one from the presets menu on The Pulse." });
  },

  update(id: string) {
    const before = byId(id);
    if (!before) return;
    edit(id, (p) => ({ ...p, ...capture(), ...(p.look && { look: look.getState() }) }));
    undoToast(`Updated “${before.name}”`, () => edit(id, (p) => ({ ...p, layouts: before.layouts, pins: before.pins, ...(p.look && before.look && { look: before.look }) })));
  },

  rename(id: string, name: string) {
    const wanted = cleanName(name);
    if (wanted && wanted !== byId(id)?.name) edit(id, (p) => ({ ...p, name: freeName(wanted, id) }));
  },

  move(id: string, by: 1 | -1) {
    const from = state.presets.findIndex((p) => p.id === id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= state.presets.length) return;
    const list = [...state.presets];
    list.splice(to, 0, ...list.splice(from, 1));
    write({ presets: list });
  },

  duplicate(id: string) {
    const preset = byId(id);
    if (!preset || !hasRoom()) return;
    const { schedule: _schedule, ...rest } = preset;
    const list = [...state.presets];
    list.splice(list.indexOf(preset) + 1, 0, { ...rest, id: crypto.randomUUID(), name: freeName(preset.name) });
    write({ presets: list });
  },

  remove(id: string) {
    const preset = byId(id);
    if (!preset) return;
    const at = state.presets.indexOf(preset);
    const wasActive = state.active === id;
    const key = presetKeyId(id);
    const binding = bindingFor(key);
    write({ presets: state.presets.filter((p) => p.id !== id), active: wasActive ? null : state.active });
    setBinding(key, null);
    undoToast(`Deleted “${preset.name}”`, () => {
      if (!hasRoom()) return;
      const list = [...state.presets];
      list.splice(at, 0, { ...preset, name: freeName(preset.name) });
      write({ presets: list, active: wasActive && !state.active ? id : state.active });
      if (binding) setBinding(key, binding);
    });
  },

  setLook(id: string, on: boolean) {
    edit(id, ({ look: _look, ...p }) => (on ? { ...p, look: look.getState() } : p));
  },

  setSchedule(id: string, patch: Partial<Omit<PresetSchedule, "since">>) {
    edit(id, (p) => ({ ...p, schedule: { ...DEFAULT_SCHEDULE, ...p.schedule, ...patch, since: Date.now() } }));
  },

  rewind(now: number) {
    write({
      handled: Math.min(state.handled, now),
      presets: state.presets.map((p) => (p.schedule && p.schedule.since > now ? { ...p, schedule: { ...p.schedule, since: now } } : p)),
    });
  },

  _reset() {
    state = load();
    setPresetKeys(state.presets);
    emit();
  },
};

export const usePresets = () => useSyncExternalStore(presets.subscribe, presets.getState);

function subscribeAll(listener: () => void) {
  const stops = [presets, cardLayouts, cardPins, look].map((store) => store.subscribe(listener));
  return () => stops.forEach((stop) => stop());
}

export const usePresetChanged = () => useSyncExternalStore(subscribeAll, () => presets.changed());
