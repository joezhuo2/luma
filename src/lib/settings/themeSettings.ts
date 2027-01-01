import { createListeners, useStore } from "@/lib/data/store";
import { readText, writeText } from "@/lib/data/stored";

export type Theme = "default" | "orbit";

export const THEME_KEY = "luna-theme";
export const FLUX_LINES_KEY = "luna-flux-lines";

export interface ThemeSettings {
  theme: Theme;
  fluxLines: boolean;
}

export const readTheme = (): Theme => (readText(THEME_KEY) === "orbit" ? "orbit" : "default");

const load = (): ThemeSettings => ({ theme: readTheme(), fluxLines: readText(FLUX_LINES_KEY) !== "0" });

let state: ThemeSettings = load();
const { emit, subscribe } = createListeners();

function set(next: ThemeSettings) {
  state = next;
  emit();
}

export const themeSettings = {
  getState: () => state,

  subscribe,

  setTheme(theme: Theme) {
    if (theme === state.theme) return;
    writeText(THEME_KEY, theme);
    set({ ...state, theme });
  },

  setFluxLines(on: boolean) {
    if (on === state.fluxLines) return;
    writeText(FLUX_LINES_KEY, on ? "1" : "0");
    set({ ...state, fluxLines: on });
  },

  _reset() {
    set(load());
  },
};

export function useThemeSettings() {
  return useStore(themeSettings);
}
