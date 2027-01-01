export const TASKBAR_ITEMS = ["mail", "tasks", "trades", "financials", "observatory", "orbit", "weather", "cpu", "ram", "igpu", "gpu", "disk", "network", "limits", "github", "time", "wallpaper", "clock", "calendar"] as const;
export type TaskbarItem = (typeof TASKBAR_ITEMS)[number];

export const DEFAULT_CONFIG = {
  enabled: false,
  takeover: { start: true, switcher: true, sameApp: true, clipboard: true, quick: true, copyText: true, capture: true },
  edge: "bottom" as "bottom" | "top",
  hide: "never" as "never" | "covered" | "always",
  dictation: "rightctrl" as "off" | "rightctrl" | "rightalt",
  captureKey: "Shift+Super+KeyS",
  recordKey: "Shift+Super+KeyR",
  recordSound: true,
  recordMic: false,
  floating: true,
  allScreens: true,
  ownScreenApps: false,
  tone: "system" as "system" | "dark" | "light",
  calm: false,
  pace: 1,
  middleCloses: false,
  items: ["mail", "tasks", "trades", "financials", "observatory", "orbit", "weather", "cpu", "ram", "igpu", "gpu", "disk", "network", "limits", "clock", "calendar"] as TaskbarItem[],
  bin: true,
  convert: true,
  system: true,
  terminal: true,
  pill: {
    media: true,
    focus: true,
    events: true,
    notifications: true,
    volume: true,
    privacy: true,
    codes: true,
    claude: true,
    nova: true,
    converter: true,
    stock: true,
    money: true,
    mail: true,
    modes: true,
  },
  sounds: true,
  private: false,
  clipboardHistory: true,
  screenshots: true,
  screenTime: true,
  downloads: true,
  downloadsSince: 0,
  limitsFile: "",
};
export type TaskbarConfig = typeof DEFAULT_CONFIG;

const CHOICES: Record<string, readonly string[]> = {
  edge: ["bottom", "top"],
  hide: ["never", "covered", "always"],
  tone: ["system", "dark", "light"],
  dictation: ["off", "rightctrl", "rightalt"],
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function fill<T extends object>(defaults: T, raw: unknown): T {
  if (!isObject(raw)) return defaults;
  return Object.fromEntries(
    Object.entries(defaults).map(([key, value]) => {
      const given = raw[key];
      if (isObject(value)) return [key, fill(value, given)];
      if (key === "items") return [key, Array.isArray(given) ? TASKBAR_ITEMS.filter((i) => given.includes(i)) : value];
      if (CHOICES[key]) return [key, CHOICES[key].includes(given as string) ? given : value];
      return [key, typeof given === typeof value ? given : value];
    }),
  ) as T;
}

export const readConfig = (raw: unknown): TaskbarConfig => fill(DEFAULT_CONFIG, raw);

export const withItem = (items: TaskbarItem[], item: TaskbarItem, on: boolean) => TASKBAR_ITEMS.filter((i) => (i === item ? on : items.includes(i)));

export const ISLAND_SETTINGS_KEY = "island.settings";

export function carryOver(island: unknown): Partial<Record<keyof TaskbarConfig, unknown>> {
  if (!isObject(island)) return {};
  const off = (group: string, key: string) => isObject(island[group]) && (island[group] as Record<string, unknown>)[key] === false;
  const rings: [string, TaskbarItem][] = [["cpu", "cpu"], ["ram", "ram"], ["igpu", "igpu"], ["dgpu", "gpu"]];
  const gone = rings.filter(([old]) => off("pill", old)).map(([, item]) => item);
  return {
    items: DEFAULT_CONFIG.items.filter((i) => !gone.includes(i)),
    pill: { focus: !off("pill", "timer"), claude: !off("pill", "orb"), stock: !off("pill", "ticker"), converter: !off("pill", "converter") },
    sounds: !off("sounds", "enabled"),
  };
}
