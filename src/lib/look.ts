import { useMemo, useSyncExternalStore } from "react";
import { HEX_COLOR } from "@/lib/hsv";
import { DEFAULT_PALETTE, DEFAULT_STATUS, FONT_NAME, NO_COLOURS, PALETTE_SIZE, STATUSES, type Colours } from "@/lib/palette";

export const LOOK_KEY = "luna-look";

export type Spacing = "compact" | "normal" | "roomy";
export type MotionSpeed = "off" | "slow" | "normal" | "fast";

export interface Look extends Colours {
  font: string | null;
  mono: string | null;
  radius: number;
  glass: number;
  spacing: Spacing;
  text: number;
  motion: MotionSpeed;
}

export type LookPatch = Partial<Look>;

export interface LookState {
  app: Look;
  sections: Record<string, LookPatch>;
}

export const DEFAULT_LOOK: Look = { ...NO_COLOURS, font: null, mono: null, radius: 12, glass: 100, spacing: "normal", text: 100, motion: "normal" };

export const RADIUS_RANGE = { min: 0, max: 20, step: 1 } as const;
export const GLASS_RANGE = { min: 0, max: 150, step: 5 } as const;
export const TEXT_RANGE = { min: 90, max: 125, step: 5 } as const;
export const SPACING_SCALE: Record<Spacing, number> = { compact: 0.85, normal: 1, roomy: 1.2 };
export const MOTION_SCALE: Record<MotionSpeed, number> = { off: 1, slow: 1.6, normal: 1, fast: 0.6 };

const inRange = (value: unknown, { min, max }: { min: number; max: number }) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : undefined;

const oneOf = <T extends string>(value: unknown, options: Record<T, number>) =>
  typeof value === "string" && Object.keys(options).includes(value) ? (value as T) : undefined;

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

const colour = (value: unknown) => (typeof value === "string" && HEX_COLOR.test(value) ? value.toLowerCase() : undefined);
const fontName = (value: unknown) => (typeof value === "string" && FONT_NAME.test(value.trim()) ? value.trim() : undefined);

function paletteOf(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length !== PALETTE_SIZE) return undefined;
  const colours = value.map(colour);
  return colours.every((c) => c !== undefined) ? (colours as string[]) : undefined;
}

export function parseLookPatch(raw: unknown): LookPatch {
  if (!isObject(raw)) return {};
  const patch: LookPatch = {
    accent: colour(raw.accent),
    surface: colour(raw.surface),
    palette: paletteOf(raw.palette),
    ...Object.fromEntries(STATUSES.map((s) => [s, colour(raw[s])])),
    font: fontName(raw.font),
    mono: fontName(raw.mono),
    radius: inRange(raw.radius, RADIUS_RANGE),
    glass: inRange(raw.glass, GLASS_RANGE),
    spacing: oneOf(raw.spacing, SPACING_SCALE),
    text: inRange(raw.text, TEXT_RANGE),
    motion: oneOf(raw.motion, MOTION_SCALE),
  };
  return Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
}

export function parseLook(raw: string | null): LookState {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw ?? "null");
  } catch {
    parsed = null;
  }
  if (!isObject(parsed)) return { app: DEFAULT_LOOK, sections: {} };
  const app = parseLookPatch(parsed.app);
  const sections = isObject(parsed.sections) ? parsed.sections : {};
  return {
    app: { ...DEFAULT_LOOK, ...app, motion: app.motion === "off" ? "normal" : (app.motion ?? "normal") },
    sections: Object.fromEntries(
      Object.entries(sections)
        .map(([id, patch]) => [id, parseLookPatch(patch)] as const)
        .filter(([, patch]) => Object.keys(patch).length > 0),
    ),
  };
}

function read(): LookState {
  try {
    return parseLook(localStorage.getItem(LOOK_KEY));
  } catch {
    return parseLook(null);
  }
}

let state = read();
let section: string | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function save(next: LookState) {
  state = next;
  try {
    localStorage.setItem(LOOK_KEY, JSON.stringify(next));
  } catch {
    notify();
    return;
  }
  notify();
}

