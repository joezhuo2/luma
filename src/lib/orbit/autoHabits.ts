/**
 * Habits that tick themselves: a rule per habit, and what was decided for
 * each habit and day (ticked here, or changed by hand). Kept on this device
 * in localStorage, like habitReminders.ts: the facts come from this PC.
 */

import { useSyncExternalStore } from "react";
import type { GithubActivity, PcTimes } from "@/lib/orbit/activity";
import { isActiveOn, type Habit, type HabitCheck } from "@/lib/orbit/habits";
import type { MailItem } from "@/lib/mail/mail";
import { wokeBy } from "@/lib/orbit/sleep";
import { addDays, toLocalDateStr } from "@/lib/utils";

export const AUTO_HABITS_KEY = "luna-habit-auto-rules";
export const AUTO_DECIDED_KEY = "luna-habit-auto-decided";

const KEEP_DAYS = 14;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export type AutoRule = { kind: "applied" } | { kind: "commit" } | { kind: "wake"; time: string; grace: number } | { kind: "focus"; minutes: number };
export type AutoKind = AutoRule["kind"];
/** `since` is the day the rule was picked: earlier days are left alone. */
export type StoredRule = AutoRule & { since: string };

export const DEFAULT_RULES: Record<AutoKind, AutoRule> = {
  applied: { kind: "applied" },
  commit: { kind: "commit" },
  wake: { kind: "wake", time: "06:00", grace: 30 },
  focus: { kind: "focus", minutes: 30 },
};

export const MAX_GRACE = 180;
export const MAX_FOCUS = 1440;

const whole = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(value));
  return value === "" || value == null || !Number.isFinite(n) ? fallback : Math.min(max, Math.max(min, n));
};

export function cleanRule(value: unknown): AutoRule | null {
  const r = value as Record<string, unknown> | null;
  switch (r?.kind) {
    case "applied":
    case "commit":
      return { kind: r.kind };
    case "wake":
      return typeof r.time === "string" && TIME.test(r.time) ? { kind: "wake", time: r.time, grace: whole(r.grace, 0, MAX_GRACE, 30) } : null;
    case "focus":
      return { kind: "focus", minutes: whole(r.minutes, 1, MAX_FOCUS, 30) };
    default:
      return null;
  }
}

export function autoHint(rule: AutoRule | undefined): string {
  switch (rule?.kind) {
    case "wake":
      return `First PC use by ${rule.time}`;
    case "focus":
      return `After ${rule.minutes} min of focus`;
    case "applied":
      return "When an application is sent";
    case "commit":
      return "On a commit";
    default:
      return "Off";
  }
}

function readJson(key: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

interface AutoState {
  rules: Record<string, StoredRule>;
  /** By "habit|day": why Luna ticked it, or "" once it was changed by hand. */
  decided: Record<string, string>;
}

function load(): AutoState {
  const rules: Record<string, StoredRule> = {};
  for (const [id, value] of Object.entries(readJson(AUTO_HABITS_KEY))) {
    const rule = cleanRule(value);
    if (rule) rules[id] = { ...rule, since: String((value as StoredRule).since ?? "") };
  }
  const decided = Object.fromEntries(Object.entries(readJson(AUTO_DECIDED_KEY)).filter((e): e is [string, string] => typeof e[1] === "string"));
  return { rules, decided };
}

let state = load();
const listeners = new Set<() => void>();

function set(next: AutoState) {
  state = next;
  try {
    localStorage.setItem(AUTO_HABITS_KEY, JSON.stringify(next.rules));
    localStorage.setItem(AUTO_DECIDED_KEY, JSON.stringify(next.decided));
  } catch {
    // Storage blocked: the change still applies for this session.
  }
  listeners.forEach((l) => l());
}

const keyOf = (habitId: string, day: string) => `${habitId}|${day}`;

export const autoHabits = {
  getState: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },

  setRule(habitId: string, rule: AutoRule | null, today = toLocalDateStr()) {
    const { [habitId]: current, ...rest } = state.rules;
    const clean = cleanRule(rule);
    set({ ...state, rules: clean ? { ...rest, [habitId]: { ...clean, since: current?.kind === clean.kind ? current.since : today } } : rest });
  },

  /** Records who changed the habit on `day`; returns a way back for a write that failed. */
  decide(habitId: string, day: string, why = "") {
    const key = keyOf(habitId, day);
    const before = state.decided[key];
    if (before === why) return () => undefined;
    const oldest = addDays(day, -KEEP_DAYS);
    const kept = Object.entries(state.decided).filter(([k]) => k !== key && k.slice(-10) >= oldest);
    set({ ...state, decided: Object.fromEntries([...kept, [key, why]]) });
    return () => {
      const { [key]: _, ...rest } = state.decided;
      set({ ...state, decided: before === undefined ? rest : { ...rest, [key]: before } });
    };
  },

  /** Test hook: reload from storage. */
  _reset() {
    state = load();
    listeners.forEach((l) => l());
  },
};

