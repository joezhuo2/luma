import { pad2 } from "@/lib/values";
import { addDays, toLocalDateStr } from "@/lib/utils";

export type ReviewKind = "weekly" | "monthly" | "yearly";

export const REVIEW_KINDS: readonly ReviewKind[] = ["weekly", "monthly", "yearly"];

/** A review becomes ready at this local hour on its last day. */
const READY_HOUR = 18;

/** How many earlier periods the trend average covers. */
export const TREND_WINDOW: Record<ReviewKind, number> = { weekly: 4, monthly: 3, yearly: 2 };

export interface ReviewPeriod {
  kind: ReviewKind;
  /** First day, inclusive. Weeks start on Monday. */
  start: string;
  /** Last day, inclusive: a Sunday, the month's last day, or December 31. */
  end: string;
  /** "2026-W40", "2026-10" or "2026": names the exported note and the ready badge. */
  key: string;
}

export const parseDay = (day: string) => new Date(`${day}T12:00:00`);

/** Monday of the week holding `day`. */
export function mondayOf(day: string): string {
  const weekday = parseDay(day).getDay(); // 0 = Sunday
  return addDays(day, weekday === 0 ? -6 : 1 - weekday);
}

function lastDayOfMonth(year: number, monthIndex: number): string {
  const d = new Date(year, monthIndex + 1, 0);
  return toLocalDateStr(d);
}

/** ISO 8601 week number and its year (the year that week's Thursday is in). */
export function isoWeek(day: string): { year: number; week: number } {
  const thursday = parseDay(addDays(mondayOf(day), 3));
  const year = thursday.getFullYear();
  const jan4 = toLocalDateStr(new Date(year, 0, 4));
  const firstThursday = addDays(mondayOf(jan4), 3);
  const diff = Math.round((thursday.getTime() - parseDay(firstThursday).getTime()) / 86_400_000);
  return { year, week: 1 + Math.round(diff / 7) };
}

function weekPeriod(monday: string): ReviewPeriod {
  const { year, week } = isoWeek(monday);
  return { kind: "weekly", start: monday, end: addDays(monday, 6), key: `${year}-W${pad2(week)}` };
}

function monthPeriod(year: number, monthIndex: number): ReviewPeriod {
  const d = new Date(year, monthIndex, 1);
  const y = d.getFullYear();
  const m = d.getMonth();
  return {
    kind: "monthly",
    start: `${y}-${pad2(m + 1)}-01`,
    end: lastDayOfMonth(y, m),
    key: `${y}-${pad2(m + 1)}`,
  };
}

function yearPeriod(year: number): ReviewPeriod {
  return { kind: "yearly", start: `${year}-01-01`, end: `${year}-12-31`, key: String(year) };
}

/** The period that holds `day`. */
export function periodContaining(kind: ReviewKind, day: string): ReviewPeriod {
  if (kind === "weekly") return weekPeriod(mondayOf(day));
  const d = parseDay(day);
  if (kind === "yearly") return yearPeriod(d.getFullYear());
  return monthPeriod(d.getFullYear(), d.getMonth());
}

/** When a period's review is ready: 18:00 on its last day (December 31 for a year). */
function readyAt(period: ReviewPeriod): Date {
  const d = parseDay(period.end);
  d.setHours(READY_HOUR, 0, 0, 0);
  return d;
}

/**
 * The newest period whose review is ready at `now`: the one ending this
 * Sunday (or this month) from 18:00 on its last day, and the one before until
 * then.
 */
export function latestReadyPeriod(kind: ReviewKind, now: Date = new Date()): ReviewPeriod {
  const current = periodContaining(kind, toLocalDateStr(now));
  return now >= readyAt(current) ? current : shiftPeriod(current, -1);
}

/**
 * The period still running at `now`, while its review is not ready yet (so it
 * sits one step past `latestReadyPeriod`); null once it is ready.
 */
export function inProgressPeriod(kind: ReviewKind, now: Date = new Date()): ReviewPeriod | null {
  const current = periodContaining(kind, toLocalDateStr(now));
  return now >= readyAt(current) ? null : current;
}

/** The period `delta` steps after (or before, when negative) this one. */
export function shiftPeriod(period: ReviewPeriod, delta: number): ReviewPeriod {
  if (period.kind === "weekly") return weekPeriod(addDays(period.start, delta * 7));
  const d = parseDay(period.start);
  if (period.kind === "yearly") return yearPeriod(d.getFullYear() + delta);
  return monthPeriod(d.getFullYear(), d.getMonth() + delta);
}

/** Every day of a period, in order. */
export function daysOf(period: { start: string; end: string }): string[] {
  const days: string[] = [];
  for (let d = period.start; d <= period.end; d = addDays(d, 1)) days.push(d);
  return days;
}

export const inPeriod = (day: string | null | undefined, p: { start: string; end: string }) =>
  !!day && day >= p.start && day <= p.end;

/** Local day of an ISO timestamp. */
export function dayOfInstant(iso: string): string {
  return toLocalDateStr(new Date(iso));
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "Sep 28 – Oct 4, 2026", "October 2026" or "2026". */
export function periodLabel(period: ReviewPeriod): string {
  const s = parseDay(period.start);
  const e = parseDay(period.end);
  if (period.kind === "yearly") return String(s.getFullYear());
  if (period.kind === "monthly") return `${MONTHS_LONG[s.getMonth()]} ${s.getFullYear()}`;
  const left = `${MONTHS[s.getMonth()]} ${s.getDate()}`;
  const right = s.getMonth() === e.getMonth() ? `${e.getDate()}` : `${MONTHS[e.getMonth()]} ${e.getDate()}`;
  return `${left} – ${right}, ${e.getFullYear()}`;
}

const UNITS: Record<ReviewKind, string> = { weekly: "week", monthly: "month", yearly: "year" };
const KIND_LABELS: Record<ReviewKind, string> = { weekly: "Weekly", monthly: "Monthly", yearly: "Yearly" };

/** "week", "month" or "year", for copy like "vs last week". */
export const unitOf = (kind: ReviewKind) => UNITS[kind];

/** "Weekly", "Monthly" or "Yearly". */
export const kindLabel = (kind: ReviewKind) => KIND_LABELS[kind];

/** "Weekly review ready", or "Weekly and monthly reviews ready". */
export function readyTitle(kinds: readonly ReviewKind[]): string {
  if (kinds.length === 1) return `${kindLabel(kinds[0])} review ready`;
  const names = kinds.map((kind, i) => (i === 0 ? kindLabel(kind) : kindLabel(kind).toLowerCase()));
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} reviews ready`;
}

/**
 * The ready reviews to announce at `now`: the newest ready period of each
 * kind, unless it has been opened (`seen`) or announced (`notified`) already.
 * So each period is announced once, at 6 PM or on the next launch.
 */
export function reviewsToAnnounce(
  now: Date,
  seen: Partial<Record<ReviewKind, string>>,
  notified: Partial<Record<ReviewKind, string>>,
): ReviewPeriod[] {
  return REVIEW_KINDS.map((kind) => latestReadyPeriod(kind, now)).filter(
    (period) => seen[period.kind] !== period.key && notified[period.kind] !== period.key,
  );
}

/** Vault path the review exports to. */
export function exportPath(period: ReviewPeriod): string {
  return `Reviews/${kindLabel(period.kind)}/${period.key}.md`;
}
