import { round2 } from "@/lib/values";
import type { ItemRef } from "@/lib/items/items";
import type { BudgetLine } from "@/lib/finance/finance";
import { habitDay, indexChecks, overallRate, summarizeHabits, type Habit, type HabitCheck, type HabitSummary } from "@/lib/orbit/habits";
import { cleanRepeat, taskFallsOnDate, toLocalDateStr, type RepeatRule } from "@/lib/utils";
import { TREND_WINDOW, type ReviewPeriod, shiftPeriod, daysOf, inPeriod, dayOfInstant, periodLabel } from "@/lib/orbit/reviewPeriods";
import { formatMinutes } from "@/lib/orbit/reviewFormat";

export interface CompletionRecord {
  title: string;
  /** ISO timestamp. */
  completedAt: string;
  /** The completed task; null once it is deleted. */
  taskId?: string | null;
  /** The task's category when it was completed. */
  categoryId?: string | null;
}

export interface FocusRecord {
  /** ISO timestamp the run ended; it counts on that day. */
  endedAt: string;
  seconds: number;
  /** The linked task; null once it is deleted or for unlinked focus (v0.9.5). */
  taskId?: string | null;
  /** The task's name when the run was saved; null for unlinked focus. */
  taskTitle?: string | null;
}

interface ReviewTask {
  id?: string;
  name: string;
  startDate: string;
  endDate: string;
  startTime?: string;
  completed: boolean;
  repeat?: RepeatRule;
  /** ISO timestamp. */
  createdAt?: string;
  categoryId?: string;
  estimateMinutes?: number;
}

interface ReviewCategory {
  id: string;
  name: string;
  color?: string;
}

interface ReviewTransaction {
  amount: number;
  type: "income" | "expense" | "transfer";
  /** "YYYY-MM-DD". */
  date: string;
}

type ReviewBudget = Pick<BudgetLine, "name" | "budget" | "spent">;

export const budgetUsed = (b: ReviewBudget) => (b.budget > 0 ? Math.round((b.spent / b.budget) * 100) : b.spent > 0 ? 100 : 0);

interface ReviewNote {
  title: string;
  path: string;
  /** Local day the note was written ("YYYY-MM-DD"). */
  created: string | null;
}

interface ReviewEvent {
  id?: string;
  calendarId?: string;
  summary: string;
  startDate: string;
  startTime: string;
  allDay: boolean;
}

export interface ReviewData {
  completions: CompletionRecord[];
  focus: FocusRecord[];
  tasks: ReviewTask[];
  transactions: ReviewTransaction[];
  notes: ReviewNote[];
  /** Calendar events in the period after the reviewed one. */
  events: ReviewEvent[];
  /** Every habit, archived ones included, and their check-offs. */
  habits?: Habit[];
  habitChecks?: HabitCheck[];
  /** Local day the review is built on; a running period only counts habit days up to it. Defaults to now. */
  today?: string;
  /** Task categories, to name the estimate rows. */
  categories?: ReviewCategory[];
  budgets?: ReviewBudget[];
}

interface PeriodStats {
  done: number;
  added: number;
  focusMinutes: number;
  income: number;
  expenses: number;
  notes: number;
  /** Share of active habit-days done, 0–100 (0 with no habits). */
  habitRate: number;
}

const habitSummaries = (period: { start: string; end: string }, data: ReviewData) =>
  summarizeHabits(period, data.habits ?? [], data.habitChecks ?? [], data.today ?? toLocalDateStr());

/** The headline numbers for one period, also used for the trend baselines. */
export function periodStats(period: { start: string; end: string }, data: ReviewData): PeriodStats {
  let income = 0;
  let expenses = 0;
  for (const tx of data.transactions) {
    if (!inPeriod(tx.date, period)) continue;
    if (tx.type === "income") income += tx.amount;
    else if (tx.type === "expense") expenses += tx.amount;
  }
  const seconds = data.focus
    .filter((f) => inPeriod(dayOfInstant(f.endedAt), period))
    .reduce((sum, f) => sum + f.seconds, 0);
  return {
    done: data.completions.filter((c) => inPeriod(dayOfInstant(c.completedAt), period)).length,
    added: data.tasks.filter((t) => t.createdAt && inPeriod(dayOfInstant(t.createdAt), period)).length,
    focusMinutes: Math.round(seconds / 60),
    income: round2(income),
    expenses: round2(expenses),
    notes: data.notes.filter((n) => inPeriod(n.created, period)).length,
    habitRate: overallRate(habitSummaries(period, data)),
  };
}

