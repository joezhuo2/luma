/**
 * Native notifications: desktop toasts for task due times, calendar
 * reminders, habit reminders, Pomodoro phase changes and Portal unread counts.
 *
 * The planners here are pure (what to say, and when), so they are tested
 * directly. `notify` delivers through tauri-plugin-notification on desktop
 * and the browser's Notification API on the web, and does nothing while Do
 * Not Disturb is on. Like platform.ts, nothing from `@tauri-apps/*` is
 * imported at module level, so the web bundle carries none of it.
 *
 * Tasks and events are checked by NotificationScheduler (mounted while signed
 * in); the Pomodoro and Portal bridges start with the page (main.tsx).
 */

import type { Task } from "@/contexts/AppContext";
import type { CalendarEvent } from "@/hooks/useGoogleCalendar";
import type { HabitReminder } from "@/lib/orbit/habitReminders";
import { indexChecks, isDueOn, sortHabits, type Habit, type HabitCheck } from "@/lib/orbit/habits";
import { isQuiet, notifySettings } from "@/lib/settings/notifySettings";
import { isDesktop } from "@/lib/native/platform";
import { pomodoro, selectFocusMuted, type PomodoroState } from "@/lib/tasks/pomodoro";
import { portal, type PortalState } from "@/lib/portal/portalStore";
import { cleanRepeat, taskFallsOnDate, toLocalDateStr } from "@/lib/utils";
import { awakeTasks } from "@/lib/tasks/snooze";

export interface PlannedAlert {
  /** Stable id for one reminder, so it is shown once however often plans run. */
  key: string;
  title: string;
  body: string;
}

/** A task due time is still announced this long after it passes (a throttled or sleeping timer, a late start). */
export const TASK_GRACE_MS = 10 * 60 * 1000;

const MINUTE = 60 * 1000;

function clockLabel(date: Date): string {
  return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return toLocalDateStr(d);
}

function dayNumber(dateStr: string): number {
  return Math.round(Date.parse(`${dateStr}T00:00:00Z`) / 86400000);
}

/**
 * Whether one of the task's occurrences ends on `date`. An occurrence ends
 * `endDate − startDate` days after it starts, so this asks whether one starts
 * that many days earlier.
 */
export function taskEndsOnDate(task: Pick<Task, "startDate" | "endDate" | "repeat">, date: string): boolean {
  const span = Math.max(0, dayNumber(task.endDate) - dayNumber(task.startDate));
  const start = addDays(date, -span);
  if (start === task.startDate) return true;
  const rule = cleanRepeat(task.repeat);
  if (!rule || rule.kind === "after") return false;
  // The same rule, one day long, falls on a date exactly when an occurrence starts there.
  return taskFallsOnDate({ startDate: task.startDate, endDate: task.startDate, repeat: task.repeat }, start);
}

/**
 * Open tasks whose end time (on today or yesterday, so a due time just before
 * midnight survives the date change) passed within TASK_GRACE_MS of `now`.
 */
export function taskDueAlerts(tasks: Task[], now: Date): PlannedAlert[] {
  const today = toLocalDateStr(now);
  const alerts: PlannedAlert[] = [];
  // A snoozed task stays quiet until it wakes.
  for (const task of awakeTasks(tasks, today)) {
    if (task.completed || !/^\d{2}:\d{2}$/.test(task.endTime)) continue;
    for (const date of [addDays(today, -1), today]) {
      const due = new Date(`${date}T${task.endTime}:00`);
      const late = now.getTime() - due.getTime();
      if (late < 0 || late > TASK_GRACE_MS || !taskEndsOnDate(task, date)) continue;
      alerts.push({
        key: `task:${task.id}:${date}`,
        title: `Due now: ${task.name}`,
        body: `Due at ${clockLabel(due)}${task.priority === "urgent" || task.priority === "high" ? ` · ${task.priority} priority` : ""}`,
      });
    }
  }
  return alerts;
}

export interface TaskReminderTiming {
  /** "dayStart" reminds from the start of the day a task is due; "before" `lead` minutes ahead of its end time. */
  when: "dayStart" | "before";
  lead: number;
}

/**
 * Open tasks due soon, ahead of their "Due now" alert. "dayStart" covers every
 * task ending today (timed or not) until its end time; "before" covers timed
 * tasks whose end time is within `lead` minutes, across midnight too.
 */
