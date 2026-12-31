import { useState, useEffect, useMemo, useCallback, lazy, Suspense } from "react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { Cloud, Sun, Moon, CloudRain, CloudSun, CloudSnow, CloudLightning, CloudDrizzle, MoonStar } from "lucide-react";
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
import { appUi } from "@/lib/appUi";
import { m } from "framer-motion";
import { isTaskOverdue, taskFallsOnDate, toLocalDateStr } from "@/lib/utils";
import { journalPrompt, useSecondZone, zoneClock } from "@/lib/homeExtras";
import { useHabitsData } from "@/hooks/useHabits";
import { dueToday } from "@/lib/habits";
import { useSkyScene } from "@/hooks/useSkyScene";
import { useToday } from "@/hooks/useToday";
import { awakeTasks } from "@/lib/snooze";
import { weatherNudge } from "@/lib/weatherNudge";
import { useAtmosphere } from "@/lib/atmosphereStore";
import { auroraStrength, pineRidge } from "@/lib/atmosphereScene";
import { useVaultNotes } from "@/hooks/useVault";
import { usesSidecar } from "@/lib/platform";
import { inBase, useUsdCad } from "@/lib/fx";
import { useImageBackdrop } from "@/lib/imageBackdrop";
import { useAppActivity } from "@/lib/appActivity";
import {
  useCalendarEvents,
  calendarWasConnected,
  useCalendarStatus,
  type CalendarEvent,
} from "@/hooks/useGoogleCalendar";
import { BookOpen, NotebookPen, CalendarClock, ChevronRight, Gem, PenLine, Plus, Check, Wallet } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import {
  SkeletonLines,
  TodayHorizonContentSkeleton,
  VaultContentSkeleton,
  VaultStickerSkeleton,
  WeatherWidgetSkeleton,
  NowSkeleton,
} from "@/components/ui/dashboard-skeletons";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { PRIORITY_RANK, upcomingTasks } from "@/lib/homeTasks";
import { splitByParent, subtaskProgress } from "@/lib/subtasks";
import { SubtaskChip } from "@/modules/tasks/TaskSubtasks";
import { ArcadeSpace, NebulaSpace, PortalSpace, TerminalSpace } from "./HomeSpaces";
import HomeGrid, { type HomeWidget } from "./HomeGrid";
import { CardLink } from "./CardLink";
import OnboardingCard from "@/components/OnboardingCard";
import { CapacityStrip } from "@/modules/tasks/CapacityBar";
import { useOrbitReady, useOrbitTeaser } from "@/hooks/useOrbitReview";
import { formatMinutes, kindLabel } from "@/lib/orbitReview";
import { orbitStore } from "@/lib/orbitStore";
import { useInstalledModules } from "@/lib/installedModules";
import type { TabId } from "@/modules/registry";
import { MailWidget } from "@/modules/mail/MailWidget";
import { TradesWidget } from "@/modules/trades/TradesWidget";

const NowCard = lazy(() => import("./NowCard"));
const ObservatoryWidget = lazy(() => import("@/modules/observatory/ObservatoryWidget").then((m) => ({ default: m.ObservatoryWidget })));

