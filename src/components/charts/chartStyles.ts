import { useSyncExternalStore } from "react";
import { isChartStyle, resolveStyle, type ChartData, type ChartStyle } from "./data";

export const CHART_STYLES_KEY = "luna-chart-styles";

export type SavedStyles = Partial<Record<string, ChartStyle>>;

export function parseChartStyles(raw: string | null): SavedStyles {
  try {
    const data: unknown = JSON.parse(raw ?? "{}");
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    return Object.fromEntries(Object.entries(data).filter((entry): entry is [string, ChartStyle] => isChartStyle(entry[1])));
  } catch {
    return {};
  }
}

function load(): SavedStyles {
  try {
    return parseChartStyles(localStorage.getItem(CHART_STYLES_KEY));
  } catch {
    return {};
  }
}

let state = load();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const chartStyles = {
  getState: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  set(id: string, style: ChartStyle) {
    if (state[id] === style) return;
    state = { ...state, [id]: style };
    try {
      localStorage.setItem(CHART_STYLES_KEY, JSON.stringify(state));
    } catch {
      return emit();
    }
    emit();
  },
  _reset() {
    state = load();
    emit();
  },
};

export function useChartStyle(id: string, data: ChartData, fallback: ChartStyle): [ChartStyle, (style: ChartStyle) => void] {
  const saved = useSyncExternalStore(chartStyles.subscribe, chartStyles.getState);
  return [resolveStyle(data, saved[id], fallback), (style) => chartStyles.set(id, style)];
}
