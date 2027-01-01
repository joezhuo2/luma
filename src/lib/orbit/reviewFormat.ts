import { parseDay, mondayOf, MONTHS_LONG } from "@/lib/orbit/reviewPeriods";
import type { Trend } from "@/lib/orbit/reviewStats";

export function formatMinutes(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

export function formatMoney(amount: number): string {
  const sign = amount < 0 ? "−" : "";
  return `${sign}$${Math.abs(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatTrendValue(trend: Pick<Trend, "format">, value: number): string {
  if (trend.format === "money") return formatMoney(value);
  if (trend.format === "minutes") return formatMinutes(value);
  if (trend.format === "percent") return `${Math.round(value)}%`;
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** "Mon, Oct 5" for an agenda day. */
export function agendaDayLabel(day: string): string {
  return parseDay(day).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** "Mon, Jan 5, 2027": a day in a yearly agenda, which spans a whole year. */
export function agendaDateLabel(day: string): string {
  return parseDay(day).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

/** "9:00 AM" for an "HH:MM" time. */
export function formatClockTime(time: string): string {
  return new Date(`2000-01-01T${time}:00`).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** "January" for a "YYYY-MM-DD" or "YYYY-MM" day. */
export function monthLabel(day: string): string {
  return MONTHS_LONG[Number(day.slice(5, 7)) - 1];
}

/** Week of the month (1–5) a day falls in, counting Monday-started weeks. */
export function weekOfPeriod(period: { start: string }, day: string): number {
  const first = mondayOf(period.start);
  const diff = Math.round((parseDay(mondayOf(day)).getTime() - parseDay(first).getTime()) / 86_400_000);
  return Math.floor(diff / 7) + 1;
}
