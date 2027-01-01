import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useObservatorySettings } from "@/modules/observatory/settings";
import { useQuery } from "@tanstack/react-query";
import { useTasks } from "@/contexts/AppContext";
import { calendarEventsQuery, calendarWasConnected, useCalendarStatus } from "@/hooks/useGoogleCalendar";
import { useHabitsData } from "@/hooks/useHabits";
import { useHabitReminders } from "@/lib/orbit/habitReminders";
import { deliver, eventAlerts, takeUnsent, habitReminderAlerts, taskDueAlerts, taskReminderAlerts } from "@/lib/app/notifications";
import { isQuiet, useNotifySettings } from "@/lib/settings/notifySettings";
import { useInstalledModules } from "@/lib/settings/installedModules";
import type { TabId } from "@/modules/registry";
import { usesSidecar } from "@/lib/native/platform";
import { usePerfSettings } from "@/lib/settings/perfSettings";
import { useTravelTimes } from "@/lib/app/pulse";
import { useWeather, weatherAlerts } from "@/hooks/useWeather";
import { useAtmosphere } from "@/lib/weather/atmosphereStore";
import { toLocalDateStr } from "@/lib/utils";

/** How often due times and reminders are checked. */
const CHECK_MS = 30 * 1000;
/** How often the next day of events is fetched again, window shown or not unless background refresh is off. */
const EVENTS_REFRESH_MS = 10 * 60 * 1000;
/** Matches CalendarPage's key, so reminders follow the calendar picked in The Horizon. */
const CALENDAR_STORAGE_KEY = "luna-google-calendar";
/** Tags "every launch" reminders, so the sent log repeats them next launch but not within this one. */
const LAUNCH = Date.now().toString(36);

function selectedCalendar(): string {
  try {
    return localStorage.getItem(CALENDAR_STORAGE_KEY) ?? "all";
  } catch {
    return "all";
  }
}

/** The current hour, so the events range (and its query key) moves once an hour. */
function useHour(): number {
  const [hour, setHour] = useState(() => Math.floor(Date.now() / 3600000));
  useEffect(() => {
    const id = window.setTimeout(
      () => setHour(Math.max(hour + 1, Math.floor(Date.now() / 3600000))),
      (hour + 1) * 3600000 - Date.now(),
    );
    return () => window.clearTimeout(id);
  }, [hour]);
  return hour;
}

/**
 * Task due-time, habit and calendar notifications (src/lib/app/notifications.ts).
 * Renders nothing; mounted while signed in, on every tab.
 */
const ReviewReminder = lazy(() => import("@/modules/observatory/ReviewReminder"));

export default function NotificationScheduler() {
  const { reminder: reviewReminder } = useObservatorySettings();
  const notify = useNotifySettings();
  const { uninstalled } = useInstalledModules();
  // An uninstalled module's notifications stop as if switched off.
  const settings = useMemo(() => {
    const on = (id: TabId) => !uninstalled.includes(id);
    return {
      ...notify,
      tasks: notify.tasks && on("tasks"),
      taskReminders: notify.taskReminders && on("tasks"),
      calendar: notify.calendar && on("calendar"),
      habitReminders: notify.habitReminders && on("orbit"),
    };
  }, [notify, uninstalled]);
  const tasks = useTasks();
  const { cityId } = useAtmosphere();
  const weather = useWeather(cityId).data;
  const alertWeather = notify.weatherAlerts && !uninstalled.includes("weather");
  useEffect(() => {
    if (weather && alertWeather) deliver(weatherAlerts(weather, toLocalDateStr()));
  }, [weather, alertWeather]);
  const hour = useHour();
  const { backgroundRefresh } = usePerfSettings();
  const habits = useHabitsData();
  const reminders = useHabitReminders();

  // On desktop, asking for the status starts the sidecar, so it is only asked
  // once the calendar has been connected (as the Home card does).
  const wantEvents = settings.calendar && !settings.doNotDisturb;
  const status = useCalendarStatus(wantEvents && (!usesSidecar() || calendarWasConnected()));
  const connected = status.data?.connected === true;

  // From the start of this hour through the next 50, past the longest lead (a day).
  const range = useMemo(
    () => ({
      calendarId: selectedCalendar(),
      timeMin: new Date(hour * 3600000).toISOString(),
      timeMax: new Date((hour + 50) * 3600000).toISOString(),
    }),
    [hour],
  );
  const events = useQuery({
    ...calendarEventsQuery(range),
    enabled: wantEvents && connected,
    refetchInterval: EVENTS_REFRESH_MS,
    // Reminders matter most while the window is hidden in the tray.
    refetchIntervalInBackground: backgroundRefresh,
  });

  const { refetch: recheckLogin } = status;
  const { isError: eventsFailed, errorUpdatedAt } = events;
  useEffect(() => {
    if (eventsFailed) void recheckLogin();
  }, [eventsFailed, errorUpdatedAt, recheckLogin]);

  const eventList = events.data?.events ?? [];
  const travel = useTravelTimes(eventList, wantEvents && settings.pulse);

  // The check reads the latest data through refs, so the timer is set up once.
  const current = { settings, tasks, events: eventList, travel, habits: habits.data, reminders };
  const latest = useRef(current);
  latest.current = current;

  useEffect(() => {
    // The startup habit reminder waits for the habits to load and for Do Not Disturb to end.
    let startupPending = true;
    const check = () => {
      const { settings: s, tasks: t, events: e, travel, habits: h, reminders: r } = latest.current;
      const now = new Date();
      if (isQuiet(s, now)) return;
      deliver([
        ...(s.tasks ? taskDueAlerts(t, now) : []),
        ...(s.taskReminders
          ? taskReminderAlerts(t, now, { when: s.taskReminderWhen, lead: s.taskLead }).map((a) =>
              s.taskReminderRepeat === "everyLaunch" ? { ...a, key: `${a.key}:${LAUNCH}` } : a,
            )
          : []),
        ...(s.calendar ? eventAlerts(e, now, s.eventLead, travel) : []),
      ]);
      if (!s.habitReminders || !h) return;
      const habitAlerts = habitReminderAlerts(h.habits, h.checks, r, now);
      if (startupPending && s.habitReminderStartup) {
        // The launch toast stands in for the hourly one due now, so only one shows.
        takeUnsent(habitAlerts);
        deliver(habitReminderAlerts(h.habits, h.checks, r, now, LAUNCH));
      } else {
        deliver(habitAlerts);
      }
      startupPending = false;
    };
    check();
    const id = window.setInterval(check, CHECK_MS);
    return () => window.clearInterval(id);
  }, []);

  return reviewReminder && !uninstalled.includes("observatory") ? (
    <Suspense fallback={null}>
      <ReviewReminder />
    </Suspense>
  ) : null;
}
