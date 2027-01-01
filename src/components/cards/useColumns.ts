import { useSyncExternalStore } from "react";
import { COLS } from "@/lib/cards/cardLayout";

const STEPS = [
  { query: "(min-width: 1024px)", cols: COLS },
  { query: "(min-width: 768px)", cols: 2 },
];

function subscribe(listener: () => void) {
  const lists = STEPS.map((s) => window.matchMedia(s.query));
  lists.forEach((l) => l.addEventListener("change", listener));
  return () => lists.forEach((l) => l.removeEventListener("change", listener));
}

export const columns = () => STEPS.find((s) => window.matchMedia(s.query).matches)?.cols ?? 1;

export const useColumns = () => useSyncExternalStore(subscribe, columns);
