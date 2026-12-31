import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  BookOpen,
  CalendarClock,
  CalendarRange,
  Check,
  Cloud,
  CloudDrizzle,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Gem,
  ListTodo,
  Moon,
  MoonStar,
  NotebookPen,
  Orbit,
  PenLine,
  Plus,
  Sun,
  Wallet,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { CardBars } from "@/components/cards/CardBars";
import { CardControls } from "@/components/cards/CardControls";
import { CardFrame, CardLine, CardSections } from "@/components/cards/CardFrame";
import { CardGrid } from "@/components/cards/CardGrid";
import type { CardDef } from "@/components/cards/card";
import OnboardingCard from "@/components/OnboardingCard";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { Button } from "@/components/ui/button";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { IconButton } from "@/components/ui/icon-button";
import {
  useAppActions,
  useAppLoading,
  useFinancialCategories,
  useTasks,
  useTransactions,
  type Priority,
  type Task,
  type Transaction,
} from "@/contexts/AppContext";
import { calendarWasConnected, useCalendarEvents, useCalendarStatus, type CalendarEvent } from "@/hooks/useGoogleCalendar";
import { useHabitsData } from "@/hooks/useHabits";
import { useOrbitReady, useOrbitTeaser } from "@/hooks/useOrbitReview";
import { useSkyScene } from "@/hooks/useSkyScene";
import { useToday } from "@/hooks/useToday";
import { useVaultNotes } from "@/hooks/useVault";
import { useAppActivity } from "@/lib/appActivity";
import { appUi } from "@/lib/appUi";
import { auroraStrength, pineRidge } from "@/lib/atmosphereScene";
import { useAtmosphere } from "@/lib/atmosphereStore";
import { pinId, usePageCards, usePins } from "@/lib/cardPins";
import { inBase, useUsdCad } from "@/lib/fx";
import { dueToday, habitDay, indexChecks } from "@/lib/habits";
import { journalPrompt, useSecondZone, zoneClock } from "@/lib/homeExtras";
import { PRIORITY_RANK, upcomingTasks } from "@/lib/homeTasks";
import { useInstalledModules } from "@/lib/installedModules";
import { formatMinutes, kindLabel } from "@/lib/orbitReview";
import { orbitStore } from "@/lib/orbitStore";
import { usesSidecar } from "@/lib/platform";
import { awakeTasks } from "@/lib/snooze";
import { splitByParent, subtaskProgress } from "@/lib/subtasks";
import { addDays, isTaskOverdue, taskFallsOnDate, toLocalDateStr } from "@/lib/utils";
import { weatherNudge } from "@/lib/weatherNudge";
import { MailWidget } from "@/modules/mail/MailWidget";
import { moduleById, type TabId } from "@/modules/registry";
import { CapacityStrip } from "@/modules/tasks/CapacityBar";
import { SubtaskChip } from "@/modules/tasks/TaskSubtasks";
import { TradesWidget } from "@/modules/trades/TradesWidget";
import { HOME_FIELDS, HomeCard, homeSize, type HomeCardProps } from "./HomeCard";
import { ArcadeSpace, NebulaSpace, PortalSpace } from "./HomeSpaces";

const NowCard = lazy(() => import("./NowCard"));
const ObservatoryWidget = lazy(() => import("@/modules/observatory/ObservatoryWidget").then((m) => ({ default: m.ObservatoryWidget })));
const VoyageWidget = lazy(() => import("@/modules/jobs/VoyageWidget"));
const SignalWidget = lazy(() => import("@/modules/posts/SignalWidget"));

const shortDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" });