export function taskReminderAlerts(tasks: Task[], now: Date, timing: TaskReminderTiming): PlannedAlert[] {
  const today = toLocalDateStr(now);
  const dates = timing.when === "before" ? [today, addDays(today, 1)] : [today];
  const alerts: PlannedAlert[] = [];
  for (const task of awakeTasks(tasks, today)) {
    if (task.completed) continue;
    const timed = /^\d{2}:\d{2}$/.test(task.endTime);
    for (const date of dates) {
      if (!taskEndsOnDate(task, date)) continue;
      const due = timed ? new Date(`${date}T${task.endTime}:00`) : null;
      const left = due ? due.getTime() - now.getTime() : null;
      if (left !== null && left <= 0) continue;
      if (timing.when === "before" && (left === null || left > timing.lead * MINUTE)) continue;
      const priority = task.priority === "urgent" || task.priority === "high" ? ` · ${task.priority} priority` : "";
      alerts.push({
        key: `remind:${task.id}:${date}`,
        title: `${timing.when === "before" ? "Due soon" : "Due today"}: ${task.name}`,
        body: `${due && left !== null ? `Due at ${clockLabel(due)}, in ${minutesLabel(Math.ceil(left / MINUTE))}` : "Due today"}${priority}`,
      });
    }
  }
  return alerts;
}

function minutesLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** A Pulse reminder shows this many minutes before it is time to leave. */
export const PULSE_BUFFER_MINUTES = 10;

/**
 * Timed events that start within `leadMinutes` of `now` and have not started
 * yet. All-day events get no reminder. Opening the app inside the window
 * still reminds, with the time actually left. An event whose location has a
 * travel time in `travel` (minutes, by location) reminds PULSE_BUFFER_MINUTES
 * before it is time to leave instead, and says when that is.
 */
export function eventAlerts(
  events: CalendarEvent[],
  now: Date,
  leadMinutes: number,
  travel: Record<string, number> = {},
): PlannedAlert[] {
  const alerts: PlannedAlert[] = [];
  for (const event of events) {
    if (event.allDay) continue;
    const start = Date.parse(event.startISO);
    if (!Number.isFinite(start)) continue;
    const left = start - now.getTime();
    const drive = event.location ? travel[event.location.trim()] : undefined;
    const lead = drive === undefined ? leadMinutes : drive + PULSE_BUFFER_MINUTES;
    // A zero lead reminds as the event starts, inside the same grace as tasks.
    const inWindow = lead > 0 ? left > 0 && left <= lead * MINUTE : left <= 0 && -left <= TASK_GRACE_MS;
    if (!inWindow) continue;
    const mins = Math.ceil(left / MINUTE);
    const when = mins > 0 ? `In ${minutesLabel(mins)}, at ${clockLabel(new Date(start))}` : `Now, at ${clockLabel(new Date(start))}`;
    const leaveAt = new Date(start - (drive ?? 0) * MINUTE);
    const leave =
      drive === undefined
        ? ""
        : ` · ${leaveAt.getTime() > now.getTime() ? `Leave by ${clockLabel(leaveAt)}` : "Leave now"} (${minutesLabel(drive)} drive)`;
    alerts.push({
      key: `event:${event.calendarId}:${event.id}:${event.startISO}`,
      title: event.summary || "(No title)",
      body: `${when}${leave}${event.location ? ` · ${event.location}` : ""}`,
    });
  }
  return alerts;
}

/** Time between repeat reminders for a habit still not ticked. */
export const HABIT_REMIND_EVERY_MS = 60 * MINUTE;

/**
 * Active habits not ticked today whose reminder time has passed. Each hour
 * after that time is its own reminder, up to the habit's `perDay` (0: no
 * limit). With `launch`, one reminder per habit tagged with that launch
 * instead, ignoring the limit: the "remind on every startup" toast.
 */
