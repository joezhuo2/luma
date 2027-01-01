import { type CalendarEvent, type EventInput, localTimeZone } from "@/hooks/useGoogleCalendar";

export const DEFAULT_COLOR = "hsl(var(--primary))";

/** Events span whole days inclusively, so a date lands inside [start, end]. */
export function eventFallsOnDate(event: CalendarEvent, dateStr: string): boolean {
  return event.startDate <= dateStr && event.endDate >= dateStr;
}

export function formatTime(time: string): string {
  if (!time) return "";
  return new Date(`2000-01-01T${time}:00`).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatDayHeading(dateStr: string): string {
  return new Date(`${dateStr}T12:00:00`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

/** The one-line "when" label used on every event row. */
export function eventTimeLabel(event: CalendarEvent): string {
  if (event.allDay) {
    return event.startDate === event.endDate
      ? "All day"
      : `All day · through ${event.endDate}`;
  }
  const span = `${formatTime(event.startTime)} – ${formatTime(event.endTime)}`;
  return event.startDate === event.endDate ? span : `${span} (${event.endDate})`;
}

/**
 * The input that puts `event` back as it was before an edit, for Undo. The
 * repeat rule goes back only when the edit sent one; an instance does not
 * carry its series' rule, so an edit that changed it has no Undo (null).
 */
export function eventInputOf(
  event: CalendarEvent,
  sentRecurrence: string[] | null | undefined,
): EventInput | null {
  if (sentRecurrence !== undefined && event.recurringEventId) return null;
  return {
    summary: event.summary,
    description: event.description,
    location: event.location,
    allDay: event.allDay,
    startDate: event.startDate,
    startTime: event.allDay ? "" : event.startTime,
    endDate: event.endDate,
    endTime: event.allDay ? "" : event.endTime,
    timeZone: localTimeZone(),
    ...(sentRecurrence !== undefined ? { recurrence: event.recurrence } : {}),
  };
}
