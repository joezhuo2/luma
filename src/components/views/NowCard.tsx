import { useEffect, useMemo, useState } from "react";
import { AlarmClock, CalendarClock, ChevronRight, ListTodo, Navigation, Repeat, Telescope } from "lucide-react";
import { NowSkeleton } from "@/components/ui/dashboard-skeletons";
import { useAppLoading, useTasks } from "@/contexts/AppContext";
import { calendarWasConnected, useCalendarEvents, useCalendarStatus } from "@/hooks/useGoogleCalendar";
import { useHabitsData } from "@/hooks/useHabits";
import { pickedCalendarId } from "@/hooks/useTodayCapacity";
import { dueToday } from "@/lib/orbit/habits";
import { rememberNowBar } from "@/lib/app/nowBar";
import { pickNow, type NowPick } from "@/lib/calendar/nowCard";
import { useAppActivity } from "@/lib/app/appActivity";
import { usesSidecar } from "@/lib/native/platform";
import { awakeTasks } from "@/lib/tasks/snooze";
import { toLocalDateStr } from "@/lib/utils";
import { useStudySummary } from "@/modules/observatory/useStudySummary";

const ICONS: Record<NowPick["kind"], typeof AlarmClock> = {
  leave: Navigation,
  event: CalendarClock,
  overdue: AlarmClock,
  review: Telescope,
  habits: Repeat,
  today: ListTodo,
};

export default function NowCard({ installed, onNavigate }: { installed: (tab: string) => boolean; onNavigate?: (tab: string) => void }) {
  const { visible } = useAppActivity();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!visible) return;
    setNow((prev) => (Math.floor(prev.getTime() / 60_000) === Math.floor(Date.now() / 60_000) ? prev : new Date()));
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, [visible]);
  const today = toLocalDateStr(now);

  const allTasks = useTasks();
  const tasks = useMemo(() => (installed("tasks") ? awakeTasks(allTasks, today) : []), [allTasks, today, installed]);

  const calendarOn = installed("calendar") && (!usesSidecar() || calendarWasConnected());
  const calendar = useCalendarStatus(calendarOn);
  const connected = calendar.data?.connected === true;
  const range = useMemo(() => {
    const start = new Date(`${today}T00:00:00`);
    return { calendarId: pickedCalendarId(), timeMin: start.toISOString(), timeMax: new Date(start.getTime() + 86_400_000).toISOString() };
  }, [today]);
  const agenda = useCalendarEvents(range, calendarOn && connected);
  const events = agenda.data?.events;

  const habitsQuery = useHabitsData();
  const habits = habitsQuery.data;
  const habitsToday = dueToday(habits?.habits ?? [], habits?.checks ?? [], today);
  const habitsLeft = installed("orbit") ? habitsToday.due.length - habitsToday.done : 0;

  const study = useStudySummary();
  const reviewDue = installed("observatory") && !study.loading ? study.due : 0;

  const pick = pickNow({ now, today, events: events ?? [], tasks, reviewDue, habitsLeft });
  const appLoading = useAppLoading();
  const waiting =
    appLoading || calendar.isLoading || agenda.isLoading || (installed("orbit") && habitsQuery.isLoading) || (installed("observatory") && study.loading);
  const shown = !!pick;
  useEffect(() => {
    if (shown || !waiting) rememberNowBar(shown);
  }, [shown, waiting]);
  if (!pick) return waiting ? <NowSkeleton /> : null;
  const Icon = ICONS[pick.kind];

  return (
    <button
      type="button"
      onClick={() => onNavigate?.(pick.tab)}
      className="glass-card-hover group flex w-full items-center gap-3 px-4 py-3 text-left"
      aria-label={`Now: ${pick.text}`}
    >
      <span className="text-[11px] uppercase tracking-widest text-primary shrink-0">Now</span>
      <Icon className="w-4 h-4 text-primary shrink-0" aria-hidden />
      <span data-private className="flex-1 min-w-0 truncate text-sm font-medium">{pick.text}</span>
      <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:text-primary shrink-0" aria-hidden />
    </button>
  );
}
