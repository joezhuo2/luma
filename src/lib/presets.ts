import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { cardLayouts, layoutKey, readLayout, type CardLayout } from "@/lib/cardLayout";
import { cardPins, PINS_KEY, readPins } from "@/lib/cardPins";
import { bindingFor, formatBinding, KEYMAP, presetKeyId, setBinding, setPresetKeys } from "@/lib/keymap";
import { findConflict } from "@/lib/keymapConflicts";
import { look, LOOK_KEY, parseLook, type LookState } from "@/lib/look";
import { perfSettings } from "@/lib/perfSettings";
import { cardLists, layoutOf, pagesOf, print, sameCards, type Arrangement } from "@/lib/presetCompare";
import { undoToast } from "@/lib/undo";

export const PRESETS_KEY = "luna-presets";
export const UNSAVED_KEY = "luna-presets-unsaved";
export const MAX_PRESETS = 20;
export const PRESET_NAME_MAX = 40;
export const SUGGESTED_NAMES = ["School", "Trading", "Weekend"];

const LOST_MS = 20_000;
const MAX_UNSAVED = 3;
const NOT_SAVED = "The layout before it was not saved in a preset.";

export interface PresetSchedule {
  on: boolean;
  days: number[];
  from: string;
  to: string;
  since: number;
}

export type PresetLook = LookState & { still: boolean };

