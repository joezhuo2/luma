import { daysOf } from "@/lib/orbit/orbitReview";

const TURN = Math.PI / 6;
const DAY = (TURN * 0.88) / 7;
const FIRST = 172;
const ROW = 20;
export const RING = 620;
export const RING_LABEL = 296;

export interface RingDay {
  day: string;
  x: number;
  y: number;
  r: number;
}

export function ringPoint(radius: number, angle: number) {
  return { x: RING / 2 + radius * Math.sin(angle), y: RING / 2 - radius * Math.cos(angle) };
}

export const monthAngle = (month: number) => (month + 0.5) * TURN;

export function yearRing(year: string): RingDay[] {
  return daysOf({ start: `${year}-01-01`, end: `${year}-12-31` }).map((day) => {
    const month = Number(day.slice(5, 7)) - 1;
    const date = Number(day.slice(8));
    const lead = (new Date(`${day.slice(0, 8)}01T12:00:00`).getDay() + 6) % 7;
    const slot = date - 1 + lead;
    const radius = FIRST + Math.floor(slot / 7) * ROW;
    return { day, ...ringPoint(radius, monthAngle(month) + ((slot % 7) - 3) * DAY), r: Math.min(7.5, radius * DAY * 0.43) };
  });
}