export interface AgendaItem {
  day: string;
  title: string;
  /** "HH:MM", or "" for all-day items and tasks without a time. */
  time: string;
  kind: "event" | "task";
  repeats?: boolean;
  ref?: ItemRef;
}

/**
 * What is coming up in `period`: calendar events, and each open task once, on
 * its first day in the period (a repeating task is marked as such rather than
 * listed every day it recurs).
 */
export function buildAgenda(period: { start: string; end: string }, data: Pick<ReviewData, "events" | "tasks">): AgendaItem[] {
  const items: AgendaItem[] = [];
  for (const e of data.events) {
    if (!inPeriod(e.startDate, period)) continue;
    items.push({ day: e.startDate, title: e.summary || "(No title)", time: e.allDay ? "" : e.startTime, kind: "event", ...(e.id && e.calendarId && { ref: { kind: "event", id: e.id, title: e.summary, meta: { calendarId: e.calendarId, date: e.startDate } } }) });
  }
  const days = daysOf(period);
  for (const t of data.tasks) {
    const rule = cleanRepeat(t.repeat);
    const scheduled = rule && rule.kind !== "after";
    if (t.completed && !scheduled) continue;
    const day = days.find((d) => taskFallsOnDate(t, d));
    if (!day) continue;
    items.push({ day, title: t.name, time: t.startTime && day === t.startDate ? t.startTime : "", kind: "task", repeats: !!rule, ...(t.id && { ref: { kind: "task", id: t.id, title: t.name } }) });
  }
  return items.sort(
    (a, b) => a.day.localeCompare(b.day) || (a.time || "99").localeCompare(b.time || "99") || a.title.localeCompare(b.title),
  );
}

export interface Trend {
  id: keyof PeriodStats;
  label: string;
  value: number;
  previous: number;
  /** Average over the TREND_WINDOW periods before this one. */
  average: number;
  /** Whether a rise is good news (spending rising is not). */
  higherIsBetter: boolean;
  format: "count" | "minutes" | "money" | "percent";
}

export interface Review {
  period: ReviewPeriod;
  label: string;
  stats: PeriodStats;
  previous: PeriodStats;
  completedTitles: string[];
  addedTitles: string[];
  noteTitles: string[];
  /** Vault paths of the notes in noteTitles, same order. */
  notePaths: string[];
  /** Focus minutes on each day of the period. */
  focusByDay: { day: string; minutes: number }[];
  /** Habits done on each day of the period up to the review's day; later days are left out. */
  habitsByDay: { day: string; done: number }[];
  /** Focus minutes in each month of the period ("YYYY-MM"), for the yearly chart. */
  focusByMonth: { month: string; minutes: number }[];
  focusPerDay: number;
  /** Monthly and yearly: average minutes per week of the period. */
  focusPerWeek: number;
  /** Yearly only: average minutes per month. */
  focusPerMonth: number;
  /** Where the focus went: a slice per task, then Other and No task. */
  focusByTask: FocusSlice[];
  /** Estimated against focused time for completed tasks, per category. */
  estimates: EstimateRow[];
  agenda: AgendaItem[];
  next: ReviewPeriod;
  budgets?: ReviewBudget[];
  /** Habits active in the period, in manager order. */
  habits: HabitSummary[];
  /** Habit completion is only listed when there are habits to measure. */
  trends: Trend[];
  /** Plain-language findings; empty when the period has too little to go on. */
  insights: string[];
}

const TREND_DEFS: Omit<Trend, "value" | "previous" | "average">[] = [
  { id: "done", label: "Tasks completed", higherIsBetter: true, format: "count" },
  { id: "added", label: "Tasks added", higherIsBetter: true, format: "count" },
  { id: "focusMinutes", label: "Focus time", higherIsBetter: true, format: "minutes" },
  { id: "income", label: "Income", higherIsBetter: true, format: "money" },
  { id: "expenses", label: "Spending", higherIsBetter: false, format: "money" },
  { id: "notes", label: "Vault notes", higherIsBetter: true, format: "count" },
  { id: "habitRate", label: "Habit completion", higherIsBetter: true, format: "percent" },
];

/** One slice of The Orbit's focus pie. */
export interface FocusSlice {
  key: string;
  kind: "task" | "other" | "none";
  label: string;
  seconds: number;
  minutes: number;
  /** Focus runs counted in the slice. */
  sessions: number;
  /** Fraction of the period's focus, 0 to 1. */
  share: number;
  /** Other only: the tasks folded into it, largest first. */
  members?: { label: string; minutes: number }[];
}

/** Tasks shown as their own slice before the rest fold into Other. */
const FOCUS_TASK_SLICES = 7;

