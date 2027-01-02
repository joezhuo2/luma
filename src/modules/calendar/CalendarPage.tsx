import { useEffect, useMemo, useState } from "react";
import { draftNow } from "@/hooks/useDraft";
import { IconButton } from "@/components/ui/icon-button";
import { TopicNavigateContext } from "@/modules/observatory/topicLinkIndex";
import type { TabId } from "@/modules/registry";
import { isDesktop, openExternal, usesSidecar } from "@/lib/native/platform";
import { useMailDigest, useMailStatus } from "@/hooks/useMail";
import { deliveryEvents, isDelivery, mailWasConnected } from "@/lib/mail/mail";
import { m, AnimatePresence } from "framer-motion";
import {
  AlertTriangle,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Clock,
  List,
  Loader2,
  Plus,
  RefreshCw,
  RotateCw,
  Unplug,
  UserPlus,
  X,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { PageHints } from "@/components/links/Hints";
import { CardControls } from "@/components/cards/CardControls";
import { CardGrid } from "@/components/cards/CardGrid";
import { isHidden, useCardEditing, useCardLayout } from "@/lib/cards/cardLayout";
import { DAY_CARD } from "@/components/day/card";
import { leaveForm } from "@/lib/items/openItem";
import { toast } from "@/lib/app/toast";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { undoToast } from "@/lib/app/undo";
import { formatEstimate } from "@/lib/tasks/capacity";
import { taskBlockMinutes, weekDates } from "@/lib/calendar/timeGrid";
import TimeGrid from "./TimeGrid";
import { ThemedSelect } from "@/components/ui/field-controls";
import { HeaderActions } from "@/components/layout/HeaderActions";
import { GlideEffect } from "@/components/crystal/GlideEffect";
import { appUi, useAppUi } from "@/lib/app/appUi";
import { forgetRecent, recordRecent } from "@/lib/items/recents";
import { Button } from "@/components/ui/button";
import {
  type CalendarEvent,
  localTimeZone,
  useCalendarEvents,
  ALL_CALENDARS,
  useCalendarList,
  useCalendarStatus,
  useConnectCalendar,
  useCreateEvent,
  useDisconnectCalendar,
  usePrefetchCalendarEvents,
  useUpdateEvent,
} from "@/hooks/useGoogleCalendar";
import { useTasks, type Task } from "@/contexts/AppContext";
import { taskColor } from "@/lib/calendar/horizonDots";
import { awakeTasks } from "@/lib/tasks/snooze";
import { splitByParent } from "@/lib/tasks/subtasks";
import { useShortcut } from "@/hooks/useShortcut";
import { useToday } from "@/hooks/useToday";
import { AGENDA_DAYS, AgendaList } from "./AgendaList";
import { ConnectPanel } from "./CalendarConnect";
import { DayPanel } from "./DayPanel";
import { DeleteEventDialog } from "./DeleteEventDialog";
import { EventForm } from "./EventForm";
import { HORIZON_TIP, MonthGrid } from "./MonthGrid";
import { DEFAULT_COLOR, eventInputOf } from "./eventText";

const CALENDAR_STORAGE_KEY = "luna-google-calendar";
const VIEW_STORAGE_KEY = "luna-horizon-view";

type HorizonView = "month" | "week" | "day" | "agenda";
const VIEWS: readonly HorizonView[] = ["month", "week", "day", "agenda"];
const DAY_MS = 86400000;

const HORIZON_CARDS = [{ ...DAY_CARD, startHidden: true }];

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
          <IconButton icon={RefreshCw} label="Reconnect" variant="ghost" onClick={addAccount} disabled={connect.isPending} />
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
                <IconButton
                  icon={X}
                  label={`Disconnect ${account}`}
                  variant="ghost"
                  small
                  danger
                  onClick={() => disconnectCalendar(account)}
                  disabled={disconnect.isPending}
                />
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
          fade itself instead (.horizon-view in src/styles/card-grid.css). */}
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
                    <Button size="sm" variant="ghost" onClick={() => setFocusDate(toLocalDateStr())}>
                      Today
                    </Button>
                    <IconButton icon={ChevronLeft} label={view === "week" ? "Previous week" : "Previous day"} variant="ghost" onClick={() => pageGrid(-1)} />
                    <IconButton icon={ChevronRight} label={view === "week" ? "Next week" : "Next day"} variant="ghost" onClick={() => pageGrid(1)} />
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