export const look = {
  getState: () => state,
  getSection: () => section,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  setSection(id: string | null) {
    if (id === section) return;
    section = id;
    notify();
  },

  set(id: string | null, patch: LookPatch) {
    if (!id) return save({ ...state, app: { ...state.app, ...patch } });
    save({ ...state, sections: { ...state.sections, [id]: { ...state.sections[id], ...patch } } });
  },

  setColours(id: string | null, colours: Colours) {
    if (!id) return save({ ...state, app: { ...state.app, ...colours } });
    const rest = Object.fromEntries(Object.entries(state.sections[id] ?? {}).filter(([key]) => !(key in NO_COLOURS)));
    const patch: LookPatch = { ...rest, ...Object.fromEntries(Object.entries(colours).filter(([, value]) => value !== null)) };
    const sections = { ...state.sections, [id]: patch };
    if (!Object.keys(patch).length) delete sections[id];
    save({ ...state, sections });
  },

  replace: save,

  clear(id: string | null, field?: keyof Look) {
    if (!id) return save({ ...state, app: field ? { ...state.app, [field]: DEFAULT_LOOK[field] } : DEFAULT_LOOK });
    const patch = { ...state.sections[id] };
    if (field) delete patch[field];
    const sections = { ...state.sections };
    if (field && Object.keys(patch).length > 0) sections[id] = patch;
    else delete sections[id];
    save({ ...state, sections });
  },

  _reset() {
    state = read();
    section = null;
    notify();
  },
};

export function useLook(): LookState {
  return useSyncExternalStore(look.subscribe, look.getState);
}

export function lookFor(id: string | null, from: LookState = state): Look {
  return id ? { ...from.app, ...from.sections[id] } : from.app;
}

export function transitionsOff(reduced: boolean): boolean {
  const own = section ? state.sections[section]?.motion : undefined;
  return own ? own === "off" : reduced;
}

type Rgb = [number, number, number];

const CARD: Rgb = [29, 40, 58];
const MIN_CONTRAST = 4.5;

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const rgbOf = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};

const mixed = (from: Rgb, to: number, by: number) => from.map((c) => Math.round(c + (to - c) * by)) as Rgb;

function readable(base: Rgb): Rgb {
  for (let mix = 0; mix < 1; mix += 0.02) {
    const lifted = mixed(base, 255, mix);
    if (contrast(lifted, CARD) >= MIN_CONTRAST) return lifted;
  }
  return [255, 255, 255];
}

export const readableAccent = (hex: string) => readable(rgbOf(hex));