export function habitReminderAlerts(
  habits: Habit[],
  checks: HabitCheck[],
  reminders: Record<string, HabitReminder>,
  now: Date,
  launch?: string,
): PlannedAlert[] {
  const today = toLocalDateStr(now);
  const done = indexChecks(checks);
  const alerts: PlannedAlert[] = [];
  for (const habit of sortHabits(habits)) {
    const reminder = reminders[habit.id];
    const days = done.get(habit.id) ?? new Set<string>();
    if (!reminder || !isDueOn(habit, today, days) || days.has(today)) continue;
    const at = new Date(`${today}T${reminder.time}:00`);
    const since = now.getTime() - at.getTime();
    if (since < 0) continue;
    const slot = Math.floor(since / HABIT_REMIND_EVERY_MS);
    if (!launch && reminder.perDay > 0 && slot >= reminder.perDay) continue;
    alerts.push({
      key: `habit:${habit.id}:${today}:${launch ? `launch:${launch}` : slot}`,
      title: `Habit: ${habit.name}`,
      body: `Not ticked yet today · reminder set for ${clockLabel(at)}`,
    });
  }
  return alerts;
}

/** The toast for a phase that just ran out, or null when `next` is not that. */
export function pomodoroAlert(prev: PomodoroState, next: PomodoroState): PlannedAlert | null {
  // The store flips the phase and stops when time runs out; a manual reset
  // keeps the phase, and pausing keeps both.
  if (!prev.running || next.running || prev.phase === next.phase) return null;
  if (prev.phase === "focus") {
    return {
      key: "pomodoro",
      title: "Focus session done",
      body: `Time for a ${minutesLabel(Math.round(next.breakDuration / 60))} break.`,
    };
  }
  return {
    key: "pomodoro",
    title: "Break over",
    body: `Ready for ${minutesLabel(Math.round(next.workDuration / 60))} of focus?`,
  };
}

/**
 * One toast per app whose unread count went up between two Portal states.
 * The first title an app reports after loading only sets its baseline, and
 * apps with notifications off are skipped, as is `inApp`, the app the user is
 * typing in, whose rises are their own sends and reads.
 */
export function portalAlerts(prev: PortalState, next: PortalState, inApp: string | null = null): PlannedAlert[] {
  const alerts: PlannedAlert[] = [];
  for (const app of next.apps) {
    if (app.notify === false || app.id === inApp || !(app.id in prev.reported)) continue;
    const before = prev.badges[app.id];
    const after = next.badges[app.id];
    if (after === undefined || after === before) continue;
    if (after === "dot") {
      if (before !== undefined) continue;
      alerts.push({ key: `portal:${app.id}`, title: app.name, body: "New activity" });
      continue;
    }
    const was = typeof before === "number" ? before : 0;
    if (after <= was) continue;
    const added = after - was;
    alerts.push({
      key: `portal:${app.id}`,
      title: app.name,
      body: `${added} new · ${after} unread`,
    });
  }
  return alerts;
}

// ── Delivery ──

const SENT_KEY = "luna-notified";
/** Sent keys are forgotten after this, keeping the log small. */
const SENT_TTL_MS = 2 * 24 * 60 * 60 * 1000;

let unsaved: Record<string, number> = {};

function readSent(): Record<string, number> {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(SENT_KEY) ?? "{}");
    return data && typeof data === "object" ? { ...(data as Record<string, number>), ...unsaved } : { ...unsaved };
  } catch {
    return { ...unsaved };
  }
}

/**
 * Marks each alert as shown and returns the ones that were not already. Kept
 * in localStorage, so a restart inside a reminder's window does not repeat it.
 */
export function takeUnsent(alerts: PlannedAlert[], now = Date.now()): PlannedAlert[] {
  if (alerts.length === 0) return [];
  const sent = readSent();
  for (const [key, at] of Object.entries(sent)) {
    if (typeof at !== "number" || now - at > SENT_TTL_MS) delete sent[key];
  }
  const fresh = alerts.filter((a) => !(a.key in sent));
  for (const alert of fresh) sent[alert.key] = now;
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify(sent));
    unsaved = {};
  } catch {
    unsaved = sent;
    // Storage blocked: reminders may repeat after a restart.
  }
  return fresh;
}

export function playNotificationSound(key?: string) {
  const settings = notifySettings.getState();
  const prefix = key?.split(":")[0] ?? "other";
  const kind = ["task", "remind", "event", "habit", "pomodoro", "portal", "review"].includes(prefix) ? prefix : "other";
  if (!settings.sounds || settings.soundKinds[kind] === false) return;
  try {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 660;
    gain.gain.setValueAtTime(0.12, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.25);
    oscillator.connect(gain).connect(context.destination);
    oscillator.onended = () => { void context.close(); };
    void context.resume().then(() => {
      oscillator.start();
      oscillator.stop(context.currentTime + 0.25);
    }).catch(() => context.close());
  } catch {
    // Audio support or autoplay permission may be unavailable.
  }
}

