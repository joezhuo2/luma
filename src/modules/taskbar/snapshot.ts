import type { Task } from "@/contexts/AppContext";
import type { CalendarEvent } from "@/hooks/useGoogleCalendar";
import { taskEndsOnDate } from "@/lib/app/notifications";
import { awakeTasks } from "@/lib/tasks/snooze";
import { toLocalDateStr } from "@/lib/utils";
import { normalizeTags } from "@/lib/notes/vaultCore";
import type { FocusTask } from "@/lib/tasks/pomodoro";
import type { Upcoming } from "./types";

export function focusTasks(tasks: Pick<Task, "id" | "name" | "completed">[], limit = 40): FocusTask[] {
  return tasks
    .filter((t) => !t.completed)
    .slice(0, limit)
    .map((t) => ({ id: t.id, title: t.name }));
}

export const UPCOMING_LIMIT = 6;
const DAY_MS = 24 * 60 * 60 * 1000;

export type NotePathResult = { ok: true; path: string } | { ok: false; error: string };

export function parseNoteFile(raw: string): NotePathResult {
  const name = raw.trim();
  if (!name) return { ok: false, error: "Enter a file name" };
  if (name.includes("..")) return { ok: false, error: "File name cannot contain .." };
  if (/^[a-zA-Z]:/.test(name)) return { ok: false, error: "File name cannot start with a drive letter" };
  if (name.startsWith("/") || name.startsWith("\\")) return { ok: false, error: "File name must be relative to the vault" };
  if (/[<>:"|?*\\]/.test(name) || [...name].some((c) => c.charCodeAt(0) < 32)) return { ok: false, error: "File name has a character Windows does not allow" };
  const path = /\.md$/i.test(name) ? name : `${name}.md`;
  const segments = path.split("/");
  const bad = (s: string, last: boolean) => {
    const stem = last ? s.replace(/\.md$/i, "") : s;
    return !stem || /[. ]$/.test(stem);
  };
  if (segments.some((s, i) => bad(s, i === segments.length - 1))) {
    return { ok: false, error: "File name has an empty or invalid folder or file part" };
  }
  return { ok: true, path };
}

export function attachmentPath(notePath: string, source: string, suffix = ""): string {
  const dir = notePath.slice(0, notePath.lastIndexOf("/") + 1);
  const name = source.split(/[\\/]/).pop() || "file";
  const dot = name.lastIndexOf(".");
  return `${dir}attachments/${dot > 0 ? `${name.slice(0, dot)}${suffix}${name.slice(dot)}` : `${name}${suffix}`}`;
}

export function composeNote(existing: string | null, text: string, rawTags: string[]): string {
  const body = text.trim();
  const tags = normalizeTags(rawTags);
  if (existing === null) return `---\ntags: [${tags.join(", ")}]\n---\n\n${body}\n`;
  const base = existing.endsWith("\n") ? existing : `${existing}\n`;
  return `${base}\n${body}\n${tags.length ? `${tags.map((t) => `#${t}`).join(" ")}\n` : ""}`;
}

type EventLike = Pick<CalendarEvent, "id" | "summary" | "location" | "description" | "allDay" | "startISO" | "endISO">;
type TaskLike = Pick<Task, "id" | "name" | "startDate" | "endDate" | "endTime" | "completed" | "repeat" | "snoozedUntil" | "someday">;

function addDay(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + days);
  return toLocalDateStr(d);
}

export function selectUpcoming(events: EventLike[], tasks: TaskLike[], now: Date, limit = UPCOMING_LIMIT): Upcoming[] {
  const from = now.getTime();
  const to = from + DAY_MS;
  const items: Upcoming[] = [];

  for (const e of events) {
    if (e.allDay) continue;
    const start = Date.parse(e.startISO);
    const end = Date.parse(e.endISO);
    if (!Number.isFinite(start) || start > to) continue;
    if ((Number.isFinite(end) ? end : start) <= from) continue;
    items.push({
      kind: "event",
      id: e.id,
      title: e.summary || "(No title)",
      at: start,
      end: Number.isFinite(end) ? end : null,
      detail: e.location?.trim() || e.description?.trim() || null,
    });
  }

  const today = toLocalDateStr(now);
  for (const t of awakeTasks(tasks as Task[], today)) {
    if (t.completed || !/^\d{2}:\d{2}$/.test(t.endTime)) continue;
    for (const date of [today, addDay(today, 1)]) {
      const due = new Date(`${date}T${t.endTime}:00`).getTime();
      if (due < from || due > to || !taskEndsOnDate(t, date)) continue;
      items.push({ kind: "task", id: `${t.id}:${date}`, title: t.name, at: due, end: null, detail: null });
    }
  }

  return items.sort((a, b) => a.at - b.at).slice(0, limit);
}
