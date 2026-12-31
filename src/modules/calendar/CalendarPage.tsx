import { useEffect, useMemo, useState } from "react";
import { useChanged } from "@/hooks/useChanged";
import { draftNow, useDraft } from "@/hooks/useDraft";
import { useDialogExit } from "@/hooks/useDialogExit";
import { Skeleton } from "@/components/ui/skeleton";
import { TopicChips, TopicLinkControl } from "@/modules/observatory/TopicLinkControl";
import { TopicNavigateContext } from "@/modules/observatory/topicLinkIndex";
import type { TabId } from "@/modules/registry";
import { isDesktop, openExternal, usesSidecar } from "@/lib/platform";
import { useMailDigest, useMailStatus } from "@/hooks/useMail";
import { deliveryEvents, isDelivery, mailWasConnected } from "@/lib/mail";
import { m, AnimatePresence, type MotionProps, type Variants } from "framer-motion";
import {
  AlertTriangle,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  List,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Repeat,
  RotateCw,
  Trash2,
  Unplug,
  UserPlus,
  X,
  Copy,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { PageHints } from "@/components/links/Hints";
import { RelatedList } from "@/components/links/Related";
import { CardControls } from "@/components/cards/CardControls";
import { CardGrid } from "@/components/cards/CardGrid";
import { isHidden, useCardEditing, useCardLayout } from "@/lib/cardLayout";
import { DAY_CARD } from "@/components/day/card";
import { leaveForm, leaveWhen, useFormLeave, useOpened } from "@/lib/openItem";
import { eventItem } from "@/lib/itemSources";
import { SetupKeysButton } from "@/components/SetupKeysButton";
import { toast } from "sonner";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { undoToast } from "@/lib/undo";
import { formatEstimate } from "@/lib/capacity";
import { fromMinutes, taskBlockMinutes, toMinutes, weekDates } from "@/lib/timeGrid";
import { withStartTime } from "@/lib/autoEndTime";
import TimeGrid from "./TimeGrid";
import { DateField, ThemedSelect, TimeField } from "@/components/ui/field-controls";
import { NumberInput } from "@/components/ui/number-input";
import { HeaderActions } from "@/components/layout/HeaderActions";
import { GlideEffect } from "@/components/crystal/GlideEffect";
import { appUi, useAppUi } from "@/lib/appUi";
import { forgetRecent, recordRecent } from "@/lib/recents";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ModalDialog } from "@/components/ui/modal-dialog";
import {
  type CalendarEvent,
  type EventInput,
  type EventScope,
  type RecurrenceFreq,
  buildRecurrence,
  localTimeZone,
  parseRecurrence,
  useCalendarEvents,
  ALL_CALENDARS,
  useCalendarList,
  useCalendarStatus,
  useConnectCalendar,
  useCreateEvent,
  useDeferredDeleteEvent,
  useDisconnectCalendar,
  usePrefetchCalendarEvents,
  useUpdateEvent,
} from "@/hooks/useGoogleCalendar";
import { useTasks, type Task } from "@/contexts/AppContext";
import { dotsForDate, taskColor, tasksForDate } from "@/lib/horizonDots";
import { awakeTasks } from "@/lib/snooze";
import { splitByParent } from "@/lib/subtasks";
import { useShortcut } from "@/hooks/useShortcut";
import { useToday } from "@/hooks/useToday";

const CALENDAR_STORAGE_KEY = "luna-google-calendar";
const VIEW_STORAGE_KEY = "luna-horizon-view";

type HorizonView = "month" | "week" | "day" | "agenda";
const VIEWS: readonly HorizonView[] = ["month", "week", "day", "agenda"];
const DEFAULT_COLOR = "hsl(var(--primary))";
/** Tooltip border stops matching the Horizon's accretion-disk blues. */
const HORIZON_TIP: [string, string] = ["#93c5fd", "#2563eb"];
const AGENDA_DAYS = 30;
const DAY_MS = 86400000;

const FIELD_CLASS =
  "w-full bg-secondary/50 rounded-lg px-3 py-2.5 text-sm outline-none focus:ring-1 focus:ring-primary/50";

/* ── date helpers ── */

/** Events span whole days inclusively, so a date lands inside [start, end]. */
function eventFallsOnDate(event: CalendarEvent, dateStr: string): boolean {
  return event.startDate <= dateStr && event.endDate >= dateStr;
}