export function hslToken(rgb: Rgb): string {
  const [r, g, b] = rgb.map((c) => c / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return `0 0% ${(l * 100).toFixed(1)}%`;
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return `${(h * 60).toFixed(1)} ${((d / (1 - Math.abs(2 * l - 1))) * 100).toFixed(1)}% ${(l * 100).toFixed(1)}%`;
}

const DARK_TEXT = "222 47% 11%";

const LIGHTER: [number, number][] = [[50, 0.9], [100, 0.8], [200, 0.6], [300, 0.35], [400, 0]];
const DARKER: [number, number][] = [[600, 0.15], [700, 0.32], [800, 0.45], [900, 0.56], [950, 0.74]];

function statusVars(name: string, base: Rgb): Record<string, string> {
  const text = readable(base);
  return {
    [`--${name}`]: hslToken(base),
    [`--${name}-500`]: hslToken(base),
    ...Object.fromEntries(LIGHTER.map(([step, by]) => [`--${name}-${step}`, hslToken(mixed(text, 255, by))])),
    ...Object.fromEntries(DARKER.map(([step, by]) => [`--${name}-${step}`, hslToken(mixed(base, 0, by))])),
  };
}

const MAX_SURFACE = 14;
const SURFACE_STEPS: Record<string, number> = {
  "--background": 0,
  "--backdrop-black": 0,
  "--sidebar-background": 3,
  "--popover": 5,
  "--card": 6,
  "--mono-surface": 7,
  "--muted": 10,
  "--secondary": 12,
  "--sidebar-accent": 12,
  "--sidebar-border": 16,
  "--border": 20,
  "--input": 20,
};

function surfaceVars(hex: string): Record<string, string> {
  const [h, s, l] = hslToken(rgbOf(hex)).split(" ").map(Number.parseFloat);
  const base = Math.min(l, MAX_SURFACE);
  return Object.fromEntries(Object.entries(SURFACE_STEPS).map(([name, step]) => [name, `${h} ${Math.round(Math.min(s, 60) * (1 - step / 40))}% ${(base + step).toFixed(1)}%`]));
}

export const paletteFor = (l: Look): string[] => (l.palette ?? DEFAULT_PALETTE).map((hex) => `hsl(${hslToken(rgbOf(hex))})`);

export const currentPalette = (): string[] => paletteFor(lookFor(section));

export function usePalette(): string[] {
  const from = useLook();
  return useMemo(() => paletteFor(lookFor(section, from)), [from]);
}

export const cardScale = (l: Look) => Math.max(1, l.text / 100, SPACING_SCALE[l.spacing]);

export function lookVars(l: Look): Record<string, string> {
  const vars: Record<string, string> = {
    "--radius": `${l.radius / 16}rem`,
    "--radius-scale": String(l.radius / DEFAULT_LOOK.radius),
    "--space-scale": String(SPACING_SCALE[l.spacing]),
    "--text-scale": String(l.text / 100),
    "--text-scale-small": String(Math.max(1, l.text / 100)),
    "--card-scale": String(cardScale(l)),
    "--motion-scale": String(MOTION_SCALE[l.motion]),
    "--blur-scale": `calc(var(--perf-blur, 1) * ${l.glass / 100})`,
    "--glass-solid": String(Math.max(0, Math.round((1 - l.glass / 100) * 92) / 100)),
  };
  if (l.accent) {
    const accent = hslToken(readableAccent(l.accent));
    for (const name of ["--primary", "--ring", "--glow-indigo", "--sidebar-primary", "--sidebar-ring"]) vars[name] = accent;
    for (const name of ["--primary-foreground", "--sidebar-primary-foreground"]) vars[name] = DARK_TEXT;
  }
  if (l.surface) Object.assign(vars, surfaceVars(l.surface));
  l.palette?.forEach((hex, i) => (vars[`--chart-${i + 1}`] = hslToken(rgbOf(hex))));
  for (const status of STATUSES) {
    const hex = l[status];
    if (hex) Object.assign(vars, statusVars(status, rgbOf(hex)));
  }
  if (l.warn || l.bad) {
    const [warn, bad] = [rgbOf(l.warn ?? DEFAULT_STATUS.warn), rgbOf(l.bad ?? DEFAULT_STATUS.bad)];
    Object.assign(vars, statusVars("high", warn.map((c, i) => Math.round((c + bad[i]) / 2)) as Rgb));
  }
  if (l.bad) {
    vars["--destructive"] = vars["--bad"];
    vars["--destructive-foreground"] = contrast(rgbOf(l.bad), [255, 255, 255]) >= 3 ? "0 0% 100%" : DARK_TEXT;
  }
  if (l.font) vars["--font-sans"] = `"${l.font}"`;
  if (l.mono) vars["--font-mono"] = `"${l.mono}"`;
  return vars;
}

const isDefault = (l: Look) => (Object.keys(DEFAULT_LOOK) as (keyof Look)[]).every((k) => k === "motion" ? MOTION_SCALE[l.motion] === 1 : l[k] === DEFAULT_LOOK[k]);

const APP_ROOT = ":root:root, :root:root [data-app-look]";
const PAGE_ROOT = [
  "#root > :not([data-app-look])",
  "#root > [data-app-look] > :not([data-app-look])",
  "main .home-space",
  "body > :not(#root)",
].map((s) => `:root:root ${s}`).join(", ");

export function lookCss(id: string | null, from: LookState = state): string {
  const page = lookFor(id, from);
  if (isDefault(from.app) && isDefault(page)) return "";
  const rule = (selector: string, l: Look) =>
    `${selector} { ${Object.entries(lookVars(l)).map(([name, value]) => `${name}: ${value};`).join(" ")}${l.font ? " font-family: var(--font-sans), \"Inter Variable\", system-ui, sans-serif;" : ""} }`;
  return `${rule(APP_ROOT, from.app)}\n${rule(PAGE_ROOT, page)}`;
}

export function applyLook() {
  const css = lookCss(section);
  let style = document.getElementById("luna-look") as HTMLStyleElement | null;
  if (!style && !css) return;
  if (!style) {
    style = document.createElement("style");
    style.id = "luna-look";
    document.head.append(style);
  }
  if (style.textContent !== css) style.textContent = css;
  const glass = lookFor(section).glass < 100 || state.app.glass < 100;
  document.documentElement.classList.toggle("look-glass", glass);
}

export const motionRate = () => 1 / MOTION_SCALE[lookFor(section).motion];

let installed = false;

export function installLook() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  applyLook();
  look.subscribe(applyLook);
  window.addEventListener("storage", (e) => {
    if (e.key !== LOOK_KEY) return;
    state = read();
    notify();
  });
}
