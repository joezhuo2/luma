import { toast } from "@/lib/app/toast";
import { createListeners, useStore } from "@/lib/data/store";
import { isDesktop } from "@/lib/native/platform";
import { TASKBAR_CHANGED_EVENT, taskbarApi } from "./api";
import { ISLAND_SETTINGS_KEY, carryOver, readConfig, type TaskbarConfig } from "./settings";
import type { TaskbarInfo } from "./types";

interface TaskbarState {
  supported: boolean;
  running: boolean;
  config: TaskbarConfig;
}

type Changes = { [K in keyof TaskbarConfig]?: TaskbarConfig[K] extends unknown[] | string | number | boolean ? TaskbarConfig[K] : Partial<TaskbarConfig[K]> };

const listeners = createListeners();
let state: TaskbarState | null = null;
let started = false;
let writing = 0;
let queue: Promise<unknown> = Promise.resolve();

function show(info: TaskbarInfo) {
  const next = { supported: info.supported, running: info.running, config: readConfig(info.config) };
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  listeners.emit();
}

async function refresh() {
  const info = await taskbarApi.info().catch(() => null);
  if (info && !writing) show(info);
}

async function begin() {
  const info = await taskbarApi.info().catch(() => null);
  if (!info) return;
  let island: unknown = null;
  try {
    island = JSON.parse(localStorage.getItem(ISLAND_SETTINGS_KEY) ?? "null");
    localStorage.removeItem(ISLAND_SETTINGS_KEY);
  } catch {
    island = null;
  }
  if (info.supported && island && !Object.keys(info.config).length) {
    show(await taskbarApi.set(carryOver(island)).catch(() => info));
  } else {
    show(info);
  }
}

function subscribe(listener: () => void) {
  const unsubscribe = listeners.subscribe(listener);
  if (!started && isDesktop()) {
    started = true;
    void begin();
    window.addEventListener("focus", () => void refresh());
    void import("@tauri-apps/api/event").then(({ listen }) => listen(TASKBAR_CHANGED_EVENT, () => void refresh())).catch(() => undefined);
  }
  return unsubscribe;
}

const store = { subscribe, getState: () => state };

export const useTaskbar = () => useStore(store);

export function changeTaskbar(changes: Changes): Promise<void> {
  if (state) {
    const { takeover, pill } = state.config;
    show({ ...state, config: { ...state.config, ...changes, takeover: { ...takeover, ...changes.takeover }, pill: { ...pill, ...changes.pill } } });
  }
  writing += 1;
  const mine = queue
    .then(() => taskbarApi.set(changes))
    .then(
      (info) => {
        writing -= 1;
        if (!writing) show(info);
      },
      (err: unknown) => {
        writing -= 1;
        toast.error("The taskbar could not do that", { description: String(err) });
        return refresh();
      },
    );
  queue = mine;
  return mine;
}