export const useAutoHabits = () => useSyncExternalStore(autoHabits.subscribe, autoHabits.getState);

/** Why Luna ticked the habit that day, or undefined when it did not. */
export const autoWhy = (decided: Record<string, string>, habitId: string, day: string) => decided[keyOf(habitId, day)] || undefined;

export interface Application {
  day: string;
  company: string;
  role?: string;
  url?: string;
  path?: string;
}

export interface NoteLike {
  path: string;
  title: string;
  frontmatter: Record<string, unknown>;
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const dayValue = (v: unknown) => (v instanceof Date ? v.toISOString() : text(v)).slice(0, 10);

/** Applications sent: Courier mail that confirms one, and job notes with an `applied` day. A company counts once a day. */
export function applicationsIn(mail: MailItem[], notes: NoteLike[], start: string, end: string): Application[] {
  const found: Application[] = [
    ...notes
      .filter((n) => n.frontmatter?.type === "job")
      .map((n) => ({
        day: dayValue(n.frontmatter.applied),
        company: text(n.frontmatter.company) || n.title,
        role: text(n.frontmatter.role) || undefined,
        url: text(n.frontmatter.url) || undefined,
        path: n.path,
      })),
    ...mail
      .filter((i) => i.category === "job" && i.jobStatus === "applied")
      .map((i) => ({ day: toLocalDateStr(new Date(i.receivedAt)), company: i.company || i.from, url: i.url })),
  ];
  const seen = new Set<string>();
  return found
    .filter((a) => {
      const key = `${a.day}|${a.company.toLowerCase()}|${a.role?.toLowerCase() ?? ""}`;
      const loose = `${a.day}|${a.company.toLowerCase()}`;
      if (a.day < start || a.day > end || seen.has(key) || (!a.role && seen.has(loose))) return false;
      seen.add(key).add(loose);
      return true;
    })
    .sort((a, b) => b.day.localeCompare(a.day) || a.company.localeCompare(b.company));
}

/** What is known about one day; a missing source is undefined and ticks nothing. */
export interface AutoFacts {
  applications?: Application[];
  commits?: GithubActivity["commits"];
  times?: PcTimes;
  focusMinutes?: number;
}

/** Why the rule is met on `day`, or null when it is not (yet). */
export function ruleMet(rule: AutoRule, day: string, facts: AutoFacts): string | null {
  switch (rule.kind) {
    case "applied": {
      const sent = (facts.applications ?? []).filter((a) => a.day === day);
      if (!sent.length) return null;
      return `Applied to ${sent[0].company}${sent.length > 1 ? ` and ${sent.length - 1} more` : ""}`;
    }
    case "commit": {
      const n = (facts.commits ?? []).reduce((sum, r) => sum + r.count, 0);
      return n ? `${n} ${n === 1 ? "commit" : "commits"} in ${facts.commits![0].repo}${facts.commits!.length > 1 ? " and others" : ""}` : null;
    }
    case "wake": {
      const at = facts.times && wokeBy(facts.times, day, rule.time, rule.grace);
      return at ? `First PC use at ${at}` : null;
    }
    case "focus": {
      const minutes = Math.floor(facts.focusMinutes ?? 0);
      return minutes >= rule.minutes ? `${minutes} min of focus` : null;
    }
  }
}

export interface AutoTick {
  habit: Habit;
  day: string;
  why: string;
}

/** The ticks to add now. A day with any check, or one already ticked here or changed by hand, is left alone. */
export function ticksDue(
  { rules, decided }: AutoState,
  habits: Habit[],
  checks: HabitCheck[],
  days: { day: string; facts: AutoFacts }[],
): AutoTick[] {
  const logged = new Set(checks.map((c) => keyOf(c.habitId, c.day)));
  return habits.flatMap((habit) => {
    const rule = rules[habit.id];
    if (!rule) return [];
    return days.flatMap(({ day, facts }) => {
      const key = keyOf(habit.id, day);
      if (day < rule.since || !isActiveOn(habit, day) || logged.has(key) || key in decided) return [];
      const why = ruleMet(rule, day, facts);
      return why ? [{ habit, day, why }] : [];
    });
  });
}
