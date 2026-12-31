export const AXIS_FONT = 10;
const LABEL_GAP = 10;

export const isDay = (key: string) => /^\d{4}-\d{2}-\d{2}$/.test(key);
const isMonth = (key: string) => /^\d{4}-\d{2}$/.test(key);
export const isDated = (keys: string[]) => keys.every(isDay) || keys.every(isMonth);

const dateOf = (key: string) => new Date(`${isMonth(key) ? `${key}-01` : key}T12:00:00`);

const dates = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat("en-US", options);
  return (key: string) => {
    const date = dateOf(key);
    return Number.isNaN(date.getTime()) ? key : format.format(date);
  };
};
const DAY = dates({ month: "short", day: "numeric" });
const DAY_YEAR = dates({ month: "short", day: "numeric", year: "numeric" });
const MONTH = dates({ month: "short" });
const MONTH_YEAR = dates({ month: "short", year: "numeric" });
const FULL_DAY = dates({ weekday: "short", month: "short", day: "numeric", year: "numeric" });
const FULL_MONTH = dates({ month: "long", year: "numeric" });

export const daysBetween = (from: string, to: string) => Math.round((dateOf(to).getTime() - dateOf(from).getTime()) / 86_400_000);

export function shortKey(key: string, year = false): string {
  if (isDay(key)) return year ? DAY_YEAR(key) : DAY(key);
  if (isMonth(key)) return year ? MONTH_YEAR(key) : MONTH(key);
  return key;
}

export function fullKey(key: string): string {
  if (isDay(key)) return FULL_DAY(key);
  if (isMonth(key)) return FULL_MONTH(key);
  return key;
}

export function textWidth(text: string, size = AXIS_FONT): number {
  let em = 0;
  for (const ch of text) em += ch > "\u2e7f" ? 1.1 : /[MWmw@%]/.test(ch) ? 0.95 : /[ .,:'|iIjl]/.test(ch) ? 0.35 : 0.66;
  return em * size;
}

export function fitText(text: string, room: number, size = AXIS_FONT): string {
  if (textWidth(text, size) <= room) return text;
  const chars = [...text];
  while (chars.length && textWidth(`${chars.join("")}…`, size) > room) chars.pop();
  return `${chars.join("").trimEnd()}…`;
}

export function tickLabels(ticks: number[]): string[] {
  const large = ticks.some((t) => Math.abs(t) >= 10_000);
  return ticks.map((t) => (t || 0).toLocaleString("en-US", large ? { notation: "compact", maximumFractionDigits: 2 } : { maximumFractionDigits: 12 }));
}

export function pointXs(keys: string[], left: number, right: number): number[] {
  if (keys.length < 2) return keys.map(() => (left + right) / 2);
  const at = isDated(keys) ? keys.map((k) => dateOf(k).getTime()) : keys.map((_, i) => i);
  const span = at[at.length - 1] - at[0];
  return at.map((v, i) => left + (span > 0 ? (v - at[0]) / span : i / (keys.length - 1)) * (right - left));
}

export function nearestPoint(xs: number[], x: number): number {
  let best = -1;
  for (let i = 0; i < xs.length; i++) if (best < 0 || Math.abs(xs[i] - x) < Math.abs(xs[best] - x)) best = i;
  return best;
}

export interface AxisLabel {
  i: number;
  text: string;
  x: number;
  from: number;
  to: number;
}

export function axisLabels(keys: string[], xs: number[], left: number, right: number): AxisLabel[] {
  const dated = isDated(keys);
  const newYear = (i: number, before: number) => dated && keys[i].slice(0, 4) !== keys[before].slice(0, 4);
  const place = (i: number, year: boolean): AxisLabel => {
    const text = shortKey(keys[i], year);
    const wide = textWidth(text);
    const from = Math.min(right - wide, Math.max(left, xs[i] - wide / 2));
    return { i, text, x: from + wide / 2, from, to: from + wide };
  };
  const end = keys.length - 1;
  if (end < 0) return [];
  const last = place(end, newYear(end, 0));
  if (last.from < left) return [];
  const first = place(0, false);
  if (end === 0 || first.from < left || first.to + LABEL_GAP > last.from) return [last];

  const pitch = Math.max(...keys.map((k) => textWidth(shortKey(k)))) + LABEL_GAP;
  const picked = [first];
  for (let i = 1; i < end; i++) {
    const before = picked[picked.length - 1];
    if (xs[i] - xs[before.i] < pitch) continue;
    const next = place(i, newYear(i, before.i));
    if (next.from >= before.to + LABEL_GAP && next.to + LABEL_GAP <= last.from) picked.push(next);
  }
  return [...picked, place(end, newYear(end, picked[picked.length - 1].i))];
}