function formatTime(time: string): string {
  if (!time) return "";
  return new Date(`2000-01-01T${time}:00`).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatDayHeading(dateStr: string): string {
  return new Date(`${dateStr}T12:00:00`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

/** The one-line "when" label used on every event row. */
function eventTimeLabel(event: CalendarEvent): string {
  if (event.allDay) {
    return event.startDate === event.endDate
      ? "All day"
      : `All day · through ${event.endDate}`;
  }
  const span = `${formatTime(event.startTime)} – ${formatTime(event.endTime)}`;
  return event.startDate === event.endDate ? span : `${span} (${event.endDate})`;
}

/* ── connect / error states ── */

function ConnectPanel({
  configured,
  message,
  expired,
  isLoading,
}: {
  configured: boolean;
  expired: boolean;
  message?: string;
  isLoading: boolean;
}) {
  const connect = useConnectCalendar();
  const queryClient = useQueryClient();

  if (isLoading) {
    return (
      <div className="glass-card p-6 space-y-3">
        <Skeleton className="w-1/3 h-4" />
        <Skeleton className="w-2/3 h-3" />
      </div>
    );
  }

  return (
    <div className="glass-card p-8 text-center space-y-4">
      <AlertTriangle className="w-8 h-8 text-destructive mx-auto" />
      <div className="space-y-1">
        <p className="text-sm font-semibold">
          {configured
            ? expired
              ? "Google Calendar is signed out"
              : "Google Calendar is not connected"
            : "Google Calendar is not configured"}
        </p>
        {message && (configured || !isDesktop()) && (
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            {message}
          </p>
        )}
      </div>

      {configured ? (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => connect.mutate()}
            className="inline-flex items-center gap-2 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg px-4 py-2.5 text-sm font-medium transition-colors"
          >
            <CalendarDays className="w-4 h-4" />
            {expired ? "Reconnect" : "Connect"} Google Calendar
          </button>
          {connect.error && (
            <p role="alert" className="text-xs text-destructive">
              {connect.error.message || "Could not start Google sign-in."}
            </p>
          )}
          {connect.isSuccess && (
            <p role="status" className="text-xs text-muted-foreground">
              Finish signing in in your browser. Your calendar appears here afterwards.
            </p>
          )}
        </div>
      ) : isDesktop() ? (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">Add your Google client ID and secret to connect it.</p>
          <SetupKeysButton onSaved={() => void queryClient.invalidateQueries({ queryKey: ["gcal"] })} />
        </div>
      ) : (
        <p className="text-xs text-muted-foreground max-w-md mx-auto leading-relaxed">
          Set <code>GOOGLE_CLIENT_ID</code> and{" "}
          <code>GOOGLE_CLIENT_SECRET</code> in <code>.env.local</code>, then
          restart the dev server. See <code>.env.example</code> for the full
          list of keys.
        </p>
      )}
    </div>
  );
}

/* ── event row ── */

function EventRow({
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
          <a
            href={event.htmlLink}
            target="_blank"
            rel="noreferrer"
            title="Open in Google Calendar"
            className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-foreground"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
        <button
          onClick={onEdit}
          title="Edit event"
          className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-foreground"
        >
          <Pencil className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={onDelete}
          title="Delete event"
          className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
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

function TaskRow({ task, date }: { task: Task; date: string }) {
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

/* ── month grid ── */

/**
 * Paging between months: the old month fades out toward the side you left
 * and the new one fades in from the other, dots included. Framer Motion runs
 * it in JS, so it plays in performance mode too.
 */
const monthSlide: Variants = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 24 }),
  center: { opacity: 1, x: 0, transition: { duration: 0.2, ease: "easeOut" } },
  exit: (dir: number) => ({ opacity: 0, x: dir * -24, transition: { duration: 0.15, ease: "easeIn" } }),
};

/** Milliseconds between one cell's dots and the next in the opening cascade. */
const CASCADE_STEP_MS = 14;

function MonthGrid({
  currentDate,
  direction,
  cascade,
  events,
  tasks,
  color,
  onPrev,
  onNext,
  onSelectDay,
}: {
  currentDate: Date;
  /** 1 after paging forward, -1 after paging back. */
  direction: number;
  /** Pop the dots in cell by cell (the page's first load) instead of fading them. */
  cascade: boolean;
  events: CalendarEvent[];
  tasks: Task[];
  color: string;
  onPrev: () => void;
  onNext: () => void;
  onSelectDay: (dateStr: string) => void;
}) {
  const monthKey = `${currentDate.getFullYear()}-${currentDate.getMonth()}`;

  return (
    <div className="glass-card p-6">
      <div className="flex items-center justify-between mb-6">
        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <m.h2
            key={monthKey}
            custom={direction}
            variants={monthSlide}
            initial="enter"
            animate="center"
            exit="exit"
            className="text-lg font-semibold"
          >
            {currentDate.toLocaleDateString("en-US", {
              month: "long",
              year: "numeric",
            })}
          </m.h2>
        </AnimatePresence>
        <div className="flex gap-1">
          <button
            onClick={onPrev}
            aria-label="Previous month"
            className="p-2 rounded-lg hover:bg-secondary transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={onNext}
            aria-label="Next month"
            className="p-2 rounded-lg hover:bg-secondary transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1 mb-2">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <p key={d} className="text-[11px] text-muted-foreground text-center py-1">
            {d}
          </p>
        ))}
      </div>

      <AnimatePresence mode="wait" initial={false} custom={direction}>
        <m.div
          key={monthKey}
          custom={direction}
          variants={monthSlide}
          initial="enter"
          animate="center"
          exit="exit"
        >
          <MonthDays
            currentDate={currentDate}
            events={events}
            tasks={tasks}
            color={color}
            cascade={cascade}
            onSelectDay={onSelectDay}
          />
        </m.div>
      </AnimatePresence>
    </div>
  );
}

