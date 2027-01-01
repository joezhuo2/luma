export const PALETTE_SIZE = 8;

export const MAIN = "hsl(var(--primary))";
export const GOOD = "hsl(var(--good))";
export const WARN = "hsl(var(--warn))";
export const BAD = "hsl(var(--bad))";
export const HIGH = "hsl(var(--high))";
export const INFO = "hsl(var(--info))";

export const chartColor = (i: number) => `hsl(var(--chart-${(i % PALETTE_SIZE) + 1}))`;

export const DEFAULT_PALETTE: readonly string[] = ["#7d80f0", "#e76624", "#1f9fb0", "#7fa02a", "#a66be0", "#0fa37a", "#3d93e0", "#c0503f"];
export const DEFAULT_STATUS = { good: "#10b77f", warn: "#f59f0a", bad: "#dc2828", info: "#61a6fa" } as const;

export type Status = keyof typeof DEFAULT_STATUS;
export const STATUSES = Object.keys(DEFAULT_STATUS) as Status[];

export interface Colours {
  accent: string | null;
  surface: string | null;
  palette: readonly string[] | null;
  good: string | null;
  warn: string | null;
  bad: string | null;
  info: string | null;
}

export const NO_COLOURS: Colours = { accent: null, surface: null, palette: null, good: null, warn: null, bad: null, info: null };

export const COLOUR_THEMES: readonly { id: string; label: string; colours: Colours }[] = [
  { id: "luna", label: "Luna", colours: NO_COLOURS },
  {
    id: "aurora",
    label: "Aurora",
    colours: {
      accent: "#3fd0b8",
      surface: "#06100f",
      palette: ["#17a695", "#8b7cf0", "#dd6f42", "#b060d8", "#56a53f", "#d257ab", "#c4941a", "#3d93e0"],
      good: "#4fb86a",
      warn: "#d9a520",
      bad: "#e0566b",
      info: "#5aa9f5",
    },
  },
  {
    id: "ember",
    label: "Ember",
    colours: {
      accent: "#f29a62",
      surface: "#120a07",
      palette: ["#e2662f", "#1f9fb0", "#b84a3c", "#8f78e0", "#3f9f6a", "#3a8fd0", "#c98d12", "#d45fa0"],
      good: "#4caf78",
      warn: "#e0a526",
      bad: "#dd4b45",
      info: "#56a3dc",
    },
  },
  {
    id: "ocean",
    label: "Ocean",
    colours: {
      accent: "#6bb6ff",
      surface: "#060d16",
      palette: ["#338ced", "#dc5b5b", "#2f9fc4", "#8a9c22", "#c864b4", "#dd7a2e", "#8280f2", "#12a090"],
      good: "#2bb39a",
      warn: "#e0a33a",
      bad: "#e25c5c",
      info: "#4fb0e0",
    },
  },
  {
    id: "clear",
    label: "Colour-blind safe",
    colours: {
      accent: null,
      surface: null,
      palette: ["#338ced", "#0f9f78", "#8f78e0", "#a5901a", "#359bd4", "#d48500", "#cf6fa6", "#d4571a"],
      good: "#3a95e8",
      warn: "#e0c030",
      bad: "#e0651f",
      info: "#a08cf0",
    },
  },
];

const KEYS = Object.keys(NO_COLOURS) as (keyof Colours)[];

export const coloursOf = (from: Colours): Colours => Object.fromEntries(KEYS.map((k) => [k, from[k]])) as unknown as Colours;

export function colourTheme(colours: Colours): string {
  const print = (c: Colours) => JSON.stringify(KEYS.map((k) => c[k]));
  return COLOUR_THEMES.find((t) => print(t.colours) === print(colours))?.id ?? "custom";
}

export const DEFAULT_FONT = "Inter Variable";
export const DEFAULT_MONO = "Cascadia Mono";
export const FONTS: readonly string[] = [DEFAULT_FONT, "Segoe UI", "Bahnschrift", "Calibri", "Verdana", "Trebuchet MS", "Georgia", "Cambria"];
export const MONO_FONTS: readonly string[] = [DEFAULT_MONO, "Consolas", "Courier New", "Lucida Console"];
export const FONT_NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,59}$/u;