/**
 * The period's focus by linked task, largest first, then Other (past the
 * seventh task) and No task. A run is grouped by its task id, or by its saved
 * title once the task is deleted, and labelled with the latest title seen.
 */
export function focusByTask(
  period: ReviewPeriod,
  records: FocusRecord[],
  tasks: readonly Pick<ReviewTask, "id" | "name">[] = [],
): FocusSlice[] {
  type Group = { key: string; label: string | null; latest: string; seconds: number; sessions: number };
  const groups = new Map<string, Group>();
  let none = { seconds: 0, sessions: 0 };
  for (const f of records) {
    if (f.seconds <= 0 || !inPeriod(dayOfInstant(f.endedAt), period)) continue;
    const key = f.taskId ? `id:${f.taskId}` : f.taskTitle ? `title:${f.taskTitle}` : null;
    if (!key) {
      none = { seconds: none.seconds + f.seconds, sessions: none.sessions + 1 };
      continue;
    }
    const group = groups.get(key) ?? { key, label: null, latest: "", seconds: 0, sessions: 0 };
    group.seconds += f.seconds;
    group.sessions += 1;
    if (f.taskTitle && f.endedAt >= group.latest) {
      group.label = f.taskTitle;
      group.latest = f.endedAt;
    }
    groups.set(key, group);
  }
  const total = none.seconds + [...groups.values()].reduce((sum, g) => sum + g.seconds, 0);
  if (total === 0) return [];

  const named = (g: Group) =>
    g.label ?? (g.key.startsWith("id:") ? tasks.find((t) => `id:${t.id}` === g.key)?.name : undefined) ?? "Untitled task";
  const slice = (key: string, kind: FocusSlice["kind"], label: string, seconds: number, sessions: number): FocusSlice => ({
    key,
    kind,
    label,
    seconds,
    minutes: Math.round(seconds / 60),
    sessions,
    share: seconds / total,
  });

  const sorted = [...groups.values()].sort((a, b) => b.seconds - a.seconds || named(a).localeCompare(named(b)));
  // An Other of one task would hide a name for nothing.
  const shown = sorted.length > FOCUS_TASK_SLICES + 1 ? sorted.slice(0, FOCUS_TASK_SLICES) : sorted;
  const rest = sorted.slice(shown.length);
  const slices = shown.map((g) => slice(g.key, "task", named(g), g.seconds, g.sessions));
  if (rest.length > 0) {
    const other = slice(
      "other",
      "other",
      "Other",
      rest.reduce((sum, g) => sum + g.seconds, 0),
      rest.reduce((sum, g) => sum + g.sessions, 0),
    );
    other.members = rest.map((g) => ({ label: named(g), minutes: Math.round(g.seconds / 60) }));
    slices.push(other);
  }
  if (none.seconds > 0) slices.push(slice("none", "none", "No task", none.seconds, none.sessions));
  return slices;
}

/** One category's completed tasks: how their focus time compared with their estimates. */
interface EstimateRow {
  key: string;
  label: string;
  color?: string;
  tasks: number;
  estimateMinutes: number;
  actualMinutes: number;
  /** Mean of actual − estimate per task: positive is an over-run. */
  avgDiffMinutes: number;
  /** Mean of (actual − estimate) / estimate per task, as a whole percent. */
  avgDiffPercent: number;
}

/** Focus logged just after the tick still counts toward it: unlinking on completion logs the last run. */
const COMPLETION_GRACE_MS = 5 * 60 * 1000;

/**
 * Each task completed in the period that has an estimate and focus logged to
 * it, compared by category. A task's focus is what was logged to it since its
 * previous completion (repeating tasks), up to this one.
 */