function MonthDays({
  currentDate,
  events,
  tasks,
  color,
  cascade,
  onSelectDay,
}: {
  currentDate: Date;
  events: CalendarEvent[];
  tasks: Task[];
  color: string;
  cascade: boolean;
  onSelectDay: (dateStr: string) => void;
}) {
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = toLocalDateStr();

  const days = useMemo(() => {
    const arr: (number | null)[] = [];
    for (let i = 0; i < firstDay; i++) arr.push(null);
    for (let i = 1; i <= daysInMonth; i++) arr.push(i);
    return arr;
  }, [firstDay, daysInMonth]);

  const getDateStr = (day: number) =>
    `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  const dotsByDay = useMemo(
    () => days.map((day) => (day === null ? [] : dotsForDate(getDateStr(day), events, tasks, color))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [days, year, month, events, tasks, color],
  );

  return (
    <div className="grid grid-cols-7 gap-1">
      {days.map((day, i) => {
        if (day === null) return <div key={`empty-${i}`} />;
        const dateStr = getDateStr(day);
        const dots = dotsByDay[i];
        const count = dots.length;
        const isToday = dateStr === today;

        return (
          <button
            key={day}
            onClick={() => onSelectDay(dateStr)}
            className={`relative aspect-square flex flex-col items-center justify-center rounded-lg text-sm transition-colors hover:bg-secondary/50 ${
              isToday ? "ring-1 ring-primary bg-primary/10 font-semibold" : ""
            }`}
            style={
              count > 3
                ? {
                    boxShadow: `0 0 12px hsl(var(--primary) / ${Math.min(count * 0.1, 0.5)})`,
                  }
                : undefined
            }
          >
            {day}
            {count > 0 && (
              <div className="flex flex-wrap justify-center gap-1.5 mt-1 max-w-[64px]">
                {dots.slice(0, 15).map((dot, j) => (
                  <div
                    key={dot.key}
                    // The fade is marked data-smooth so it survives performance
                    // mode; the cascade is switched off there (index.css).
                    data-smooth={cascade ? undefined : ""}
                    className={`horizon-dot w-2 h-2 rounded-full ${
                      cascade ? "horizon-dot-cascade" : "horizon-dot-fade"
                    }`}
                    style={
                      {
                        background: dot.color,
                        boxShadow: `0 0 4px ${dot.color}`,
                        "--dot-delay": `${i * CASCADE_STEP_MS + j * 20}ms`,
                      } as React.CSSProperties
                    }
                  />
                ))}
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ── agenda ── */

function AgendaList({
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

/* ── day modal ── */

const DAY_PANEL_MOTION: MotionProps = {
  initial: { opacity: 0, scale: 0.96 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.96 },
  transition: { duration: 0.18, ease: "easeOut" },
};

function DayPanel({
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
          <button
            onClick={onClose}
            aria-label="Close"
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="w-5 h-5" />
          </button>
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

        <button
          onClick={onCreate}
          className="w-full mt-4 flex items-center justify-center gap-1.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg py-2.5 text-sm font-medium transition-colors"
        >
          <Plus className="w-4 h-4" />
          New event on this day
        </button>
    </ModalDialog>
  );
}

/* ── create / edit form ── */

const firstInstanceId = (event: CalendarEvent, repeats: boolean) => {
  if (!repeats || event.recurringEventId) return event.id;
  const at = event.allDay ? event.startDate : new Date(event.startISO).toISOString().slice(0, 19) + "Z";
  return `${event.id}_${at.replace(/[-:]/g, "")}`;
};

/**
 * The input that puts `event` back as it was before an edit, for Undo. The
 * repeat rule goes back only when the edit sent one; an instance does not
 * carry its series' rule, so an edit that changed it has no Undo (null).
 */
function eventInputOf(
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

const HORIZON_CARDS = [{ ...DAY_CARD, startHidden: true }];

function EventForm({
  calendarId,
  editingEvent,
  defaultDate,
  defaultTime,
  defaultEndTime,
  onClose,
}: {
  calendarId: string;
  editingEvent: CalendarEvent | null;
  defaultDate: string;
  /** Start time for a new event, e.g. the slot clicked in the week view. */
  defaultTime?: string;
  defaultEndTime?: string;
  onClose: () => void;
}) {
  const newStart = defaultTime ?? "09:00";
  // An hour long, without running past midnight.
  const newEnd = defaultEndTime ?? fromMinutes(Math.min(toMinutes(newStart) + 60, 23 * 60 + 59));
  const create = useCreateEvent();
  const update = useUpdateEvent();
  const { draft, saved: linkSent } = useDraft("event");
  const initialRecurrence = parseRecurrence(editingEvent?.recurrence ?? null);

  const [form, setForm] = useState({
    summary: editingEvent?.summary ?? draft?.summary ?? "",
    description: editingEvent?.description ?? draft?.description ?? "",
    location: editingEvent?.location ?? "",
    allDay: editingEvent?.allDay ?? false,
    startDate: editingEvent?.startDate || defaultDate,
    startTime: editingEvent?.startTime || newStart,
    endDate: editingEvent?.endDate || defaultDate,
    endTime: editingEvent?.endTime || newEnd,
    freq: initialRecurrence.freq as RecurrenceFreq,
    until: initialRecurrence.until,
    interval: initialRecurrence.interval,
  });
  const [scope, setScope] = useState<EventScope>("single");
  // An instance carries no RRULE of its own, so leaving recurrence untouched
  // must send `undefined` — sending null would wipe the whole series.
  const [recurrenceTouched, setRecurrenceTouched] = useState(false);

  const [copying, setCopying] = useState(false);
  const editing = copying ? null : editingEvent;
  const isSeriesInstance = Boolean(editing?.recurringEventId);
  const showRecurrence = !isSeriesInstance || scope === "all";
  const pending = create.isPending || update.isPending;
  const error = create.error ?? update.error;
  const valid = form.summary.trim().length > 0;

  const dirty = useChanged(form);
  const leave = leaveWhen(dirty || pending, onClose);
  const item = editing && eventItem(editing);
  useOpened(item, leave);
  useFormLeave("event", leave);
  const submit = () => {
    if (!valid || pending) return;

    const recurrence =
      !showRecurrence || (isSeriesInstance && !recurrenceTouched)
        ? undefined
        : buildRecurrence(form.allDay && form.freq === "HOURLY" ? "DAILY" : form.freq, form.until || undefined, form.interval, form.allDay);

    const input = {
      summary: form.summary,
      description: form.description,
      location: form.location,
      allDay: form.allDay,
      startDate: form.startDate,
      startTime: form.allDay ? "" : form.startTime,
      endDate: form.endDate,
      endTime: form.allDay ? "" : form.endTime,
      timeZone: localTimeZone(),
      recurrence,
    };

    if (editing) {
      const target = {
        calendarId,
        eventId: editing.id,
        scope,
        recurringEventId: editing.recurringEventId,
      };
      update.mutate(
        { ...target, input },
        {
          onSuccess: () => {
            const description =
              scope === "all" ? "Applied to every occurrence." : undefined;
            const before = eventInputOf(editing, recurrence);
            if (before) {
              undoToast(
                "Event updated",
                () => {
                  update
                    .mutateAsync({ ...target, input: before })
                    .catch((err: Error) =>
                      toast.error("Could not undo the edit", { description: err.message }),
                    );
                },
                description,
              );
            } else {
              toast.success("Event updated", { description });
            }
            onClose();
          },
        },
      );
    } else {
      create.mutate(
        { calendarId, input },
        {
          onSuccess: ({ event }) => {
            toast.success("Event created");
            if (event) linkSent({ id: firstInstanceId(event, !!recurrence?.length), title: form.summary, meta: { calendarId: event.calendarId, date: event.startDate } });
            onClose();
          },
        },
      );
    }
  };

  return (
    <ModalDialog onClose={onClose} locked={pending} dirty={dirty} className="p-6 space-y-4 max-w-md max-h-[85vh] overflow-y-auto scrollbar-thin">
        <div className="flex items-center justify-between">
          <DialogTitle className="text-lg tracking-normal">
            {editing ? "Edit Event" : copying ? "Copy Event" : "New Event"}
          </DialogTitle>
          <button
            onClick={onClose}
            aria-label="Close"
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <input
          data-autofocus
          value={form.summary}
          onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))}
          placeholder="Event title..."
          className={FIELD_CLASS}
          onKeyDown={(e) => e.key === "Enter" && submit()}
        />

        {isSeriesInstance && (
          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground block">
              This change applies to
            </label>
            <div className="flex glass-card p-0.5 rounded-lg">
              {(
                [
                  ["single", "This event"],
                  ["all", "All events"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setScope(value)}
                  className={`flex-1 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    scope === value
                      ? "text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {scope === "all" && (
              <p className="text-[11px] text-muted-foreground">
                Editing the series moves every occurrence, including past ones.
              </p>
            )}
          </div>
        )}

        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={form.allDay}
            onChange={(e) => setForm((f) => ({ ...f, allDay: e.target.checked }))}
            className="accent-primary w-3.5 h-3.5"
          />
          All day
        </label>

        <div className="space-y-2">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">
              Start
            </label>
            <div className="flex gap-1">
              <DateField
                value={form.startDate}
                aria-label="Start date"
                onChange={(v) =>
                  setForm((f) => ({
                    ...f,
                    startDate: v,
                    endDate: f.endDate < v ? v : f.endDate,
                  }))
                }
                className="flex-1"
              />
              {!form.allDay && (
                <TimeField
                  value={form.startTime}
                  aria-label="Start time"
                  onChange={(v) => setForm((f) => withStartTime(f, v))}
                  className="flex-1 px-2"
                />
              )}
            </div>
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">End</label>
            <div className="flex gap-1">
              <DateField
                value={form.endDate}
                aria-label="End date"
                min={form.startDate}
                onChange={(v) => setForm((f) => ({ ...f, endDate: v }))}
                className="flex-1"
              />
              {!form.allDay && (
                <TimeField
                  value={form.endTime}
                  aria-label="End time"
                  onChange={(v) => setForm((f) => ({ ...f, endTime: v }))}
                  className="flex-1 px-2"
                />
              )}
            </div>
          </div>
        </div>

        <input
          value={form.location}
          onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
          placeholder="Location (optional)"
          className={FIELD_CLASS}
        />

        <textarea
          value={form.description}
          onChange={(e) =>
            setForm((f) => ({ ...f, description: e.target.value }))
          }
          placeholder="Description (optional)"
          rows={3}
          className={`${FIELD_CLASS} resize-none scrollbar-thin`}
        />

        {showRecurrence && (
          <div className="flex gap-2">
            <ThemedSelect
              value={form.freq}
              aria-label="Repeat"
              onChange={(v) => {
                setRecurrenceTouched(true);
                setForm((f) => ({ ...f, freq: v as RecurrenceFreq }));
              }}
              options={[
                { value: "NONE", label: "Does not repeat" },
                ...(form.allDay ? [] : [{ value: "HOURLY", label: "Hourly" }]),
                { value: "DAILY", label: "Daily" },
                { value: "WEEKLY", label: "Weekly" },
                { value: "MONTHLY", label: "Monthly" },
                { value: "YEARLY", label: "Yearly" },
              ]}
              className="flex-1"
            />
            {form.freq === "HOURLY" && !form.allDay && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span>every</span>
                <NumberInput
                  unstyled
                  min={1}
                  max={23}
                  value={form.interval}
                  aria-label="Hours between repeats"
                  onChange={(e) => {
                    setRecurrenceTouched(true);
                    setForm((f) => ({ ...f, interval: Math.min(23, Math.max(1, parseInt(e.target.value) || 1)) }));
                  }}
                  className={`${FIELD_CLASS} w-16`}
                />
                <span>h</span>
              </div>
            )}
            {form.freq !== "NONE" && (
              <DateField
                value={form.until}
                min={form.startDate}
                clearable
                placeholder="Repeat until…"
                title="Repeat until (optional)"
                aria-label="Repeat until"
                onChange={(v) => {
                  setRecurrenceTouched(true);
                  setForm((f) => ({ ...f, until: v }));
                }}
                className="flex-1"
              />
            )}
          </div>
        )}

        {editing && <TopicLinkControl kind="events" id={editing.id} />}

        {item && <RelatedList item={item} leave={leave} />}

        {error && (
          // Keep the dialog open on failure so nothing typed is ever lost.
          <div className="flex items-start gap-2 rounded-lg p-3 bg-destructive/10 border border-destructive/20">
            <AlertTriangle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
            <p className="text-xs text-destructive">{error.message}</p>
          </div>
        )}

        <button
          onClick={submit}
          disabled={!valid || pending}
          className="w-full flex items-center justify-center bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground rounded-lg py-2.5 text-sm font-medium transition-colors"
        >
          {pending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
          {editing ? "Save Changes" : copying ? "Add Copy" : "Add Event"}
        </button>
        {editing && (
          <button
            type="button"
            onClick={() => setCopying(true)}
            disabled={pending}
            title="Make a copy: change the day or time, then add it"
            className="w-full flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-secondary/50 transition-colors disabled:opacity-50"
          >
            <Copy className="w-3.5 h-3.5" /> Duplicate
          </button>
        )}
    </ModalDialog>
  );
}

