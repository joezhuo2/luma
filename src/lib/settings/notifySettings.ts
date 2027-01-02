/**
 * Notification settings, shared by Settings and the notification scheduler
 * (src/lib/app/notifications.ts). Persisted in localStorage as one JSON object;
 * every change applies at once.
 */

import { parseJson, toRecord } from "@/lib/values";
import { createListeners, useStore } from "@/lib/data/store";
import { readText, writeText } from "@/lib/data/stored";

export const NOTIFY_SETTINGS_KEY = "luna-notifications";

/** Minutes before a calendar event that its reminder shows, by default. */
export const DEFAULT_EVENT_LEAD = 30;
/** A day: reminders further ahead than this are not useful as toasts. */
export const MAX_EVENT_LEAD = 1440;
/** Minutes before a task's end time that its "Due soon" reminder shows, by default. */
const DEFAULT_TASK_LEAD = 30;

type Flag = "sounds" | "doNotDisturb" | "dndSchedule" | "tasks" | "calendar" | "pomodoro" | "portal" | "reviews" | "taskReminders" | "habitReminders" | "habitReminderStartup" | "pulse" | "weatherAlerts" | "budgetAlerts" | "billReminders" | "wishlistAlerts" | "jobFollowUps" | "loginAlerts";

interface NotifySettings {
  show: "windows" | "luna";
  sounds: boolean;
  soundKinds: Record<string, boolean>;
  /** Silences every notification without changing the per-kind switches. */
  doNotDisturb: boolean;
  /** Also silences every notification each day from `dndFrom` to `dndTo`. */
  dndSchedule: boolean;
  /** "HH:MM", local time. A start later than the end runs past midnight. */
  dndFrom: string;
  dndTo: string;
  /** A toast when a task reaches its end time. */
  tasks: boolean;
  /** A toast `eventLead` minutes before each timed calendar event. */
  calendar: boolean;
  /** Minutes, 0 to MAX_EVENT_LEAD. 0 reminds when the event starts. Pulse falls back to it. */
  eventLead: number;
  /** Pulse: an event with a location reminds 10 minutes before it is time to leave, timed from where you are. */
  pulse: boolean;
  /** A toast when a focus or break phase runs out. */
  pomodoro: boolean;
  /** A toast when a Portal app's unread count goes up (apps can opt out one by one). */
  portal: boolean;
  /** A toast when a weekly, monthly or yearly review in The Orbit becomes ready. */
  reviews: boolean;
  /** A toast ahead of a task's due time, as set by the next three fields. */
  taskReminders: boolean;
  /** "dayStart": from the start of the day a task is due. "before": `taskLead` minutes before its end time. */
  taskReminderWhen: "dayStart" | "before";
  /** Minutes, 1 to MAX_EVENT_LEAD. */
  taskLead: number;
  /** "once": each reminder shows once. "everyLaunch": again on each launch while it applies. */
  taskReminderRepeat: "once" | "everyLaunch";
  /** A toast for a habit not ticked by the reminder time set on it in the habit manager. */
  habitReminders: boolean;
  /** Also a habit reminder on each launch, for habits past their time and not ticked, beyond the daily count. */
  habitReminderStartup: boolean;
  weatherAlerts: boolean;
  /** A toast when a category in The Vault reaches 80% of its monthly budget, and again when it is used up. */
  budgetAlerts: boolean;
  /** A toast the day before and on the day a bill found in mail is due, until it is logged or dismissed. */
  billReminders: boolean;
  wishlistAlerts: boolean;
  jobFollowUps: boolean;
  loginAlerts: boolean;
}

export const DEFAULT_NOTIFY_SETTINGS: NotifySettings = {
  show: "windows",
  sounds: true,
  soundKinds: {},
  doNotDisturb: false,
  dndSchedule: false,
  dndFrom: "22:00",
  dndTo: "07:00",
  tasks: true,
  calendar: true,
  eventLead: DEFAULT_EVENT_LEAD,
  pulse: true,
  pomodoro: true,
  portal: true,
  reviews: true,
  taskReminders: true,
  taskReminderWhen: "before",
  taskLead: DEFAULT_TASK_LEAD,
  taskReminderRepeat: "once",
  habitReminders: true,
  habitReminderStartup: false,
  weatherAlerts: true,
  budgetAlerts: true,
  billReminders: true,
  wishlistAlerts: true,
  jobFollowUps: true,
  loginAlerts: true,
};

/** Whole minutes within range. Anything unreadable falls back to the default. */
export function clampEventLead(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(n)) return DEFAULT_EVENT_LEAD;
  return Math.min(MAX_EVENT_LEAD, Math.max(0, Math.round(n)));
}

/** Like clampEventLead, but at least a minute: a zero lead would never remind. */
export function clampTaskLead(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(n)) return DEFAULT_TASK_LEAD;
  return Math.min(MAX_EVENT_LEAD, Math.max(1, Math.round(n)));
}

