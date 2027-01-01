import { useMemo } from "react";
import { CalendarClock, CalendarRange } from "lucide-react";
import { CardLine, CardSections } from "@/components/cards/CardFrame";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { type CalendarEvent, calendarWasConnected, useCalendarEvents, useCalendarStatus } from "@/hooks/useGoogleCalendar";
import { useToday } from "@/hooks/useToday";
import { usesSidecar } from "@/lib/native/platform";
import { HomeCard, type HomeCardProps, homeSize } from "../HomeCard";
import { formatEventTime } from "./dates";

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

export function TodayHorizon({ onClick, ...card }: HomeCardProps) {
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
            <p className="flex items-baseline gap-2">
              <AnimatedNumber className="text-3xl font-bold" value={todayEvents.length} />
              <span className="truncate text-sm text-muted-foreground">event{todayEvents.length !== 1 ? "s" : ""} today</span>
            </p>
          }
          items={todayEvents}
          empty="Nothing scheduled."
          rowPx={40}
          row={(event) => (
            <CardLine
              key={event.id}
              icon={<CalendarClock className="h-4 w-4 shrink-0 text-primary" aria-hidden />}
              sub={event.location ? `${timeLabel(event)} · ${event.location}` : timeLabel(event)}
            >
              {event.summary || "(no title)"}
            </CardLine>
          )}
          extra={big && todayEvents.some((e) => !e.allDay) && <DayStrip events={todayEvents} today={today} />}
        />
      )}
    </HomeCard>
  );
}