/* ── delete confirmation ── */

function DeleteEventDialog({
  calendarId,
  event,
  onClose,
}: {
  calendarId: string;
  event: CalendarEvent;
  onClose: () => void;
}) {
  const remove = useDeferredDeleteEvent();
  const [open, close] = useDialogExit(onClose);
  const isSeriesInstance = Boolean(event.recurringEventId);

  // The event leaves the calendar now; Google only hears of it once the
  // toast's Undo has run out.
  const confirm = (scope: EventScope) => {
    const undo = remove({
      calendarId,
      eventId: event.id,
      scope,
      recurringEventId: event.recurringEventId,
    });
    undoToast(
      "Event deleted",
      undo,
      scope === "all" ? "Every occurrence was removed." : undefined,
    );
    close();
  };

  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && close()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{event.summary}”?</AlertDialogTitle>
          <AlertDialogDescription>
            {isSeriesInstance
              ? "This is part of a repeating event. Choose whether to remove just this occurrence or the whole series."
              : "This removes the event from your Google Calendar."}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          {isSeriesInstance ? (
            <>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  confirm("single");
                }}
                className={buttonVariants({ variant: "destructive" })}
              >
                This event
              </AlertDialogAction>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  confirm("all");
                }}
                className={buttonVariants({ variant: "destructive" })}
              >
                All events
              </AlertDialogAction>
            </>
          ) : (
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirm("single");
              }}
              className={buttonVariants({ variant: "destructive" })}
            >
              Delete
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/* ── page ── */