export function estimateAccuracy(
  period: ReviewPeriod,
  data: Pick<ReviewData, "completions" | "focus" | "tasks" | "categories">,
): EstimateRow[] {
  const completions = [...data.completions].sort((a, b) => a.completedAt.localeCompare(b.completedAt));
  type Group = { label: string; color?: string; tasks: number; estimate: number; actual: number; diff: number; pct: number };
  const groups = new Map<string, Group>();
  const previous = new Map<string, number>();
  for (const c of completions) {
    if (!c.taskId) continue;
    const at = new Date(c.completedAt).getTime() + COMPLETION_GRACE_MS;
    const since = previous.get(c.taskId) ?? -Infinity;
    previous.set(c.taskId, at);
    if (!inPeriod(dayOfInstant(c.completedAt), period)) continue;
    const task = data.tasks.find((t) => t.id === c.taskId);
    const estimate = task?.estimateMinutes;
    if (!estimate) continue;
    const seconds = data.focus
      .filter((f) => {
        if (f.taskId !== c.taskId) return false;
        const end = new Date(f.endedAt).getTime();
        return end > since && end <= at;
      })
      .reduce((sum, f) => sum + f.seconds, 0);
    if (seconds <= 0) continue;
    const actual = seconds / 60;
    const category = data.categories?.find((cat) => cat.id === (c.categoryId ?? task?.categoryId));
    const key = category ? category.id : "none";
    const group = groups.get(key) ?? { label: category?.name ?? "No category", color: category?.color, tasks: 0, estimate: 0, actual: 0, diff: 0, pct: 0 };
    group.tasks += 1;
    group.estimate += estimate;
    group.actual += actual;
    group.diff += actual - estimate;
    group.pct += (actual - estimate) / estimate;
    groups.set(key, group);
  }
  return [...groups]
    .map(([key, g]) => ({
      key,
      label: g.label,
      color: g.color,
      tasks: g.tasks,
      estimateMinutes: Math.round(g.estimate),
      actualMinutes: Math.round(g.actual),
      avgDiffMinutes: Math.round(g.diff / g.tasks),
      avgDiffPercent: Math.round((g.pct / g.tasks) * 100),
    }))
    .sort((a, b) => b.tasks - a.tasks || a.label.localeCompare(b.label));
}

/** "+12 min (+20%)", "−5 min (−10%)", "on target". */
export function formatEstimateDiff(row: Pick<EstimateRow, "avgDiffMinutes" | "avgDiffPercent">): string {
  if (row.avgDiffMinutes === 0) return "on target";
  const sign = row.avgDiffMinutes > 0 ? "+" : "−";
  return `${sign}${formatMinutes(Math.abs(row.avgDiffMinutes))} (${sign}${Math.abs(row.avgDiffPercent)}%)`;
}

const WEEKDAY_PLURALS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
const weekdayOf = (day: string) => new Date(`${day}T12:00:00`).getDay();
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Days a habit must be done, and not done, before its focus is compared. */
const INSIGHT_MIN_DAYS = 3;
/** The smallest difference, in percent, worth a line. */
const INSIGHT_MIN_PERCENT = 20;

/**
 * Findings in plain words: the habit whose days carry the most (or least)
 * focus, the weekday with the deepest focus and the one with the most
 * completions (from two weeks of days up), and the category furthest off its
 * estimates. `days` are the period's days so far.
 */
export function reviewInsights({
  days,
  focusByDay,
  completionDays,
  habits,
  checkIndex,
  estimates,
}: {
  days: string[];
  focusByDay: { day: string; minutes: number }[];
  completionDays: string[];
  habits: Pick<Habit, "id" | "name">[];
  checkIndex: Map<string, Set<string>>;
  estimates: Pick<EstimateRow, "label" | "tasks" | "avgDiffPercent">[];
}): string[] {
  const out: string[] = [];
  const focus = new Map(focusByDay.map((d) => [d.day, d.minutes]));
  const focusOn = (list: string[]) => mean(list.map((d) => focus.get(d) ?? 0));

  let habit: { name: string; pct: number } | null = null;
  for (const h of habits) {
    const done = checkIndex.get(h.id);
    if (!done) continue;
    const on = days.filter((d) => done.has(d));
    const off = days.filter((d) => !done.has(d));
    if (on.length < INSIGHT_MIN_DAYS || off.length < INSIGHT_MIN_DAYS) continue;
    const base = focusOn(off);
    if (base <= 0) continue;
    const pct = Math.round((focusOn(on) / base - 1) * 100);
    if (Math.abs(pct) >= INSIGHT_MIN_PERCENT && (!habit || Math.abs(pct) > Math.abs(habit.pct))) habit = { name: h.name, pct };
  }
  if (habit) out.push(`You focus ${Math.abs(habit.pct)}% ${habit.pct > 0 ? "more" : "less"} on days you do ${habit.name}.`);

  if (days.length >= 14) {
    const byWeekday = WEEKDAY_PLURALS.map((_, w) => focusOn(days.filter((d) => weekdayOf(d) === w)));
    const top = byWeekday.indexOf(Math.max(...byWeekday));
    const overall = focusOn(days);
    if (overall > 0 && byWeekday[top] >= overall * (1 + INSIGHT_MIN_PERCENT / 100)) {
      out.push(`${WEEKDAY_PLURALS[top]} are your deepest focus days: ${formatMinutes(byWeekday[top])} on average.`);
    }
    if (completionDays.length >= 10) {
      const counts = WEEKDAY_PLURALS.map((_, w) => completionDays.filter((d) => weekdayOf(d) === w).length);
      const busiest = counts.indexOf(Math.max(...counts));
      if (counts[busiest] / completionDays.length >= 0.25) {
        out.push(`You finish the most tasks on ${WEEKDAY_PLURALS[busiest]}: ${counts[busiest]} of ${completionDays.length}.`);
      }
    }
  }

  const off = estimates
    .filter((e) => e.tasks >= 2 && Math.abs(e.avgDiffPercent) >= INSIGHT_MIN_PERCENT)
    .sort((a, b) => Math.abs(b.avgDiffPercent) - Math.abs(a.avgDiffPercent))[0];
  if (off) {
    out.push(
      `${off.label} tasks ${off.avgDiffPercent > 0 ? "overrun" : "come in under"} their estimates by ${Math.abs(off.avgDiffPercent)}% on average.`,
    );
  }
  return out;
}

