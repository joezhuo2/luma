import { createListeners } from "@/lib/data/store";
import { readText, writeText } from "@/lib/data/stored";
import { makeResult, parseStoredResults, upsertResult, type FunResult } from "@/lib/portal/funGames";
import { parseStoredApps, type PortalApp } from "@/lib/portal/portalApps";

export const GAMES_KEY = "luna-fun-games";
export const ACTIVE_KEY = "luna-fun-active";
export const RESULTS_KEY = "luna-fun-results";

export interface FunState {
  games: PortalApp[];
  activeId: string | null;
  results: FunResult[];
}

function load(): FunState {
  const games = parseStoredApps(readText(GAMES_KEY));
  const active = readText(ACTIVE_KEY);
  return {
    games,
    activeId: games.some((g) => g.id === active) ? active : (games[0]?.id ?? null),
    results: parseStoredResults(readText(RESULTS_KEY)),
  };
}

let state: FunState = load();
const { emit, subscribe } = createListeners();

function set(next: FunState) {
  state = next;
  writeText(GAMES_KEY, JSON.stringify(next.games.map(({ id, name, url }) => ({ id, name, url }))));
  writeText(ACTIVE_KEY, next.activeId);
  writeText(RESULTS_KEY, JSON.stringify(next.results));
  emit();
}

export const fun = {
  getState: () => state,

  subscribe,

  add(game: PortalApp) {
    if (state.games.some((g) => g.id === game.id)) return;
    set({ ...state, games: [...state.games, game], activeId: game.id });
  },

  remove(id: string) {
    const index = state.games.findIndex((g) => g.id === id);
    if (index === -1) return;
    const games = state.games.filter((g) => g.id !== id);
    const activeId = state.activeId === id ? (games[Math.min(index, games.length - 1)]?.id ?? null) : state.activeId;
    set({ games, activeId, results: state.results.filter((r) => r.game !== id) });
  },

  setActive(id: string) {
    if (id === state.activeId || !state.games.some((g) => g.id === id)) return;
    set({ ...state, activeId: id });
  },

  record(game: string, text: string, date: string) {
    if (!state.games.some((g) => g.id === game)) return;
    const results = upsertResult(state.results, makeResult(game, text, date));
    if (results !== state.results) set({ ...state, results });
  },

  _reset() {
    state = load();
    emit();
  },
};
