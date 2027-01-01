import { useMemo } from "react";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { type CalendarEvent } from "@/hooks/useGoogleCalendar";
import { type Task } from "@/contexts/AppContext";
import { tasksForDate } from "@/lib/calendar/horizonDots";
import { EventRow, TaskRow } from "./EventRow";
import { formatDayHeading } from "./eventText";

export const AGENDA_DAYS = 30;

export function AgendaList({
  events,
  tasks,
  color,
  onEdit,
  onDelete,
}: {
  events: CalendarEvent[];
  tasks: Task[];
  color: string;
  onEdit: (event: CalendarEvent) => void;
  onDelete: (event: CalendarEvent) => void;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, { events: CalendarEvent[]; tasks: Task[] }>();
    const slot = (date: string) => {
      let entry = map.get(date);
      if (!entry) {
        entry = { events: [], tasks: [] };
        map.set(date, entry);
      }
      return entry;
    };
    for (const event of [...events].sort((a, b) =>
      a.startISO.localeCompare(b.startISO),
    )) {
      slot(event.startDate).events.push(event);
    }
    const first = toLocalDateStr();
    for (let i = 0; i < AGENDA_DAYS; i++) {
      const date = addDays(first, i);
      const day = tasksForDate(tasks, date);
      if (day.length > 0) slot(date).tasks = day;
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [events, tasks]);

  if (groups.length === 0) {
    return (
      <div className="glass-card p-8 text-center">
        <p className="text-sm text-muted-foreground">
          Nothing scheduled in the next {AGENDA_DAYS} days.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {groups.map(([dateStr, day]) => (
        <div key={dateStr} className="glass-card p-5">
          <p className="text-xs text-muted-foreground uppercase tracking-widest mb-3">
            {formatDayHeading(dateStr)}
          </p>
          <div className="space-y-2">
            {day.events.map((event) => (
              <EventRow
                key={event.id}
                event={event}
                color={event.color ?? color}
                onEdit={() => onEdit(event)}
                onDelete={() => onDelete(event)}
              />
            ))}
            {day.tasks.map((task) => (
              <TaskRow key={`t-${task.id}`} task={task} date={dateStr} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