function Clock({ onClick, ...card }: HomeCardProps) {
  const { w, h, max, big } = homeSize(card);
  const [time, setTime] = useState(new Date());
  const { visible } = useAppActivity();
  useEffect(() => {
    if (!visible) return;
    let timeout: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const now = new Date();
      setTime(now);
      timeout = setTimeout(schedule, 60_000 - (now.getSeconds() * 1000 + now.getMilliseconds()));
    };
    schedule();
    return () => clearTimeout(timeout);
  }, [visible]);

  const teaser = useOrbitTeaser(time);
  const { unseen } = useOrbitReady(time);
  const second = zoneClock(time, useSecondZone());
  const { data } = useHabitsData();
  const today = toLocalDateStr(time);
  const habits = data?.habits ?? [];
  const checks = data?.checks ?? [];
  const { due, done } = dueToday(habits, checks, today);
  const index = indexChecks(checks);

  const openOrbit = () => {
    orbitStore.land(unseen.length > 0 ? null : "current");
    onClick?.();
  };
  const openToday = () => {
    orbitStore.land("today");
    onClick?.();
  };

  return (
    <HomeCard
      space="orbit"
      image="orbit"
      icon={Orbit}
      onOpen={openOrbit}
      actions={
        <>
          {unseen.length > 0 && (
            <GlassTip label={unseen.length > 1 ? "Reviews ready" : `${kindLabel(unseen[0])} review ready`} tone="orbit">
              <span className="h-2 w-2 rounded-full bg-primary" role="img" aria-label="Review ready" />
            </GlassTip>
          )}
          <IconButton icon={PenLine} variant="ghost" label="Daily review" onClick={openToday} />
        </>
      }
    >
      <CardSections
        w={w}
        h={h}
        max={max}
        top={
          <>
            <p className="text-4xl font-bold tracking-tight tabular-nums">{time.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true })}</p>
            <p className="mt-1 truncate text-sm text-muted-foreground">
              {time.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
              {second && <span className="tabular-nums"> · {second.city} {second.time}</span>}
            </p>
            {w * h === 1 && due.length > 0 && (
              <p className="mt-2 text-sm">
                {done} of {due.length} habits done
              </p>
            )}
          </>
        }
        list={(lines) =>
          due.length > 0 ? (
            <ul aria-label="Habits today">
              {due.slice(0, lines).map((habit) => (
                <CardLine
                  key={habit.id}
                  icon={<span className="h-2 w-2 shrink-0 rounded-full" style={{ background: habit.color }} aria-hidden />}
                  end={index.get(habit.id)?.has(today) ? <Check className="h-4 w-4 text-primary" role="img" aria-label="Done" /> : undefined}
                >
                  {habit.name}
                </CardLine>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{journalPrompt(time)}</p>
          )
        }
        extra={
          big && (
            <>
              {habits.length > 0 && (
                <CardBars
                  label="Habits done, last 7 days"
                  bars={Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((day) => ({ label: shortDay(day), value: habitDay(day, habits, index, today).done.length }))}
                />
              )}
              {teaser && (
                <p className="text-xs text-muted-foreground">
                  This week: {teaser.done} done, {formatMinutes(teaser.focusMinutes)} focus
                </p>
              )}
            </>
          )
        }
      />
    </HomeCard>
  );
}

function HomeWeatherIcon({ code, className = "w-6 h-6" }: { code: number; className?: string }) {
  const props = { className };
  if (code === 0 || code === 1) return <Sun {...props} />;
  if (code === 2) return <CloudSun {...props} />;
  if (code >= 3 && code <= 4) return <Cloud {...props} />;
  if (code === 5 || code === 27) return <CloudDrizzle {...props} />;
  if (code === 6 || code === 11 || code === 12 || code === 36) return <CloudRain {...props} />;
  if (code === 7 || code === 8 || code === 28 || code === 37) return <CloudSnow {...props} />;
  if (code === 9 || code === 18 || code === 19 || code === 39) return <CloudLightning {...props} />;
  if (code === 10 || code === 33 || code === 34) return <Cloud {...props} />;
  if (code >= 13 && code <= 17) return <CloudSnow {...props} />;
  if (code === 30 || code === 31) return <MoonStar {...props} />;
  if (code === 32) return <Moon {...props} />;
  if (code === 38) return <CloudSnow {...props} />;
  return <Cloud {...props} />;
}

const HOME_RIDGE = pineRidge(5, 1000, 36);
const degrees = (n: number | null | undefined) => (n == null ? "--" : `${Math.round(n)}°`);

function WeatherWidget({ onClick, ...card }: HomeCardProps) {
  const { w, h, max, big } = homeSize(card);
  const { cityId, weatherEffects: effects, aurora, backdropUrl } = useAtmosphere();
  const { data, phase, weather, failed } = useSkyScene();
  const [first, next] = data?.dailyForecasts ?? [];
  const high = first?.high ?? next?.high ?? null;
  const low = first?.low ?? next?.low ?? null;
  const nudge = weatherNudge(data);
  const rain = effects && (weather.precip === "rain" || weather.precip === "sleet");
  const snow = effects && (weather.precip === "snow" || weather.precip === "sleet");
  const now = Date.now();
  const hours = (data?.hourly ?? []).filter((hour) => Date.parse(hour.timestamp) > now);

  return (
    <HomeCard
      space="atmosphere"
      icon={CloudSun}
      onOpen={onClick}
      loading={!data && !!cityId && !failed}
      spaceProps={{ "data-phase": phase, style: { "--aurora": auroraStrength(phase), "--cloud": effects ? weather.cloud : 0 } as React.CSSProperties }}
      scene={
        <span aria-hidden="true" className="home-atmo-scene">
          {backdropUrl && (
            <>
              <span className="home-atmo-image" style={{ backgroundImage: `url("${backdropUrl}")` }} />
              <span className="home-atmo-tint" />
            </>
          )}
          {aurora && <span className="home-atmo-aurora" />}
          {effects && weather.cloud > 0 && <span className="home-atmo-clouds" />}
          {aurora && (
            <svg className="home-atmo-pines" viewBox="0 0 1000 100" preserveAspectRatio="none">
              <path d={HOME_RIDGE} />
            </svg>
          )}
          {effects && weather.fog && <span className="home-atmo-fog" />}
          {rain && <span className="home-atmo-precip" data-kind="rain" />}
          {snow && <span className="home-atmo-precip" data-kind="snow" />}
          {effects && weather.lightning && <span className="home-atmo-flash" />}
        </span>
      }
    >
      {!data ? (
        <>
          <p className="text-sm font-semibold">{cityId ? "Weather is unavailable" : "Pick your city"}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {cityId ? "Check your connection. Luna tries again every 10 minutes." : "Open The Atmosphere to choose where the weather is for."}
          </p>
        </>
      ) : (
        <CardSections
          w={w}
          h={h}
          max={max}
          top={
            <>
              <div className="flex items-center gap-3">
                <HomeWeatherIcon code={data.current.iconCode} className="h-8 w-8 shrink-0 text-primary" />
                <p className="text-3xl font-semibold tabular-nums">{data.current.temperature === null ? "--" : `${Math.round(data.current.temperature)}°C`}</p>
                {high !== null && low !== null && (
                  <p className="text-xs tabular-nums text-muted-foreground">
                    H:{high}° L:{low}°
                  </p>
                )}
              </div>
              <p className="mt-1 truncate text-sm text-muted-foreground">
                {data.current.condition} · {data.cityName}
              </p>
              {nudge && <p className="mt-1 truncate text-sm text-primary">{nudge}</p>}
            </>
          }
          list={(lines) => (
            <ul aria-label="Next hours">
              {hours.slice(0, lines).map((hour) => (
                <CardLine key={hour.timestamp} icon={<HomeWeatherIcon code={hour.iconCode} className="h-4 w-4 shrink-0 text-primary" />} end={`${hour.lop > 0 ? `${hour.lop}% · ` : ""}${degrees(hour.temperature)}`}>
                  {new Date(hour.timestamp).toLocaleTimeString("en-US", { hour: "numeric" })}
                </CardLine>
              ))}
            </ul>
          )}
          extra={
            big && (
              <ul aria-label="Next days">
                {data.dailyForecasts.slice(0, 6).map((day, i) => (
                  <CardLine key={`${day.dayName}-${i}`} icon={<HomeWeatherIcon code={day.dayIcon} className="h-4 w-4 shrink-0 text-primary" />} end={`${degrees(day.high)} / ${degrees(day.low)}`}>
                    {day.dayName}
                  </CardLine>
                ))}
              </ul>
            )
          }
        />
      )}
    </HomeCard>
  );
}

function ArchiveWidget({ onClick, ...card }: HomeCardProps) {
  const { w, h, max, big } = homeSize(card);
  const { setSelectedNotePath, setShowQuickAdd, setQuickAddDraft } = appUi;
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const { data, isLoading, error } = useVaultNotes({ tag: activeTag ?? undefined, limit: 20 });

  return (
    <HomeCard
      space="archive"
      image="archive"
      icon={Gem}
      onOpen={onClick}
      loading={isLoading}
      actions={
        <IconButton
          icon={NotebookPen}
          variant="ghost"
          label="Quick add to vault"
          onClick={() => {
            setQuickAddDraft("");
            setShowQuickAdd(true);
          }}
        />
      }
    >
      {error || !data ? (
        <p className="text-sm text-muted-foreground">Could not read your vault. Check its folder in Settings.</p>
      ) : (
        <CardSections
          w={w}
          h={h}
          max={max}
          top={
            <>
              <p className="flex items-baseline gap-2">
                <AnimatedNumber className="text-3xl font-bold" value={data.total} />
                <span className="truncate text-sm text-muted-foreground">
                  note{data.total !== 1 ? "s" : ""}
                  {activeTag && ` in ${activeTag}`}
                </span>
              </p>
              {w * h === 1 && data.notes[0] && (
                <p data-private className="mt-1 truncate text-sm">
                  {data.notes[0].title}
                </p>
              )}
            </>
          }
          list={(lines) =>
            data.notes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No notes for this tag.</p>
            ) : (
              <ul>
                {data.notes.slice(0, lines).map((note) => (
                  <CardLine
                    key={note.path}
                    icon={<BookOpen className="h-4 w-4 shrink-0 text-primary" aria-hidden />}
                    end={formatDistanceToNow(new Date(note.date ? Date.parse(note.date) : note.mtime), { addSuffix: true })}
                    onClick={() => {
                      setSelectedNotePath(note.path);
                      onClick?.();
                    }}
                  >
                    {note.title}
                  </CardLine>
                ))}
              </ul>
            )
          }
          extra={
            big &&
            data.allTags.length > 0 && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Tags">
                {data.allTags.slice(0, 12).map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={activeTag === tag}
                    onClick={() => setActiveTag(activeTag === tag ? null : tag)}
                    className={`max-w-full truncate rounded-full border px-2 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${activeTag === tag ? "border-primary/60 bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            )
          }
        />
      )}
    </HomeCard>
  );
}

function formatEventTime(time: string): string {
  if (!time) return "";
  return new Date(`2000-01-01T${time}:00`).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

const CALENDAR_STORAGE_KEY = "luna-google-calendar";

const dayShareOf = (time: string) => {
  const [hour, minute] = time.split(":").map(Number);
  return ((hour * 60 + minute) / 1440) * 100;
};

function DayStrip({ events, today }: { events: CalendarEvent[]; today: string }) {
  const timed = events.filter((e) => !e.allDay);
  return (
    <figure className="space-y-2">
      <figcaption className="text-xs text-muted-foreground">Your day, hour by hour</figcaption>
      <div className="relative h-8 overflow-hidden rounded-md bg-primary/10">
        {timed.map((e) => {
          const from = e.startDate < today ? 0 : dayShareOf(e.startTime);
          const to = e.endDate > today ? 100 : dayShareOf(e.endTime);
          return <span key={e.id} className="absolute inset-y-0 rounded-sm border-l-2 border-primary bg-primary/40" style={{ left: `${from}%`, width: `${Math.max(1, to - from)}%` }} />;
        })}
      </div>
      <div className="flex justify-between text-[11px] text-muted-foreground" aria-hidden>
        <span>12 AM</span>
        <span>6 AM</span>
        <span>12 PM</span>
        <span>6 PM</span>
        <span>12 AM</span>
      </div>
    </figure>
  );
}

function TodayHorizon({ onClick, ...card }: HomeCardProps) {
  const { w, h, max, big } = homeSize(card);
  const today = useToday();

  const calendarId = (() => {
    try {
      return localStorage.getItem(CALENDAR_STORAGE_KEY) ?? "all";
    } catch {
      return "all";
    }
  })();
  const status = useCalendarStatus(!usesSidecar() || calendarWasConnected());
  const connected = status.data?.connected === true;

  const range = useMemo(() => {
    const startOfDay = new Date(`${today}T00:00:00`);
    return {
      timeMin: startOfDay.toISOString(),
      timeMax: new Date(startOfDay.getTime() + 86400000).toISOString(),
    };
  }, [today]);

  const eventsQuery = useCalendarEvents({ calendarId, ...range }, connected);
  const todayEvents = (eventsQuery.data?.events ?? [])
    .filter((e) => e.startDate <= today && e.endDate >= today)
    .slice()
    .sort((a, b) => {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      if (a.startTime !== b.startTime) return a.startTime.localeCompare(b.startTime);
      return a.endTime.localeCompare(b.endTime);
    });

  const timeLabel = (e: CalendarEvent) => {
    if (e.allDay) return e.startDate === e.endDate ? "All day" : `All day to ${e.endDate}`;
    const span = `${formatEventTime(e.startTime)} – ${formatEventTime(e.endTime)}`;
    return e.startDate === e.endDate ? span : `${span} (${e.endDate})`;
  };
  const clock = new Date().toTimeString().slice(0, 5);
  const next = todayEvents.find((e) => !e.allDay && (e.endDate > today || e.endTime > clock)) ?? todayEvents.find((e) => e.allDay);

  return (
    <HomeCard space="horizon" image="horizon" icon={CalendarRange} onOpen={onClick} loading={status.isLoading || (connected && eventsQuery.isLoading)}>
      {!connected ? (
        <p className="text-sm text-muted-foreground">Google Calendar is not connected. Open The Horizon to connect it.</p>
      ) : eventsQuery.error ? (
        <p className="text-sm text-muted-foreground">Could not load today's events. Open The Horizon to try again.</p>
      ) : (
        <CardSections
          w={w}
          h={h}
          max={max}
          top={
            <>
              <p className="flex items-baseline gap-2">
                <AnimatedNumber className="text-3xl font-bold" value={todayEvents.length} />
                <span className="truncate text-sm text-muted-foreground">event{todayEvents.length !== 1 ? "s" : ""} today</span>
              </p>
              {w * h === 1 && next && (
                <>
                  <p data-private className="mt-2 truncate text-sm">
                    {next.summary || "(no title)"}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{timeLabel(next)}</p>
                </>
              )}
            </>
          }
          list={(lines) =>
            todayEvents.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing scheduled.</p>
            ) : (
              <ul>
                {todayEvents.slice(0, lines).map((event) => (
                  <CardLine key={event.id} icon={<CalendarClock className="h-4 w-4 shrink-0 text-primary" aria-hidden />} end={timeLabel(event)}>
                    {event.summary || "(no title)"}
                  </CardLine>
                ))}
              </ul>
            )
          }
          extra={big && todayEvents.some((e) => !e.allDay) && <DayStrip events={todayEvents} today={today} />}
        />
      )}
    </HomeCard>
  );
}

const PRIORITY_CLASS: Record<Priority, string> = {
  low: "priority-low",
  medium: "priority-medium",
  high: "priority-high",
  urgent: "priority-urgent",
};

function formatUpcomingDay(date: string, today: string): string {
  const days = Math.round((Date.parse(`${date}T12:00:00`) - Date.parse(`${today}T12:00:00`)) / 86400000);
  const d = new Date(`${date}T12:00:00`);
  if (days === 1) return "Tomorrow";
  if (days < 7) return d.toLocaleDateString("en-US", { weekday: "short" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function EngineWidget({ onClick, ...card }: HomeCardProps) {
  const { w, h, max, big } = homeSize(card);
  const { completeTask } = useAppActions();
  const { setEditingTask, setShowTaskForm } = appUi;
  const loading = useAppLoading();
  const today = useToday();

  const isOverdue = (t: Task) => isTaskOverdue(t, today);
  const selectRows = useCallback(
    (all: Task[]) => {
      const { top: tasks, children } = splitByParent(awakeTasks(all, today));
      const open = tasks
        .filter((t) => !t.completed && (taskFallsOnDate(t, today) || isTaskOverdue(t, today)))
        .sort((a, b) => {
          if (a.priority !== b.priority) return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
          if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate);
          return a.startTime.localeCompare(b.startTime);
        });
      const upcoming = open.length > 0 ? [] : upcomingTasks(tasks, today);
      const week = Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((day) => ({
        label: new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" }),
        value: tasks.filter((t) => !t.completed && taskFallsOnDate(t, day)).length,
      }));
      const progress: Record<string, { open: number; total: number }> = {};
      for (const task of [...open, ...upcoming.map((u) => u.task)]) {
        progress[task.id] = subtaskProgress(task, children.get(task.id));
      }
      return { open, upcoming, progress, week };
    },
    [today],
  );
  const { open: openTasks, upcoming, progress, week } = useTasks(selectRows);

  const showingUpcoming = openTasks.length === 0 && upcoming.length > 0;
  const rows: { task: Task; label: string }[] = showingUpcoming
    ? upcoming.map(({ task, date }) => ({ task, label: formatUpcomingDay(date, today) }))
    : openTasks.map((task) => ({ task, label: isOverdue(task) ? "Overdue" : task.startTime ? formatEventTime(task.startTime) : "" }));

  return (
    <HomeCard
      space="engine"
      image="engine"
      icon={ListTodo}
      onOpen={onClick}
      loading={loading}
      actions={
        <IconButton
          icon={Plus}
          variant="ghost"
          label="Add task"
          onClick={() => {
            setEditingTask(null);
            setShowTaskForm(true);
          }}
        />
      }
    >
      <CardSections
        w={w}
        h={h}
        max={max}
        top={
          <>
            <p className="flex items-baseline gap-2">
              <AnimatedNumber className="text-3xl font-bold" value={rows.length} />
              <span className="truncate text-sm text-muted-foreground">
                {showingUpcoming ? `upcoming task${rows.length !== 1 ? "s" : ""}, today is clear` : `open task${rows.length !== 1 ? "s" : ""} today`}
              </span>
            </p>
            {w * h === 1 && rows[0] && (
              <>
                <p data-private className="mt-2 truncate text-sm">
                  {rows[0].task.name}
                </p>
                <p className={`truncate text-xs font-semibold ${PRIORITY_CLASS[rows[0].task.priority]}`}>{rows[0].label}</p>
              </>
            )}
          </>
        }
        list={(lines) =>
          rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">All clear. Nothing left to run.</p>
          ) : (
            <ul>
              {rows.slice(0, lines).map(({ task, label }) => (
                <CardLine
                  key={task.id}
                  icon={
                    <GlassTip label="Complete task" tone="emerald" side="left">
                      <button
                        type="button"
                        onClick={() => completeTask(task)}
                        aria-label={`Complete ${task.name}`}
                        className="group/check flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 border-muted-foreground/40 transition-colors hover:border-accent hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                      >
                        <Check className="h-2.5 w-2.5 text-accent opacity-0 group-hover/check:opacity-100" />
                      </button>
                    </GlassTip>
                  }
                  end={
                    <span className="flex items-center gap-2">
                      {progress[task.id] && <SubtaskChip {...progress[task.id]} />}
                      <span className={`font-semibold ${PRIORITY_CLASS[task.priority]}`}>{label}</span>
                    </span>
                  }
                >
                  {task.name}
                </CardLine>
              ))}
            </ul>
          )
        }
        extra={
          big && (
            <>
              <CapacityStrip openTasks={openTasks} upcoming={showingUpcoming ? upcoming.map(({ task, date }) => ({ task, when: formatUpcomingDay(date, today) })) : undefined} />
              <CardBars label="Open tasks, next 7 days" bars={week} />
            </>
          )
        }
      />
    </HomeCard>
  );
}

const money = (n: number) => `$${Math.abs(n).toFixed(2)}`;

function VaultSticker({ onClick, ...card }: HomeCardProps) {
  const { w, h, max, big } = homeSize(card);
  const categories = useFinancialCategories();
  const loading = useAppLoading();
  const today = useToday();
  const rate = useUsdCad();

  const selectMonth = useCallback(
    (transactions: Transaction[]) => {
      const month = today.slice(0, 7);
      const from = addDays(today, -6);
      const base = inBase(transactions.filter((t) => t.date.startsWith(month) || (t.date >= from && t.date <= today)), rate);
      const monthTx = base.filter((t) => t.date.startsWith(month));
      const income = monthTx.filter((t) => t.type === "income").reduce((s, t) => s + t.amount, 0);
      const spent = monthTx.filter((t) => t.type === "expense").reduce((s, t) => s + t.amount, 0);
      const byCategory = new Map<string, number>();
      for (const t of monthTx) if (t.type === "expense") byCategory.set(t.categoryId, (byCategory.get(t.categoryId) ?? 0) + t.amount);
      const week = Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((day) => ({
        label: shortDay(day),
        value: base.filter((t) => t.type === "expense" && t.date === day).reduce((s, t) => s + t.amount, 0),
      }));
      return { count: monthTx.length, income, spent, net: income - spent, spending: [...byCategory].sort((a, b) => b[1] - a[1]), week };
    },
    [today, rate],
  );
  const totals = useTransactions(selectMonth);
  const monthName = new Date(`${today}T12:00:00`).toLocaleDateString("en-US", { month: "long" });

  return (
    <CardFrame icon={Wallet} onOpen={onClick} loading={loading}>
      {totals.count === 0 ? (
        <p className="text-sm text-muted-foreground">No transactions in {monthName} yet.</p>
      ) : (
        <CardSections
          w={w}
          h={h}
          max={max}
          top={
            <>
              <p className="flex items-baseline gap-2">
                <span data-private className={`text-3xl font-bold tabular-nums ${totals.net >= 0 ? "text-accent" : "text-red-400"}`}>
                  <AnimatedNumber value={totals.net} format={(n) => `${n >= 0 ? "+" : "−"}${money(n)}`} />
                </span>
                <span className="truncate text-sm text-muted-foreground">net in {monthName}</span>
              </p>
              <p data-private className="mt-1 truncate text-xs tabular-nums text-muted-foreground">
                <AnimatedNumber value={totals.income} format={money} /> in · <AnimatedNumber value={totals.spent} format={money} /> out
              </p>
            </>
          }
          list={(lines) => (
            <ul aria-label="Top spending">
              {totals.spending.slice(0, lines).map(([id, amount]) => (
                <CardLine key={id} end={<span data-private>{money(amount)}</span>}>
                  {categories.find((c) => c.id === id)?.name ?? "Other"}
                </CardLine>
              ))}
            </ul>
          )}
          extra={
            big && (
              <div data-private>
                <CardBars label="Spending, last 7 days" bars={totals.week} format={money} />
              </div>
            )
          }
        />
      )}
    </CardFrame>
  );
}

const HOME_CARDS: { id: string; module: TabId; label: string; render: (props: HomeCardProps, onNavigate?: (tab: string) => void) => ReactNode }[] = [
  { id: "clock", module: "orbit", label: "The Orbit", render: (p) => <Clock {...p} /> },
  { id: "weather", module: "weather", label: "The Atmosphere", render: (p) => <WeatherWidget {...p} /> },
  { id: "vault", module: "financials", label: "The Vault", render: (p) => <VaultSticker {...p} /> },
  { id: "engine", module: "tasks", label: "The Engine", render: (p) => <EngineWidget {...p} /> },
  { id: "horizon", module: "calendar", label: "The Horizon", render: (p) => <TodayHorizon {...p} /> },
  { id: "mail", module: "mail", label: "The Courier", render: (p) => <MailWidget {...p} /> },
  { id: "ledger", module: "trades", label: "The Ledger", render: (p) => <TradesWidget {...p} /> },
  { id: "voyage", module: "jobs", label: "The Voyage", render: (p) => <VoyageWidget {...p} /> },
  { id: "signal", module: "posts", label: "The Signal", render: (p) => <SignalWidget {...p} /> },
  {
    id: "observatory",
    module: "observatory",
    label: "The Observatory",
    render: (p, onNavigate) => (
      <ObservatoryWidget
        {...p}
        onDeepSky={() => {
          appUi.setObservatoryTarget({ view: "deepsky" });
          onNavigate?.("observatory");
        }}
      />
    ),
  },
  { id: "archive", module: "archive", label: "The Archive", render: (p) => <ArchiveWidget {...p} /> },
  { id: "nebula", module: "nebula", label: "The Nebula", render: (p) => <NebulaSpace {...p} /> },
  { id: "portal", module: "portal", label: "The Portal", render: (p) => <PortalSpace {...p} /> },
  { id: "arcade", module: "fun", label: "The Arcade", render: (p) => <ArcadeSpace {...p} /> },
];

const ONE = { w: 1, h: 1 };
const LOADING = <CardFrame loading />;

function FailedPin({ page, onRetry }: { page: TabId; onRetry: () => void }) {
  return (
    <CardFrame>
      <p className="text-sm text-muted-foreground">Could not load this card from {moduleById[page].label}.</p>
      <Button size="sm" variant="outline" className="mt-3" onClick={onRetry}>
        Try again
      </Button>
    </CardFrame>
  );
}

function useHomeCards(onNavigate?: (tab: string) => void): CardDef[] {
  const { uninstalled } = useInstalledModules();
  const pins = usePins();
  const live = useMemo(() => pins.filter((p) => !uninstalled.includes(p.page)), [pins, uninstalled]);
  const { loaded, retry } = usePageCards(live.map((p) => p.page));

  const own = useMemo(
    () =>
      HOME_CARDS.filter((c) => !uninstalled.includes(c.module)).map(({ id, module, label, render }): CardDef => {
        const open = () => onNavigate?.(module);
        return {
          id,
          label,
          defaultSize: ONE,
          settings: HOME_FIELDS,
          onOpen: open,
          render: (props) => <Suspense fallback={LOADING}>{render({ ...props, onClick: open }, onNavigate)}</Suspense>,
        };
      }),
    [uninstalled, onNavigate],
  );

  const pinned = useMemo(
    () =>
      live.flatMap((pin): CardDef[] => {
        const cards = loaded[pin.page];
        const base = { id: pinId(pin), label: pin.label, defaultSize: pin.size, onOpen: () => onNavigate?.(pin.page) };
        if (!cards) return [{ ...base, render: () => LOADING }];
        if (cards === "failed") return [{ ...base, render: () => <FailedPin page={pin.page} onRetry={() => retry(pin.page)} /> }];
        const card = cards.find((c) => c.id === pin.id);
        return card ? [{ ...card, id: base.id, onOpen: card.onOpen ?? base.onOpen }] : [];
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [live, loaded, onNavigate],
  );

  return useMemo(() => [...own, ...pinned], [own, pinned]);
}

export default function HomePage({ onNavigate }: { onNavigate?: (tab: string) => void }) {
  const { uninstalled } = useInstalledModules();
  const installed = useCallback((tab: string) => !uninstalled.includes(tab as TabId), [uninstalled]);
  const cards = useHomeCards(onNavigate);

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-lg font-semibold">The Pulse</h1>
        <CardControls page="home" cards={cards} />
      </header>
      <OnboardingCard onNavigate={onNavigate} />
      <Suspense fallback={null}>
        <NowCard installed={installed} onNavigate={onNavigate} />
      </Suspense>
      <CardGrid page="home" cards={cards} />
    </div>
  );
}
