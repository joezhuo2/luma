/**
 * Which modules are installed on this device. Stored as the list of
 * uninstalled ids, so modules added in later versions arrive installed.
 * Uninstalling keeps the module's data; installing it again brings it back.
 */

import { parseJson } from "@/lib/values";
import { createListeners, useStore } from "@/lib/data/store";
import { readText, writeText } from "@/lib/data/stored";
import { MODULES, isModuleId, moduleById, type TabId } from "@/modules/registry";

export const INSTALLED_MODULES_KEY = "luna-modules";

export interface InstalledModules {
  uninstalled: TabId[];
}

const removable = (id: TabId) => !moduleById[id].core;

export function parseInstalledModules(raw: string | null): InstalledModules {
  const data = parseJson(raw);
  const list = data && typeof data === "object" ? (data as Record<string, unknown>).uninstalled : null;
  const ids = Array.isArray(list) ? list.filter(isModuleId).filter(removable) : [];
  return { uninstalled: [...new Set(ids)] };
}

const load = (): InstalledModules => parseInstalledModules(readText(INSTALLED_MODULES_KEY));

let state: InstalledModules = load();
const { emit, subscribe } = createListeners();

function set(next: InstalledModules) {
  state = next;
  writeText(INSTALLED_MODULES_KEY, JSON.stringify(next));
  emit();
}

export const installedModules = {
  getState: () => state,

  subscribe,

  isInstalled: (id: TabId) => !state.uninstalled.includes(id),

  install(id: TabId) {
    if (!state.uninstalled.includes(id)) return;
    set({ uninstalled: state.uninstalled.filter((t) => t !== id) });
  },

  uninstall(id: TabId) {
    if (!removable(id) || state.uninstalled.includes(id)) return;
    set({ uninstalled: [...state.uninstalled, id] });
  },

  /** Test hook: reload from storage. */
  _reset() {
    state = load();
    emit();
  },
};

export const isInstalled = installedModules.isInstalled;

export function useInstalledModules() {
  return useStore(installedModules);
}

/** Re-renders when `id` is installed or uninstalled. */
export function useIsInstalled(id: TabId) {
  return !useInstalledModules().uninstalled.includes(id);
}

export const installedModuleList = (s: InstalledModules = state) => MODULES.filter((m) => !s.uninstalled.includes(m.id));
