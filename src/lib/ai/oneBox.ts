import type { BrowserState } from "./claudeBrowser";

export const BOX_RUN_EVENT = "box://run";
export const BOX_STATE_EVENT = "box://state";
export const BOX_UNDO_EVENT = "box://undo";
export const BOX_STOP_EVENT = "box://stop";
export const BOX_OPEN_EVENT = "box://open";
export const BOX_BROWSER_EVENT = "box://browser";

export type BoxMode = "log" | "ask";

export interface BoxRun {
  id: number;
  mode: BoxMode;
  text: string;
}

export interface BoxLine {
  icon: string;
  label: string;
  text: string;
}

export type BoxTarget = { kind: "note" | "page"; id: string } | { kind: "url"; id: string };

export interface BoxSource {
  n: number;
  title: string;
  detail: string;
  open: BoxTarget | null;
}

export type BoxState =
  | { phase: "working"; text: string }
  | { phase: "saved"; lines: BoxLine[]; ask: string | null; rest: string; canUndo: boolean; hint: string | null }
  | { phase: "undone" }
  | { phase: "answer"; text: string; sources: BoxSource[]; done: boolean }
  | ({ phase: "browser" } & BrowserState)
  | { phase: "failed"; message: string };

export const boxBusy = (state: BoxState | null) => state?.phase === "working" || state?.phase === "browser" || (state?.phase === "answer" && !state.done);

const QUESTION = /^(?:who|what|when|where|why|how|which|did|do|does|am|is|are|was|were|have|has|can|could|should)\b.*\?$/is;

/** "? how much did I trade" or a plain question asks; everything else is logged. */
export function readMode(text: string, picked: BoxMode): BoxRun["mode"] {
  const t = text.trim();
  return t.startsWith("?") || QUESTION.test(t) ? "ask" : picked;
}
