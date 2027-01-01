import { sleepBefore, type PcTimes, type Sleep } from "@/lib/orbit/activity";
import { addDays } from "@/lib/utils";

/** A night's sleep on the day it ended, as clock times. */
export interface Slept {
  from: string;
  to: string;
  hours: number;
  /** Read off PC use, and not corrected by hand. */
  estimate?: boolean;
}

const LINE = /^([01]\d|2[0-3]):([0-5]\d) to ([01]\d|2[0-3]):([0-5]\d)(?:\s*\((\d+(?:\.\d+)?) h(, estimate)?\))?/;
/** Coming back to the PC before this hour is still the evening before, not a wake-up. */
const EARLIEST_WAKE = 4;

const pad2 = (n: number) => String(n).padStart(2, "0");
const seconds = (day: string, time: string) => new Date(`${day}T${time}:00`).getTime() / 1000;
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const tenth = (n: number) => Math.round(n * 10) / 10;

export const clockOf = (at: number) => {
  const d = new Date(at * 1000);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

/** Sleep that ended on `day`; a start later than the end was the evening before. */
export function sleptBetween(day: string, from: string, to: string): Slept {
  const start = seconds(from > to ? addDays(day, -1) : day, from);
  return { from, to, hours: tenth((seconds(day, to) - start) / 3600) };
}

export const formatSlept = (s: Slept) => `${s.from} to ${s.to} (${s.hours} h${s.estimate ? ", estimate" : ""})`;

export function parseSlept(text: string): Slept | null {
  const m = text.match(LINE);
  if (!m) return null;
  const from = `${m[1]}:${m[2]}`;
  const to = `${m[3]}:${m[4]}`;
  const clock = ((minutesOf(to) - minutesOf(from) + 1440) % 1440) / 60;
  const written = m[5] === undefined ? clock : Number(m[5]);
  // An hour apart is a clock change; more means the times were edited in the note.
  return { from, to, hours: tenth(Math.abs(written - clock) <= 1.1 ? written : clock), ...(m[6] ? { estimate: true } : {}) };
}

/** The longest break ending on `day` by `latest` (Unix seconds), when it ended at `earliest` or later. */
export function wakeBetween(times: PcTimes, day: string, earliest: number, latest: number): Sleep | null {
  const active = Object.fromEntries([addDays(day, -1), day].map((d) => [d, (times.active[d] ?? []).filter(([start]) => start <= latest)]));
  const sleep = sleepBefore({ apps: {}, active }, day);
  return sleep && sleep.to >= earliest ? sleep : null;
}

const earliestWake = (day: string) => seconds(day, `${pad2(EARLIEST_WAKE)}:00`);

/** The night before `day`, from PC use. When the longest break began after 6 AM it was a day out, so the one before it counts. */
export function estimateSlept(times: PcTimes | undefined, day: string): Slept | null {
  if (!times) return null;
  const longest = wakeBetween(times, day, earliestWake(day), Infinity);
  const sleep = longest && longest.from >= seconds(day, "06:00") ? (wakeBetween(times, day, earliestWake(day), longest.from) ?? longest) : longest;
  return sleep && { from: clockOf(sleep.from), to: clockOf(sleep.to), hours: tenth(sleep.hours), estimate: true };
}

/** When the PC was first used after the night, if that was by `time` plus `grace` minutes. */
export function wokeBy(times: PcTimes, day: string, time: string, grace: number): string | null {
  const at = seconds(day, time);
  const wake = wakeBetween(times, day, Math.min(earliestWake(day), at - 3600), at + grace * 60);
  return wake && clockOf(wake.to);
}

export interface SleepStats {
  nights: number;
  hours: number;
  bedtime: string;
  /** Minutes later (or earlier, negative) to bed in the second half of the nights than in the first; null under four nights. */
  drift: number | null;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function sleepStats(nights: { day: string; slept: Slept }[]): SleepStats | null {
  if (!nights.length) return null;
  const sorted = [...nights].sort((a, b) => a.day.localeCompare(b.day));
  // Counted from noon, so 23:40 and 00:20 are forty minutes apart.
  const bed = sorted.map((n) => (minutesOf(n.slept.from) + 720) % 1440);
  const at = (Math.round(mean(bed)) + 720) % 1440;
  const half = Math.floor(bed.length / 2);
  return {
    nights: sorted.length,
    hours: tenth(mean(sorted.map((n) => n.slept.hours))),
    bedtime: `${pad2(Math.floor(at / 60))}:${pad2(at % 60)}`,
    drift: bed.length < 4 ? null : Math.round(mean(bed.slice(-half)) - mean(bed.slice(0, half))),
  };
}
