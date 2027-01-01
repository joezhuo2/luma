import { addDays } from "@/lib/utils";

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const TIME = /\s+(?:at\s+|@\s*)?(\d{1,2})(?::([0-5]\d))?\s*(am|pm)$|\s+(?:at\s+|@\s*)?([01]?\d|2[0-3]):([0-5]\d)$/i;
const DAY = new RegExp(`\\s+(?:on\\s+|next\\s+)?(today|tomorrow|${DAYS.join("|")})$`, "i");

interface Typed {
  name: string;
  day: string | null;
  time: string | null;
}

function clock(m: RegExpMatchArray): string | null {
  const hour = m[3] ? (Number(m[1]) % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0) : Number(m[4]);
  if (m[3] && (Number(m[1]) < 1 || Number(m[1]) > 12)) return null;
  return `${String(hour).padStart(2, "0")}:${(m[3] ? m[2] : m[5]) ?? "00"}`;
}

export function readTyped(text: string, today: string): Typed {
  const out: Typed = { name: text.trim().replace(/\s+/g, " "), day: null, time: null };
  for (let i = 0; i < 2; i += 1) {
    const time = out.time === null ? out.name.match(TIME) : null;
    const at = time && clock(time);
    if (time && at) {
      out.time = at;
      out.name = out.name.slice(0, time.index);
      continue;
    }
    const day = out.day === null ? out.name.match(DAY) : null;
    if (!day) break;
    const word = day[1].toLowerCase();
    const ahead = word === "today" ? 0 : word === "tomorrow" ? 1 : (DAYS.indexOf(word) - new Date(`${today}T12:00:00`).getDay() + 7) % 7 || 7;
    out.day = addDays(today, ahead);
    out.name = out.name.slice(0, day.index);
  }
  return out;
}

export function hourLater(time: string): string {
  const [h, m] = time.split(":").map(Number);
  return h === 23 ? "23:59" : `${String(h + 1).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