/** The first day a review needs data from: the start of its trend window. */
export function dataStart(period: ReviewPeriod): string {
  return shiftPeriod(period, -TREND_WINDOW[period.kind]).start;
}

export function buildReview(period: ReviewPeriod, data: ReviewData): Review {
  const stats = periodStats(period, data);
  const prior = Array.from({ length: TREND_WINDOW[period.kind] }, (_, i) => periodStats(shiftPeriod(period, -(i + 1)), data));
  const previous = prior[0];

  const days = daysOf(period);
  const focusSeconds = new Map<string, number>(days.map((d) => [d, 0]));
  for (const f of data.focus) {
    const day = dayOfInstant(f.endedAt);
    if (focusSeconds.has(day)) focusSeconds.set(day, (focusSeconds.get(day) ?? 0) + f.seconds);
  }
  const focusByDay = days.map((day) => ({ day, minutes: Math.round((focusSeconds.get(day) ?? 0) / 60) }));
  const monthSeconds = new Map<string, number>();
  for (const day of days) monthSeconds.set(day.slice(0, 7), (monthSeconds.get(day.slice(0, 7)) ?? 0) + (focusSeconds.get(day) ?? 0));
  const focusByMonth = [...monthSeconds].map(([month, seconds]) => ({ month, minutes: Math.round(seconds / 60) }));

  const sortedCompletions = data.completions
    .filter((c) => inPeriod(dayOfInstant(c.completedAt), period))
    .sort((a, b) => a.completedAt.localeCompare(b.completedAt));
  const added = data.tasks
    .filter((t) => t.createdAt && inPeriod(dayOfInstant(t.createdAt), period))
    .sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? ""));
  const notes = data.notes
    .filter((n) => inPeriod(n.created, period))
    .sort((a, b) => (a.created ?? "").localeCompare(b.created ?? "") || a.title.localeCompare(b.title));

  const next = shiftPeriod(period, 1);
  const habits = habitSummaries(period, data);
  const checkIndex = indexChecks(data.habitChecks ?? []);
  const reviewDay = data.today ?? toLocalDateStr();
  const habitsByDay = days
    .filter((day) => day <= reviewDay)
    .map((day) => ({ day, done: habitDay(day, data.habits ?? [], checkIndex, reviewDay).done.length }));
  const estimates = estimateAccuracy(period, data);
  const insights = reviewInsights({
    days: days.filter((day) => day <= reviewDay),
    focusByDay,
    completionDays: sortedCompletions.map((c) => dayOfInstant(c.completedAt)),
    habits: data.habits ?? [],
    checkIndex,
    estimates,
  });
  const trends = TREND_DEFS.filter((def) => def.id !== "habitRate" || habits.length > 0).map((def) => ({
    ...def,
    value: stats[def.id],
    previous: previous[def.id],
    average: round2(prior.reduce((sum, s) => sum + s[def.id], 0) / prior.length),
  }));

  return {
    period,
    label: periodLabel(period),
    stats,
    previous,
    completedTitles: sortedCompletions.map((c) => c.title),
    addedTitles: added.map((t) => t.name),
    noteTitles: notes.map((n) => n.title),
    notePaths: notes.map((n) => n.path),
    focusByDay,
    habitsByDay,
    focusByMonth,
    focusPerDay: Math.round(stats.focusMinutes / days.length),
    focusPerWeek: Math.round((stats.focusMinutes / days.length) * 7),
    focusPerMonth: Math.round(stats.focusMinutes / focusByMonth.length),
    focusByTask: focusByTask(period, data.focus, data.tasks),
    estimates,
    agenda: buildAgenda(next, data),
    next,
    budgets: data.budgets,
    habits,
    trends,
    insights,
  };
}