export default function CalendarPage({ onNavigate }: { onNavigate?: (tab: TabId) => void }) {
  const status = useCalendarStatus();
  const connected = Boolean(status.data?.connected);
  const showEventForm = useAppUi((s) => s.showEventForm);
  const { setShowEventForm } = appUi;

  const [view, setViewState] = useState<HorizonView>(() => {
    try {
      const saved = localStorage.getItem(VIEW_STORAGE_KEY);
      return VIEWS.includes(saved as HorizonView) ? (saved as HorizonView) : "month";
    } catch {
      return "month";
    }
  });
  const setView = (next: HorizonView) => {
    setViewState(next);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      /* ignore localStorage errors */
    }
  };
  const [currentDate, setCurrentDate] = useState(() => new Date());
  // The day the week and day views are built around.
  const [focusDate, setFocusDate] = useState(() => toLocalDateStr());
  // Paging direction for the month transition, and whether the dots still
  // play their opening cascade (only until the first page turn).
  const [direction, setDirection] = useState(1);
  const [cascade, setCascade] = useState(true);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [formState, setFormState] = useState<{
    open: boolean;
    event: CalendarEvent | null;
    date: string;
    time?: string;
    endTime?: string;
  }>({ open: false, event: null, date: toLocalDateStr() });
  const [deleteTarget, setDeleteTarget] = useState<CalendarEvent | null>(null);

  const [calendarId, setCalendarId] = useState(() => {
    try {
      return localStorage.getItem(CALENDAR_STORAGE_KEY) ?? ALL_CALENDARS;
    } catch {
      return ALL_CALENDARS;
    }
  });

  const calendars = useCalendarList(connected);
  const disconnect = useDisconnectCalendar();
  const queryClient = useQueryClient();

  const selectCalendar = (id: string) => {
    setCalendarId(id);
    try {
      localStorage.setItem(CALENDAR_STORAGE_KEY, id);
    } catch {
      /* ignore localStorage errors */
    }
  };

  const gridDates = useMemo(
    () => (view === "week" ? weekDates(focusDate) : [focusDate]),
    [view, focusDate],
  );

  const range = useMemo(() => {
    if (view === "week" || view === "day") {
      const start = new Date(`${gridDates[0]}T00:00:00`);
      const end = new Date(`${addDays(gridDates[gridDates.length - 1], 1)}T00:00:00`);
      return { timeMin: start.toISOString(), timeMax: end.toISOString() };
    }
    if (view === "agenda") {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      return {
        timeMin: start.toISOString(),
        timeMax: new Date(start.getTime() + AGENDA_DAYS * DAY_MS).toISOString(),
      };
    }
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    return {
      timeMin: new Date(year, month, 1).toISOString(),
      timeMax: new Date(year, month + 1, 1).toISOString(),
    };
  }, [view, currentDate, gridDates]);

  const eventsQuery = useCalendarEvents({ calendarId, ...range }, connected);

  // The periods either side of the one shown, so paging lands on cached data.
  const neighbours = useMemo(() => {
    if (view === "week" || view === "day") {
      const step = gridDates.length;
      return [-step, step].map((offset) => ({
        calendarId,
        timeMin: new Date(`${addDays(gridDates[0], offset)}T00:00:00`).toISOString(),
        timeMax: new Date(`${addDays(gridDates[0], offset + step)}T00:00:00`).toISOString(),
      }));
    }
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    return [-1, 1].map((d) => ({
      calendarId,
      timeMin: new Date(year, month + d, 1).toISOString(),
      timeMax: new Date(year, month + d + 1, 1).toISOString(),
    }));
  }, [calendarId, currentDate, view, gridDates]);
  usePrefetchCalendarEvents(neighbours, connected && view !== "agenda");

  const pageMonth = (dir: number) => {
    setDirection(dir);
    setCascade(false);
    setCurrentDate((d) => new Date(d.getFullYear(), d.getMonth() + dir, 1));
  };
  const pageGrid = (dir: number) => setFocusDate((d) => addDays(d, dir * gridDates.length));
  const openDay = (date: string) => {
    setFocusDate(date);
    setView("day");
  };

  const gridTitle =
    view === "day"
      ? new Date(`${focusDate}T12:00:00`).toLocaleDateString("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
        })
      : (() => {
          const first = new Date(`${gridDates[0]}T12:00:00`);
          const last = new Date(`${gridDates[6]}T12:00:00`);
          const sameMonth = first.getMonth() === last.getMonth();
          const from = first.toLocaleDateString("en-US", { month: "short", day: "numeric" });
          const to = last.toLocaleDateString("en-US", sameMonth ? { day: "numeric" } : { month: "short", day: "numeric" });
          return `${from} – ${to}, ${last.getFullYear()}`;
        })();
  const mailStatus = useMailStatus(!usesSidecar() || mailWasConnected());
  const mailItems = useMailDigest(mailStatus.data?.accounts).data?.items;
  const calendarEvents = eventsQuery.data?.events;
  const events = useMemo(() => [...(calendarEvents ?? []), ...deliveryEvents(mailItems ?? [])], [calendarEvents, mailItems]);
  const today = useToday();
  const allTasks = useTasks();
  const tasks = useMemo(
    () => splitByParent(awakeTasks(allTasks, today)).top,
    [allTasks, today],
  );

  const activeCalendar = calendars.data?.calendars.find(
    (c) => c.id === calendarId,
  );
  const color = activeCalendar?.backgroundColor || DEFAULT_COLOR;

  const openCreate = (date: string, time?: string, endTime?: string) => {
    if (!formState.open || leaveForm("event")) setFormState({ open: true, event: null, date, time, endTime });
  };
  const openEdit = (event: CalendarEvent) => {
    if (isDelivery(event)) {
      if (isDesktop()) void openExternal(event.htmlLink);
      else window.open(event.htmlLink, "_blank", "noreferrer");
      return;
    }
    recordRecent({ kind: "event", id: event.id, title: event.summary, calendarId: event.calendarId, date: event.startDate });
    setFormState({ open: true, event, date: event.startDate });
  };
  const closeForm = () => {
    if (draftNow("event")) appUi.setDraft(null);
    setFormState((s) => ({ ...s, open: false }));
  };
  const layout = useCardLayout("calendar");
  const arranging = useCardEditing("calendar");
  const createEvent = useCreateEvent();
  const [dragTask, setDragTask] = useState<Task | null>(null);
  const openTasks = useMemo(() => tasks.filter((t) => !t.completed), [tasks]);
  const blockTask = (date: string, startTime: string, endTime: string) => {
    const task = dragTask;
    setDragTask(null);
    if (!task) return;
    createEvent.mutate(
      {
        calendarId,
        input: {
          summary: task.name,
          allDay: false,
          startDate: date,
          endDate: date,
          startTime,
          endTime,
          timeZone: localTimeZone(),
        },
      },
      {
        onSuccess: () => toast.success("Time blocked", { description: task.name }),
        onError: (err) => toast.error("Could not block the time", { description: err.message }),
      },
    );
  };
  const moveUpdate = useUpdateEvent();
  const moveEvent = (event: CalendarEvent, date: string, startTime: string, endTime: string, endDate = date) => {
    const before = eventInputOf(event, undefined);
    if (!before || isDelivery(event)) return;
    const target = {
      calendarId: event.calendarId,
      eventId: event.id,
      scope: "single" as const,
      recurringEventId: event.recurringEventId,
    };
    moveUpdate.mutate(
      { ...target, input: { ...before, startDate: date, endDate, startTime, endTime } },
      {
        onSuccess: () =>
          undoToast("Event moved", () => {
            moveUpdate
              .mutateAsync({ ...target, input: before })
              .catch((err: Error) => toast.error("Could not undo the move", { description: err.message }));
          }),
        onError: (err) => toast.error("Could not move the event", { description: err.message }),
      },
    );
  };

  // The command palette can request the create form from any tab; the request
  // lands here once this page mounts. Wait for the status query to settle so a
  // still-loading `connected === false` does not swallow it, then clear the
  // request either way so it cannot fire again on a later visit.
  useEffect(() => {
    if (!showEventForm || status.isPending) return;
    const slot = appUi.getState().newEventSlot;
    setShowEventForm(false);
    appUi.setNewEventSlot(null);
    if (connected) openCreate(slot?.date ?? toLocalDateStr(), slot?.start, slot?.end);
    else if (draftNow("event")) appUi.setDraft(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showEventForm, connected, status.isPending]);

  // The palette's recents reopen an event: show its calendar and its day (the
  // day view, without saving it as the preferred view), then open its edit
  // form once that day's events have loaded. An event that is gone by then is
  // dropped from the recents.
  const openEventRequest = useAppUi((s) => s.openEvent);
  useEffect(() => {
    if (!openEventRequest || status.isPending) return;
    if (!connected) {
      appUi.setOpenEvent(null);
      return;
    }
    if (calendarId !== ALL_CALENDARS && openEventRequest.calendarId !== calendarId) selectCalendar(openEventRequest.calendarId);
    setFocusDate(openEventRequest.date);
    setViewState("day");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openEventRequest, connected, status.isPending]);

  useEffect(() => {
    const target = openEventRequest;
    if (!target || view !== "day" || focusDate !== target.date || (calendarId !== ALL_CALENDARS && calendarId !== target.calendarId)) return;
    if (eventsQuery.isPending) return;
    appUi.setOpenEvent(null);
    if (eventsQuery.isError) return;
    const event = events.find((e) => e.id === target.id) ?? events.find((e) => e.recurringEventId && (target.id === e.recurringEventId || target.id.startsWith(`${e.recurringEventId}_`)));
    if (event) {
      openEdit(event);
    } else {
      forgetRecent("event", target.id);
      toast("That event is no longer on the calendar");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openEventRequest, view, focusDate, calendarId, eventsQuery.isPending, eventsQuery.isError, events]);

  const page = (dir: number) => (view === "month" ? pageMonth(dir) : pageGrid(dir));
  useShortcut("horizon.previous", () => page(-1), connected && view !== "agenda");
  useShortcut("horizon.next", () => page(1), connected && view !== "agenda");
  useShortcut("horizon.previousArrow", () => page(-1), connected && view !== "agenda");
  useShortcut("horizon.nextArrow", () => page(1), connected && view !== "agenda");
  useShortcut("horizon.viewMonth", () => setView("month"), connected);
  useShortcut("horizon.viewWeek", () => setView("week"), connected);
  useShortcut("horizon.viewDay", () => setView("day"), connected);
  useShortcut("horizon.viewAgenda", () => setView("agenda"), connected);
  useShortcut("horizon.cycleView", () => setView(VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]), connected);
  useShortcut("horizon.newEvent", () => openCreate(toLocalDateStr()), connected);
  const accounts = status.data?.accounts ?? (status.data?.account ? [status.data.account] : []);
  const disconnectCalendar = (account?: string) => {
    if (disconnect.isPending) return;
    disconnect.mutate(account, {
      onSuccess: () => toast.success(account ? `${account} disconnected` : "Google Calendar disconnected"),
    });
  };
  const connect = useConnectCalendar();
  const addAccount = () =>
    connect.mutate(undefined, {
      onSuccess: () => toast("Finish signing in in your browser", { description: "The new calendars appear here afterwards." }),
      onError: (err) => toast.error("Could not start Google sign-in", { description: err.message }),
    });
  useShortcut("horizon.signOut", () => disconnectCalendar(), connected);
  useShortcut("horizon.openToday", () => {
    const now = toLocalDateStr();
    setFocusDate(now);
    if (view !== "month") return;
    const d = new Date();
    if (d.getFullYear() !== currentDate.getFullYear() || d.getMonth() !== currentDate.getMonth()) {
      setCascade(false);
      setCurrentDate(new Date(d.getFullYear(), d.getMonth(), 1));
    }
    setSelectedDay(now);
  }, connected && view !== "agenda");

  if (!connected && status.isError) {
    return (
      <div className="glass-card p-8 text-center space-y-4" role="alert">
        <AlertTriangle className="w-8 h-8 text-destructive mx-auto" />
        <div className="space-y-1">
          <p className="text-sm font-semibold">Could not load Google Calendar</p>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">{status.error.message}</p>
        </div>
        <Button size="sm" disabled={status.isFetching} onClick={() => void status.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  if (!connected) {
    return (
      <m.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="space-y-4"
      >
        <ConnectPanel
          configured={Boolean(status.data?.configured)}
          message={status.data?.error}
          expired={Boolean(status.data?.expired?.length)}
          isLoading={status.isLoading}
        />
      </m.div>
    );
  }

  return (
    <TopicNavigateContext.Provider value={onNavigate}>
    <m.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-4"
    >
      {status.data?.expired?.map((account) => (
        <div key={account} role="alert" className="glass-card flex items-center gap-3 p-4 text-xs text-amber-400">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden />
          <span className="flex-1 min-w-0 break-words">{account} is signed out, so its events are missing.</span>
          <Button size="sm" variant="ghost" onClick={addAccount} disabled={connect.isPending}>
            <RotateCw /> Reconnect
          </Button>
        </div>
      ))}
      <div className="flex items-center gap-3 flex-wrap">
        <GlideEffect className="flex glass-card p-0.5 rounded-lg [--cd-spring:cubic-bezier(0.2,0.8,0.2,1)] [--cd-glide-bg:hsl(var(--primary))] [--cd-glide-shadow:none] [--cd-glide-radius:0.375rem]">
          {(
            [
              ["month", "Month", CalendarDays],
              ["week", "Week", CalendarRange],
              ["day", "Day", Clock],
              ["agenda", "Agenda", List],
            ] as const
          ).map(([value, label, Icon]) => (
            <button
              key={value}
              onClick={() => setView(value)}
              aria-pressed={view === value}
              data-active={view === value || undefined}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                view === value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="w-3.5 h-3.5 inline mr-1" />
              {label}
            </button>
          ))}
        </GlideEffect>

        {(calendars.data?.calendars.length ?? 0) > 1 && (
          <ThemedSelect
            value={calendarId}
            aria-label="Calendar"
            onChange={selectCalendar}
            options={[
              { value: ALL_CALENDARS, label: "All calendars" },
              ...(calendars.data?.calendars ?? []).map((c) => ({
                value: c.id,
                label: accounts.length > 1 && c.account ? `${c.summary} (${c.account})` : c.summary,
              })),
            ]}
            className="glass-card w-auto max-w-[14rem] bg-transparent px-3 py-1.5 text-xs font-medium hover:bg-white/5"
          />
        )}

        <HeaderActions
          section="horizon"
          primaryFirst
          tipColors={HORIZON_TIP}
          actions={[
            { id: "add-account", icon: UserPlus, label: "Add another Google account", onSelect: addAccount },
            {
              id: "reconnect",
              icon: RotateCw,
              label: "Reconnect Google Calendar",
              hint: "Check the connection and reload events from Google",
              disabled: eventsQuery.isFetching,
              onSelect: () => void queryClient.invalidateQueries({ queryKey: ["gcal"] }),
            },
            { id: "disconnect", icon: Unplug, label: "Disconnect Google Calendar", danger: true, disabled: disconnect.isPending, onSelect: () => disconnectCalendar() },
            { id: "new-event", icon: Plus, label: "New Event", primary: true, onSelect: () => openCreate(toLocalDateStr()) },
          ]}
        >
          {eventsQuery.isFetching && (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
          )}
          {accounts.map((account) => (
            <span key={account} className="text-[11px] text-muted-foreground hidden sm:inline-flex items-center gap-1">
              {account}
              {accounts.length > 1 && (
                <button
                  onClick={() => disconnectCalendar(account)}
                  disabled={disconnect.isPending}
                  aria-label={`Disconnect ${account}`}
                  className="hover:text-destructive transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}
        </HeaderActions>
        <CardControls page="calendar" cards={HORIZON_CARDS} />
      </div>

      {eventsQuery.isError && (
        <div className="glass-card p-4 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
          <p className="text-xs text-destructive">
            {eventsQuery.error.message}
          </p>
        </div>
      )}

      <PageHints page="calendar" />

      {(arranging || !isHidden(layout, HORIZON_CARDS[0])) && <CardGrid page="calendar" cards={HORIZON_CARDS} />}

      {/* Switching views fades the old one out, then the new one in. The
          wrapper animates --view-fade rather than its own opacity: a fading
          ancestor becomes the glass cards' backdrop root, so their blur would
          snap on at the end (the flicker DayPanel had). Each card applies the
          fade itself instead (.horizon-view in index.css). */}
      <AnimatePresence mode="wait" initial={false}>
        <m.div
          key={view}
          className="horizon-view"
          initial={{ "--view-fade": 0 }}
          animate={{ "--view-fade": 1 }}
          exit={{ "--view-fade": 0 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
        >
          {view === "month" ? (
            <MonthGrid
              currentDate={currentDate}
              direction={direction}
              cascade={cascade}
              events={events}
              tasks={tasks}
              color={color}
              onPrev={() => pageMonth(-1)}
              onNext={() => pageMonth(1)}
              onSelectDay={setSelectedDay}
            />
          ) : view === "week" || view === "day" ? (
            <TimeGrid
              dates={gridDates}
              events={events}
              tasks={tasks}
              color={color}
              tipColors={HORIZON_TIP}
              onCreateAt={openCreate}
              onEdit={openEdit}
              onMoveEvent={moveEvent}
              dropMinutes={dragTask ? taskBlockMinutes(dragTask.estimateMinutes) : undefined}
              onDropTask={blockTask}
              onSelectDate={view === "week" ? openDay : undefined}
              header={
                <>
                {openTasks.length > 0 && (
                  <div className="flex items-center gap-1.5 mb-3 overflow-x-auto scrollbar-thin pb-1">
                    <span className="text-[11px] text-muted-foreground uppercase tracking-widest shrink-0">
                      Drag onto the grid
                    </span>
                    {openTasks.map((task) => (
                      <div
                        key={task.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = "copy";
                          e.dataTransfer.setData("text/plain", task.name);
                          setDragTask(task);
                        }}
                        onDragEnd={() => setDragTask(null)}
                        className="shrink-0 max-w-[12rem] truncate cursor-grab rounded-md border-l-2 px-2 py-1 text-[11px]"
                        style={{
                          borderColor: taskColor(task),
                          background: `color-mix(in srgb, ${taskColor(task)} 18%, transparent)`,
                        }}
                      >
                        {task.name}
                        {task.estimateMinutes ? ` · ${formatEstimate(task.estimateMinutes)}` : ""}
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h2 className="text-lg font-semibold">{gridTitle}</h2>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setFocusDate(toLocalDateStr())}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-secondary transition-colors"
                    >
                      Today
                    </button>
                    <button
                      onClick={() => pageGrid(-1)}
                      aria-label={view === "week" ? "Previous week" : "Previous day"}
                      className="p-2 rounded-lg hover:bg-secondary transition-colors"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => pageGrid(1)}
                      aria-label={view === "week" ? "Next week" : "Next day"}
                      className="p-2 rounded-lg hover:bg-secondary transition-colors"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                </>
              }
            />
          ) : (
            <AgendaList
              events={events}
              tasks={tasks}
              color={color}
              onEdit={openEdit}
              onDelete={setDeleteTarget}
            />
          )}
        </m.div>
      </AnimatePresence>

      <AnimatePresence>
        {selectedDay && (
          <DayPanel
            date={selectedDay}
            events={events}
            tasks={tasks}
            color={color}
            onClose={() => setSelectedDay(null)}
            onCreate={() => openCreate(selectedDay)}
            onEdit={openEdit}
            onDelete={setDeleteTarget}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {formState.open && (
          <EventForm
            // Remount on target change so the form state re-initialises.
            key={formState.event?.id ?? `new-${formState.date}-${formState.time ?? ""}-${formState.endTime ?? ""}`}
            calendarId={formState.event?.calendarId ?? calendarId}
            editingEvent={formState.event}
            defaultDate={formState.date}
            defaultTime={formState.time}
            defaultEndTime={formState.endTime}
            onClose={closeForm}
          />
        )}
      </AnimatePresence>

      {deleteTarget && (
        <DeleteEventDialog
          calendarId={deleteTarget.calendarId}
          event={deleteTarget}
          onClose={() => setDeleteTarget(null)}
        />
      )}
    </m.div>
    </TopicNavigateContext.Provider>
  );
}
