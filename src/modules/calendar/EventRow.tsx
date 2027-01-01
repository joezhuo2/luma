import { IconButton, IconLink } from "@/components/ui/icon-button";
import { TopicChips } from "@/modules/observatory/TopicLinkControl";
import { ExternalLink, MapPin, Pencil, Repeat, Trash2 } from "lucide-react";
import { type CalendarEvent } from "@/hooks/useGoogleCalendar";
import { type Task } from "@/contexts/AppContext";
import { taskColor } from "@/lib/calendar/horizonDots";
import { eventTimeLabel, formatTime } from "./eventText";

export function EventRow({
  event,
  color,
  onEdit,
  onDelete,
}: {
  event: CalendarEvent;
  color: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="group flex items-start gap-3 p-3 rounded-lg bg-secondary/30">
      <div
        className="w-1 self-stretch min-h-[2rem] rounded-full shrink-0"
        style={{ background: color }}
      />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium truncate">{event.summary}</p>
        <p className="text-[11px] text-muted-foreground">
          {eventTimeLabel(event)}
        </p>
        {event.location && (
          <p className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5">
            <MapPin className="w-3 h-3 shrink-0" />
            <span className="truncate">{event.location}</span>
          </p>
        )}
        {event.recurringEventId && (
          <p className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5">
            <Repeat className="w-3 h-3 shrink-0" />
            Repeating event
          </p>
        )}
        <div className="mt-1 empty:hidden"><TopicChips kind="events" id={event.id} /></div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {event.htmlLink && (
          <IconLink icon={ExternalLink} label="Open in Google Calendar" small className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100" href={event.htmlLink} />
        )}
        <IconButton icon={Pencil} label="Edit event" variant="ghost" small className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100" onClick={onEdit} />
        <IconButton
          icon={Trash2}
          label="Delete event"
          variant="ghost"
          small
          danger
          className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
          onClick={onDelete}
        />
      </div>
    </div>
  );
}

function taskTimeLabel(task: Task, date: string): string {
  if (task.startDate < date || !task.startTime) return "All day";
  return task.endTime && task.endDate === task.startDate
    ? `${formatTime(task.startTime)} – ${formatTime(task.endTime)}`
    : formatTime(task.startTime);
}

export function TaskRow({ task, date }: { task: Task; date: string }) {
  return (
    <div className="flex items-start gap-3 p-3 rounded-lg bg-secondary/30">
      <div
        className="w-1 self-stretch min-h-[2rem] rounded-full shrink-0"
        style={{ background: taskColor(task) }}
      />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium truncate">{task.name}</p>
        <p className="text-[11px] text-muted-foreground">
          Task · {taskTimeLabel(task, date)}
        </p>
      </div>
    </div>
  );
}