/** The greeting and clock, on the Orbit's black hole, with this week so far. */
function Clock({ onClick }: { onClick?: () => void }) {
  const [time, setTime] = useState(new Date());
  const { visible } = useAppActivity();
  // The clock shows minutes, so wake once at the start of each minute while it can be seen.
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

  const hours = time.getHours();
  const greeting = hours < 12 ? "Good Morning" : hours < 17 ? "Good Afternoon" : "Good Evening";
  const { url: backdropUrl, opacity: backdropOpacity } = useImageBackdrop("orbit", "card");
  const teaser = useOrbitTeaser(time);
  const { unseen } = useOrbitReady(time);
  const second = zoneClock(time, useSecondZone());
  const habitsData = useHabitsData().data;
  const today = toLocalDateStr(time);
  const { due: activeHabits, done: habitsDone } = dueToday(habitsData?.habits ?? [], habitsData?.checks ?? [], today);

  // A ready review opens as usual; otherwise land on this week so far, which
  // is what the teaser below counts.
  const openOrbit = () => {
    orbitStore.land(unseen.length > 0 ? null : "current");
    onClick?.();
  };
  const openToday = () => {
    orbitStore.land("today");
    onClick?.();
  };

  return (
    <div className="home-space home-space-orbit">
      <span aria-hidden="true" className="home-backdrop-scene">
        {backdropUrl && <span className="home-backdrop-image" style={{ backgroundImage: `url("${backdropUrl}")`, opacity: backdropOpacity }} />}
      </span>
      <div className="home-card-orbit relative h-full p-6 group">
        <CardLink label="Open The Orbit" onClick={openOrbit} />
        <div className="flex items-center justify-between gap-2 mb-2">
          <p className="text-xs text-muted-foreground uppercase tracking-widest">{greeting}</p>
          <div className="flex items-center gap-1.5 min-w-0">
            {unseen.length > 0 && (
              <span className="orbit-ready-chip">
                <span className="orbit-ready-dot" aria-hidden="true" />
                {unseen.length > 1 ? "Reviews ready" : `${kindLabel(unseen[0])} review ready`}
              </span>
            )}
            <GlassTip label="Log today's orbit" hint="Focus, mood, and a line to end the day" tone="orbit">
              <button type="button" onClick={openToday} className="orbit-daily-button relative z-10">
                <PenLine className="w-3 h-3" aria-hidden="true" />
                Daily review
              </button>
            </GlassTip>
          </div>
        </div>
        <div className="text-4xl font-bold tracking-tight tabular-nums">
          {time.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true })}
        </div>
        <p className="text-sm text-muted-foreground mt-1">
          {time.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
          {second && <span className="tabular-nums"> · {second.city} {second.time}</span>}
        </p>
        <p className="orbit-teaser mt-3 truncate">
          {teaser
            ? `This week · ${teaser.done} done · ${formatMinutes(teaser.focusMinutes)} focus`
            : "This week · gathering orbit…"}
          {activeHabits.length > 0 && ` · Habits ${habitsDone}/${activeHabits.length} today`}
        </p>
        <p className="text-xs text-muted-foreground mt-1 truncate" title={journalPrompt(time)}>
          {journalPrompt(time)}
        </p>
      </div>
    </div>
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

/**
 * Current weather, wearing a small Living Sky like The Atmosphere page: the
 * sky for the time of day (or the custom background, blurred and tinted),
 * plus the aurora and weather effects when they are on in Settings. The
 * layers are CSS only (index.css, "Home spaces"), so Home stays light.
 */
function WeatherWidget({ onClick }: { onClick?: () => void }) {
  const { cityId, weatherEffects, aurora, backdropUrl } = useAtmosphere();
  const { data, phase, weather, failed } = useSkyScene();

  // Find today's high/low from daily forecasts
  const todayHigh = data?.dailyForecasts?.[0]?.high ?? data?.dailyForecasts?.[1]?.high ?? null;
  const todayLow = data?.dailyForecasts?.[0]?.low ?? data?.dailyForecasts?.[1]?.low ?? null;
  // Worked out on each render (the forecast refreshes every 10 minutes), so
  // "Rain from 4 PM" turns into "Rain until 6 PM" once it starts.
  const nudge = weatherNudge(data);

  if (!data && cityId && !failed) {
    return <WeatherWidgetSkeleton />;
  }

  const effects = weatherEffects;
  const rain = effects && (weather.precip === "rain" || weather.precip === "sleet");
  const snow = effects && (weather.precip === "snow" || weather.precip === "sleet");

  return (
    <div
      className="home-space home-space-atmosphere"
      data-phase={phase}
      style={{ "--aurora": auroraStrength(phase), "--cloud": effects ? weather.cloud : 0 } as React.CSSProperties}
    >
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
      <div className="home-card-atmosphere relative h-full p-6 flex items-center gap-4">
        <CardLink label="Open Atmosphere" onClick={onClick} />
        <div className="p-3 rounded-xl bg-white/[0.08] shrink-0">
          {data ? <HomeWeatherIcon code={data.current.iconCode} className="w-8 h-8 text-primary" /> : <Cloud className="w-8 h-8 text-primary" />}
        </div>
        {!data ? (
          <div className="min-w-0">
            <p className="text-sm font-semibold">{cityId ? "Weather is unavailable" : "Pick your city"}</p>
            <p className="text-xs text-muted-foreground mt-1">
              {cityId ? "Check your connection. Luna tries again every 10 minutes." : "Open The Atmosphere to choose where the weather is for."}
            </p>
          </div>
        ) : (
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <p className="text-2xl font-semibold">{data.current.temperature === null ? "--" : `${Math.round(data.current.temperature)}°C`}</p>
              {todayHigh !== null && todayLow !== null && (
                <p className="text-xs text-muted-foreground">
                  H:{todayHigh}° L:{todayLow}°
                </p>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{data.current.condition} · {data.cityName}</p>
            {nudge && (
              <p className="text-xs text-primary mt-1 truncate" title={nudge}>
                {nudge}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Notes from the Obsidian vault. The whole card opens The Archive, and sits
 * on a violet black hole under light glass (index.css, "Home spaces").
 */
function ArchiveWidget({ onClick }: { onClick?: () => void }) {
  const { setSelectedNotePath, setShowQuickAdd, setQuickAddDraft } = appUi;
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const { url: backdropUrl, opacity: backdropOpacity } = useImageBackdrop("archive", "card");
  const { data, isLoading, error } = useVaultNotes({
    tag: activeTag ?? undefined,
    limit: 4,
  });

  const openQuickAdd = () => {
    setQuickAddDraft("");
    setShowQuickAdd(true);
  };

  return (
    <div className="home-space home-space-archive">
      <span aria-hidden="true" className="home-backdrop-scene">
        {backdropUrl && <span className="home-backdrop-image" style={{ backgroundImage: `url("${backdropUrl}")`, opacity: backdropOpacity }} />}
      </span>
      <div className="home-card-archive relative h-full p-6 group">
        <CardLink label="Open The Archive" onClick={onClick} />
        <div className="flex items-center justify-between mb-3">
          <p className="flex items-center gap-2 text-xs uppercase tracking-widest font-semibold">
            <Gem className="w-3.5 h-3.5 home-archive-gem" />
            <span className="text-primary">The Archive</span>
          </p>
          <GlassTip label="Quick add to vault" hint="Capture a note without leaving home" tone="amethyst">
            <button
              onClick={openQuickAdd}
              aria-label="Quick add to vault"
              className="relative z-10 p-1.5 rounded-lg text-purple-300 hover:bg-purple-500/15 transition-colors"
            >
              <NotebookPen className="w-4 h-4" />
            </button>
          </GlassTip>
        </div>

        {error && <p className="text-xs text-muted-foreground">Vault unavailable.</p>}

        {isLoading && <VaultContentSkeleton />}

        {!isLoading && !error && data && (
          <>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {data.allTags.slice(0, 5).map((tag) => {
                const active = activeTag === tag;
                return (
                  <button
                    key={tag}
                    onClick={() => setActiveTag(active ? null : tag)}
                    data-active={active || undefined}
                    className="obsidian-chip relative z-10 px-2 py-0.5 rounded-full text-[11px] transition-colors border"
                  >
                    {tag}
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              {data.notes.length === 0 && (
                <p className="text-xs text-muted-foreground">No notes for this tag.</p>
              )}
              {data.notes.map((note, i) => (
                <m.button
                  key={note.path}
                  onClick={() => {
                    setSelectedNotePath(note.path);
                    onClick?.();
                  }}
                  className="relative z-10 w-full flex items-center gap-2 text-left group/note"
                >
                  <BookOpen className="w-3.5 h-3.5 text-purple-300/60 shrink-0" />
                  <span data-private className="text-sm truncate group-hover/note:text-primary transition-colors">
                    {note.title}
                  </span>
                  <span className="ml-auto text-[11px] text-muted-foreground shrink-0">
                    {formatDistanceToNow(new Date(note.date ? Date.parse(note.date) : note.mtime), {
                      addSuffix: true,
                    })}
                  </span>
                </m.button>
              ))}
            </div>

            <p className="flex items-center gap-1 text-xs text-muted-foreground group-hover:text-primary transition-colors mt-3">
              Browse all {data.total} notes <ChevronRight className="w-3.5 h-3.5" />
            </p>
          </>
        )}
      </div>
    </div>
  );
}

/** Format a "HH:MM" value as a friendly 12-hour time. */
function formatEventTime(time: string): string {
  if (!time) return "";
  return new Date(`2000-01-01T${time}:00`).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Matches CalendarPage's key so the widget follows the calendar you picked there. */
const CALENDAR_STORAGE_KEY = "luna-google-calendar";

function TodayHorizon({ onClick }: { onClick?: () => void }) {
  const today = toLocalDateStr();

  const calendarId = (() => {
    try {
      return localStorage.getItem(CALENDAR_STORAGE_KEY) ?? "all";
    } catch {
      return "all";
    }
  })();

  // On desktop, asking for the status starts the sidecar, so the card only
  // asks once the calendar has been connected (from the Horizon tab).
  const status = useCalendarStatus(!usesSidecar() || calendarWasConnected());
  const connected = status.data?.connected === true;
  const { url: backdropUrl, opacity: backdropOpacity } = useImageBackdrop("horizon", "card");

  // Local midnight today through local midnight tomorrow.
  const range = useMemo(() => {
    const startOfDay = new Date(`${today}T00:00:00`);
    return {
      timeMin: startOfDay.toISOString(),
      timeMax: new Date(startOfDay.getTime() + 86400000).toISOString(),
    };
  }, [today]);

  const eventsQuery = useCalendarEvents({ calendarId, ...range }, connected);

  // The query window can still return multi-day events that merely overlap today.
  const todayEvents = (eventsQuery.data?.events ?? [])
    .filter((e) => e.startDate <= today && e.endDate >= today)
    .slice()
    .sort((a, b) => {
      // All-day events float to the top, then earliest start, then earliest end.
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      if (a.startTime !== b.startTime) return a.startTime.localeCompare(b.startTime);
      return a.endTime.localeCompare(b.endTime);
    });

  const loading = status.isLoading || (connected && eventsQuery.isLoading);

  const timeLabel = (e: CalendarEvent) => {
    if (e.allDay) return e.startDate === e.endDate ? "All day" : `All day · thru ${e.endDate}`;
    const span = `${formatEventTime(e.startTime)} – ${formatEventTime(e.endTime)}`;
    return e.startDate === e.endDate ? span : `${span} (${e.endDate})`;
  };

  return (
    <div className="home-space home-space-horizon">
      <span aria-hidden="true" className="home-backdrop-scene">
        {backdropUrl && <span className="home-backdrop-image" style={{ backgroundImage: `url("${backdropUrl}")`, opacity: backdropOpacity }} />}
      </span>
      <div className="home-card-horizon relative h-full p-6 group">
        <CardLink label="Open The Horizon" onClick={onClick} />
        <div className="flex items-center justify-between mb-3">
          <p className="text-xs text-muted-foreground uppercase tracking-widest">Today on the Horizon</p>
          <span className="flex items-center gap-1 text-xs text-muted-foreground group-hover:text-primary">
            Open <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </div>

        {loading ? (
          <TodayHorizonContentSkeleton />
        ) : !connected ? (
          <p className="text-sm text-muted-foreground">
            Google Calendar is not connected. Open the Horizon to connect it.
          </p>
        ) : eventsQuery.error ? (
          <p className="text-sm text-muted-foreground">Could not load today's events.</p>
        ) : (
          <>
            <div className="flex items-baseline gap-2 mb-4">
              <AnimatedNumber className="text-3xl font-bold" value={todayEvents.length} />
              <span className="text-sm text-muted-foreground">
                event{todayEvents.length !== 1 ? "s" : ""} today
              </span>
            </div>

            {todayEvents.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing scheduled. The horizon is clear.</p>
            ) : (
              <div className="space-y-1.5">
                {todayEvents.map((event, i) => (
                  <m.div
                    key={event.id}
                    className="flex items-center gap-3"
                  >
                    <CalendarClock className="w-3.5 h-3.5 text-primary/60 shrink-0" />
                    <span data-private className="text-sm truncate">{event.summary || "(no title)"}</span>
                    {event.location && (
                      <span className="text-[11px] text-muted-foreground truncate hidden sm:inline">
                        {event.location}
                      </span>
                    )}
                    <span className="ml-auto text-xs text-muted-foreground tabular-nums shrink-0">
                      {timeLabel(event)}
                    </span>
                  </m.div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

const PRIORITY_CLASS: Record<Priority, string> = {
  low: "priority-low",
  medium: "priority-medium",
  high: "priority-high",
  urgent: "priority-urgent",
};

/** "Tomorrow", a weekday within the week, then a short date. */
function formatUpcomingDay(date: string, today: string): string {
  const days = Math.round((Date.parse(`${date}T12:00:00`) - Date.parse(`${today}T12:00:00`)) / 86400000);
  const d = new Date(`${date}T12:00:00`);
  if (days === 1) return "Tomorrow";
  if (days < 7) return d.toLocaleDateString("en-US", { weekday: "short" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

type TaskRow = { task: Task; label: string };

function EngineWidget({ onClick }: { onClick?: () => void }) {
  const { completeTask } = useAppActions();
  const { setEditingTask, setShowTaskForm } = appUi;
  const loading = useAppLoading();
  // Live, so snoozed tasks wake at midnight without a reload.
  const today = useToday();
  const { url: backdropUrl, opacity: backdropOpacity } = useImageBackdrop("engine", "card");

  const isOverdue = (t: Task) => isTaskOverdue(t, today);

  // Selected from the cache, so an edit to a task this card does not show
  // leaves both lists (and the card) as they were.
  const selectRows = useCallback(
    (all: Task[]) => {
      // Child tasks show inside their parent in The Engine, not here; the
      // parent carries a "+N subtasks" count instead. Snoozed tasks (and
      // their children) stay off the card until they wake.
      const { top: tasks, children } = splitByParent(awakeTasks(all, today));
      // Open work for today plus anything overdue, most pressing first.
      const open = tasks
        .filter((t) => !t.completed && (taskFallsOnDate(t, today) || isTaskOverdue(t, today)))
        .sort((a, b) => {
          if (a.priority !== b.priority) return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
          if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate);
          return a.startTime.localeCompare(b.startTime);
        });
      // Once today is clear, show what comes next: each open task's next date
      // within UPCOMING_DAYS, highest priority first, then soonest.
      const upcoming = open.length > 0 ? [] : upcomingTasks(tasks, today);
      const progress: Record<string, { open: number; total: number }> = {};
      for (const task of [...open, ...upcoming.map((u) => u.task)]) {
        progress[task.id] = subtaskProgress(task, children.get(task.id));
      }
      return { open, upcoming, progress };
    },
    [today],
  );
  const { open: openTasks, upcoming, progress } = useTasks(selectRows);

  const showingUpcoming = openTasks.length === 0 && upcoming.length > 0;
  const rows: TaskRow[] = showingUpcoming
    ? upcoming.map(({ task, date }) => ({
        task,
        label: [formatUpcomingDay(date, today), task.startTime && formatEventTime(task.startTime)].filter(Boolean).join(" · "),
      }))
    : openTasks.map((task) => ({
        task,
        label: isOverdue(task) ? "Overdue" : task.startTime ? formatEventTime(task.startTime) : "",
      }));
  const topRows = rows.slice(0, 3);
  const remaining = rows.length - topRows.length;

  const openNewTask = () => {
    setEditingTask(null);
    setShowTaskForm(true);
  };

  return (
    <div className="home-space home-space-engine">
      <span aria-hidden="true" className="home-backdrop-scene">
        {backdropUrl && <span className="home-backdrop-image" style={{ backgroundImage: `url("${backdropUrl}")`, opacity: backdropOpacity }} />}
      </span>
      <div className="home-card-engine relative h-full p-6 group">
        <CardLink label="Open The Engine" onClick={onClick} />
        <div className="flex items-center justify-between mb-3">
          <p className="text-xs text-muted-foreground uppercase tracking-widest">The Engine</p>
          <GlassTip label="Add task" hint="New task in The Engine">
            <button
              onClick={openNewTask}
              aria-label="Add task"
              className="relative z-10 p-1.5 rounded-lg text-primary hover:bg-primary/10 transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </GlassTip>
        </div>

        {loading ? (
          <TodayHorizonContentSkeleton />
        ) : (
          <>
            <div className="flex items-baseline gap-2 mb-4">
              <AnimatedNumber className="text-3xl font-bold" value={showingUpcoming ? upcoming.length : openTasks.length} />
              <span className="text-sm text-muted-foreground">
                {showingUpcoming
                  ? `upcoming task${upcoming.length !== 1 ? "s" : ""} · today is clear`
                  : `open task${openTasks.length !== 1 ? "s" : ""} today`}
              </span>
            </div>

            {openTasks.length > 0 && <CapacityStrip openTasks={openTasks} />}
            {/* Today is clear: the same bar, nudging toward an upcoming task. */}
            {showingUpcoming && (
              <CapacityStrip
                openTasks={[]}
                upcoming={upcoming.map(({ task, date }) => ({ task, when: formatUpcomingDay(date, today) }))}
              />
            )}

            {topRows.length === 0 ? (
              <p className="text-sm text-muted-foreground">All clear. Nothing left to run.</p>
            ) : (
              <div className="space-y-1.5">
                {topRows.map(({ task, label }, i) => (
                  <m.div
                    key={task.id}
                    className="flex items-center gap-3"
                  >
                    <GlassTip label="Complete task" tone="emerald" side="left">
                      <button
                        onClick={() => completeTask(task)}
                        aria-label="Complete task"
                        className="relative z-10 w-4 h-4 rounded-full border-2 border-muted-foreground/40 hover:border-accent hover:bg-accent/20 flex items-center justify-center shrink-0 transition-colors group/check"
                      >
                        <Check className="w-2.5 h-2.5 text-accent opacity-0 group-hover/check:opacity-100" />
                      </button>
                    </GlassTip>
                    <span data-private className="text-sm truncate">{task.name}</span>
                    {progress[task.id] && <SubtaskChip {...progress[task.id]} />}
                    <span className={`ml-auto text-[11px] font-semibold shrink-0 ${PRIORITY_CLASS[task.priority]}`}>
                      {label}
                    </span>
                  </m.div>
                ))}
              </div>
            )}

            {remaining > 0 && (
              <p className="text-xs text-muted-foreground group-hover:text-primary transition-colors mt-3">
                +{remaining} more {showingUpcoming ? "upcoming " : ""}task{remaining !== 1 ? "s" : ""} →
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** This month at a glance from The Vault (financials). The whole card opens it. */
function VaultSticker({ onClick }: { onClick?: () => void }) {
  const financialCategories = useFinancialCategories();
  const loading = useAppLoading();
  const month = toLocalDateStr().slice(0, 7);
  const rate = useUsdCad();

  // Only this month's totals come out of the cache, so editing an older
  // transaction does not re-render the card.
  const selectMonth = useCallback(
    (transactions: Transaction[]) => {
      const monthTx = inBase(transactions.filter((t) => t.date.startsWith(month)), rate);
      const income = monthTx.filter((t) => t.type === "income").reduce((s, t) => s + t.amount, 0);
      const spent = monthTx.filter((t) => t.type === "expense").reduce((s, t) => s + t.amount, 0);
      const byCategory = new Map<string, number>();
      for (const t of monthTx) {
        if (t.type === "expense") byCategory.set(t.categoryId, (byCategory.get(t.categoryId) ?? 0) + t.amount);
      }
      const [topId, topAmount] = [...byCategory].sort((a, b) => b[1] - a[1])[0] ?? [];
      return { count: monthTx.length, income, spent, net: income - spent, topId, topAmount };
    },
    [month, rate],
  );
  const totals = useTransactions(selectMonth);

  const summary = useMemo(() => {
    const { topId, topAmount, ...rest } = totals;
    const top = topId ? { name: financialCategories.find((c) => c.id === topId)?.name ?? "Other", amount: topAmount ?? 0 } : null;
    return { ...rest, top };
  }, [totals, financialCategories]);

  if (loading) return <VaultStickerSkeleton />;

  const monthName = new Date().toLocaleDateString("en-US", { month: "long" });
  const money = (n: number) => `$${Math.abs(n).toFixed(2)}`;

  return (
    <div className="glass-card-hover glass-card-emerald p-6 group">
      <CardLink label="Open The Vault" onClick={onClick} />
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs uppercase tracking-widest text-accent">The Vault</p>
        <span className="p-1.5 rounded-lg" style={{ background: "hsl(160 84% 39% / 0.12)" }}>
          <Wallet className="w-4 h-4 text-accent" />
        </span>
      </div>

      {summary.count === 0 ? (
        <p className="text-sm text-muted-foreground">No transactions in {monthName} yet.</p>
      ) : (
        <>
          <div className="flex items-baseline gap-2 mb-2">
            <span data-private className={`text-3xl font-bold tabular-nums ${summary.net >= 0 ? "text-accent" : "text-red-400"}`}>
              <AnimatedNumber value={summary.net} format={(n) => `${n >= 0 ? "+" : "−"}${money(n)}`} />
            </span>
            <span className="text-sm text-muted-foreground">net in {monthName}</span>
          </div>
          <p data-private className="text-xs text-muted-foreground tabular-nums">
            <AnimatedNumber value={summary.income} format={money} /> in · <AnimatedNumber value={summary.spent} format={money} /> out
          </p>
          {summary.top && (
            <p className="text-xs text-muted-foreground mt-1 truncate">
              Top spend: <span className="text-foreground/80">{summary.top.name}</span> <span data-private>{money(summary.top.amount)}</span>
            </p>
          )}
        </>
      )}

      <p className="flex items-center gap-1 text-xs text-muted-foreground group-hover:text-accent transition-colors mt-3">
        Open the Vault <ChevronRight className="w-3.5 h-3.5" />
      </p>
    </div>
  );
}

export default function HomePage({ onNavigate }: { onNavigate?: (tab: string) => void }) {
  const { uninstalled } = useInstalledModules();
  const installed = useCallback((tab: string) => !uninstalled.includes(tab as TabId), [uninstalled]);
  const go = (tab: string) => () => onNavigate?.(tab);
  const widgets: (HomeWidget & { module: TabId })[] = [
    { id: "clock", module: "orbit", label: "The Orbit", render: () => <Clock onClick={go("orbit")} /> },
    { id: "weather", module: "weather", label: "Atmosphere", render: () => <WeatherWidget onClick={go("weather")} /> },
    { id: "vault", module: "financials", label: "The Vault", render: () => <VaultSticker onClick={go("financials")} /> },
    { id: "engine", module: "tasks", label: "The Engine", render: () => <EngineWidget onClick={go("tasks")} /> },
    { id: "horizon", module: "calendar", label: "The Horizon", render: () => <TodayHorizon onClick={go("calendar")} /> },
    { id: "mail", module: "mail", label: "The Courier", render: () => <MailWidget onClick={go("mail")} /> },
    { id: "ledger", module: "trades", label: "The Ledger", render: () => <TradesWidget onClick={go("trades")} /> },
    {
      id: "observatory",
      module: "observatory",
      label: "The Observatory",
      render: () => (
        <Suspense fallback={<div className="glass-card p-6 h-full"><SkeletonLines count={3} /></div>}>
          <ObservatoryWidget
            onClick={go("observatory")}
            onDeepSky={() => {
              appUi.setObservatoryTarget({ view: "deepsky" });
              onNavigate?.("observatory");
            }}
          />
        </Suspense>
      ),
    },
    { id: "archive", module: "archive", label: "The Archive", render: () => <ArchiveWidget onClick={go("archive")} /> },
    { id: "nebula", module: "nebula", label: "The Nebula", render: () => <NebulaSpace onClick={go("nebula")} /> },
    { id: "portal", module: "portal", label: "The Portal", render: () => <PortalSpace onClick={go("portal")} /> },
    { id: "terminal", module: "terminal", label: "Terminal", render: () => <TerminalSpace onClick={go("terminal")} /> },
    { id: "arcade", module: "fun", label: "The Arcade", render: () => <ArcadeSpace onClick={go("fun")} /> },
  ];

  return (
    <div>
      <OnboardingCard onNavigate={onNavigate} />
      <Suspense fallback={<NowSkeleton />}>
        <NowCard installed={installed} onNavigate={onNavigate} />
      </Suspense>
      <HomeGrid widgets={widgets.filter((widget) => !uninstalled.includes(widget.module))} />
    </div>
  );
}
