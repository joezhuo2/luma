import { IconButton } from "@/components/ui/icon-button";
import { type MotionProps } from "framer-motion";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { type CalendarEvent } from "@/hooks/useGoogleCalendar";
import { type Task } from "@/contexts/AppContext";
import { tasksForDate } from "@/lib/calendar/horizonDots";
import { EventRow, TaskRow } from "./EventRow";
import { eventFallsOnDate, formatDayHeading } from "./eventText";

const DAY_PANEL_MOTION: MotionProps = {
  initial: { opacity: 0, scale: 0.96 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.96 },
  transition: { duration: 0.18, ease: "easeOut" },
};

export function DayPanel({
  date,
  events,
  tasks,
  color,
  onClose,
  onCreate,
  onEdit,
  onDelete,
}: {
  date: string;
  events: CalendarEvent[];
  tasks: Task[];
  color: string;
  onClose: () => void;
  onCreate: () => void;
  onEdit: (event: CalendarEvent) => void;
  onDelete: (event: CalendarEvent) => void;
}) {
  const dayEvents = events
    .filter((e) => eventFallsOnDate(e, date))
    .sort((a, b) => a.startISO.localeCompare(b.startISO));
  const dayTasks = tasksForDate(tasks, date);

  return (
    <ModalDialog onClose={onClose} scrim="background" motion={DAY_PANEL_MOTION} described className="p-6 max-w-md max-h-[80vh] overflow-y-auto scrollbar-thin">
        <div className="flex items-center justify-between mb-4">
          <div>
            <DialogTitle className="text-lg tracking-normal">{formatDayHeading(date)}</DialogTitle>
            <DialogDescription className="text-xs">
              {dayEvents.length} {dayEvents.length === 1 ? "event" : "events"}
              {dayTasks.length > 0 &&
                ` · ${dayTasks.length} ${dayTasks.length === 1 ? "task" : "tasks"}`}
            </DialogDescription>
          </div>
          <IconButton icon={X} label="Close" variant="ghost" onClick={onClose} />
        </div>

        {dayEvents.length === 0 && dayTasks.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">
            No events scheduled
          </p>
        ) : (
          <div className="space-y-2">
            {dayEvents.map((event) => (
              <EventRow
                key={event.id}
                event={event}
                color={event.color ?? color}
                onEdit={() => onEdit(event)}
                onDelete={() => onDelete(event)}
              />
            ))}
            {dayTasks.map((task) => (
              <TaskRow key={`t-${task.id}`} task={task} date={date} />
            ))}
          </div>
        )}

        <Button
          onClick={onCreate}
          className="w-full mt-4"
        >
          <Plus />
          New event on this day
        </Button>
    </ModalDialog>
  );
}