type Permission = "granted" | "denied" | "default";

let permission: Promise<boolean> | null = null;

/** Asks once per session; a refusal is remembered by the OS or browser. */
function ensurePermission(): Promise<boolean> {
  permission ??= (async () => {
    if (isDesktop()) {
      const { isPermissionGranted, requestPermission } = await import("@tauri-apps/plugin-notification");
      if (await isPermissionGranted()) return true;
      return (await requestPermission()) === "granted";
    }
    if (typeof Notification === "undefined") return false;
    if (Notification.permission === "granted") return true;
    if (Notification.permission === "denied") return false;
    return ((await Notification.requestPermission()) as Permission) === "granted";
  })().catch((err) => {
    console.warn("[notifications] permission check failed:", err);
    permission = null;
    return false;
  });
  return permission;
}

/**
 * Shows a desktop notification, unless Do Not Disturb is on or scheduled now. `force` skips
 * that check, for the test button in Settings. Resolves false when nothing
 * was shown.
 */
export async function notify(alert: Pick<PlannedAlert, "title" | "body"> & { key?: string }, force = false): Promise<boolean> {
  if (!force && isQuiet(notifySettings.getState(), new Date())) return false;
  if (!(await ensurePermission())) return false;
  try {
    if (isDesktop()) {
      const { sendNotification } = await import("@tauri-apps/plugin-notification");
      sendNotification({ title: alert.title, body: alert.body });
    } else {
      new Notification(alert.title, { body: alert.body });
    }
    playNotificationSound(alert.key);
    return true;
  } catch (err) {
    console.warn("[notifications] could not show:", err);
    return false;
  }
}

/** Shows each alert that has not been shown before. */
export function deliver(alerts: PlannedAlert[]) {
  if (alerts.length === 0 || isQuiet(notifySettings.getState(), new Date())) return;
  notifyAll(takeUnsent(alerts));
}

const BURST_MAX = 3;

export function notifyAll(alerts: PlannedAlert[]) {
  if (alerts.length <= BURST_MAX) {
    for (const alert of alerts) void notify(alert);
    return;
  }
  const [first] = alerts;
  void notify({ ...first, title: `${first.title} +${alerts.length - 1} more` });
}

/**
 * Pomodoro and Portal notifications, for the life of the page. Both stores
 * live outside React, so these do too. Returns a cleanup function.
 */
export function initNotificationBridges(): () => void {
  let lastPomodoro = pomodoro.getState();
  const stopPomodoro = pomodoro.subscribe(() => {
    const next = pomodoro.getState();
    const alert = pomodoroAlert(lastPomodoro, next);
    lastPomodoro = next;
    // Not logged as sent: every phase change is its own reminder.
    if (alert && notifySettings.getState().pomodoro) void notify(alert);
  });

  let windowFocused = document.hasFocus();
  const stopFocus = isDesktop()
    ? import("@tauri-apps/api/window")
        .then(({ getCurrentWindow }) =>
          getCurrentWindow().onFocusChanged(({ payload }) => {
            windowFocused = payload;
          }),
        )
        .catch((err) => {
          console.warn("[notifications] could not track window focus:", err);
          return undefined;
        })
    : Promise.resolve(undefined);

  let lastPortal = portal.getState();
  const stopPortal = portal.subscribe(() => {
    const next = portal.getState();
    const inApp = windowFocused && !document.hasFocus() ? next.activeId : null;
    const alerts = portalAlerts(lastPortal, next, inApp);
    lastPortal = next;
    // While Luna has focus the sidebar badge already says it, and a
    // running focus session mutes the Portal altogether.
    if (alerts.length === 0 || !notifySettings.getState().portal || document.hasFocus()) return;
    if (selectFocusMuted(pomodoro.getState())) return;
    notifyAll(alerts);
  });

  return () => {
    stopPomodoro();
    stopPortal();
    void stopFocus.then((stop) => stop?.());
  };
}
