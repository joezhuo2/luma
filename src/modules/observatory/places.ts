import { useSyncExternalStore } from "react";
import { createListeners } from "@/lib/data/store";

export type CourseTab = "Overview" | "Topics" | "Resources" | "Grades" | "AI";

export interface Spot { page?: number; at?: number; left?: number; zoom?: number; chat?: string }

export interface Place {
  section: "courses" | "deepsky";
  view?: "inbox" | "review" | "ask";
  reviewCode?: string;
  code?: string;
  tab?: CourseTab;
  topic?: string;
  pdf?: string;
  spot?: Spot;
  scroll?: number[];
  from?: Place;
}

let now: Place = { section: "courses" };
let ahead: Place[] = [];
const { emit, subscribe } = createListeners();

function set(place: Place, next: Place[]): Place {
  now = place;
  ahead = next;
  emit();
  return now;
}

export const here = () => now;
export const enterPlace = (to: Omit<Place, "from">) => set({ ...to, from: now }, []);
export const replacePlace = (patch: Partial<Place>) => set({ ...now, ...patch }, []);
export const resetPlaces = () => set({ section: "courses" }, []);
export const goBack = () => (now.from ? set(now.from, [...ahead, now]) : now);
export function goForward(): Place {
  const next = ahead[ahead.length - 1];
  return next ? set(next, ahead.slice(0, -1)) : now;
}

export const useCanGoForward = () => useSyncExternalStore(subscribe, () => ahead.length > 0);

export const scrollersOf = (el: HTMLElement | null) => {
  const out: HTMLElement[] = [];
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === "auto" || o === "scroll") out.push(p);
  }
  return out;
};

const RESTORE_MS = 3000;

export function keepScroll(root: HTMLElement) {
  const main = root.closest("main");
  if (!main) return () => {};
  const onScroll = (e: Event) => {
    const el = e.target as Element;
    if (el !== main && !el.matches(".observatory-panel")) return;
    now.scroll = [root.querySelector(".observatory-panel")?.scrollTop ?? 0, main.scrollTop];
  };
  main.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => main.removeEventListener("scroll", onScroll, { capture: true });
}

export function restoreScroll(root: HTMLElement) {
  const main = root.closest("main");
  if (!main) return () => {};
  const [panelTop = 0, mainTop = 0] = now.scroll ?? [];
  const until = performance.now() + RESTORE_MS;
  let frame = 0;
  const apply = () => {
    const panel = root.querySelector(".observatory-panel");
    if (panel) panel.scrollTop = panelTop;
    main.scrollTop = mainTop;
    const done = Math.abs((panel?.scrollTop ?? 0) - panelTop) < 2 && Math.abs(main.scrollTop - mainTop) < 2;
    frame = done || performance.now() > until ? 0 : requestAnimationFrame(apply);
  };
  const stop = () => cancelAnimationFrame(frame);
  const events = ["wheel", "pointerdown", "keydown"] as const;
  events.forEach((e) => window.addEventListener(e, stop, { capture: true, passive: true }));
  apply();
  return () => {
    stop();
    events.forEach((e) => window.removeEventListener(e, stop, { capture: true }));
  };
}