const isClock = (value: unknown): value is string => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

const clockMinutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));

/** True while Do Not Disturb is on, or `now` falls in its daily schedule. Equal times mean no window. */
export function isQuiet(settings: Pick<NotifySettings, "doNotDisturb" | "dndSchedule" | "dndFrom" | "dndTo">, now: Date): boolean {
  if (settings.doNotDisturb) return true;
  if (!settings.dndSchedule) return false;
  const from = clockMinutes(settings.dndFrom);
  const to = clockMinutes(settings.dndTo);
  const minute = now.getHours() * 60 + now.getMinutes();
  return from <= to ? minute >= from && minute < to : minute >= from || minute < to;
}

/** Reads stored settings, keeping the default for any field that is missing or malformed. */
export function parseNotifySettings(raw: string | null): NotifySettings {
  const stored = toRecord(parseJson(raw));
  const flag = (key: Flag) =>
    typeof stored[key] === "boolean" ? (stored[key] as boolean) : DEFAULT_NOTIFY_SETTINGS[key];
  return {
    show: stored.show === "luna" ? "luna" : "windows",
    sounds: flag("sounds"),
    soundKinds: stored.soundKinds && typeof stored.soundKinds === "object" ? Object.fromEntries(Object.entries(stored.soundKinds).filter(([, v]) => typeof v === "boolean")) : {},
    doNotDisturb: flag("doNotDisturb"),
    dndSchedule: flag("dndSchedule"),
    dndFrom: isClock(stored.dndFrom) ? stored.dndFrom : DEFAULT_NOTIFY_SETTINGS.dndFrom,
    dndTo: isClock(stored.dndTo) ? stored.dndTo : DEFAULT_NOTIFY_SETTINGS.dndTo,
    tasks: flag("tasks"),
    calendar: flag("calendar"),
    eventLead: "eventLead" in stored ? clampEventLead(stored.eventLead) : DEFAULT_EVENT_LEAD,
    pulse: flag("pulse"),
    pomodoro: flag("pomodoro"),
    portal: flag("portal"),
    reviews: flag("reviews"),
    taskReminders: flag("taskReminders"),
    taskReminderWhen: stored.taskReminderWhen === "dayStart" ? "dayStart" : "before",
    taskLead: "taskLead" in stored ? clampTaskLead(stored.taskLead) : DEFAULT_TASK_LEAD,
    taskReminderRepeat: stored.taskReminderRepeat === "everyLaunch" ? "everyLaunch" : "once",
    habitReminders: flag("habitReminders"),
    habitReminderStartup: flag("habitReminderStartup"),
    weatherAlerts: flag("weatherAlerts"),
    budgetAlerts: flag("budgetAlerts"),
    billReminders: flag("billReminders"),
    wishlistAlerts: flag("wishlistAlerts"),
    jobFollowUps: flag("jobFollowUps"),
    loginAlerts: flag("loginAlerts"),
  };
}

const load = (): NotifySettings => parseNotifySettings(readText(NOTIFY_SETTINGS_KEY));

let state: NotifySettings = load();
const { emit, subscribe } = createListeners();

function set(next: NotifySettings) {
  state = next;
  writeText(NOTIFY_SETTINGS_KEY, JSON.stringify(next));
  emit();
}

export const notifySettings = {
  getState: () => state,
  setSoundKind(kind: string, on: boolean) {
    set({ ...state, soundKinds: { ...state.soundKinds, [kind]: on } });
  },

  subscribe,

  /** Turns one switch on or off. */
  setFlag(key: Flag, on: boolean) {
    if (state[key] === on) return;
    set({ ...state, [key]: on });
  },

  setShow(show: NotifySettings["show"]) {
    if (show !== state.show) set({ ...state, show });
  },

  setEventLead(value: unknown) {
    const eventLead = clampEventLead(value);
    if (eventLead === state.eventLead) return;
    set({ ...state, eventLead });
  },

  setTaskLead(value: unknown) {
    const taskLead = clampTaskLead(value);
    if (taskLead === state.taskLead) return;
    set({ ...state, taskLead });
  },

  /** Sets the start or end of the Do Not Disturb schedule; anything but "HH:MM" is ignored. */
  setDndTime(key: "dndFrom" | "dndTo", value: string) {
    if (isClock(value) && value !== state[key]) set({ ...state, [key]: value });
  },

  setTaskReminderWhen(when: NotifySettings["taskReminderWhen"]) {
    if (when !== state.taskReminderWhen) set({ ...state, taskReminderWhen: when });
  },

  setTaskReminderRepeat(repeat: NotifySettings["taskReminderRepeat"]) {
    if (repeat !== state.taskReminderRepeat) set({ ...state, taskReminderRepeat: repeat });
  },

  /** Test hook: reload from storage. */
  _reset() {
    state = load();
    emit();
  },
};

export function useNotifySettings() {
  return useStore(notifySettings);
}
