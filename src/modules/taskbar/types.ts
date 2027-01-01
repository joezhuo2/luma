import type { FocusTask, PomodoroState } from "@/lib/tasks/pomodoro";
import type { DictateOp } from "@/lib/ai/dictation";
import type { TidyAction } from "./tidy";
import type { TodayAction } from "./todayTypes";

export const QUOTE_RANGES = ["1d", "5d", "1m", "ytd", "1y", "all"] as const;
export type QuoteRange = (typeof QUOTE_RANGES)[number];

export interface StockQuote {
  symbol: string;
  range: QuoteRange;
  price: number;
  changePct: number;
  currency: string | null;
  points: number[];
}

export interface Stocks {
  tickers: string[];
  pinnedTicker: string | null;
  quoteRange: string | null;
}

export interface TaskbarInfo {
  supported: boolean;
  running: boolean;
  config: Record<string, unknown>;
}

export interface Upcoming {
  kind: "event" | "task";
  id: string;
  title: string;
  at: number;
  end: number | null;
  detail: string | null;
}

export interface Snapshot {
  pomodoro: PomodoroState & { endsAt: number };
  focusTodaySeconds: number;
  focusTodaySessions: number;
  upcoming: Upcoming[];
  vaultReady: boolean;
  tasks: FocusTask[];
  noteTags: string[];
}

export type NoteAction = { type: "note"; file: string; tags: string[]; text: string; attachments?: string[] };

export type TaskbarAction =
  | { type: "pomodoro"; op: "start" | "pause" | "reset" | "skip" }
  | { type: "pomodoro-duration"; seconds: number }
  | { type: "pomodoro-task"; task: FocusTask | null }
  | { type: "note-tags" }
  | { type: "dictate"; op: DictateOp }
  | NoteAction
  | TidyAction
  | TodayAction;