export interface Preset extends Arrangement {
  id: string;
  name: string;
  look?: PresetLook;
  spareLook?: PresetLook;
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

const readLook = (raw: unknown): PresetLook | undefined => (isObject(raw) ? { ...parseLook(JSON.stringify(raw)), still: raw.still === true } : undefined);

const readLayouts = (raw: Record<string, unknown>): Record<string, CardLayout> =>
  Object.fromEntries(Object.entries(raw).filter(([page]) => PAGE.test(page)).map(([page, layout]) => [page, readLayout(layout)]));

function readPreset(raw: unknown): Preset[] {
  if (!isObject(raw) || typeof raw.id !== "string" || !ID.test(raw.id) || typeof raw.name !== "string" || !cleanName(raw.name) || !isObject(raw.layouts)) return [];
  const schedule = readSchedule(raw.schedule);
  const saved = readLook(raw.look);
  const spareLook = readLook(raw.spareLook);
  return [
    {
      id: raw.id,
      name: cleanName(raw.name),
      layouts: readLayouts(raw.layouts),
      pins: readPins(raw.pins),
      ...(saved && { look: saved }),
      ...(spareLook && { spareLook }),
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

function stored(): string | null {
  try {
    return localStorage.getItem(PRESETS_KEY);
  } catch {
    return null;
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

const currentLook = (): PresetLook => ({ ...look.getState(), still: perfSettings.getState().reduceTransitions });
const sameLook = (a: PresetLook | undefined, b: PresetLook) => !!a && print(a) === print(b);

const matches = (preset: Preset, now: Arrangement) => sameCards(preset, now) && (!preset.look || sameLook(preset.look, currentLook()));

let text = stored();
let state = readPresets(text);
setPresetKeys(state.presets);
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function write(patch: Partial<PresetState>, quiet = false): boolean {
  state = { ...state, ...patch };
  setPresetKeys(state.presets);
  let saved = true;
  try {
    const next = JSON.stringify(state);
    localStorage.setItem(PRESETS_KEY, next);
    text = next;
  } catch {
    saved = false;
  }
  emit();
  if (!saved && !quiet) toast.error("Luna could not save your presets", { id: "preset-storage", description: "Its storage is full. The change lasts until you close Luna. Delete a preset to make room." });
  return saved;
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
  look?: PresetLook;
}

type Unsaved = Place & { id: string };

function readUnsaved(): Unsaved[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(UNSAVED_KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((u): Unsaved[] => {
      if (!isObject(u) || typeof u.id !== "string" || !ID.test(u.id) || !isObject(u.layouts)) return [];
      const saved = readLook(u.look);
      return [{ id: u.id, layouts: readLayouts(u.layouts), pins: readPins(u.pins), active: typeof u.active === "string" ? u.active : null, ...(saved && { look: saved }) }];
    });
  } catch {
    return [];
  }
}

function writeUnsaved(list: Unsaved[]) {
  try {
    if (list.length) localStorage.setItem(UNSAVED_KEY, JSON.stringify(list.slice(-MAX_UNSAVED)));
    else localStorage.removeItem(UNSAVED_KEY);
  } catch {
    return;
  }
}

let undos = 0;

function offer(unsaved: Unsaved, title: string, duration: number) {
  const drop = () => writeUnsaved(readUnsaved().filter((u) => u.id !== unsaved.id));
  const back = () => {
    undos++;
    if (go(unsaved, "Layout put back")) drop();
    else offer(unsaved, title, Infinity);
  };
  undoToast(title, back, NOT_SAVED, { id: `unsaved-${unsaved.id}-${undos}`, duration, onDismiss: drop, onAutoClose: drop });
}

function put(to: Place, pages: string[]): boolean {
  cardPins.replace(to.pins);
  for (const page of pages) cardLayouts.set(page, layoutOf(to, page));
  if (to.look) {
    const { still, ...rest } = to.look;
    look.replace(rest);
    if (still !== perfSettings.getState().reduceTransitions) perfSettings.setSwitch("reduceTransitions", still);
  }
  try {
    return (
      localStorage.getItem(PINS_KEY) === JSON.stringify(to.pins) &&
      pages.every((page) => localStorage.getItem(layoutKey(page)) === JSON.stringify(layoutOf(to, page))) &&
      (!to.look || localStorage.getItem(LOOK_KEY) === JSON.stringify(look.getState()))
    );
  } catch {
    return false;
  }
}

function go(to: Place, title: string, start?: number): boolean {
  const now = capture();
  const from: Place = { ...now, active: state.active, ...(to.look && { look: currentLook() }) };
  const lost = !state.presets.some((p) => sameCards(p, now)) || (!!from.look && !sameLook(to.look, from.look) && !state.presets.some((p) => sameLook(p.look, from.look!)));
  const pages = pagesOf(now, to);
  const handled = start ?? Date.now();
  if (!put(to, pages) || !write({ active: byId(to.active)?.id ?? null, handled }, true)) {
    if (!put(from, pages)) put(from, pages);
    write({ active: from.active, handled }, true);
    toast.error("Luna could not switch layouts", { id: "preset-storage", description: "Its storage is full, so nothing was changed. Delete a preset to make room." });
    return false;
  }
  if (lost) {
    const unsaved = { ...from, id: crypto.randomUUID() };
    writeUnsaved([...readUnsaved(), unsaved]);
    offer(unsaved, title, start === undefined ? LOST_MS : Infinity);
  } else {
    const back = () => {
      undos++;
      go(from, "Layout put back");
    };
    undoToast(title, back, undefined, { id: `preset-switch-${undos}` });
  }
  return true;
}

function adopt() {
  try {
    const pins = localStorage.getItem(PINS_KEY);
    if (pins !== null && pins !== JSON.stringify(cardPins.getState())) cardPins.replace(readPins(JSON.parse(pins)));
    for (const page of savedPages()) {
      const layout = localStorage.getItem(layoutKey(page));
      if (layout !== null && layout !== JSON.stringify(cardLayouts.get(page))) cardLayouts.set(page, readLayout(JSON.parse(layout)));
    }
  } catch {
    return;
  }
}

export const presets = {
  getState: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  sync(): boolean {
    const next = stored();
    if (next === text) return false;
    text = next;
    state = readPresets(next);
    setPresetKeys(state.presets);
    adopt();
    emit();
    return true;
  },

  offerUnsaved() {
    for (const unsaved of readUnsaved()) offer(unsaved, "Undo the last layout switch?", Infinity);
  },

  learn() {
    const active = byId(state.active);
    if (active) cardLists.learn(active, capture());
  },

  changed() {
    const active = byId(state.active);
    return !!active && !matches(active, capture());
  },

  saveAs(name: string, withLook = false): boolean {
    const wanted = cleanName(name);
    if (!wanted || !hasRoom()) return false;
    const preset: Preset = { id: crypto.randomUUID(), name: freeName(wanted), ...capture(), ...(withLook && { look: currentLook() }) };
    write({ presets: [...state.presets, preset], active: preset.id, handled: Date.now() });
    toast.success(`Saved “${preset.name}”`);
    return true;
  },

  switchTo(id: string, start?: number) {
    const preset = byId(id);
    if (!preset) return;
    if (id === state.active && (start !== undefined || !this.changed())) return write({ handled: start ?? Date.now() });
    go({ layouts: preset.layouts, pins: preset.pins, look: preset.look, active: id }, id === state.active ? `Back to the saved “${preset.name}”` : `Switched to “${preset.name}”`, start);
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
    const saved = before.look ?? before.spareLook;
    edit(id, ({ spareLook: _spareLook, ...p }) => ({ ...p, ...capture(), ...(p.look && { look: currentLook() }) }));
    undoToast(`Updated “${before.name}”`, () =>
      edit(id, (p) => ({ ...p, layouts: before.layouts, pins: before.pins, ...(saved && (p.look ? { look: saved } : { spareLook: saved })) })),
    );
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
    const title = `Deleted “${preset.name}”`;
    const restore = () => {
      if (state.presets.length >= MAX_PRESETS) return undoToast(title, restore, "Delete another preset first, then press Undo.", { duration: Infinity });
      const list = [...state.presets];
      list.splice(at, 0, { ...preset, name: freeName(preset.name) });
      write({ presets: list, active: wasActive && !state.active ? id : state.active });
      const action = KEYMAP.find((a) => a.id === key);
      if (!binding || !action) return;
      if (!findConflict(KEYMAP, action, binding, bindingFor)) return setBinding(key, binding);
      toast(`“${preset.name}” is back without its shortcut`, { description: `${formatBinding(binding)} is used for something else now.` });
    };
    undoToast(title, restore);
  },

  setLook(id: string, on: boolean) {
    edit(id, ({ look: used, spareLook, ...p }) => {
      const saved = used ?? spareLook;
      if (on) return { ...p, look: saved ?? currentLook() };
      return saved ? { ...p, spareLook: saved } : p;
    });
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
    text = stored();
    state = readPresets(text);
    setPresetKeys(state.presets);
    emit();
  },
};

export const usePresets = () => useSyncExternalStore(presets.subscribe, presets.getState);

function subscribeAll(listener: () => void) {
  const stops = [presets, cardLayouts, cardPins, look, perfSettings, cardLists].map((store) => store.subscribe(listener));
  return () => stops.forEach((stop) => stop());
}

export const usePresetChanged = () => useSyncExternalStore(subscribeAll, () => presets.changed());
